import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConfig } from '../src/config.ts';
import { Simulation } from '../src/physics.ts';
import { MAX_RUN_BYTES, MAX_RUN_EVENTS, RunRecorder, readRunFile, recordedFrame, serializeRun, validateRunFile } from '../src/recording.ts';
import { mergeVisual } from '../src/effects.ts';

test('recordings capture the actual poses, manual drops, and events; paused time is excluded', () => {
  let recording;
  const simulation = new Simulation(defaultConfig(), event => recording?.event(event), () => 0.5);
  const existing = simulation.addItem(2, 320, 540);
  recording = new RunRecorder(simulation, 2);
  assert.equal(recording.frames[0].items[0].level, 2);
  simulation.running = false;
  for (let i = 0; i < 100; i++) {
    simulation.step();
    assert.equal(recording.afterStep(simulation), false);
  }
  assert.equal(recording.seconds, 0);
  simulation.running = true;
  simulation.drop();
  for (let i = 0; i < 240; i++) {
    simulation.step();
    assert.equal(recording.afterStep(simulation), i === 239);
  }
  const run = recording.finish();
  assert.equal(run.frames.length, 120);
  assert.equal(run.duration, 2);
  assert.equal(run.events[0].action, 'drop');
  assert.equal(run.events[0].time, run.startTime);
  assert.equal(run.frames[0].items[0].y, 540);
  assert.notEqual(existing.body.position.y, 540);
  assert.deepEqual(recordedFrame(run, 10, 30), run.frames[20]);
  assert.deepEqual(recordedFrame(run, 10, 60), run.frames[10]);
  simulation.config.background = '#ffffff';
  assert.notEqual(run.config.background, simulation.config.background);
  simulation.destroy();
});

test('merge visuals are deterministic at a frame and respect style, duration, color, and intensity', () => {
  const config = defaultConfig();
  const event = { action: 'merge', position: { x: 300, y: 500 }, time: 1000, level: 2, strength: 1 };
  const first = mergeVisual(event, config, 1200);
  assert.deepEqual(mergeVisual(event, config, 1200), first);
  assert.equal(mergeVisual(event, config, 999), null);
  assert.equal(mergeVisual(event, config, 1700), null);
  assert.ok(first.ringRadius > config.levels[2].radius);
  config.mergeEffect = { ...config.mergeEffect, style: 'confetti', duration: 2, intensity: 2, color: '#123456', matchLevelColor: false };
  const confetti = mergeVisual(event, config, 1800);
  assert.equal(confetti.color, '#123456');
  assert.equal(confetti.ringRadius, 0);
  assert.equal(confetti.square, true);
  assert.equal(confetti.particles.length, first.particles.length * 2);
  config.mergeEffect.style = 'ring';
  assert.equal(mergeVisual(event, config, 1800).particles.length, 0);
  config.mergeEffect.style = 'none';
  assert.equal(mergeVisual(event, config, 1200), null);
});

function capturedRun() {
  let recorder;
  const simulation = new Simulation(defaultConfig(), event => recorder?.event(event), () => 0.5);
  simulation.addItem(0, 280, 440);
  simulation.addItem(0, 310, 440);
  recorder = new RunRecorder(simulation, 1);
  for (let i = 0; i < 120; i++) { simulation.step(); recorder.afterStep(simulation); }
  const run = recorder.finish();
  simulation.destroy();
  return run;
}

test('portable takes retain exact poses, timestamps, events, and frozen configuration', async () => {
  const run = capturedRun();
  run.config.sounds.merge = { preset: 'custom', name: 'merge.wav', source: 'data:audio/wav;base64,AA==' };
  const blob = serializeRun(run);
  const imported = await readRunFile(blob);
  assert.deepEqual(imported, run);
  assert.deepEqual(recordedFrame(imported, 12, 30), run.frames[24]);
  imported.frames[0].items[0].x++;
  assert.notEqual(imported.frames[0].items[0].x, run.frames[0].items[0].x);
});

test('portable take validation rejects malformed timelines, levels, assets and oversized inputs', async () => {
  const original = JSON.parse(await serializeRun(capturedRun()).text());
  for (const change of [
    file => { file.version = 2; },
    file => { file.captureFps = 30; },
    file => { file.run.duration = 61; },
    file => { file.run.frames.length = 29; },
    file => { file.run.frames[1].time = file.run.frames[0].time; },
    file => { file.run.frames[0].items[0].level = 100; },
    file => { file.run.frames[0].items[0].x = Infinity; },
    file => { file.run.frames[0].items = Array(161).fill(file.run.frames[0].items[0]); },
    file => { file.run.events = Array(MAX_RUN_EVENTS + 1).fill(file.run.events[0]); },
    file => { file.run.events[0].action = 'unknown'; },
    file => { file.run.events[0].time = 99999; },
    file => { file.run.config.levels[0].image = 'https://example.com/image.png'; },
    file => { file.run.extra = true; },
  ]) {
    const invalid = structuredClone(original);
    change(invalid);
    assert.throws(() => validateRunFile(invalid));
  }
  await assert.rejects(() => readRunFile({ size: MAX_RUN_BYTES + 1, text: () => assert.fail('Must reject before reading bytes') }), /100 MiB/);
  await assert.rejects(() => readRunFile(new Blob(['{"format":'])));
});
