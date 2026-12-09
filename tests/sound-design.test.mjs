import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConfig } from '../src/config.ts';
import { mergeSoundProfile, renderSoundtrack, scheduleSound } from '../src/sound-design.ts';
import { SoundEngine } from '../src/audio.ts';

function audioContext() {
  const nodes = [];
  const param = () => ({ value: 0, changes: [], setValueAtTime(value, time) { this.changes.push([value, time]); }, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} });
  const node = kind => {
    const result = {
      kind, frequency: param(), gain: param(), playbackRate: param(),
      listeners: [], stops: [],
      connect(next) { this.output = next; return next; },
      disconnect() { this.disconnected = true; },
      addEventListener(event, listener) { if (event === 'ended') this.listeners.push(listener); },
      end() { for (const listener of this.listeners.splice(0)) listener(); this.onended?.(); },
      start(time) { this.startTime = time; },
      stop(time) { this.stops.push(time); this.stopTime = time; },
    };
    nodes.push(result);
    return result;
  };
  return {
    nodes, destination: {}, currentTime: 0, state: 'running',
    createBiquadFilter: () => node('filter'),
    createOscillator: () => node('oscillator'),
    createGain: () => node('gain'),
    createBufferSource: () => node('buffer'),
  };
}

function installContext(t, name, context) {
  const original = globalThis[name];
  globalThis[name] = function () { return context; };
  t.after(() => {
    if (original === undefined) delete globalThis[name];
    else globalThis[name] = original;
  });
}

test('higher-level synthesized merges have lower actual frequencies, longer envelopes, and more bass', () => {
  const config = defaultConfig();
  const low = audioContext();
  const high = audioContext();
  scheduleSound(low, config, { action: 'merge', level: 1, strength: 1 }, 0);
  scheduleSound(high, config, { action: 'merge', level: 5, strength: 1 }, 0);
  const lowTone = low.nodes.find(node => node.kind === 'oscillator');
  const highTone = high.nodes.find(node => node.kind === 'oscillator');
  assert.ok(highTone.frequency.changes[0][0] < lowTone.frequency.changes[0][0]);
  assert.ok(highTone.stopTime > lowTone.stopTime);
  assert.ok(high.nodes.find(node => node.type === 'lowshelf').gain.value > low.nodes.find(node => node.type === 'lowshelf').gain.value);
  assert.ok(high.nodes.find(node => node.type === 'lowpass').frequency.value < low.nodes.find(node => node.type === 'lowpass').frequency.value);
});

test('uploaded merge sounds receive varispeed and filtering, while non-merge sounds keep normal speed', () => {
  const config = defaultConfig();
  config.sounds.merge.preset = 'custom';
  config.sounds.drop.preset = 'custom';
  const context = audioContext();
  const buffer = { duration: 0.5 };
  scheduleSound(context, config, { action: 'merge', level: 5, strength: 1 }, 0, buffer);
  const merge = context.nodes.find(node => node.kind === 'buffer');
  assert.equal(merge.playbackRate.value, mergeSoundProfile(5, config.mergeLofi).playbackRate);
  assert.ok(merge.playbackRate.value < 1);
  const dropContext = audioContext();
  scheduleSound(dropContext, config, { action: 'drop', level: 5, strength: 1 }, 0, buffer);
  assert.equal(dropContext.nodes.find(node => node.kind === 'buffer').playbackRate.value, 1);
  assert.equal(mergeSoundProfile(5, 0).playbackRate, 1);
});

test('stopping a cue cuts delayed notes and filter tails without extending natural endings', () => {
  for (const cutoff of [0.08, 2]) {
    const context = audioContext();
    const playback = scheduleSound(context, defaultConfig(), { action: 'merge', level: 5, strength: 1 }, 0);
    const naturalEnds = playback.sources.map(source => source.stopTime);
    playback.stop(cutoff);
    playback.stop(cutoff + 1);
    playback.sources.forEach((source, i) => assert.equal(source.stopTime, Math.min(cutoff, naturalEnds[i])));
    if (cutoff === 0.08) assert.ok(playback.sources.some(source => source.stopTime < source.startTime));
    const output = context.nodes.find(node => node.output === context.destination);
    assert.deepEqual(output.gain.changes, [[0, cutoff]]);
  }
});

test('live sounds replace only their own category, including previews and late ended callbacks', async t => {
  const context = audioContext();
  installContext(t, 'AudioContext', context);
  const engine = new SoundEngine({ ...defaultConfig(), soundEnabled: true }, assert.fail);
  await engine.unlock();
  await engine.play('merge', 1);
  const first = context.nodes.filter(node => node.kind === 'oscillator');
  context.currentTime = 0.03;
  await engine.play('wall');
  const wall = context.nodes.filter(node => node.kind === 'oscillator').at(-1);
  const wallEnd = wall.stopTime;
  context.currentTime = 0.1;
  await engine.play('merge', 5);
  const second = context.nodes.filter(node => node.kind === 'oscillator').slice(-4);
  assert.ok(first.every(source => source.stopTime <= 0.1));
  assert.equal(wall.stopTime, wallEnd);
  first.forEach(source => source.end());
  const nodeCount = context.nodes.length;
  context.currentTime = 0.12;
  await engine.play('merge', 5);
  assert.equal(context.nodes.length, nodeCount, 'Cooldown events must not interrupt the current cue');
  assert.ok(second.every(source => source.stopTime > 0.12));
  await engine.play('merge', 5, 1, true);
  assert.ok(second.every(source => source.stopTime === 0.12));
  assert.equal(wall.stopTime, wallEnd);
  const preview = context.nodes.filter(node => node.kind === 'oscillator').slice(-4);
  context.currentTime = 0.2;
  engine.stop();
  assert.ok(preview.every(source => source.stopTime === 0.2));
});

test('merge priority protects pending uploads and lasts for the full slowed clip duration', async t => {
  const context = audioContext();
  installContext(t, 'AudioContext', context);
  t.mock.method(globalThis, 'fetch', async () => ({ arrayBuffer: async () => new ArrayBuffer(8) }));
  let finishDecode;
  const decodingStarted = new Promise(started => {
    context.decodeAudioData = () => new Promise(resolve => { finishDecode = resolve; started(); });
  });
  const config = { ...defaultConfig(), soundEnabled: true };
  config.sounds.merge = { preset: 'custom', source: 'data:audio/wav;base64,AA==', name: 'merge.wav' };
  const engine = new SoundEngine(config, assert.fail);
  await engine.unlock();
  const first = engine.play('merge', 1);
  await decodingStarted;
  context.currentTime = 0.02;
  const latest = engine.play('merge', 5);
  context.currentTime = 0.1;
  const lower = engine.play('merge', 1);
  finishDecode({ duration: 2 });
  await Promise.all([first, latest, lower]);
  const uploads = context.nodes.filter(node => node.kind === 'buffer');
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].playbackRate.value, mergeSoundProfile(5, config.mergeLofi).playbackRate);
  assert.equal(uploads[0].startTime, 0.1);
  const beforeLower = context.nodes.length;
  context.currentTime = 0.4;
  await engine.play('merge', 1);
  assert.equal(context.nodes.length, beforeLower);
  context.currentTime = 0.41;
  await engine.play('merge', 5);
  assert.equal(uploads[0].stopTime, 0.41);
  const active = context.nodes.filter(node => node.kind === 'buffer').at(-1);
  const beforeEnd = context.nodes.length;
  context.currentTime = 2.5;
  await engine.play('merge', 1);
  assert.equal(context.nodes.length, beforeEnd, 'The slowed clip must retain priority past its unmodified duration');
  context.currentTime = active.startTime + 2 / active.playbackRate.value;
  await engine.play('merge', 1);
  assert.equal(context.nodes.filter(node => node.kind === 'buffer').at(-1).playbackRate.value, 1);
  const count = context.nodes.length;
  context.currentTime += 0.2;
  const pending = engine.play('merge', 5);
  engine.stop();
  await pending;
  assert.equal(context.nodes.length, count, 'Stopping must also invalidate pending playback');
});

test('exported soundtracks truncate each category independently and preserve cooldowns and natural endings', async t => {
  const context = audioContext();
  context.startRendering = async () => ({ length: 96000, getChannelData: () => new Float32Array(96000) });
  installContext(t, 'OfflineAudioContext', context);
  const event = (time, action, level) => ({ time, action, level, strength: 1, position: { x: 0, y: 0 } });
  await renderSoundtrack({
    config: defaultConfig(), startTime: 0, duration: 2, frames: [],
    events: [event(0, 'merge', 1), event(40, 'merge', 1), event(50, 'wall', 0), event(100, 'merge', 5), event(800, 'merge', 2)],
  }, new AbortController().signal);
  const sources = context.nodes.filter(node => node.kind === 'oscillator');
  assert.equal(sources.length, 13, 'Only three merge cues and one wall cue should play');
  assert.ok(sources.slice(0, 4).every(source => source.stopTime === 0.1));
  assert.equal(sources[4].stopTime, sources[4].stops[0], 'A merge must not truncate the wall cue');
  for (const source of sources.slice(5, 9)) {
    assert.equal(source.stopTime, source.stops[0], 'A later merge must not extend an already finished note');
  }
});

test('high merge cues preempt low cues immediately and block lower cues until completion, but not other categories', async t => {
  const context = audioContext();
  installContext(t, 'AudioContext', context);
  const config = { ...defaultConfig(), soundEnabled: true };
  config.sounds.wall.preset = 'soft';
  const engine = new SoundEngine(config, assert.fail);
  await engine.unlock();
  await engine.play('merge', 1);
  const low = context.nodes.filter(node => node.kind === 'oscillator');
  context.currentTime = 0.02;
  await engine.play('merge', 5);
  assert.ok(low.every(source => source.stopTime === 0.02), 'Higher priority must bypass the merge cooldown');
  const high = context.nodes.filter(node => node.kind === 'oscillator').slice(-4);
  const naturalEnds = high.map(source => source.stopTime);
  const highEnd = Math.max(...naturalEnds);
  const beforeLower = context.nodes.length;
  context.currentTime = 0.1;
  await engine.play('merge', 2);
  await engine.play('merge', 2, 1, true);
  assert.equal(context.nodes.length, beforeLower, 'Lower-level merges and previews should be ignored');
  await engine.play('wall', 5);
  const wall = context.nodes.filter(node => node.kind === 'oscillator').at(-1);
  context.currentTime = 0.24;
  await engine.play('wall', 1);
  assert.equal(wall.stopTime, 0.24, 'Non-merge sounds must not use level priority');
  context.currentTime = highEnd - 0.01;
  await engine.play('merge', 1);
  assert.deepEqual(high.map(source => source.stopTime), naturalEnds);
  const beforeCompletion = context.nodes.length;
  context.currentTime = highEnd;
  await engine.play('merge', 1);
  assert.ok(context.nodes.length > beforeCompletion, 'Blocked cues must not delay playback after the high cue completes');
  engine.stop();
});

test('exported audio uses the same merge priority, cooldown bypass, and completion boundary', async t => {
  const context = audioContext();
  context.startRendering = async () => ({ length: 96000, getChannelData: () => new Float32Array(96000) });
  installContext(t, 'OfflineAudioContext', context);
  const config = defaultConfig();
  config.sounds.wall.preset = 'soft';
  const event = (time, action, level) => ({ time, action, level, strength: 1, position: { x: 0, y: 0 } });
  await renderSoundtrack({
    config, startTime: 0, duration: 2, frames: [],
    events: [
      event(0, 'merge', 1), event(20, 'merge', 5), event(40, 'merge', 2),
      event(50, 'wall', 5), event(200, 'wall', 0), event(500, 'merge', 1),
      event(550, 'merge', 1), event(600, 'merge', 1), event(650, 'merge', 2),
    ],
  }, new AbortController().signal);
  const sources = context.nodes.filter(node => node.kind === 'oscillator');
  assert.equal(sources.length, 18, 'Four merge cues and two wall cues should be accepted');
  assert.ok(sources.slice(0, 4).every(source => source.stopTime === 0.02));
  assert.ok(sources.slice(4, 8).every(source => source.stopTime === source.stops[0]), 'The high merge must complete');
  assert.equal(sources[8].stopTime, 0.2);
  assert.equal(sources[10].startTime, 0.55);
  assert.equal(sources[14].startTime, 0.65);
});
