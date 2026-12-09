import Matter from 'matter-js';
import type { Config, SoundAction } from './config.ts';

const { Bodies, Body, Composite, Engine, Events } = Matter;
export const WORLD_WIDTH = 640;
export const WORLD_HEIGHT = 700;
export const STEP_MS = 1000 / 120;
export const WALL_THICKNESS = 12;
export const NECK_LEFT = 250;
export const NECK_RIGHT = 390;
export const LIP_Y = 112;
export type Point = { x: number; y: number };

function cubic(a: Point, b: Point, c: Point, d: Point, count: number): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 1) / count;
    const u = 1 - t;
    return {
      x: u ** 3 * a.x + 3 * u ** 2 * t * b.x + 3 * u * t ** 2 * c.x + t ** 3 * d.x,
      y: u ** 3 * a.y + 3 * u ** 2 * t * b.y + 3 * u * t ** 2 * c.y + t ** 3 * d.y,
    };
  });
}

export const FLASK_POINTS: Point[] = [
  { x: NECK_LEFT, y: LIP_Y },
  { x: NECK_LEFT, y: 202 },
  ...cubic({ x: 250, y: 202 }, { x: 250, y: 251 }, { x: 115, y: 267 }, { x: 115, y: 433 }, 24),
  ...cubic({ x: 115, y: 433 }, { x: 115, y: 548 }, { x: 193, y: 628 }, { x: 320, y: 628 }, 24),
  ...cubic({ x: 320, y: 628 }, { x: 447, y: 628 }, { x: 525, y: 548 }, { x: 525, y: 433 }, 24),
  ...cubic({ x: 525, y: 433 }, { x: 525, y: 267 }, { x: 390, y: 251 }, { x: 390, y: 202 }, 24),
  { x: NECK_RIGHT, y: LIP_Y },
];

export interface Item {
  body: Matter.Body;
  level: number;
  born: number;
}

export interface SimulationEvent {
  action: SoundAction;
  position: Point;
  level: number;
  strength: number;
  time: number;
}

export interface SceneFrame {
  time: number;
  items: { x: number; y: number; angle: number; level: number }[];
  drops: number;
  merges: number;
  score: number;
  highest: number;
  full: boolean;
}

export const levelMass = (level: number, multiplier: number) => 2 * multiplier ** level;
export const levelBounceFactor = (level: number) => 1 / (1 + level * 0.24);

const physicsBodies = new WeakMap<Matter.Body, { level: number | null; config: () => Config }>();

// Matter defaults to max(bodyA.restitution, bodyB.restitution), which would let
// the wall override a heavy item's damping. Its plugin hook runs before solving.
Matter.Common.chainPathBefore(Matter, 'Resolver.preSolveVelocity', (pairs: Matter.Pair[]) => {
  for (const pair of pairs) {
    const a = physicsBodies.get(pair.bodyA);
    const b = physicsBodies.get(pair.bodyB);
    if (!a || !b) continue;
    const config = a.config();
    if (a.level === null || b.level === null) {
      pair.restitution = config.wallBounce * levelBounceFactor(a.level ?? b.level ?? 0);
    } else {
      pair.restitution = config.bounce * Math.sqrt(levelBounceFactor(a.level) * levelBounceFactor(b.level));
    }
  }
});

export class Simulation {
  readonly engine: Matter.Engine;
  readonly items = new Map<number, Item>();
  readonly walls: Matter.Body[];
  config: Config;
  running = true;
  full = false;
  drops = 0;
  merges = 0;
  score = 0;
  highest = 0;
  time = 0;
  private dropElapsed = 0;
  private pendingMerges: [number, number][] = [];
  private pendingBounces = new Map<number, Point>();
  private nextNudge = new WeakMap<Matter.Body, number>();
  private random: () => number;
  onEvent: (event: SimulationEvent) => void;

  constructor(config: Config, onEvent: (event: SimulationEvent) => void = () => {}, random = Math.random) {
    this.config = config;
    this.onEvent = onEvent;
    this.random = random;
    this.engine = Engine.create({ positionIterations: 10, velocityIterations: 8, enableSleeping: true });
    this.engine.gravity.y = config.gravity;
    this.walls = FLASK_POINTS.slice(1).map((point, i) => {
      const previous = FLASK_POINTS[i]!;
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      return Bodies.rectangle((point.x + previous.x) / 2, (point.y + previous.y) / 2, Math.hypot(dx, dy) + 2, WALL_THICKNESS, {
        isStatic: true,
        angle: Math.atan2(dy, dx),
        restitution: config.wallBounce,
        friction: 0.15,
        label: 'flask-wall',
      });
    });
    for (const wall of this.walls) physicsBodies.set(wall, { level: null, config: () => this.config });
    Composite.add(this.engine.world, this.walls);
    Events.on(this.engine, 'collisionStart', event => this.collisions(event));
    Events.on(this.engine, 'collisionActive', event => this.queueActiveMerges(event));
  }

  updateConfig(config: Config) {
    this.config = config;
    if (!config.bounceJitter) {
      this.pendingBounces.clear();
      this.nextNudge = new WeakMap();
    }
    this.engine.gravity.y = config.gravity;
    for (const wall of this.walls) wall.restitution = config.wallBounce;
    for (const { body, level } of this.items.values()) {
      Body.setMass(body, levelMass(level, config.weightMultiplier));
      body.restitution = config.bounce * levelBounceFactor(level);
      Matter.Sleeping.set(body, false);
    }
    this.dropElapsed = Math.min(this.dropElapsed, config.interval);
  }

  private queuePair(a: Item | undefined, b: Item | undefined) {
    if (a && b && a.level === b.level && a.level < this.config.levels.length - 1) {
      this.pendingMerges.push([a.body.id, b.body.id]);
    }
  }

  private queueActiveMerges(event: Matter.IEventCollision<Matter.Engine>) {
    for (const pair of event.pairs) this.queuePair(this.items.get(pair.bodyA.id), this.items.get(pair.bodyB.id));
  }

  private collisions(event: Matter.IEventCollision<Matter.Engine>) {
    for (const pair of event.pairs) {
      const a = this.items.get(pair.bodyA.id);
      const b = this.items.get(pair.bodyB.id);
      if (!a && !b) continue;
      this.queuePair(a, b);
      if (a && b && a.level === b.level && a.level < this.config.levels.length - 1) continue;
      const item = a ?? b!;
      const velocity = Math.hypot(pair.bodyA.velocity.x - pair.bodyB.velocity.x, pair.bodyA.velocity.y - pair.bodyB.velocity.y);
      if (velocity > 0.7) {
        if (this.config.bounceJitter) {
          this.queueBounce(a, pair.collision.normal, 1);
          this.queueBounce(b, pair.collision.normal, -1);
        }
        this.onEvent({
          action: a && b ? 'touch' : 'wall',
          position: { ...item.body.position },
          level: item.level,
          strength: Math.min(velocity / 8, 1),
          time: this.time,
        });
      }
    }
  }

  private queueBounce(item: Item | undefined, normal: Point, direction: number) {
    if (!item) return;
    const combined = this.pendingBounces.get(item.body.id) ?? { x: 0, y: 0 };
    combined.x += normal.x * direction;
    combined.y += normal.y * direction;
    this.pendingBounces.set(item.body.id, combined);
  }

  private jitterBounces() {
    // Deflect only after Matter has resolved the impact, preserving rebound speed.
    for (const [id, normal] of this.pendingBounces) {
      const item = this.items.get(id);
      if (!item || Math.hypot(normal.x, normal.y) < 0.001) continue;
      const { body } = item;
      const speed = Math.min(12, Math.hypot(body.velocity.x, body.velocity.y));
      if (speed < 0.2) continue;
      const offset = (this.random() - 0.5) * Math.PI / 3;
      let angle = Math.atan2(body.velocity.y, body.velocity.x) + offset;
      if (Math.cos(angle) * normal.x + Math.sin(angle) * normal.y <= 0) {
        angle = Math.atan2(normal.y, normal.x) + offset;
      }
      Matter.Sleeping.set(body, false);
      Body.setVelocity(body, { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed });
    }
    this.pendingBounces.clear();

    // Direction changes alone cannot move a sleeping pile; add bounded, occasional kicks.
    const touching = new Set<number>();
    for (const pair of this.engine.pairs.list) {
      if (!pair.isActive) continue;
      touching.add(pair.bodyA.id);
      touching.add(pair.bodyB.id);
    }
    for (const { body } of this.items.values()) {
      if (body.position.y < WORLD_HEIGHT / 2 || this.time < (this.nextNudge.get(body) ?? 0)) continue;
      if (!body.isSleeping && (!touching.has(body.id) || Math.hypot(body.velocity.x, body.velocity.y) > 0.6)) continue;
      const angle = Math.atan2(-1, (WORLD_WIDTH / 2 - body.position.x) / 200) + (this.random() - 0.5);
      const speed = 3 + this.random() * 1.5;
      Matter.Sleeping.set(body, false);
      Body.setVelocity(body, { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed });
      this.nextNudge.set(body, this.time + 600 + this.random() * 500);
    }
  }

  canDrop(): boolean {
    const level = this.config.levels[this.config.dropLevel]!;
    if (this.items.size >= 160) return false;
    // Leave a clear neck rather than spawning a physics body into the pile.
    return ![...this.items.values()].some(item =>
      item.body.position.y - this.config.levels[item.level]!.radius < 210 + level.radius &&
      Math.abs(item.body.position.x - 320) < 76 + this.config.levels[item.level]!.radius,
    );
  }

  drop(): boolean {
    if (!this.canDrop()) {
      if (!this.full) this.onEvent({ action: 'full', position: { x: 320, y: 160 }, level: 0, strength: 1, time: this.time });
      this.full = true;
      return false;
    }
    this.full = false;
    const level = this.config.dropLevel;
    const radius = this.config.levels[level]!.radius;
    const space = (NECK_RIGHT - NECK_LEFT) / 2 - WALL_THICKNESS / 2 - radius - 3;
    const item = this.addItem(level, 320 + (this.random() * 2 - 1) * space, LIP_Y + radius + 2);
    Body.setVelocity(item.body, { x: (this.random() - 0.5) * 0.6, y: 0.5 });
    Body.setAngularVelocity(item.body, (this.random() - 0.5) * 0.04);
    this.drops++;
    this.highest = Math.max(this.highest, level);
    this.onEvent({ action: 'drop', position: { ...item.body.position }, level, strength: 1, time: this.time });
    return true;
  }

  addItem(level: number, x: number, y: number): Item {
    const definition = this.config.levels[level];
    if (!definition) throw new Error(`Cannot create unknown item level ${level}.`);
    const body = Bodies.circle(x, y, definition.radius, {
      restitution: this.config.bounce * levelBounceFactor(level),
      friction: 0.18,
      frictionStatic: 0.45,
      frictionAir: 0.002,
      density: 0.002,
      slop: 0.025,
      sleepThreshold: 90,
      label: definition.id,
    }, 48);
    Body.setMass(body, levelMass(level, this.config.weightMultiplier));
    physicsBodies.set(body, { level, config: () => this.config });
    const item = { body, level, born: this.time };
    this.items.set(body.id, item);
    Composite.add(this.engine.world, body);
    return item;
  }

  private keepInside(position: Point, radius: number): Point {
    const result = { ...position };
    // Growing circles near a wall must be moved inward before the next solver step.
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 1; i < FLASK_POINTS.length; i++) {
        const a = FLASK_POINTS[i - 1]!;
        const b = FLASK_POINTS[i]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        const t = Math.max(0, Math.min(1, ((result.x - a.x) * dx + (result.y - a.y) * dy) / length ** 2));
        const nearest = { x: a.x + dx * t, y: a.y + dy * t };
        const distance = Math.hypot(result.x - nearest.x, result.y - nearest.y);
        const clearance = radius + WALL_THICKNESS / 2 + 2;
        if (distance < clearance) {
          result.x += (dy / length) * (clearance - distance);
          result.y -= (dx / length) * (clearance - distance);
        }
      }
    }
    result.y = Math.max(LIP_Y + radius + 2, result.y);
    return result;
  }

  private mergePairs() {
    const pairs = this.pendingMerges;
    this.pendingMerges = [];
    for (const [aId, bId] of pairs) {
      const a = this.items.get(aId);
      const b = this.items.get(bId);
      if (!a || !b || a.level !== b.level || a.level >= this.config.levels.length - 1) continue;
      const nextLevel = a.level + 1;
      const position = this.keepInside({
        x: (a.body.position.x + b.body.position.x) / 2,
        y: (a.body.position.y + b.body.position.y) / 2,
      }, this.config.levels[nextLevel]!.radius);
      const velocity = {
        x: (a.body.velocity.x + b.body.velocity.x) / 2,
        y: (a.body.velocity.y + b.body.velocity.y) / 2,
      };
      const spin = (a.body.angularVelocity + b.body.angularVelocity) / 2;
      Composite.remove(this.engine.world, [a.body, b.body]);
      this.items.delete(aId);
      this.items.delete(bId);
      const merged = this.addItem(nextLevel, position.x, position.y);
      Body.setVelocity(merged.body, velocity);
      Body.setAngularVelocity(merged.body, spin);
      this.merges++;
      this.score += 2 ** nextLevel * 10;
      this.highest = Math.max(this.highest, nextLevel);
      this.onEvent({ action: 'merge', position, level: nextLevel, strength: 1, time: this.time });
    }
  }

  step(delta = STEP_MS, autoDrop = true) {
    if (!this.running) return;
    this.time += delta;
    if (autoDrop) {
      this.dropElapsed += delta;
      if (this.dropElapsed + 0.0001 >= this.config.interval) {
        this.dropElapsed = Math.max(0, this.dropElapsed - this.config.interval);
        this.drop();
      }
    }
    // A bounded speed and fixed small steps prevent tunneling through thin walls.
    for (const { body } of this.items.values()) {
      const speed = Math.hypot(body.velocity.x, body.velocity.y);
      if (speed > 12) Body.setVelocity(body, { x: body.velocity.x * 12 / speed, y: body.velocity.y * 12 / speed });
    }
    Engine.update(this.engine, delta);
    this.mergePairs();
    if (this.config.bounceJitter) this.jitterBounces();
    if (this.full && this.canDrop()) this.full = false;
  }

  get progress() {
    return Math.min(this.dropElapsed / this.config.interval, 1);
  }

  snapshot(): SceneFrame {
    return {
      time: this.time,
      items: [...this.items.values()].map(({ body, level }) => ({ ...body.position, angle: body.angle, level })),
      drops: this.drops, merges: this.merges, score: this.score, highest: this.highest, full: this.full,
    };
  }

  reset() {
    for (const { body } of this.items.values()) Composite.remove(this.engine.world, body);
    this.items.clear();
    Engine.clear(this.engine);
    this.pendingMerges = [];
    this.pendingBounces.clear();
    this.nextNudge = new WeakMap();
    this.drops = this.merges = this.score = this.highest = this.time = this.dropElapsed = 0;
    this.full = false;
  }

  destroy() {
    Events.off(this.engine, 'collisionStart');
    Events.off(this.engine, 'collisionActive');
    Composite.clear(this.engine.world, false);
    Engine.clear(this.engine);
  }
}
