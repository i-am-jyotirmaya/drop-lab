import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { MAX_COMMAND_BYTES, parseCommand } from '../src/agent.ts';
import { defaultConfig, MAX_ASSET_BYTES } from '../src/config.ts';
import { readProject } from '../src/project.ts';

const manifest = config => JSON.stringify({ format: 'drop-lab-project', version: 1, config });
const zip = entries => new File([zipSync(entries)], 'project.zip');

test('chat paste supports fenced JSON, partial settings and optional item fields', async () => {
  const input = manifest({
    interval: 450, mergeLofi: 1, video: { duration: 8, flaskZoom: 100 },
    levels: [{ name: 'Pup' }, { name: 'Big Dog', radius: 30 }],
    sounds: { drop: { preset: 'none' } },
  });
  const project = await readProject(`\`\`\`json\n${input}\n\`\`\``);
  assert.deepEqual(project.levels.map(level => level.name), ['Pup', 'Big Dog']);
  assert.equal(project.levels[1].radius, 30);
  assert.match(project.levels[0].image, /^data:image\/svg/);
  assert.equal(project.video.duration, 8);
  assert.equal(project.video.flaskZoom, 100);
  assert.equal(project.video.aspectRatio, '9:16');
  assert.equal(project.sounds.drop.preset, 'none');
  assert.equal(project.sounds.merge.preset, 'bright');
  await assert.rejects(readProject(manifest({ levels: [{ name: 'Only one' }] })), /2 and 10/);
  await assert.rejects(readProject(manifest({ video: { seconds: 10 } })), /Unknown field: seconds/);
});

test('setup JSON with embedded media can exceed the live command limit', async () => {
  const setup = defaultConfig();
  setup.sounds.merge = {
    preset: 'custom', name: 'merge.wav',
    source: `data:audio/wav;base64,${Buffer.alloc(MAX_COMMAND_BYTES).toString('base64')}`,
  };
  const json = JSON.stringify(setup);
  assert.throws(() => parseCommand(json), /Import from chat/);
  assert.deepEqual(await readProject(new File([json], 'setup.json')), setup);
  const project = await readProject(manifest({ sounds: { merge: { source: setup.sounds.merge.source } } }));
  assert.equal(project.sounds.merge.source, setup.sounds.merge.source);
  await assert.rejects(readProject(manifest({
    sounds: { merge: { source: `data:audio/wav;base64,${Buffer.alloc(MAX_ASSET_BYTES + 1).toString('base64')}` } },
  })), /2 MiB/);
});

test('ZIP and individual uploads resolve the same assets into portable data URLs', async () => {
  const image = Uint8Array.of(1, 2, 3, 4);
  const sound = new Uint8Array(30_001).fill(255);
  const config = {
    levels: [{ name: 'Pup', image: 'media/pup.png' }, { name: 'Big Dog' }],
    sounds: { merge: { source: 'media/cue.wav' } },
  };
  const bundled = await readProject(zip({
    'drop-lab-project.json': strToU8(manifest(config)),
    'media/pup.png': image,
    'media/cue.wav': sound,
  }));
  config.levels[0].image = 'pup.png';
  config.sounds.merge.source = 'cue.wav';
  const loose = await readProject(manifest(config), {
    files: [new File([image], 'pup.png'), new File([sound], 'cue.wav', { type: 'audio/wav' })],
  });
  assert.deepEqual(bundled, loose);
  assert.equal(loose.levels[0].image, 'data:image/png;base64,AQIDBA==');
  assert.equal(loose.sounds.merge.preset, 'custom');
  assert.deepEqual(Buffer.from(loose.sounds.merge.source.split(',')[1], 'base64'), Buffer.from(sound));
});

test('bad or oversized archives, missing media, and unsafe references are rejected', async () => {
  const project = strToU8(manifest({ levels: [{ image: 'pup.png' }, {}] }));
  await assert.rejects(readProject(zip({ 'folder/drop-lab-project.json': project })), /root of the ZIP/);
  await assert.rejects(readProject(zip({ 'drop-lab-project.json': project })), /Missing asset "pup.png"/);
  await assert.rejects(readProject(zip({ 'drop-lab-project.json': project, '../pup.png': Uint8Array.of(1) })), /Invalid or duplicate ZIP entry/);
  await assert.rejects(readProject(zip({ 'drop-lab-project.json': project, 'pup.png': new Uint8Array(MAX_ASSET_BYTES + 1) })), /2 MiB/);
  await assert.rejects(readProject(manifest({ levels: [{ image: 'file:///tmp/pup.png' }, {}] })), /relative filename/);
});

test('external media requires opt-in and is downloaded without credentials', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(Uint8Array.of(2, 3), {
    headers: { 'content-type': 'image/png' },
  }));
  const url = 'https://assets.example/pup.png';
  const input = manifest({ levels: [{ image: url }, { image: url }] });
  await assert.rejects(readProject(input), /Allow HTTPS media/);
  assert.equal(fetch.mock.callCount(), 0);
  const project = await readProject(input, { allowRemote: true });
  assert.equal(fetch.mock.callCount(), 1);
  const [, options] = fetch.mock.calls[0].arguments;
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.equal(project.levels[0].image, 'data:image/png;base64,AgM=');
  assert.equal(project.levels[0].image, project.levels[1].image);
  fetch.mock.mockImplementation(async () => new Response(new Uint8Array(MAX_ASSET_BYTES + 1), {
    headers: { 'content-type': 'image/png' },
  }));
  await assert.rejects(readProject(input, { allowRemote: true }), /2 MiB/);
});
