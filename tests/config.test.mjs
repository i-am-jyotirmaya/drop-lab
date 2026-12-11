import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConfig, spriteSize, validateConfig, videoDimensions } from '../src/config.ts';
import { FLASK_POINTS, WALL_THICKNESS } from '../src/physics.ts';
import { flaskFraming } from '../src/renderer.ts';

test('configurations with embedded images and per-action audio round-trip without losing data', () => {
  const config = defaultConfig();
  config.sounds.merge = { preset: 'custom', source: 'data:audio/wav;base64,UklGRg==', name: 'merge.wav' };
  config.interval = 550;
  config.weightMultiplier = 2.3;
  config.bounceJitter = true;
  config.background = '#123456';
  assert.deepEqual(validateConfig(JSON.parse(JSON.stringify(config))), config);
});

test('invalid configuration cannot introduce unsafe assets, invalid physics, or missing levels', () => {
  const cases = [
    [config => { config.interval = 0; }, /interval/],
    [config => { config.gravity = NaN; }, /Gravity/],
    [config => { config.levels[0].radius = 61; }, /radius/],
    [config => { config.levels[0].spriteScale = 0.9; }, /scale/],
    [config => { config.levels[0].image = 'https://example.com/item.png'; }, /embedded data/],
    [config => { config.levels[0].image = ''; }, /needs an image/],
    [config => { config.levels[1].id = config.levels[0].id; }, /unique/],
    [config => { config.dropLevel = 0.5; }, /integer/],
    [config => { config.dropLevel = 9; }, /Drop level/],
    [config => { config.levels.length = 1; }, /between 2 and 10/],
    [config => { config.sounds.merge.preset = 'custom'; }, /Upload audio/],
    [config => { config.wallColor = 'red'; }, /six-digit/],
    [config => { config.wallBounce = 1; }, /Wall bounce/],
    [config => { config.bounceJitter = 'true'; }, /Bounce jitter/],
    [config => { config.bounceJitter = null; }, /Bounce jitter/],
    ...[0.9, 3.1, null, NaN, Infinity, '2'].map(value =>
      [config => { config.weightMultiplier = value; }, /Weight multiplier/]),
    [config => { config.mergeEffect.duration = 0; }, /effect duration/],
    [config => { config.mergeEffect.style = 'unknown'; }, /effect style/],
    [config => { config.mergeLofi = 2; }, /lo-fi/],
    [config => { config.video.customWidth = 721; }, /even integer/],
    [config => { config.video.fps = 24; }, /frame rate/],
    ...[-1, 100.1, 0.5, '100', null].map(value =>
      [config => { config.video.flaskZoom = value; }, /Flask zoom/]),
    [config => { config.video.overlays.caption = 'yes'; }, /true or false/],
  ];
  for (const [change, expected] of cases) {
    const config = defaultConfig();
    change(config);
    assert.throws(() => validateConfig(config), expected);
  }
});

test('old version-1 setups migrate without losing existing settings or sounds', () => {
  const old = defaultConfig();
  delete old.wallBounce;
  delete old.bounceJitter;
  delete old.weightMultiplier;
  delete old.mergeEffect;
  delete old.mergeLofi;
  delete old.video;
  old.bounce = 0.7;
  const migrated = validateConfig(old);
  assert.equal(migrated.wallBounce, 0.7);
  assert.equal(migrated.bounceJitter, false);
  assert.equal(migrated.weightMultiplier, 1.7);
  assert.deepEqual(migrated.levels, old.levels);
  assert.deepEqual(migrated.sounds, old.sounds);
  assert.ok(Object.values(migrated.video.overlays).every(value => value === false));
  const invalid = { ...old, video: null };
  assert.throws(() => validateConfig(invalid), /Video settings/);
});

test('all preset video ratios preserve their ratio with even encoder dimensions', () => {
  for (const resolution of [720, 1080]) {
    for (const aspectRatio of ['16:9', '9:16', '1:1', '4:3', '3:4']) {
      const settings = { ...defaultConfig().video, resolution, aspectRatio };
      const { width, height } = videoDimensions(settings);
      const [x, y] = aspectRatio.split(':').map(Number);
      assert.equal(width / height, x / y);
      assert.equal(width % 2, 0);
      assert.equal(height % 2, 0);
    }
  }
  assert.deepEqual(videoDimensions({ ...defaultConfig().video, aspectRatio: 'custom', customWidth: 480, customHeight: 640 }), { width: 480, height: 640 });
});

test('flask zoom preserves the legacy wide view and fits the stroked flask at maximum zoom', () => {
  const config = defaultConfig();
  delete config.video.flaskZoom;
  assert.equal(validateConfig(config).video.flaskZoom, 0);
  config.video.flaskZoom = 100;
  assert.equal(validateConfig(config).video.flaskZoom, 100);

  const radius = WALL_THICKNESS / 2;
  const left = Math.min(...FLASK_POINTS.map(point => point.x)) - radius;
  const right = Math.max(...FLASK_POINTS.map(point => point.x)) + radius;
  const top = Math.min(...FLASK_POINTS.map(point => point.y)) - radius;
  const bottom = Math.max(...FLASK_POINTS.map(point => point.y)) + radius;
  const clean = config.video.overlays;
  const withOverlays = { ...clean, branding: true, statistics: true, evolution: true, dropGuide: true };
  for (const [width, height] of [[720, 1280], [1280, 720], [720, 720], [240, 1920], [1920, 240]]) {
    for (const overlays of [clean, withOverlays]) {
      const wide = flaskFraming(width, height, overlays, 0);
      const mid = flaskFraming(width, height, overlays, 50);
      const tight = flaskFraming(width, height, overlays, 100);
      assert.equal(wide.scale, Math.min(width / 640, wide.sceneHeight / 700));
      assert.ok(wide.scale < mid.scale && mid.scale < tight.scale);
      const margins = [
        left * tight.scale + tight.x,
        width - (right * tight.scale + tight.x),
        top * tight.scale + tight.y - tight.top,
        tight.top + tight.sceneHeight - (bottom * tight.scale + tight.y),
      ];
      const pad = Math.min(width, tight.sceneHeight) * 0.02;
      assert.ok(Math.min(...margins) >= pad - 1e-8);
      if (overlays.dropGuide) assert.ok(36 * tight.scale + tight.y >= tight.top);
      else assert.ok(Math.abs(Math.min(...margins) - pad) < 1e-8);
    }
  }
});
test('portrait, landscape, and square sprite bounds always cover the collision circle without distortion', () => {
  for (const [width, height] of [[100, 100], [400, 100], [60, 300]]) {
    for (const scale of [1, 1.2, 2.5]) {
      const size = spriteSize(width, height, 30, scale);
      assert.ok(size.width >= 60 && size.height >= 60);
      assert.ok(Math.abs(size.width / size.height - width / height) < 1e-10);
      assert.equal(Math.min(size.width, size.height), 60 * scale);
    }
  }
});

test('combined asset size cannot create an export too large to import again', () => {
  const config = defaultConfig();
  const largeImage = 'data:image/png;base64,' + 'A'.repeat(2800000);
  config.levels.forEach(level => { level.image = largeImage; });
  assert.throws(() => validateConfig(config), /combined setup exceeds 15 MB/);
});
