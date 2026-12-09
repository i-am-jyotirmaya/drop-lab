import type { Config } from './config.ts';
import type { SceneFrame, Simulation, SimulationEvent } from './physics.ts';

export const CAPTURE_FPS = 60;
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
