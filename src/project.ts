import { patchConfig } from './agent.ts';
import { defaultConfig, fruitImage, MAX_ASSET_BYTES, MAX_CONFIG_BYTES, validateConfig } from './config.ts';
import type { Config } from './config.ts';

export const MAX_PROJECT_ZIP_BYTES = 16 * 1024 * 1024;
const MANIFEST = 'drop-lab-project.json';
const MAX_ARCHIVE_ENTRIES = 64;
const mimeByExtension: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  gif: 'image/gif', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
  webm: 'audio/webm', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
};

type Kind = 'image' | 'audio';
type Media = { bytes: Uint8Array<ArrayBuffer>; type?: string };
type ImportOptions = { files?: readonly File[]; allowRemote?: boolean };

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be a JSON object.`);
  return value as Record<string, unknown>;
}

function checkSize(size: number, limit: number, label: string) {
  if (size > limit) throw new Error(`${label} must be at most ${limit / 1024 ** 2} MiB.`);
}

function parseJson(text: string): unknown {
  checkSize(text.length, MAX_CONFIG_BYTES, 'Setup JSON');
  checkSize(new TextEncoder().encode(text).byteLength, MAX_CONFIG_BYTES, 'Setup JSON');
  const json = text.trim();
  const fenced = /^```(?:json)?[^\S\r\n]*\r?\n([\s\S]*?)\r?\n```$/i.exec(json);
  try { return JSON.parse(fenced?.[1] ?? json); }
  catch { throw new Error('Use valid Drop Lab project or setup JSON.'); }
}

function isRelativePath(path: string) {
  return path.length <= 240 && !/[\\:\u0000-\u001f\u007f]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..');
}

async function unpackProject(bytes: Uint8Array<ArrayBuffer>) {
  const { unzipSync } = await import('fflate');
  const seen = new Set<string>();
  let total = 0;
  const entries = unzipSync(bytes, {
    filter({ name, size, originalSize, compression }) {
      if (seen.size >= MAX_ARCHIVE_ENTRIES) throw new Error('Project ZIP has too many entries.');
      if (seen.has(name) || !isRelativePath(name.replace(/\/$/, ''))) {
        throw new Error(`Invalid or duplicate ZIP entry: ${name}.`);
      }
      seen.add(name);
      if (name.endsWith('/')) return false;
      const length = compression === 0 ? size : originalSize;
      checkSize(length, name === MANIFEST ? MAX_CONFIG_BYTES : MAX_ASSET_BYTES, `ZIP entry "${name}"`);
      total += length;
      checkSize(total, MAX_CONFIG_BYTES, 'Unpacked project');
      return true;
    },
  });
  const manifest = entries[MANIFEST];
  if (!manifest) throw new Error(`Put ${MANIFEST} at the root of the ZIP.`);
  delete entries[MANIFEST];
  return { text: new TextDecoder().decode(manifest), entries };
}

function asDataUrl(media: Media, name: string, kind: Kind) {
  checkSize(media.bytes.byteLength, MAX_ASSET_BYTES, `Asset "${name}"`);
  const supplied = media.type?.split(';')[0]?.trim().toLowerCase();
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  const inferred = extension && Object.hasOwn(mimeByExtension, extension) ? mimeByExtension[extension] : undefined;
  let type = !supplied || supplied === 'application/octet-stream' ? inferred : supplied;
  if (kind === 'audio' && (type === 'video/mp4' || type === 'video/webm')) type = type.replace('video/', 'audio/');
  if (!type?.startsWith(`${kind}/`)) throw new Error(`"${name}" must be a supported ${kind} file.`);
  // Each chunk contains a multiple of three bytes so only the final chunk has padding.
  let encoded = '';
  for (let i = 0; i < media.bytes.length; i += 24_576) {
    encoded += btoa(String.fromCharCode(...media.bytes.subarray(i, i + 24_576)));
  }
  return `data:${type};base64,${encoded}`;
}

async function downloadAsset(url: URL, kind: Kind): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, {
      mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error(`Could not fetch media from ${url.hostname}. Use a direct HTTPS URL that allows cross-origin downloads, or include the file in your project.`);
  }
  if (!response.ok || !response.body) throw new Error(`Media from ${url.hostname} is unavailable (HTTP ${response.status}).`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      checkSize(size, MAX_ASSET_BYTES, `Media from ${url.hostname}`);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return asDataUrl({ bytes, type: response.headers.get('content-type') ?? '' }, url.pathname, kind);
}

export async function readProject(input: File | string, { files = [], allowRemote = false }: ImportOptions = {}): Promise<Config> {
  let json: string;
  let entries: Record<string, Uint8Array<ArrayBuffer>> = {};
  if (typeof input === 'string') {
    json = input;
  } else if (/\.zip$/i.test(input.name)) {
    checkSize(input.size, MAX_PROJECT_ZIP_BYTES, 'Project ZIP');
    const archive = await unpackProject(new Uint8Array(await input.arrayBuffer()));
    json = archive.text;
    entries = archive.entries;
  } else {
    checkSize(input.size, MAX_CONFIG_BYTES, 'Setup JSON');
    json = await input.text();
  }

  const project = object(parseJson(json), 'Setup');
  if (project.format === undefined) return validateConfig(project);
  if (project.format !== 'drop-lab-project' || project.version !== 1) {
    throw new Error('Use drop-lab-project version 1 or an exported Drop Lab setup.');
  }
  if (Object.keys(project).some(key => !['format', 'version', 'config'].includes(key))) {
    throw new Error('A project accepts format, version, and config.');
  }
  const patch = object(project.config, 'Project config');
  const defaults = defaultConfig();
  const uploads = new Map<string, File>();
  for (const file of files) {
    if (uploads.has(file.name) || Object.hasOwn(entries, file.name)) throw new Error(`More than one asset is named "${file.name}".`);
    uploads.set(file.name, file);
  }

  const resolved = new Map<string, string>();
  async function resolve(source: unknown, kind: Kind, label: string) {
    if (typeof source !== 'string' || !source) throw new Error(`${label} needs a ${kind} source.`);
    if (source.startsWith('data:')) {
      const comma = source.indexOf(',');
      if (comma < 0) throw new Error(`Invalid data URL for ${label}.`);
      const payload = source.slice(comma + 1);
      const base64 = /;base64$/i.test(source.slice(0, comma));
      const bytes = base64
        ? Math.floor(payload.replace(/%([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
          .replace(/\s|=/g, '').length * 3 / 4)
        : new TextEncoder().encode(payload.replace(/%[\da-f]{2}/gi, '_')).byteLength;
      checkSize(bytes, MAX_ASSET_BYTES, `Embedded ${label}`);
      return source;
    }
    const key = `${kind}:${source}`;
    const cached = resolved.get(key);
    if (cached) return cached;
    let data: string;
    if (/^https:\/\//i.test(source)) {
      if (!allowRemote) throw new Error('Allow HTTPS media downloads in the import form, or include the media files with your project.');
      const url = new URL(source);
      if (url.username || url.password) throw new Error('Media URLs must be public HTTPS links.');
      data = await downloadAsset(url, kind);
    } else {
      if (!isRelativePath(source)) throw new Error(`Use a data URL, a relative filename, or a direct HTTPS URL for ${label}.`);
      const uploaded = uploads.get(source);
      const bundled = Object.hasOwn(entries, source) ? entries[source] : undefined;
      if (uploaded) {
        checkSize(uploaded.size, MAX_ASSET_BYTES, `Asset "${source}"`);
        data = asDataUrl({ bytes: new Uint8Array(await uploaded.arrayBuffer()), type: uploaded.type }, source, kind);
      } else if (bundled) {
        data = asDataUrl({ bytes: bundled }, source, kind);
      } else {
        throw new Error(`Missing asset "${source}" for ${label}. Select that file or include it in the ZIP.`);
      }
    }
    resolved.set(key, data);
    return data;
  }

  if ('levels' in patch) {
    if (!Array.isArray(patch.levels) || patch.levels.length < 2 || patch.levels.length > 10) {
      throw new Error('Provide between 2 and 10 item levels.');
    }
    const levels = [];
    for (const [index, value] of patch.levels.entries()) {
      const level = object(value, `Level ${index + 1}`);
      const base = defaults.levels[Math.min(index, defaults.levels.length - 1)]!;
      const fallbackName = defaults.levels[index]?.name ?? `Level ${index + 1}`;
      const color = typeof level.color === 'string' && /^#[0-9a-f]{6}$/i.test(level.color) ? level.color : base.color;
      const image = 'image' in level
        ? await resolve(level.image, 'image', `level ${index + 1}`)
        : fruitImage(index, color);
      levels.push({ ...base, id: `level-${index + 1}`, name: fallbackName, ...level, image });
    }
    patch.levels = levels;
  }
  if ('sounds' in patch) {
    const sounds = object(patch.sounds, 'Sounds');
    for (const [action, value] of Object.entries(sounds)) {
      if (!Object.hasOwn(defaults.sounds, action)) throw new Error(`Unknown sound action: ${action}.`);
      const sound = object(value, `${action} sound`);
      if ('source' in sound && sound.source !== '') {
        const name = typeof sound.source === 'string' && !sound.source.startsWith('data:')
          ? sound.source.split(/[?#]/)[0]!.split('/').at(-1)!.slice(0, 200)
          : '';
        sounds[action] = { preset: 'custom', name: name || `${action} sound`, ...sound, source: await resolve(sound.source, 'audio', `${action} sound`) };
      }
    }
  }
  return patchConfig(defaults, patch);
}
