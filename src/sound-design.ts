import type { Config, SoundAction } from './config.ts';
import type { RecordedRun } from './recording.ts';

export function mergeSoundProfile(level: number, depth: number) {
  const amount = Math.max(0, level - 1) * depth;
  const playbackRate = 2 ** (-amount / 6);
  return {
    playbackRate,
    durationScale: 1 / playbackRate,
    cutoff: 8000 / (1 + amount * 0.6),
    bassGain: amount * 1.25,
    bassMix: 0.025 + amount * 0.008,
  };
}

export interface SoundCue {
  action: SoundAction;
  level: number;
  strength: number;
}

export interface SoundPlayback {
  readonly level: number;
  readonly endsAt: number;
  sources: readonly AudioScheduledSourceNode[];
  stop(at: number): void;
}

export function soundCooldown(action: SoundAction) {
  return action === 'merge' ? 0.07 : 0.13;
}

export async function decodeSoundSource(context: BaseAudioContext, source: string, signal?: AbortSignal): Promise<AudioBuffer> {
  const response = await fetch(source, signal ? { signal } : undefined);
  const decoded = await context.decodeAudioData(await response.arrayBuffer());
  if (decoded.duration > 10) throw new Error('Use sound effects of 10 seconds or less.');
  return decoded;
}

export function shouldPlaySound(
  action: SoundAction, level: number, at: number,
  current: Pick<SoundPlayback, 'level' | 'endsAt'> | undefined,
  lastPlayed: number | undefined, ignoreCooldown = false,
) {
  if (action === 'merge' && current && at < current.endsAt && level !== current.level) {
    return level > current.level;
  }
  return ignoreCooldown || at - (lastPlayed ?? -1) >= soundCooldown(action);
}

export function scheduleSound(context: BaseAudioContext, config: Config, cue: SoundCue, at: number, buffer?: AudioBuffer): SoundPlayback | undefined {
  const sound = config.sounds[cue.action];
  if (sound.preset === 'none') return;
  const scheduled: { source: AudioScheduledSourceNode; end: number }[] = [];
  const nodes: AudioNode[] = [];
  const volume = config.volume * (0.25 + cue.strength * 0.75);
  const profile = mergeSoundProfile(cue.action === 'merge' ? cue.level : 1, config.mergeLofi);
  const lowpass = context.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = profile.cutoff;
  const bass = context.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 250;
  bass.gain.value = profile.bassGain;
  const output = context.createGain();
  lowpass.connect(bass).connect(output).connect(context.destination);
  nodes.push(lowpass, bass, output);

  const tone = (frequency: number, start: number, duration: number, amplitude: number, type: OscillatorType, slide = 0.85) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * slide, start + duration);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(amplitude, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(lowpass);
    nodes.push(gain);
    const end = start + duration + 0.01;
    scheduled.push({ source: oscillator, end });
    oscillator.start(start);
    oscillator.stop(end);
  };

  if (sound.preset === 'custom') {
    if (!buffer) throw new Error(`Missing decoded ${cue.action} sound.`);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = profile.playbackRate;
    const gain = context.createGain();
    gain.gain.value = volume * 0.6;
    source.connect(gain).connect(lowpass);
    nodes.push(gain);
    scheduled.push({ source, end: at + buffer.duration / profile.playbackRate });
    source.start(at);
  } else {
    const base = { drop: 440, wall: 180, touch: 280, merge: 520, full: 160 }[cue.action];
    const notes = cue.action === 'merge' ? [1, 1.25, 1.5] : cue.action === 'full' ? [1, 0.8] : [1];
    notes.forEach((note, index) => {
      const start = at + index * 0.065 * profile.durationScale;
      const duration = (sound.preset === 'wood' ? 0.09 : 0.22) * profile.durationScale;
      const pitch = cue.action === 'merge' ? profile.playbackRate : 1 + cue.level * 0.06;
      tone(base * note * pitch, start, duration, volume * 0.11, sound.preset === 'bright' ? 'triangle' : 'sine', sound.preset === 'wood' ? 0.4 : 0.85);
    });
  }
  if (cue.action === 'merge') {
    tone(130 * profile.playbackRate, at, 0.35 * profile.durationScale, volume * profile.bassMix, 'sine');
  }
  let remaining = scheduled.length;
  for (const { source } of scheduled) {
    source.addEventListener('ended', () => {
      source.disconnect();
      if (--remaining === 0) nodes.forEach(node => node.disconnect());
    }, { once: true });
  }
  let stoppedAt = Infinity;
  const naturalEnd = Math.max(...scheduled.map(({ end }) => end));
  return {
    level: cue.level,
    get endsAt() { return Math.min(naturalEnd, stoppedAt); },
    sources: scheduled.map(({ source }) => source),
    stop(at: number) {
      if (at >= stoppedAt) return;
      stoppedAt = at;
      output.gain.setValueAtTime(0, at);
      // Include delayed notes and filter tails without extending a natural stop.
      for (const { source, end } of scheduled) source.stop(Math.min(at, end));
    },
  };
}

export async function renderSoundtrack(run: RecordedRun, signal: AbortSignal): Promise<Blob> {
  const sampleRate = 48000;
  const context = new OfflineAudioContext(2, Math.ceil(run.duration * sampleRate), sampleRate);
  const buffers = new Map<string, AudioBuffer>();
  const usedActions = new Set(run.events.map(event => event.action));
  for (const action of usedActions) {
    const sound = run.config.sounds[action];
    if (sound.preset !== 'custom' || buffers.has(sound.source)) continue;
    signal.throwIfAborted();
    const decoded = await decodeSoundSource(context, sound.source, signal);
    buffers.set(sound.source, decoded);
  }
  const lastPlayed = new Map<SoundAction, number>();
  const playing = new Map<SoundAction, SoundPlayback>();
  for (const event of run.events) {
    const at = (event.time - run.startTime) / 1000;
    if (at < 0 || at >= run.duration) continue;
    if (!shouldPlaySound(event.action, event.level, at, playing.get(event.action), lastPlayed.get(event.action))) continue;
    lastPlayed.set(event.action, at);
    const playback = scheduleSound(context, run.config, event, at, buffers.get(run.config.sounds[event.action].source));
    if (playback) {
      playing.get(event.action)?.stop(at);
      playing.set(event.action, playback);
    }
  }
  signal.throwIfAborted();
  const rendered = await context.startRendering();
  signal.throwIfAborted();
  const bytes = new ArrayBuffer(44 + rendered.length * 4);
  const view = new DataView(bytes);
  const text = (offset: number, value: string) => [...value].forEach((letter, i) => view.setUint8(offset + i, letter.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true);
  text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, rendered.length * 4, true);
  for (let channel = 0; channel < 2; channel++) {
    const samples = rendered.getChannelData(channel);
    for (let i = 0; i < samples.length; i++) {
      view.setInt16(44 + i * 4 + channel * 2, Math.max(-1, Math.min(1, samples[i]!)) * 32767, true);
    }
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
