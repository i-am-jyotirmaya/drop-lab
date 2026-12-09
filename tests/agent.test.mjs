import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentController, CommandError, parseCommand, patchConfig } from '../src/agent.ts';
import { defaultConfig } from '../src/config.ts';

test('commands reject unknown fields, unsafe keys, malformed values, and excessive nesting', () => {
  for (const json of [
    '{}', '[]', '{"op":"eval","id":"x","expectedRevision":0}',
    '{"op":"get_state","extra":true}', '{"op":"get_state","includeItems":"yes"}',
    '{"op":"set_running","id":"x","expectedRevision":0,"running":1}',
    '{"op":"reset","id":"x","expectedRevision":-1}',
    '{"op":"update_config","id":"x","expectedRevision":0,"patch":{"__proto__":{}}}',
    JSON.stringify({ op: 'get_state', includeItems: 'x'.repeat(262144) }),
  ]) assert.throws(() => parseCommand(json));
  assert.throws(() => parseCommand('{"op":"get_state","x":' + '['.repeat(30) + '0' + ']'.repeat(30) + '}'), /nesting/);
  assert.deepEqual(parseCommand('{"op":"get_state"}'), { op: 'get_state', includeItems: false });
});

test('configuration patches preserve nested settings and media but reject invalid or unknown fields', () => {
  const config = defaultConfig();
  const patched = patchConfig(config, { interval: 750, bounceJitter: true, video: { overlays: { branding: true } }, sounds: { merge: { preset: 'wood' } } });
  assert.equal(patched.video.overlays.branding, true);
  assert.equal(patched.video.fps, config.video.fps);
  assert.equal(patched.sounds.merge.preset, 'wood');
  assert.deepEqual(patched.levels, config.levels);
  assert.equal(config.video.overlays.branding, false);
  for (const patch of [{ unknown: 1 }, { video: { random: 1 } }, { gravity: 20 }, { sounds: { merge: { source: 'https://bad.example/audio' } } }, { levels: [{ ...config.levels[0], unexpected: true }] }]) {
    assert.throws(() => patchConfig(config, patch), CommandError);
  }
});

test('mutations reject stale revisions, replay identical IDs, and protect in-flight operations', async () => {
  let revision = 0;
  let calls = 0;
  let finish;
  const controller = new AgentController({
    revision: () => revision,
    read: () => ({ calls }),
    write: async () => { calls++; await new Promise(resolve => { finish = resolve; }); revision++; return { applied: true }; },
  });
  assert.equal((await controller.execute('{"op":"reset","id":"stale","expectedRevision":4}')).error.code, 'STALE_REVISION');
  const json = '{"op":"reset","id":"once","expectedRevision":0}';
  const first = controller.execute(json);
  await Promise.resolve();
  const duplicate = controller.execute('{"expectedRevision":0,"id":"once","op":"reset"}');
  assert.equal((await controller.execute('{"op":"drop_one","id":"different","expectedRevision":0}')).error.code, 'BUSY');
  assert.equal((await controller.execute('{"op":"drop_one","id":"once","expectedRevision":0}')).error.code, 'ID_REUSED');
  assert.equal((await controller.execute('{"op":"get_state"}')).data.calls, 1);
  finish();
  assert.deepEqual(await first, await duplicate);
  assert.equal((await controller.execute(json)).revision, 1);
  assert.equal(calls, 1);
});

test('command failures are explicit and a failed accepted request is not repeated', async () => {
  let calls = 0;
  const controller = new AgentController({
    revision: () => 0, read: () => ({}),
    write: () => { calls++; throw new CommandError('NECK_BLOCKED', 'No room for another item.'); },
  });
  const json = '{"op":"drop_one","id":"blocked","expectedRevision":0}';
  const result = await controller.execute(json);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'NECK_BLOCKED');
  assert.deepEqual(await controller.execute(json), result);
  assert.equal(calls, 1);
});
