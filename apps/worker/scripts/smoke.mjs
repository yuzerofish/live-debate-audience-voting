import { randomUUID } from 'node:crypto';

const base = (process.argv[2] ?? 'http://127.0.0.1:8787/debate-arena/api').replace(/\/$/, '');
const localToken = 'local-only-debate-service-token-1234567890';
const isLocal = base.includes('127.0.0.1') || base.includes('localhost');
const serviceToken = process.env.DEBATE_SERVICE_TOKEN ?? (isLocal ? localToken : '');

if (isLocal && !serviceToken) throw new Error('Local smoke requires DEBATE_SERVICE_TOKEN.');

async function request(path, init = {}) {
  const response = await fetch(`${base}${path}`, init);
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path} -> ${response.status}: ${text}`);
  return body;
}

const healthBase = base.endsWith('/api') ? base.slice(0, -4) : base;
const healthResponse = await fetch(`${healthBase}/health`);
if (!healthResponse.ok) throw new Error(`GET health -> ${healthResponse.status}`);

const token = `smoke-${randomUUID()}`;
const deviceHeaders = { 'x-device-token': token };
const current = await request(
  isLocal ? '/events/current' : '/events/current/view',
  isLocal ? { headers: deviceHeaders } : {},
);
const eventId = current?.snapshot?.event?.id;
if (!eventId) throw new Error('Current event response did not contain snapshot.event.id');

if (!isLocal) {
  const unauthorizedHost = await fetch(`${base}/host/events`, { redirect: 'manual' });
  if (unauthorizedHost.status !== 401) {
    throw new Error(`Remote host auth boundary expected 401, received ${unauthorizedHost.status}`);
  }
  console.log(JSON.stringify({
    ok: true,
    mode: 'remote-readonly',
    base,
    eventId,
    stage: current.snapshot.event.stage,
    publicWritesSkipped: true,
    hostBoundaryChecked: true,
  }, null, 2));
  process.exit(0);
}

await request(`/events/${encodeURIComponent(eventId)}/stance`, {
  method: 'POST',
  headers: { ...deviceHeaders, 'content-type': 'application/json' },
  body: JSON.stringify({ target: 'affirmative', idempotencyKey: `smoke-vote-${randomUUID()}` }),
});

const sent = await request(`/events/${encodeURIComponent(eventId)}/barrages`, {
  method: 'POST',
  headers: { ...deviceHeaders, 'content-type': 'application/json' },
  body: JSON.stringify({ content: `部署验收 ${new Date().toISOString()}`, clientMessageId: `smoke-barrage-${randomUUID()}` }),
});
const barrageId = sent?.barrage?.id;
if (!barrageId || !sent?.snapshot?.barrages?.some((item) => item.id === barrageId)) {
  throw new Error('Barrage was not visible in the mutation snapshot');
}

const hostHeaders = {
  'x-debate-host-authorized': '1',
  'x-debate-internal-auth': serviceToken,
};
const hostEvents = await request('/host/events', { headers: hostHeaders });
if (!hostEvents?.events?.some((event) => event.id === eventId)) throw new Error('Host event list missed current event');
const deleted = await request(`/events/${encodeURIComponent(eventId)}/barrages/${encodeURIComponent(barrageId)}`, {
  method: 'DELETE',
  headers: hostHeaders,
});
if (deleted?.snapshot?.barrages?.some((item) => item.id === barrageId)) {
  throw new Error('Smoke barrage remained visible after host deletion');
}

console.log(JSON.stringify({
  ok: true,
  mode: 'local-full',
  base,
  eventId,
  stage: current.snapshot.event.stage,
  barrageRoundTrip: true,
  publicBarrageAccepted: true,
  hostBoundaryChecked: true,
}, null, 2));
