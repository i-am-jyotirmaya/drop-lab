import type { Config, SoundAction } from './config.ts';
import { scheduleSound, shouldPlaySound } from './sound-design.ts';
import type { SoundPlayback } from './sound-design.ts';

export class SoundEngine {
  private context: AudioContext | undefined;
  private buffers = new Map<string, AudioBuffer>();
  private pending = new Map<string, Promise<AudioBuffer>>();
  private lastPlayed = new Map<SoundAction, number>();
  private failed = new Set<string>();
  private playing = new Map<SoundAction, SoundPlayback>();
  private requests = new Map<SoundAction, number>();
  private pendingMerge: { request: number; level: number; source: string } | undefined;
  private generation = 0;
  private config: Config;
  private report: (message: string) => void;

  constructor(config: Config, report: (message: string) => void) {
    this.config = config;
    this.report = report;
  }

  async unlock() {
    this.context ??= new AudioContext();
    if (this.context.state === 'suspended') await this.context.resume();
    if (this.context.state !== 'running') throw new Error('Audio could not start. Check your browser sound permissions.');
  }

  updateConfig(config: Config) {
    const sources = new Set(Object.values(config.sounds).map(sound => sound.source));
    for (const key of this.buffers.keys()) if (!sources.has(key)) this.buffers.delete(key);
    this.config = config;
    if (!config.soundEnabled) this.stop();
  }

  stop() {
    this.generation++;
    this.pendingMerge = undefined;
    if (this.context) {
      for (const playback of this.playing.values()) playback.stop(this.context.currentTime);
    }
    this.playing.clear();
  }

  private async buffer(source: string): Promise<AudioBuffer> {
    const cached = this.buffers.get(source);
    if (cached) return cached;
    const pending = this.pending.get(source);
    if (pending) return pending;
    if (!this.context) throw new Error('Enable audio before loading a sound.');
    const context = this.context;
    const load = (async () => {
      const response = await fetch(source);
      const result = await context.decodeAudioData(await response.arrayBuffer());
      if (result.duration > 10) throw new Error('Use sound effects of 10 seconds or less.');
      this.buffers.set(source, result);
      return result;
    })();
    this.pending.set(source, load);
    try {
      return await load;
    } finally {
      this.pending.delete(source);
    }
  }

  async validateSource(source: string) {
    await this.unlock();
    await this.buffer(source);
  }

  async play(action: SoundAction, level = 0, strength = 1, preview = false) {
    if ((!this.config.soundEnabled && !preview) || !this.context || this.context.state !== 'running') return;
    const sound = this.config.sounds[action];
    const generation = this.generation;
    if (sound.preset === 'none') return;
    const now = this.context.currentTime;
    let current: Pick<SoundPlayback, 'level' | 'endsAt'> | undefined = this.playing.get(action);
    if (action === 'merge' && sound.preset === 'custom' && this.pendingMerge?.source === sound.source &&
      (!current || now >= current.endsAt || this.pendingMerge.level > current.level)) {
      current = { level: this.pendingMerge.level, endsAt: Infinity };
    }
    if (!shouldPlaySound(action, level, now, current, this.lastPlayed.get(action), preview)) return;
    this.lastPlayed.set(action, now);
    const request = (this.requests.get(action) ?? 0) + 1;
    this.requests.set(action, request);
    let buffer: AudioBuffer | undefined;
    if (sound.preset === 'custom') {
      if (action === 'merge') this.pendingMerge = { request, level, source: sound.source };
      try {
        buffer = await this.buffer(sound.source);
      } catch (error) {
        if (!this.failed.has(sound.source)) {
          this.failed.add(sound.source);
          this.report(`Could not play ${action} audio: ${error instanceof Error ? error.message : String(error)}`);
        }
        return;
      } finally {
        if (action === 'merge' && this.pendingMerge?.request === request) this.pendingMerge = undefined;
      }
      if (generation !== this.generation || this.requests.get(action) !== request ||
        (!this.config.soundEnabled && !preview) || this.config.sounds[action].source !== sound.source ||
        this.config.sounds[action].preset !== 'custom') return;
    }
    const at = this.context.currentTime;
    if (!shouldPlaySound(action, level, at, this.playing.get(action), undefined, true)) return;
    const playback = scheduleSound(this.context, this.config, { action, level, strength }, at, buffer);
    if (!playback) return;
    this.playing.get(action)?.stop(at);
    this.playing.set(action, playback);
    let remaining = playback.sources.length;
    for (const source of playback.sources) {
      source.addEventListener('ended', () => {
        if (--remaining === 0 && this.playing.get(action) === playback) this.playing.delete(action);
      }, { once: true });
    }
  }
}
