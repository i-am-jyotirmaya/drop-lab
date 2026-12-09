import type { Config } from './config.ts';
import { SOUND_ACTIONS, validateConfig } from './config.ts';
import type { SceneFrame, Simulation, SimulationEvent } from './physics.ts';

export const CAPTURE_FPS = 60;
export const MAX_RUN_BYTES = 100 * 1024 * 1024;
export const MAX_RUN_EVENTS = 200000;
export interface RecordedRun {
  config: Config;
  frames: SceneFrame[];
  events: SimulationEvent[];
  startTime: number;
  duration: number;
}

export class RunRecorder {
  readonly config: Config;
  readonly frames: SceneFrame[] = [];
  readonly events: SimulationEvent[] = [];
  readonly startTime: number;
  private steps = 0;
  private limit: number;
  private lastTime: number;

  constructor(simulation: Simulation, duration: number, recentEffects: SimulationEvent[] = []) {
    if (!Number.isInteger(duration) || duration < 1 || duration > 60) throw new Error('Record between 1 and 60 whole seconds.');
    this.config = structuredClone(simulation.config);
    this.startTime = simulation.time;
    this.lastTime = simulation.time;
    this.frames.push(simulation.snapshot());
    this.events.push(...structuredClone(recentEffects));
    this.limit = duration * CAPTURE_FPS;
  }

  event(event: SimulationEvent) {
    this.events.push(structuredClone(event));
  }

  afterStep(simulation: Simulation) {
    if (simulation.time <= this.lastTime) return false;
    this.lastTime = simulation.time;
    this.steps++;
    if (this.steps % 2 === 0 && this.frames.length < this.limit) this.frames.push(simulation.snapshot());
    return this.steps >= this.limit * 2;
  }

  get seconds() {
    return this.steps / 120;
  }

  finish(): RecordedRun {
    return { config: this.config, frames: this.frames, events: this.events, startTime: this.startTime, duration: this.frames.length / CAPTURE_FPS };
  }
}

export function recordedFrame(run: RecordedRun, outputFrame: number, fps: 30 | 60): SceneFrame {
  return run.frames[Math.min(run.frames.length - 1, Math.floor(outputFrame * CAPTURE_FPS / fps))]!;
}

function recordObject(value: unknown, keys: string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`Unknown ${label} field: ${key}.`);
  return value as Record<string, unknown>;
}

function finite(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error(`Invalid ${label}.`);
  return value;
}

function integer(value: unknown, max: number, label: string) {
  const result = finite(value, 0, max, label);
  if (!Number.isSafeInteger(result)) throw new Error(`${label} must be an integer.`);
  return result;
}

export function validateRunFile(value: unknown): RecordedRun {
  const file = recordObject(value, ['format', 'version', 'captureFps', 'run'], 'recording file');
  if (file.format !== 'drop-lab-run' || file.version !== 1 || file.captureFps !== CAPTURE_FPS) {
    throw new Error('Unsupported recording format, version, or capture rate.');
  }
  const input = recordObject(file.run, ['config', 'startTime', 'duration', 'frames', 'events'], 'recording');
  const config = validateConfig(input.config);
  const startTime = finite(input.startTime, 0, Number.MAX_SAFE_INTEGER, 'recording start time');
  const duration = finite(input.duration, 0.5, 60, 'recording duration');
  if (!Array.isArray(input.frames) || input.frames.length < 30 || input.frames.length > 3600 ||
    Math.abs(input.frames.length / CAPTURE_FPS - duration) > 1e-8) throw new Error('Recording duration does not match its frame count.');
  const level = (value: unknown) => integer(value, config.levels.length - 1, 'item level');
  const frames: SceneFrame[] = input.frames.map((value, index) => {
    const frame = recordObject(value, ['time', 'items', 'drops', 'merges', 'score', 'highest', 'full'], 'frame');
    const time = finite(frame.time, startTime, startTime + duration * 1000, 'frame time');
    if (Math.abs(time - startTime - index * 1000 / CAPTURE_FPS) > 0.01) throw new Error('Frame timestamps must follow the 60 FPS capture timeline.');
    if (!Array.isArray(frame.items) || frame.items.length > 160) throw new Error('A frame may contain at most 160 items.');
    if (typeof frame.full !== 'boolean') throw new Error('Frame full status must be boolean.');
    return {
      time, full: frame.full,
      drops: integer(frame.drops, Number.MAX_SAFE_INTEGER, 'drop count'),
      merges: integer(frame.merges, Number.MAX_SAFE_INTEGER, 'merge count'),
      score: integer(frame.score, Number.MAX_SAFE_INTEGER, 'score'),
      highest: level(frame.highest),
      items: frame.items.map(value => {
        const item = recordObject(value, ['x', 'y', 'angle', 'level'], 'item');
        return {
          x: finite(item.x, -10000, 10000, 'item x'),
          y: finite(item.y, -10000, 10000, 'item y'),
          angle: finite(item.angle, -Number.MAX_VALUE, Number.MAX_VALUE, 'item angle'),
          level: level(item.level),
        };
      }),
    };
  });
  if (!Array.isArray(input.events) || input.events.length > MAX_RUN_EVENTS) throw new Error(`A recording may contain at most ${MAX_RUN_EVENTS} events.`);
  let previousTime = Math.max(0, startTime - 2000);
  const events: SimulationEvent[] = input.events.map(value => {
    const event = recordObject(value, ['time', 'action', 'level', 'strength', 'position'], 'event');
    const action = SOUND_ACTIONS.find(action => action === event.action);
    if (!action) throw new Error('Unknown recording event action.');
    const time = finite(event.time, previousTime, startTime + duration * 1000 + 0.01, 'event time');
    previousTime = time;
    const position = recordObject(event.position, ['x', 'y'], 'event position');
    return {
      action, time, level: level(event.level), strength: finite(event.strength, 0, 1, 'event strength'),
      position: { x: finite(position.x, -10000, 10000, 'event x'), y: finite(position.y, -10000, 10000, 'event y') },
    };
  });
  return { config, startTime, duration, frames, events };
}

export function serializeRun(run: RecordedRun): Blob {
  const file = { format: 'drop-lab-run', version: 1, captureFps: CAPTURE_FPS, run };
  const validated = validateRunFile(file);
  const blob = new Blob([JSON.stringify({ ...file, run: validated })], { type: 'application/json' });
  if (blob.size > MAX_RUN_BYTES) throw new Error('Captured run exceeds the 100 MiB file limit.');
  return blob;
}

export async function readRunFile(file: Blob): Promise<RecordedRun> {
  if (file.size > MAX_RUN_BYTES) throw new Error('Captured runs must be no larger than 100 MiB.');
  return validateRunFile(JSON.parse(await file.text()));
}
