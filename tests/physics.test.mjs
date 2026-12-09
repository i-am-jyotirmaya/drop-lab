import assert from 'node:assert/strict';
import test from 'node:test';
import Matter from 'matter-js';
import { defaultConfig, validateConfig } from '../src/config.ts';
import { FLASK_POINTS, Simulation, STEP_MS } from '../src/physics.ts';

function advance(simulation, steps, autoDrop = false) {
  for (let i = 0; i < steps; i++) simulation.step(STEP_MS, autoDrop);
}

function insideFlask(point) {
  let inside = false;
  for (let i = 0, j = FLASK_POINTS.length - 1; i < FLASK_POINTS.length; j = i++) {
    const a = FLASK_POINTS[i];
    const b = FLASK_POINTS[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

test('equal-level contact consumes each parent only once, even in a simultaneous three-item collision', () => {
  const events = [];
  const simulation = new Simulation(defaultConfig(), event => events.push(event));
  simulation.addItem(0, 280, 440);
  simulation.addItem(0, 310, 440);
  simulation.addItem(0, 340, 440);
  simulation.step();
  assert.equal(simulation.items.size, 2);
  assert.deepEqual([...simulation.items.values()].map(item => item.level).sort(), [0, 1]);
  assert.equal(simulation.merges, 1);
  assert.equal(simulation.score, 20);
  assert.equal(events.filter(event => event.action === 'merge').length, 1);
  simulation.destroy();
});

test('newly evolved items can merge again with their new peers', () => {
  const simulation = new Simulation(defaultConfig());
  simulation.addItem(0, 280, 440);
  simulation.addItem(0, 310, 440);
  simulation.step();
  const evolved = [...simulation.items.values()][0];
  simulation.addItem(1, evolved.body.position.x + 45, evolved.body.position.y);
  advance(simulation, 30);
  assert.equal(simulation.items.size, 1);
  assert.equal([...simulation.items.values()][0].level, 2);
  assert.equal(simulation.merges, 2);
  simulation.destroy();
});

test('different levels and highest-level pairs bounce without merging', () => {
  for (const levels of [[0, 1], [5, 5]]) {
    const config = defaultConfig();
    const events = [];
    const simulation = new Simulation(config, event => events.push(event));
    const a = simulation.addItem(levels[0], 260, 435);
    const b = simulation.addItem(levels[1], 260 + config.levels[levels[0]].radius + config.levels[levels[1]].radius - 1, 435);
    Matter.Body.setVelocity(a.body, { x: 3, y: 0 });
    Matter.Body.setVelocity(b.body, { x: -3, y: 0 });
    advance(simulation, 5);
    assert.equal(simulation.items.size, 2);
    assert.equal(simulation.merges, 0);
    assert.ok(events.some(event => event.action === 'touch'));
    assert.ok(a.body.velocity.x < 3);
    simulation.destroy();
  }
});

test('drop timing is regular, pauses freeze time, and a blocked neck never gets overlapping spawns', () => {
  const config = defaultConfig();
  config.interval = 1000;
  const simulation = new Simulation(config, () => {}, () => 0.5);
  advance(simulation, 119, true);
  assert.equal(simulation.drops, 0);
  simulation.step();
  assert.equal(simulation.drops, 1);
  simulation.running = false;
  const time = simulation.time;
  advance(simulation, 500, true);
  assert.equal(simulation.time, time);
  assert.equal(simulation.drops, 1);
  simulation.running = true;
  advance(simulation, 119, true);
  assert.equal(simulation.drops, 1);
  simulation.step();
  assert.equal(simulation.drops, 2);
  assert.equal(simulation.drop(), false);
  assert.equal(simulation.full, true);
  advance(simulation, 120);
  assert.equal(simulation.full, false);
  assert.equal(simulation.drop(), true);
  simulation.destroy();
});

test('growing a much larger item at a curved wall keeps it inside the flask', () => {
  const config = defaultConfig();
  config.levels[0].radius = 10;
  config.levels[1].radius = 60;
  const simulation = new Simulation(config);
  simulation.addItem(0, 135, 420);
  simulation.addItem(0, 135, 438);
  advance(simulation, 300);
  assert.equal(simulation.merges, 1);
  const item = [...simulation.items.values()][0];
  for (let i = 0; i < 32; i++) {
    const angle = i / 32 * Math.PI * 2;
    assert.ok(insideFlask({
      x: item.body.position.x + Math.cos(angle) * 59,
      y: item.body.position.y + Math.sin(angle) * 59,
    }));
  }
  simulation.destroy();
});

test('a wall strike reverses horizontal motion and emits a wall sound event', () => {
  const events = [];
  const simulation = new Simulation(defaultConfig(), event => events.push(event));
  const item = simulation.addItem(0, 153, 430);
  Matter.Body.setVelocity(item.body, { x: -6, y: 0 });
  advance(simulation, 12);
  assert.ok(item.body.velocity.x > 0);
  assert.ok(events.some(event => event.action === 'wall'));
  simulation.destroy();
});

test('higher levels have more mass and rebound less even when their radii are identical', () => {
  const rebound = (level, wallBounce) => {
    const config = defaultConfig();
    config.gravity = 0.2;
    config.bounce = 0.95;
    config.levels[level].radius = 20;
    const simulation = new Simulation(config);
    const item = simulation.addItem(level, 285, 160);
    simulation.updateConfig({ ...config, wallBounce });
    Matter.Body.setVelocity(item.body, { x: -6, y: 0 });
    advance(simulation, 12);
    const result = { mass: item.body.mass, rebound: item.body.velocity.x };
    simulation.destroy();
    return result;
  };
  const light = rebound(0, 0.9);
  const heavy = rebound(5, 0.9);
  const softWall = rebound(0, 0.15);
  const deadWall = rebound(0, 0);
  assert.ok(heavy.mass > light.mass * 10);
  assert.ok(light.rebound > heavy.rebound * 1.5);
  assert.ok(light.rebound > softWall.rebound * 2);
  assert.ok(Math.abs(deadWall.rebound) < 0.1, `Zero wall bounce rebounded at ${deadWall.rebound}`);
});

test('configured weight multipliers apply to spawned and merged items, including equal weights', () => {
  for (const weightMultiplier of [1, 1.4, 3]) {
    const config = validateConfig({ ...defaultConfig(), weightMultiplier, dropLevel: 2 });
    const simulation = new Simulation(config, () => {}, () => 0.5);
    assert.equal(simulation.drop(), true);
    const parent = [...simulation.items.values()][0];
    const parentMass = parent.body.mass;
    assert.ok(Math.abs(parentMass - 2 * weightMultiplier ** 2) < 1e-10);
    Matter.Body.setPosition(parent.body, { x: 280, y: 440 });
    simulation.addItem(2, 335, 440);
    simulation.step();
    assert.equal(simulation.items.size, 1);
    const evolved = [...simulation.items.values()][0];
    assert.equal(evolved.level, 3);
    assert.ok(Math.abs(evolved.body.mass - parentMass * weightMultiplier) < 1e-10);
    simulation.destroy();
  }
});

test('changing weight increments updates existing bodies and inertia without resetting the flask', () => {
  const simulation = new Simulation(defaultConfig());
  const base = simulation.addItem(0, 250, 440);
  const evolved = simulation.addItem(3, 390, 440);
  Matter.Body.setVelocity(evolved.body, { x: 3, y: 1 });
  Matter.Body.setAngularVelocity(evolved.body, 0.12);
  const before = simulation.snapshot();
  const initialMass = evolved.body.mass;
  const initialInertia = evolved.body.inertia;
  for (const weightMultiplier of [1, 2.5]) {
    simulation.updateConfig({ ...simulation.config, weightMultiplier });
    assert.equal(simulation.items.get(evolved.body.id), evolved);
    assert.equal(base.body.mass, 2);
    const mass = 2 * weightMultiplier ** 3;
    assert.equal(evolved.body.mass, mass);
    assert.equal(evolved.body.inverseMass, 1 / mass);
    assert.ok(Math.abs(evolved.body.inertia / initialInertia - mass / initialMass) < 1e-10);
    assert.deepEqual(evolved.body.velocity, { x: 3, y: 1 });
    assert.equal(evolved.body.angularVelocity, 0.12);
    assert.deepEqual(simulation.snapshot(), before);
  }
  simulation.destroy();
});

test('bounce jitter changes wall and item rebound directions without increasing impact speed', () => {
  const rebound = (bounceJitter, random, wall) => {
    const config = { ...defaultConfig(), bounceJitter, gravity: 0.2, bounce: 0.9, wallBounce: 0.9 };
    config.levels[5].radius = 20;
    let collided = false;
    let randomCalls = 0;
    const simulation = new Simulation(config, event => {
      if (event.action === (wall ? 'wall' : 'touch')) collided = true;
    }, () => { randomCalls++; return random; });
    const first = simulation.addItem(5, wall ? 285 : 280, wall ? 160 : 430);
    Matter.Body.setVelocity(first.body, { x: wall ? -6 : 3, y: 0 });
    if (!wall) {
      const second = simulation.addItem(5, 335, 430);
      Matter.Body.setVelocity(second.body, { x: -3, y: 0 });
    }
    for (let i = 0; i < 40 && !collided; i++) simulation.step(STEP_MS, false);
    assert.equal(collided, true);
    const velocities = [...simulation.items.values()].map(({ body }) => ({ ...body.velocity }));
    assert.equal(simulation.merges, 0);
    if (!bounceJitter) assert.equal(randomCalls, 0);
    simulation.destroy();
    return velocities;
  };
  for (const wall of [true, false]) {
    const straight = rebound(false, 0.1, wall);
    const left = rebound(true, 0.1, wall);
    const right = rebound(true, 0.9, wall);
    straight.forEach((velocity, i) => {
      assert.ok(Math.abs(left[i].y - right[i].y) > 0.3);
      assert.equal(Math.sign(left[i].x), Math.sign(velocity.x));
      assert.equal(Math.sign(right[i].x), Math.sign(velocity.x));
      assert.ok(Math.abs(Math.hypot(left[i].x, left[i].y) - Math.hypot(velocity.x, velocity.y)) < 1e-9);
      assert.ok(Math.abs(Math.hypot(right[i].x, right[i].y) - Math.hypot(velocity.x, velocity.y)) < 1e-9);
    });
  }
});

test('jitter wakes settled high levels, pauses completely, and allows settling again when disabled', () => {
  let randomCalls = 0;
  const simulation = new Simulation(defaultConfig(), () => {}, () => { randomCalls++; return 0.8; });
  const item = simulation.addItem(5, 320, 560);
  advance(simulation, 1200);
  assert.equal(item.body.isSleeping, true);
  const settledY = item.body.position.y;
  simulation.updateConfig({ ...simulation.config, bounceJitter: true });
  simulation.running = false;
  const paused = simulation.snapshot();
  advance(simulation, 120);
  assert.deepEqual(simulation.snapshot(), paused);
  assert.equal(randomCalls, 0);
  simulation.running = true;
  simulation.step(STEP_MS, false);
  assert.ok(item.body.velocity.y < -2);
  assert.ok(Math.hypot(item.body.velocity.x, item.body.velocity.y) <= 4.5);
  advance(simulation, 20);
  assert.ok(item.body.position.y < settledY - 10);
  advance(simulation, 360);
  const heights = [];
  for (let i = 0; i < 240; i++) {
    simulation.step(STEP_MS, false);
    heights.push(item.body.position.y);
  }
  assert.ok(Math.max(...heights) - Math.min(...heights) > 10, 'The high-level item should keep moving, not just receive one initial kick');
  simulation.updateConfig({ ...simulation.config, bounceJitter: false });
  const callsWhenDisabled = randomCalls;
  advance(simulation, 1800);
  assert.equal(randomCalls, callsWhenDisabled);
  assert.equal(item.body.isSleeping, true);
  assert.equal(simulation.items.size, 1);
  simulation.destroy();
});

test('a full flask holds highest-level items and stops further automatic drops', () => {
  const config = defaultConfig();
  config.dropLevel = 5;
  config.interval = 250;
  const simulation = new Simulation(config, () => {}, () => 0.5);
  advance(simulation, 6000, true);
  assert.equal(simulation.full, true);
  assert.equal(simulation.merges, 0);
  const count = simulation.items.size;
  advance(simulation, 1200, true);
  assert.equal(simulation.items.size, count);
  for (const item of simulation.items.values()) assert.ok(insideFlask(item.body.position));
  simulation.destroy();
});

for (const bounceJitter of [false, true]) {
  test(`fast drops and maximum gravity/bounce remain contained with jitter ${bounceJitter}`, () => {
    const config = defaultConfig();
    config.bounceJitter = bounceJitter;
    config.interval = 250;
    config.bounce = 0.95;
    config.wallBounce = 0.95;
    config.gravity = 2;
    let seed = 731;
    const simulation = new Simulation(config, () => {}, () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    });
    for (let i = 0; i < 12000; i++) {
      simulation.step();
      if (i % 120 === 0) {
        for (const item of simulation.items.values()) {
          assert.ok(insideFlask(item.body.position), `Item escaped at step ${i}: ${JSON.stringify(item.body.position)}`);
        }
      }
    }
    assert.ok(simulation.merges > 15);
    assert.ok(simulation.highest >= 3);
    simulation.reset();
    assert.equal(simulation.items.size, 0);
    assert.equal(simulation.drops, 0);
    assert.equal(simulation.merges, 0);
    assert.equal(simulation.score, 0);
    assert.equal(simulation.full, false);
    assert.equal(simulation.engine.world.bodies.length, simulation.walls.length);
    simulation.destroy();
  });
}
