import type { LiveSnapshot, Side, Speaker, Stage } from '../types';

const API_ROOT = import.meta.env.VITE_API_ROOT ?? '/api';
const DEVICE_KEY = 'live-debate-device-token';
const HOST_KEY = import.meta.env.VITE_HOST_KEY ?? 'demo-host';

function makeToken(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `device-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function getDeviceToken(): string {
  const existing = window.localStorage.getItem(DEVICE_KEY);
  if (existing) return existing;
  const token = makeToken();
  window.localStorage.setItem(DEVICE_KEY, token);
  return token;
}

function unwrapSnapshot(payload: unknown): LiveSnapshot | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as Record<string, unknown>;
  const snapshot = (candidate.snapshot ?? candidate.data ?? payload) as Partial<LiveSnapshot>;
  if (!snapshot.event || !snapshot.counts) return null;
  return snapshot as LiveSnapshot;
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
  if (options.host) headers.set('x-host-key', HOST_KEY);

  try {
    const response = await fetch(`${API_ROOT}${path}`, { ...init, headers, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (response.status === 204) return null;
    return await response.json();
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

export const liveApi = {
  getCurrent: () => requestSnapshot('/events/current', {}, { timeout: 1400 }),

  changeStance: (eventId: string, target: Side) =>
    requestSnapshot(`/events/${eventId}/stance`, {
      method: 'POST',
      ...jsonBody({ target, idempotencyKey: makeToken() }),
    }),

  sendBarrage: (eventId: string, content: string) =>
    requestSnapshot(`/events/${eventId}/barrages`, {
      method: 'POST',
      ...jsonBody({ content }),
    }),

  setStage: (eventId: string, stage: Stage) =>
    requestSnapshot(
      `/events/${eventId}/stage`,
      { method: 'PATCH', ...jsonBody({ stage }) },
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
