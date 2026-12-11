import { useLayoutEffect, useRef } from 'react';
import { useCurrentFrame } from 'remotion';
import { Audio } from '@remotion/media';
import { canRenderMediaOnWeb, renderMediaOnWeb } from '@remotion/web-renderer';
import { validateVideoSettings, videoDimensions } from './config.ts';
import type { VideoSettings } from './config.ts';
import type { RecordedRun } from './recording.ts';
import { recordedFrame } from './recording.ts';
import { Renderer, loadImages } from './renderer.ts';
import { renderSoundtrack } from './sound-design.ts';

export async function exportVideo(
  run: RecordedRun,
  settings: VideoSettings,
  signal: AbortSignal,
  onProgress: (progress: number, phase: string) => void,
): Promise<Blob> {
  const options = validateVideoSettings(settings);
  if (run.duration < 0.5) throw new Error('Record at least half a second before exporting.');
  const size = videoDimensions(options);
  const encoding = {
    ...size,
    container: options.format,
    videoCodec: options.format === 'mp4' ? 'h264' as const : 'vp8' as const,
    audioCodec: options.format === 'mp4' ? 'aac' as const : 'opus' as const,
    videoBitrate: options.quality,
    muted: !options.includeAudio,
  };
  const support = await canRenderMediaOnWeb(encoding);
  if (!support.canRender) {
    throw new Error(`This browser cannot export ${options.format.toUpperCase()}: ${support.issues.map(issue => issue.message).join(' ')} Try WebM or open Drop Lab in an up-to-date Chrome or Edge browser.`);
  }
  signal.throwIfAborted();
  onProgress(0, 'Preparing images');
  const images = await loadImages(run.config);
  let audioUrl: string | undefined;
  try {
    if (options.includeAudio) {
      onProgress(0, 'Mixing recorded audio');
      audioUrl = URL.createObjectURL(await renderSoundtrack(run, signal));
    }
    signal.throwIfAborted();
    const soundtrack = audioUrl;
    const Composition = () => {
      const frame = useCurrentFrame();
      const canvas = useRef<HTMLCanvasElement>(null);
      const painter = useRef<Renderer | null>(null);
      useLayoutEffect(() => {
        painter.current = new Renderer(canvas.current!, images, size);
        return () => { painter.current?.destroy(); };
      }, []);
      useLayoutEffect(() => {
        painter.current!.drawFrame(recordedFrame(run, frame, options.fps), run.config, run.events, options.overlays, options.flaskZoom);
      }, [frame]);
      return (
        <div style={{ position: 'absolute', inset: 0, width: size.width, height: size.height, backgroundColor: run.config.background }}>
          <canvas ref={canvas} width={size.width} height={size.height} style={{ display: 'block', width: size.width, height: size.height }} />
          {soundtrack ? <Audio src={soundtrack} /> : null}
        </div>
      );
    };
    const result = await renderMediaOnWeb({
      ...encoding,
      signal,
      composition: {
        id: 'DropLab',
        component: Composition,
        width: size.width,
        height: size.height,
        fps: options.fps,
        durationInFrames: Math.max(1, Math.floor(run.frames.length * options.fps / 60)),
      },
      outputTarget: 'arraybuffer',
      isProduction: !import.meta.env.DEV,
      onProgress: ({ progress }) => onProgress(progress, 'Rendering video'),
    });
    signal.throwIfAborted();
    return await result.getBlob();
  } finally {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }
}
