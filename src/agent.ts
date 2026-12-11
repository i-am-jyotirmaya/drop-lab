import { validateConfig } from './config.ts';
import type { Config } from './config.ts';

export const MAX_COMMAND_BYTES = 256 * 1024;
export const COMMAND_HISTORY_LIMIT = 50;

export class CommandError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

type Mutation = { id: string; expectedRevision: number };
export type ReadCommand =
  | { op: 'get_state'; includeItems: boolean }
  | { op: 'get_config' | 'get_assets' | 'get_capabilities' }
  | { op: 'get_job_status'; jobId?: string };
export type WriteCommand = Mutation & (
  | { op: 'update_config'; patch: Record<string, unknown>; confirmReset: boolean }
  | { op: 'select_asset'; assetId: string; target: string; confirmReset: boolean }
  | { op: 'set_running'; running: boolean }
  | { op: 'drop_one' | 'reset' | 'start_recording' | 'stop_recording' | 'render_video' | 'cancel_render' }
  | { op: 'prepare_download'; kind: 'video' | 'run' }
);
export type AgentCommand = ReadCommand | WriteCommand;
export type CommandResult =
  | { ok: true; revision: number; data: unknown }
  | { ok: false; revision: number; error: { code: string; message: string } };

export interface AgentHost {
  revision(): number;
  read(command: ReadCommand): unknown;
  write(command: WriteCommand): unknown | Promise<unknown>;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CommandError('INVALID_COMMAND', 'Expected a JSON object.');
  return value as Record<string, unknown>;
}

function keys(value: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new CommandError('INVALID_COMMAND', `Unknown field: ${key}.`);
  }
}

function text(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.length || value.length > 200) throw new CommandError('INVALID_COMMAND', `${label} must be nonempty text (up to 200 characters).`);
  return value;
}

function boolean(value: unknown, fallback?: boolean) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'boolean') throw new CommandError('INVALID_COMMAND', 'Expected true or false.');
  return value;
}

function canonical(value: unknown, depth = 0): string {
  if (depth > 20) throw new CommandError('INVALID_COMMAND', 'Command nesting exceeds 20 levels.');
  if (Array.isArray(value)) return `[${value.map(entry => canonical(entry, depth + 1)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entry = object(value);
    return `{${Object.keys(entry).sort().map(key => {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new CommandError('INVALID_COMMAND', `Forbidden field: ${key}.`);
      return `${JSON.stringify(key)}:${canonical(entry[key], depth + 1)}`;
    }).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function parseCommand(json: string): AgentCommand {
  if (json.length > MAX_COMMAND_BYTES || new TextEncoder().encode(json).byteLength > MAX_COMMAND_BYTES) {
    throw new CommandError('INVALID_COMMAND', 'Commands must be at most 256 KiB. Use Import from chat for project JSON, embedded media, and ZIP files.');
  }
  let value: unknown;
  try { value = JSON.parse(json); }
  catch { throw new CommandError('INVALID_COMMAND', 'Enter valid JSON.'); }
  canonical(value);
  const input = object(value);
  const op = text(input.op, 'op');
  if (op === 'get_state') {
    keys(input, ['op', 'includeItems']);
    return { op, includeItems: boolean(input.includeItems, false) };
  }
  if (op === 'get_config' || op === 'get_assets' || op === 'get_capabilities') {
    keys(input, ['op']);
    return { op };
  }
  if (op === 'get_job_status') {
    keys(input, ['op', 'jobId']);
    return input.jobId === undefined ? { op } : { op, jobId: text(input.jobId, 'jobId') };
  }
  const id = text(input.id, 'id');
  if (!/^[\w.:-]{1,80}$/.test(id)) throw new CommandError('INVALID_COMMAND', 'id must use 1-80 letters, digits, underscores, dots, colons, or hyphens.');
  const expectedRevision = input.expectedRevision;
  if (typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new CommandError('INVALID_COMMAND', 'expectedRevision must be a nonnegative integer from get_state.');
  }
  const common = ['op', 'id', 'expectedRevision'];
  const mutation = { id, expectedRevision };
  switch (op) {
    case 'update_config':
      keys(input, [...common, 'patch', 'confirmReset']);
      return { ...mutation, op, patch: object(input.patch), confirmReset: boolean(input.confirmReset, false) };
    case 'select_asset':
      keys(input, [...common, 'assetId', 'target', 'confirmReset']);
      return { ...mutation, op, assetId: text(input.assetId, 'assetId'), target: text(input.target, 'target'), confirmReset: boolean(input.confirmReset, false) };
    case 'set_running':
      keys(input, [...common, 'running']);
      return { ...mutation, op, running: boolean(input.running) };
    case 'prepare_download':
      keys(input, [...common, 'kind']);
      if (input.kind !== 'video' && input.kind !== 'run') throw new CommandError('INVALID_COMMAND', 'Download kind must be video or run.');
      return { ...mutation, op, kind: input.kind };
    case 'drop_one': case 'reset': case 'start_recording': case 'stop_recording': case 'render_video': case 'cancel_render':
      keys(input, common);
      return { ...mutation, op };
    default: throw new CommandError('INVALID_COMMAND', `Unknown operation: ${op}. Use get_capabilities.`);
  }
}

export function patchConfig(config: Config, patch: Record<string, unknown>): Config {
  canonical(patch);
  function merge(base: unknown, value: unknown): unknown {
    if (Array.isArray(base)) {
      if (!Array.isArray(value)) throw new CommandError('INVALID_CONFIG', 'Expected an array.');
      for (const entry of value) keys(object(entry), Object.keys(object(base[0])));
      return value;
    }
    if (base && typeof base === 'object') {
      const current = object(base);
      const changes = object(value);
      keys(changes, Object.keys(current));
      const result = { ...current };
      for (const key of Object.keys(changes)) result[key] = merge(current[key], changes[key]);
      return result;
    }
    return value;
  }
  try { return validateConfig(merge(config, patch)); }
  catch (error) {
    throw new CommandError('INVALID_CONFIG', error instanceof Error ? error.message : String(error));
  }
}

export class AgentController {
  private host: AgentHost;
  private active = false;
  private history = new Map<string, { fingerprint: string; result: Promise<CommandResult> }>();

  constructor(host: AgentHost) { this.host = host; }

  private failure(error: unknown): CommandResult {
    return {
      ok: false, revision: this.host.revision(),
      error: { code: error instanceof CommandError ? error.code : 'COMMAND_FAILED', message: error instanceof Error ? error.message : String(error) },
    };
  }

  async execute(json: string): Promise<CommandResult> {
    try {
      const command = parseCommand(json);
      if (!('id' in command)) return { ok: true, revision: this.host.revision(), data: this.host.read(command) };
      const fingerprint = canonical(command);
      const prior = this.history.get(command.id);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new CommandError('ID_REUSED', 'This request ID already belongs to different arguments. Use a new ID.');
        return structuredClone(await prior.result);
      }
      if (this.active) throw new CommandError('BUSY', 'Another command is still completing. Read state and retry.');
      if (command.expectedRevision !== this.host.revision()) throw new CommandError('STALE_REVISION', 'Settings have changed. Read get_state and submit a new request ID with the current revision.');
      this.active = true;
      const result = Promise.resolve().then(() => this.host.write(command))
        .then((data): CommandResult => ({ ok: true, revision: this.host.revision(), data }))
        .catch((error: unknown) => this.failure(error))
        .finally(() => { this.active = false; });
      if (this.history.size >= COMMAND_HISTORY_LIMIT) {
        const oldest = this.history.keys().next().value;
        if (oldest !== undefined) this.history.delete(oldest);
      }
      this.history.set(command.id, { fingerprint, result });
      return structuredClone(await result);
    } catch (error) { return this.failure(error); }
  }
}

export const COMMAND_GUIDE = {
  version: 1,
  read: ['get_capabilities', 'get_state (optional includeItems)', 'get_config', 'get_assets', 'get_job_status (optional jobId)'],
  mutations: {
    update_config: 'patch: partial configuration; confirmReset: true required for item-definition changes',
    select_asset: 'assetId: from get_assets; target: level:<level ID> or sound:<action>; confirmReset required for images',
    set_running: 'running: true or false',
    drop_one: 'Only while running and the neck has room',
    reset: 'Clears the live flask, not settings or a captured take',
    start_recording: 'Uses video.duration; replaces the previous take',
    stop_recording: 'Requires at least 0.5 seconds captured',
    render_video: 'Starts an asynchronous render; read get_job_status until terminal',
    cancel_render: 'Requests cancellation; wait for cancelled status',
    prepare_download: 'kind: video or run; then click the corresponding Download link',
  },
  protocol: 'Mutations require a unique id and expectedRevision from get_state. Last 50 accepted IDs are cached in this page session. Same-ID retries return the original response; new arguments need a new ID.',
  levels: 'dropLevel and item.level are zero-based. Prefer stable level IDs for asset targets.',
  files: 'Use Import from chat for project JSON, exported setups, and ZIPs. Project manifests can use embedded media, attached files, or opt-in HTTPS downloads. Individual upload commands use browser file controls. Captured runs have a separate import control.',
};
