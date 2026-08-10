import type {
  CreateHostEventInput,
  HostEventCollection,
  HostEventMutation,
  HostEventSummary,
  LiveSnapshot,
  Side,
  Speaker,
  Stage,
} from '../types';

const PUBLIC_BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const API_ROOT = import.meta.env.VITE_API_ROOT ?? `${PUBLIC_BASE}/api`;
const DEVICE_KEY = 'live-debate-device-token';
const HOST_KEY = import.meta.env.VITE_HOST_KEY ?? (import.meta.env.DEV ? 'demo-host' : null);

const CLIENT_STAGES: Stage[] = ['lobby', 'opening', 'initial', 'debate', 'ending', 'result', 'closed'];

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function makeToken(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `device-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function makeClientMessageId(): string {
  return makeToken();
}

export function getDeviceToken(): string {
  const existing = window.localStorage.getItem(DEVICE_KEY);
  if (existing) return existing;
  const token = makeToken();
  window.localStorage.setItem(DEVICE_KEY, token);
  return token;
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizedStage(value: unknown): Stage | null {
  if (value === 'result_reveal') return 'result';
  if (value === 'ended') return 'closed';
  return typeof value === 'string' && CLIENT_STAGES.includes(value as Stage) ? (value as Stage) : null;
}

function unwrapSnapshot(payload: unknown): LiveSnapshot | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as Record<string, unknown>;
  const snapshot = (candidate.snapshot ?? candidate.data ?? payload) as Partial<LiveSnapshot>;
  if (!snapshot.event || !snapshot.counts) return null;
  const stage = normalizedStage((snapshot.event as { stage?: unknown }).stage);
  if (!stage) return null;
  return {
    ...(snapshot as LiveSnapshot),
    event: { ...(snapshot.event as LiveSnapshot['event']), stage },
  };
}

function errorDetails(payload: unknown, status: number): ApiError {
  const body = recordValue(payload);
  const nested = recordValue(body?.error);
  const message =
    (typeof nested?.message === 'string' && nested.message) ||
    (typeof body?.message === 'string' && body.message) ||
    `请求失败（${status}）`;
  const code =
    (typeof nested?.code === 'string' && nested.code) ||
    (typeof body?.code === 'string' && body.code) ||
    null;
  return new ApiError(message, status, code);
}

export function isConnectionError(error: unknown): boolean {
  return error instanceof TypeError || (error instanceof DOMException && error.name === 'AbortError');
}

async function request(
  path: string,
  init: RequestInit = {},
  options: { host?: boolean; timeout?: number } = {},
): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), options.timeout ?? 1800);
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  headers.set('x-device-token', getDeviceToken());
  if (init.body) headers.set('content-type', 'application/json');
  if (options.host && HOST_KEY) headers.set('x-host-key', HOST_KEY);

  try {
    const response = await fetch(`${API_ROOT}${path}`, {
      ...init,
      credentials: 'same-origin',
      headers,
      signal: controller.signal,
    });
    if (response.status === 204) return null;
    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text) as unknown;
      } catch {
        payload = { message: text };
      }
    }
    if (!response.ok) throw errorDetails(payload, response.status);
    return payload;
  } finally {
    window.clearTimeout(timer);
  }
}

async function requestSnapshot(
  path: string,
  init: RequestInit = {},
  options: { host?: boolean; timeout?: number } = {},
): Promise<LiveSnapshot | null> {
  return unwrapSnapshot(await request(path, init, options));
}

function jsonBody(value: unknown): Pick<RequestInit, 'body'> {
  return { body: JSON.stringify(value) };
}

function hostSummary(value: unknown): HostEventSummary | null {
  const item = recordValue(value);
  const stage = normalizedStage(item?.stage);
  if (!item || typeof item.id !== 'string' || typeof item.title !== 'string' || typeof item.topic !== 'string' || !stage) {
    return null;
  }
  return {
    id: item.id,
    title: item.title,
    topic: item.topic,
    stage,
    phase: typeof item.phase === 'string' ? item.phase : stage,
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
    participantCount: typeof item.participantCount === 'number' ? item.participantCount : 0,
    onlineCount: typeof item.onlineCount === 'number' ? item.onlineCount : 0,
    isCurrent: item.isCurrent === true,
  };
}

function unwrapHostCollection(payload: unknown): HostEventCollection {
  const candidate = recordValue(payload);
  const currentEventId = typeof candidate?.currentEventId === 'string' ? candidate.currentEventId : '';
  const events = Array.isArray(candidate?.events)
    ? candidate.events.map(hostSummary).filter((event): event is HostEventSummary => event !== null)
    : [];
  return { currentEventId, events };
}

function unwrapHostMutation(payload: unknown): HostEventMutation {
  const collection = unwrapHostCollection(payload);
  const snapshot = unwrapSnapshot(payload);
  if (!snapshot) throw new ApiError('现场服务没有返回活动快照');
  return { ...collection, snapshot };
}

export const liveApi = {
  getCurrent: () => requestSnapshot('/events/current', {}, { timeout: 1400 }),

  getCurrentView: () => requestSnapshot('/events/current/view', {}, { timeout: 1400 }),

  getHostEvents: async () => unwrapHostCollection(await request('/host/events', {}, { host: true })),

  createHostEvent: async (input: CreateHostEventInput) =>
    unwrapHostMutation(
      await request(
        '/host/events',
        { method: 'POST', ...jsonBody(input) },
        { host: true },
      ),
    ),

  activateHostEvent: async (eventId: string) =>
    unwrapHostMutation(
      await request(
        `/host/events/${encodeURIComponent(eventId)}/activate`,
        { method: 'POST' },
        { host: true },
      ),
    ),

  getHostCurrent: () => requestSnapshot('/host/events/current', {}, { host: true, timeout: 1400 }),

  getHostEvent: (eventId: string) =>
    requestSnapshot(`/host/events/${encodeURIComponent(eventId)}`, {}, { host: true, timeout: 1400 }),

  changeStance: (eventId: string, target: Side) =>
    requestSnapshot(`/events/${eventId}/stance`, {
      method: 'POST',
      ...jsonBody({ target, idempotencyKey: makeToken() }),
    }),

  sendBarrage: (eventId: string, content: string, clientMessageId: string) =>
    requestSnapshot(`/events/${eventId}/barrages`, {
      method: 'POST',
      ...jsonBody({ content, clientMessageId }),
    }),

  setStage: (eventId: string, stage: Stage, expectedVersion: number) =>
    requestSnapshot(
      `/events/${eventId}/stage`,
      { method: 'PATCH', ...jsonBody({ stage, expectedVersion }) },
      { host: true },
    ),

  configureEvent: (eventId: string, topic: string) =>
    requestSnapshot(
      `/events/${eventId}/config`,
      { method: 'PATCH', ...jsonBody({ topic }) },
      { host: true },
    ),

  deleteBarrage: (eventId: string, barrageId: string) =>
    requestSnapshot(
      `/events/${eventId}/barrages/${barrageId}`,
      { method: 'DELETE' },
      { host: true },
    ),

  banAudience: (eventId: string, nickname: string) =>
    requestSnapshot(
      `/events/${eventId}/moderation/ban`,
      { method: 'POST', ...jsonBody({ nickname }) },
      { host: true },
    ),

  startRound: (eventId: string, speaker: string, side: Side) =>
    requestSnapshot(
      `/events/${eventId}/rounds/start`,
      { method: 'POST', ...jsonBody({ speaker, side }) },
      { host: true },
    ),

  configureSpeakers: (eventId: string, speakers: Speaker[]) =>
    requestSnapshot(
      `/events/${eventId}/speakers`,
      { method: 'PUT', ...jsonBody({ speakers }) },
      { host: true },
    ),

  endRound: (eventId: string) =>
    requestSnapshot(`/events/${eventId}/rounds/end`, { method: 'POST' }, { host: true }),

  beginEnding: (eventId: string) =>
    requestSnapshot(`/events/${eventId}/ending/start`, { method: 'POST' }, { host: true }),

  undoEnding: (eventId: string) =>
    requestSnapshot(`/events/${eventId}/ending/undo`, { method: 'POST' }, { host: true }),

  finalize: (eventId: string) =>
    requestSnapshot(`/events/${eventId}/ending/finalize`, { method: 'POST' }, { host: true }),

  closeEvent: (eventId: string) =>
    requestSnapshot(`/events/${eventId}/close`, { method: 'POST' }, { host: true }),
};
