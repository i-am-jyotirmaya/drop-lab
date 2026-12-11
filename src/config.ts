export type SoundAction = 'drop' | 'wall' | 'touch' | 'merge' | 'full';
export type SoundPreset = 'soft' | 'bright' | 'wood' | 'none' | 'custom';

export interface Level {
  id: string;
  name: string;
  radius: number;
  spriteScale: number;
  color: string;
  image: string;
}

export interface ActionSound {
  preset: SoundPreset;
  source: string;
  name: string;
}

export interface MergeEffect {
  style: 'burst' | 'ring' | 'confetti' | 'none';
  duration: number;
  intensity: number;
  matchLevelColor: boolean;
  color: string;
}

export const OVERLAY_KEYS = ['branding', 'statistics', 'evolution', 'dropGuide', 'flaskMarks', 'caption', 'grid', 'physicsGuides'] as const;
export type VideoOverlays = Record<typeof OVERLAY_KEYS[number], boolean>;

export interface VideoSettings {
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4' | 'custom';
  resolution: 720 | 1080;
  customWidth: number;
  customHeight: number;
  flaskZoom: number;
  fps: 30 | 60;
  duration: number;
  format: 'mp4' | 'webm';
  quality: 'medium' | 'high';
  includeAudio: boolean;
  overlays: VideoOverlays;
}

export function defaultMergeEffect(): MergeEffect {
  return { style: 'burst', duration: 0.65, intensity: 1, matchLevelColor: true, color: '#b591c9' };
}

export function defaultVideoSettings(): VideoSettings {
  return {
    aspectRatio: '9:16', resolution: 720, customWidth: 1280, customHeight: 720, flaskZoom: 0,
    fps: 30, duration: 15, format: 'mp4', quality: 'high', includeAudio: true,
    overlays: { branding: false, statistics: false, evolution: false, dropGuide: false, flaskMarks: false, caption: false, grid: false, physicsGuides: false },
  };
}

export interface Config {
  version: 1;
  interval: number;
  gravity: number;
  bounce: number;
  wallBounce: number;
  bounceJitter: boolean;
  weightMultiplier: number;
  mergeEffect: MergeEffect;
  mergeLofi: number;
  video: VideoSettings;
  dropLevel: number;
  background: string;
  wallColor: string;
  guides: boolean;
  soundEnabled: boolean;
  volume: number;
  levels: Level[];
  sounds: Record<SoundAction, ActionSound>;
}

export const SOUND_ACTIONS: SoundAction[] = ['drop', 'wall', 'touch', 'merge', 'full'];
export const STORAGE_KEY = 'drop-lab.settings.v1';
export const MAX_ASSET_BYTES = 2 * 1024 * 1024;
export const MAX_CONFIG_BYTES = 15 * 1024 * 1024;

export function fruitImage(kind: number, color: string): string {
  let detail = '';
  if (kind === 1) {
    detail = '<path d="M50 23v58M26 33l47 35M22 56l55-17" stroke="#ffd08a" stroke-width="3" opacity=".7"/><circle cx="50" cy="52" r="7" fill="#ffe3a6"/>';
  } else if (kind === 2) {
    detail = '<path d="M29 32q-10 9-10 20" fill="none" stroke="#fff6b6" stroke-width="7" stroke-linecap="round"/><circle cx="67" cy="69" r="2" fill="#dfb838"/><circle cx="72" cy="60" r="2" fill="#dfb838"/>';
  } else if (kind === 3) {
    detail = '<circle cx="50" cy="52" r="33" fill="#b9d965"/><circle cx="50" cy="52" r="13" fill="#edf1af"/>' +
      Array.from({ length: 10 }, (_, i) => `<ellipse cx="50" cy="28" rx="2" ry="3.5" fill="#486348" transform="rotate(${i * 36} 50 52)"/>`).join('');
  } else if (kind === 4) {
    detail = '<path d="m50 25 6 9 11-2-4 11 6 9-12 1-7 9-6-9-12-1 7-9-4-11 11 2z" fill="#515389"/><path d="M25 49q-5 12 2 21" stroke="#b8b9f0" stroke-width="6" fill="none" stroke-linecap="round"/>';
  } else if (kind === 5) {
    detail = '<path d="M34 13q-23 37 0 78M50 10q-14 40 0 84M66 13q21 39 0 78" stroke="#34866a" stroke-width="7" fill="none" opacity=".8"/>';
  } else {
    detail = '<path d="M28 29q-10 6-11 17" stroke="#ffb6c0" stroke-width="7" fill="none" stroke-linecap="round"/>';
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="104" viewBox="0 0 100 104"><circle cx="50" cy="53" r="43" fill="${color}"/><path d="M18 70q32 33 66-2" fill="none" stroke="#152537" stroke-opacity=".08" stroke-width="6"/>${detail}<path d="M50 14q0-10 7-12" stroke="#526746" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M52 13Q27 13 32 2q18-3 20 11" fill="#6d9b68"/></svg>`,
  )}`;
}

export function defaultConfig(): Config {
  const names = ['Cherry', 'Tangerine', 'Lemon', 'Kiwi', 'Blueberry', 'Watermelon'];
  const colors = ['#ed7186', '#f3a45b', '#eed464', '#91b960', '#858bc5', '#66b394'];
  const radii = [17, 24, 32, 41, 50, 60];
  const levels = names.map((name, i): Level => ({
    id: `fruit-${i}`,
    name,
    radius: radii[i]!,
    spriteScale: 1.2,
    color: colors[i]!,
    image: fruitImage(i, colors[i]!),
  }));
  return {
    version: 1,
    interval: 1100,
    gravity: 1,
    bounce: 0.35,
    wallBounce: 0.55,
    bounceJitter: false,
    weightMultiplier: 1.7,
    mergeEffect: defaultMergeEffect(),
    mergeLofi: 0.8,
    video: defaultVideoSettings(),
    dropLevel: 0,
    background: '#f5f3fb',
    wallColor: '#9890b5',
    guides: false,
    soundEnabled: false,
    volume: 0.45,
    levels,
    sounds: {
      drop: { preset: 'soft', source: '', name: '' },
      wall: { preset: 'wood', source: '', name: '' },
      touch: { preset: 'soft', source: '', name: '' },
      merge: { preset: 'bright', source: '', name: '' },
      full: { preset: 'wood', source: '', name: '' },
    },
  };
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

function number(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label} must be between ${min} and ${max}.`);
  }
  return value;
}

function text(value: unknown, label: string, max = 80): string {
  if (typeof value !== 'string' || value.length > max) throw new Error(`${label} must be text of at most ${max} characters.`);
  return value;
}

function bool(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${label} must be true or false.`);
  return value;
}

function color(value: unknown): string {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error('Colors must use six-digit hex values.');
  return value;
}

function choice<T extends string | number>(value: unknown, choices: readonly T[], label: string): T {
  const selected = choices.find(entry => entry === value);
  if (selected === undefined) throw new Error(`Invalid ${label}.`);
  return selected;
}

export function validateVideoSettings(value: unknown): VideoSettings {
  const input = object(value, 'Video settings');
  const overlays = object(input.overlays, 'Video overlays');
  const dimensions = (value: unknown, label: string) => {
    const dimension = number(value, 240, 1920, label);
    if (dimension % 2 !== 0) throw new Error(`${label} must be an even integer.`);
    return dimension;
  };
  const duration = number(input.duration, 1, 60, 'Recording duration');
  if (!Number.isInteger(duration)) throw new Error('Recording duration must be a whole number of seconds.');
  const flaskZoom = number(input.flaskZoom === undefined ? 0 : input.flaskZoom, 0, 100, 'Flask zoom');
  if (!Number.isInteger(flaskZoom)) throw new Error('Flask zoom must be a whole percentage.');
  return {
    aspectRatio: choice(input.aspectRatio, ['9:16', '16:9', '1:1', '4:3', '3:4', 'custom'] as const, 'video aspect ratio'),
    resolution: choice(input.resolution, [720, 1080] as const, 'video resolution'),
    customWidth: dimensions(input.customWidth, 'Video width'),
    customHeight: dimensions(input.customHeight, 'Video height'),
    flaskZoom,
    fps: choice(input.fps, [30, 60] as const, 'video frame rate'),
    duration,
    format: choice(input.format, ['mp4', 'webm'] as const, 'video format'),
    quality: choice(input.quality, ['medium', 'high'] as const, 'video quality'),
    includeAudio: bool(input.includeAudio, 'Video audio'),
    overlays: Object.fromEntries(OVERLAY_KEYS.map(key => [key, bool(overlays[key], `${key} overlay`)])) as VideoOverlays,
  };
}

export function videoDimensions(settings: VideoSettings) {
  if (settings.aspectRatio === 'custom') return { width: settings.customWidth, height: settings.customHeight };
  const ratios = { '9:16': [1, 16 / 9], '16:9': [16 / 9, 1], '1:1': [1, 1], '4:3': [4 / 3, 1], '3:4': [1, 4 / 3] } as const;
  const [x, y] = ratios[settings.aspectRatio];
  return { width: Math.round(settings.resolution * x / 2) * 2, height: Math.round(settings.resolution * y / 2) * 2 };
}

function media(value: unknown, kind: 'image' | 'audio'): string {
  const source = text(value, `${kind} data`, MAX_ASSET_BYTES * 1.5);
  const pattern = kind === 'image'
    ? /^data:image\/(?:png|jpeg|webp|gif|svg\+xml)(?:;charset=utf-8)?(?:;base64)?,/i
    : /^data:audio\/(?:mpeg|mp3|wav|x-wav|wave|ogg|webm|mp4|aac|flac|x-m4a)(?:;base64)?,/i;
  if (source && !pattern.test(source)) throw new Error(`${kind} assets must be supported embedded data URLs.`);
  return source;
}

export function validateConfig(value: unknown): Config {
  const input = object(value, 'Configuration');
  if (input.version !== 1) throw new Error('This configuration version is not supported.');
  if (!Array.isArray(input.levels) || input.levels.length < 2 || input.levels.length > 10) {
    throw new Error('Provide between 2 and 10 item levels.');
  }
  const levels: Level[] = input.levels.map((entry, i) => {
    const level = object(entry, `Level ${i + 1}`);
    const name = text(level.name, 'Level name', 30).trim();
    const id = text(level.id, 'Level ID');
    if (!name || !id) throw new Error('Each level needs a name and ID.');
    const image = media(level.image, 'image');
    if (!image) throw new Error(`${name} needs an image.`);
    return {
      id, name, image,
      radius: number(level.radius, 10, 60, `${name} radius`),
      spriteScale: number(level.spriteScale, 1, 2.5, `${name} sprite scale`),
      color: color(level.color),
    };
  });
  if (new Set(levels.map(level => level.id)).size !== levels.length) throw new Error('Level IDs must be unique.');
  const dropLevel = number(input.dropLevel, 0, levels.length - 1, 'Drop level');
  if (!Number.isInteger(dropLevel)) throw new Error('Drop level must be an integer.');
  const soundInput = object(input.sounds, 'Sounds');
  // Version-1 setups predate these fields; only missing fields are migrated.
  const effectInput = object(input.mergeEffect === undefined ? defaultMergeEffect() : input.mergeEffect, 'Merge effect');
  const sounds = {} as Record<SoundAction, ActionSound>;
  for (const action of SOUND_ACTIONS) {
    const sound = object(soundInput[action], `${action} sound`);
    const preset = sound.preset;
    if (preset !== 'soft' && preset !== 'bright' && preset !== 'wood' && preset !== 'none' && preset !== 'custom') {
      throw new Error(`Unknown ${action} sound preset.`);
    }
    const source = media(sound.source, 'audio');
    if (preset === 'custom' && !source) throw new Error(`Upload audio for the ${action} action.`);
    sounds[action] = { preset, source, name: text(sound.name, 'Audio filename', 200) };
  }
  const config: Config = {
    version: 1,
    interval: number(input.interval, 250, 5000, 'Drop interval'),
    gravity: number(input.gravity, 0.2, 2, 'Gravity'),
    bounce: number(input.bounce, 0.05, 0.95, 'Bounce'),
    wallBounce: number(input.wallBounce === undefined ? input.bounce : input.wallBounce, 0, 0.95, 'Wall bounce'),
    bounceJitter: bool(input.bounceJitter === undefined ? false : input.bounceJitter, 'Bounce jitter'),
    weightMultiplier: number(input.weightMultiplier === undefined ? 1.7 : input.weightMultiplier, 1, 3, 'Weight multiplier'),
    mergeLofi: number(input.mergeLofi === undefined ? 0.8 : input.mergeLofi, 0, 1, 'Merge lo-fi depth'),
    mergeEffect: {
      style: choice(effectInput.style, ['burst', 'ring', 'confetti', 'none'] as const, 'merge effect style'),
      duration: number(effectInput.duration, 0.2, 2, 'Merge effect duration'),
      intensity: number(effectInput.intensity, 0.25, 2, 'Merge effect intensity'),
      matchLevelColor: bool(effectInput.matchLevelColor, 'Match merge color'),
      color: color(effectInput.color),
    },
    video: validateVideoSettings(input.video === undefined ? defaultVideoSettings() : input.video),
    dropLevel,
    background: color(input.background),
    wallColor: color(input.wallColor),
    guides: bool(input.guides, 'Physics guides'),
    soundEnabled: bool(input.soundEnabled, 'Sound'),
    volume: number(input.volume, 0, 1, 'Volume'),
    levels,
    sounds,
  };
  if (new TextEncoder().encode(JSON.stringify(config, null, 2)).byteLength > MAX_CONFIG_BYTES) {
    throw new Error('The combined setup exceeds 15 MB. Use smaller images or sounds before exporting.');
  }
  return config;
}

export function spriteSize(width: number, height: number, radius: number, scale: number) {
  if (width <= 0 || height <= 0 || radius <= 0 || scale < 1) throw new Error('Invalid sprite dimensions.');
  const factor = (radius * 2 * scale) / Math.min(width, height);
  return { width: width * factor, height: height * factor };
}
