import { randomUUID } from 'node:crypto';

const DEFAULT_BASE_URL = 'http://127.0.0.1:8787/debate-arena/api';

function usage() {
  console.log(`300-person acceptance/load check for the Debate Arena Worker

Usage:
  node scripts/load-acceptance.mjs [options]

Safe defaults:
  --base-url ${DEFAULT_BASE_URL}
  --users 300 --duration 60s --interval 4000ms --ramp 30s --read-only

Options:
  --base-url URL             API base URL (or set BASE_URL)
  --users N                  Stable virtual devices (default: 50)
  --duration DURATION        Test duration, e.g. 30s or 5m (default: 30s)
  --interval DURATION        Poll interval per device (default: 4000ms)
  --ramp DURATION            Spread joins/reconnects over this window (default: 30s)
  --read-only                Only call /events/current/view (default)
  --join-only                Join, poll audience snapshots, and test reconnect
  --allow-writes             Join users, submit votes and barrages
  --votes N                  Votes in write mode (default: all users)
  --barrages N               Barrages in write mode (default: 60)
  --reconnect-pause DURATION Pause before reconnect (default: 6s)
  --confirm-event-id ID      Required for join/write against a non-local URL
  --max-error-rate PERCENT   Failure threshold (default: 1)
  --max-p95-ms MS            Latency threshold (default: 1500)
  --help                     Show this help

Safety:
  This script never targets production by default. Setting BASE_URL or
  --base-url is required for any non-local target. Remote joins/writes require
  --join-only or --allow-writes plus --confirm-event-id matching the live
  event. Join-only never submits a stance or barrage.
`);
}

function parseDuration(value, name) {
  const match = /^(\d+(?:\.\d+)?)(ms|s|m)?$/.exec(value ?? '');
  if (!match) throw new Error(`${name} must be a duration such as 900ms, 30s, or 5m`);
  const amount = Number(match[1]);
  const multiplier = match[2] === 'm' ? 60_000 : match[2] === 's' ? 1_000 : 1;
  const result = amount * multiplier;
  if (!Number.isFinite(result) || result <= 0) throw new Error(`${name} must be positive`);
  return result;
}

function parseNumber(value, name, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(`${name} must be between ${min} and ${max}`);
  }
  return number;
}

function parseArgs(argv) {
  const options = {
    baseUrl: process.env.BASE_URL ?? DEFAULT_BASE_URL,
    users: 300,
    durationMs: 60_000,
    intervalMs: 4_000,
    rampMs: 30_000,
    votes: null,
    barrages: 60,
    mode: 'read-only',
    reconnectPauseMs: 6_000,
    confirmEventId: '',
    maxErrorRate: 1,
    maxP95Ms: 1_500,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`);
      return value;
    };
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--base-url') options.baseUrl = next();
    else if (arg === '--users') options.users = parseNumber(next(), arg, { min: 1, max: 500 });
    else if (arg === '--duration') options.durationMs = parseDuration(next(), arg);
    else if (arg === '--interval') options.intervalMs = parseDuration(next(), arg);
    else if (arg === '--ramp') options.rampMs = parseDuration(next(), arg);
    else if (arg === '--allow-writes') options.mode = 'write-burst';
    else if (arg === '--votes') options.votes = parseNumber(next(), arg, { min: 0, max: 500 });
    else if (arg === '--barrages') options.barrages = parseNumber(next(), arg, { min: 0, max: 500 });
    else if (arg === '--join-only') options.mode = 'join-only';
    else if (arg === '--read-only') options.mode = 'read-only';
    else if (arg === '--reconnect-pause') options.reconnectPauseMs = parseDuration(next(), arg);
    else if (arg === '--confirm-event-id') options.confirmEventId = next();
    else if (arg === '--max-error-rate') options.maxErrorRate = parseNumber(next(), arg, { min: 0, max: 100 });
    else if (arg === '--max-p95-ms') options.maxP95Ms = parseNumber(next(), arg, { min: 1 });
    else throw new Error(`Unknown option: ${arg}`);
  }
  return options;
}

function percentile(values, fraction) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.ceil(sorted.length * fraction) - 1]);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const options = parseArgs(process.argv.slice(2));
if (options.help) {
  usage();
  process.exit(0);
}

const baseUrl = new URL(options.baseUrl);
if (!['http:', 'https:'].includes(baseUrl.protocol)) throw new Error('--base-url must use http or https');
const base = baseUrl.toString().replace(/\/$/, '');
const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(baseUrl.hostname);
const devices = Array.from({ length: options.users }, (_, index) =>
  `load-v1-${String(index + 1).padStart(3, '0')}`,
);
const stats = { latencies: [], total: 0, failed: 0, statuses: {}, operations: {} };
const voteCount = Math.min(options.votes ?? options.users, options.users);
const barrageCount = Math.min(options.barrages, options.users);

async function ramped(items, durationMs, operation) {
  await Promise.all(items.map(async (item, index) => {
    await sleep((durationMs * index) / Math.max(items.length, 1));
    return operation(item, index);
  }));
}

async function measured(operation, path, init = {}) {
  const started = performance.now();
  let response;
  try {
    response = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(10_000) });
    const elapsed = performance.now() - started;
    stats.total += 1;
    stats.latencies.push(elapsed);
    stats.statuses[response.status] = (stats.statuses[response.status] ?? 0) + 1;
    stats.operations[operation] ??= { total: 0, failed: 0 };
    stats.operations[operation].total += 1;
    if (!response.ok) {
      stats.failed += 1;
      stats.operations[operation].failed += 1;
    }
    const text = await response.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { ok: response.ok, status: response.status, body };
  } catch (error) {
    stats.total += 1;
    stats.failed += 1;
    stats.operations[operation] ??= { total: 0, failed: 0 };
    stats.operations[operation].total += 1;
    stats.operations[operation].failed += 1;
    return { ok: false, status: 0, body: String(error) };
  }
}

const current = await measured('discovery', '/events/current/view');
if (!current.ok) throw new Error(`Cannot read current event (${current.status}): ${JSON.stringify(current.body)}`);
const eventId = current.body?.snapshot?.event?.id;
if (!eventId) throw new Error('Current event response did not contain snapshot.event.id');
if (options.mode !== 'read-only' && !isLocal && options.confirmEventId !== eventId) {
  throw new Error(`Remote join/write blocked: pass --confirm-event-id ${eventId} after verifying the target event`);
}

if (options.mode !== 'read-only') {
  await ramped(devices, options.rampMs, (token) => measured('join', '/events/current', {
    headers: { 'x-device-token': token },
  }));
}

if (options.mode === 'write-burst') {
  await ramped(devices.slice(0, voteCount), Math.min(options.rampMs, 10_000), (token, index) =>
    measured('stance', `/events/${encodeURIComponent(eventId)}/stance`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-token': token },
      body: JSON.stringify({
        target: index % 2 === 0 ? 'affirmative' : 'negative',
        idempotencyKey: `load-stance-${token}-${randomUUID()}`,
      }),
    }));
  await ramped(devices.slice(0, barrageCount), Math.min(options.rampMs, 10_000), (token, index) =>
    measured('barrage', `/events/${encodeURIComponent(eventId)}/barrages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-token': token },
      body: JSON.stringify({
        content: `300人验收消息 ${index + 1}`,
        clientMessageId: `load-barrage-${token}-${randomUUID()}`,
      }),
    }));
}

async function pollDevice(token, index, deadline) {
  await sleep((options.intervalMs * index) / devices.length);
  let cycle = 0;
  while (performance.now() < deadline) {
    const cycleStart = performance.now();
    cycle += 1;
    const path = options.mode !== 'read-only' && cycle % 3 === 0
      ? `/events/${encodeURIComponent(eventId)}/snapshot`
      : '/events/current/view';
    await measured('poll', path, { headers: { 'x-device-token': token } });
    const remaining = options.intervalMs - (performance.now() - cycleStart);
    if (remaining > 0) await sleep(remaining);
  }
}

async function runPolling(durationMs) {
  const deadline = performance.now() + durationMs;
  await Promise.all(devices.map((token, index) => pollDevice(token, index, deadline)));
}

function participantTotal(body) {
  const counts = body?.snapshot?.counts;
  if (!counts) return null;
  const values = [counts.affirmative, counts.negative, counts.undecided];
  return values.every(Number.isFinite) ? values.reduce((sum, value) => sum + value, 0) : null;
}

let reconnect = null;
const firstPhaseMs = options.mode === 'read-only' ? options.durationMs : Math.ceil(options.durationMs / 2);
await runPolling(firstPhaseMs);

if (options.mode !== 'read-only') {
  const before = await measured('reconnect-baseline', `/events/${encodeURIComponent(eventId)}/snapshot`, {
    headers: { 'x-device-token': devices[0] },
  });
  const participantTotalBeforePause = participantTotal(before.body);
  await sleep(options.reconnectPauseMs);
  const resumed = [];
  await ramped(devices, options.rampMs, async (token) => {
    const result = await measured('reconnect', `/events/${encodeURIComponent(eventId)}/snapshot`, {
      headers: { 'x-device-token': token },
    });
    resumed.push({
      ...result,
      tokenMatched: result.body?.deviceToken === token,
      participantTotal: participantTotal(result.body),
    });
  });
  const successful = resumed.filter((result) => result.ok && result.tokenMatched).length;
  const observedTotals = resumed.map((result) => result.participantTotal).filter(Number.isFinite);
  const participantTotalAfterReconnect = observedTotals.length ? Math.max(...observedTotals) : null;
  reconnect = {
    pauseMs: options.reconnectPauseMs,
    participantTotalBeforePause,
    participantTotalAfterReconnect,
    participantDelta: participantTotalBeforePause !== null && participantTotalAfterReconnect !== null
      ? participantTotalAfterReconnect - participantTotalBeforePause
      : null,
    successfulDevices: successful,
    recoverySuccessRatePercent: Number(((successful / devices.length) * 100).toFixed(2)),
    stableTokensPreserved: successful === devices.length
      && participantTotalBeforePause !== null
      && participantTotalAfterReconnect === participantTotalBeforePause,
  };
  await runPolling(Math.floor(options.durationMs / 2));
}

const errorRate = stats.total === 0 ? 100 : (stats.failed / stats.total) * 100;
const p95Ms = percentile(stats.latencies, 0.95);
const passed = errorRate <= options.maxErrorRate
  && p95Ms !== null
  && p95Ms <= options.maxP95Ms
  && (reconnect === null || reconnect.stableTokensPreserved);
const report = {
  passed,
  mode: options.mode,
  target: base,
  local: isLocal,
  eventId,
  users: options.users,
  stableDeviceTokenScheme: 'load-v1-NNN',
  durationMs: options.durationMs,
  pollIntervalMs: options.intervalMs,
  rampMs: options.rampMs,
  writes: options.mode === 'write-burst'
    ? { joins: options.users, stances: voteCount, barrages: barrageCount }
    : options.mode === 'join-only' ? { joins: options.users, stances: 0, barrages: 0 } : 'none',
  reconnect,
  requests: stats.total,
  failures: stats.failed,
  errorRatePercent: Number(errorRate.toFixed(3)),
  latencyMs: {
    p50: percentile(stats.latencies, 0.5),
    p95: p95Ms,
    p99: percentile(stats.latencies, 0.99),
    max: stats.latencies.length ? Math.round(Math.max(...stats.latencies)) : null,
  },
  statusCounts: stats.statuses,
  operations: stats.operations,
  thresholds: { maxErrorRatePercent: options.maxErrorRate, maxP95Ms: options.maxP95Ms },
};
console.log(JSON.stringify(report, null, 2));
process.exitCode = passed ? 0 : 1;
