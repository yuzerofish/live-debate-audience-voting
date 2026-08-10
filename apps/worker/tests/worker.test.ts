import { describe, expect, it } from 'vitest';
import { DebateArena } from '../src/index.js';
import { DurableEventRepository } from '../src/durable-event-repository.js';
import { createSeedEvent } from '../../server/src/services/debate-service.js';
import type {
  DurableObjectId,
  DurableObjectNamespace,
  DurableObjectState,
  DurableObjectStorage,
  Env,
} from '../src/runtime.js';

const SECRET = 'test-debate-service-token-1234567890abcdef';

class MemoryStorage implements DurableObjectStorage {
  readonly values = new Map<string, unknown>();
  alarmAt: number | null = null;
  failNextPut = false;

  async get<T>(key: string): Promise<T | undefined> {
    const value = this.values.get(key);
    return value === undefined ? undefined : structuredClone(value) as T;
  }

  async put<T>(keyOrEntries: string | Record<string, unknown>, value?: T): Promise<void> {
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new Error('simulated storage failure');
    }
    if (typeof keyOrEntries === 'string') {
      this.values.set(keyOrEntries, structuredClone(value));
      return;
    }
    const next = new Map(this.values);
    for (const [key, entry] of Object.entries(keyOrEntries)) next.set(key, structuredClone(entry));
    this.values.clear();
    for (const [key, entry] of next) this.values.set(key, entry);
  }

  async getAlarm(): Promise<number | null> {
    return this.alarmAt;
  }

  async setAlarm(scheduledTime: number | Date): Promise<void> {
    this.alarmAt = scheduledTime instanceof Date ? scheduledTime.getTime() : scheduledTime;
  }

  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
  }
}

function state(storage: MemoryStorage): DurableObjectState {
  return {
    storage,
    blockConcurrencyWhile: async <T>(callback: () => Promise<T>) => callback(),
  };
}

function env(): Env {
  const namespace: DurableObjectNamespace = {
    idFromName: () => ({}) as DurableObjectId,
    get: () => ({ fetch: async () => new Response(null, { status: 501 }) }),
  };
  return { ARENA: namespace, DEBATE_SERVICE_TOKEN: SECRET };
}

function hostHeaders(extra: HeadersInit = {}): Headers {
  const headers = new Headers(extra);
  headers.set('x-debate-host-authorized', '1');
  headers.set('x-debate-internal-auth', SECRET);
  return headers;
}

async function payload(response: Response): Promise<Record<string, any>> {
  return await response.json() as Record<string, any>;
}

describe('DebateArena Durable Object', () => {
  it('rolls back in-memory activity state when the atomic storage batch fails', async () => {
    const storage = new MemoryStorage();
    const repository = new DurableEventRepository(storage);
    await repository.initialize();
    storage.failNextPut = true;
    await expect(repository.addAndSetCurrent(createSeedEvent())).rejects.toThrow('simulated storage failure');
    expect(await repository.findCurrentId()).toBeNull();
    expect(await repository.list()).toHaveLength(0);
    await expect(repository.addAndSetCurrent(createSeedEvent())).resolves.toBeUndefined();
    expect(await repository.findCurrentId()).toBe('demo');
  });

  it('initializes a persistent demo event directly in the debate stage', async () => {
    const arena = new DebateArena(state(new MemoryStorage()), env());
    const health = await arena.fetch(new Request('https://worker/debate-arena/health'));
    expect(health.status).toBe(200);

    const current = await arena.fetch(new Request('https://worker/debate-arena/api/events/current/view'));
    expect(current.status).toBe(200);
    expect((await payload(current)).snapshot.event).toMatchObject({ id: 'demo', stage: 'debate' });
  });

  it('requires both the trusted marker and service secret on every host route', async () => {
    const arena = new DebateArena(state(new MemoryStorage()), env());
    const url = 'https://worker/debate-arena/api/host/events';

    const missing = await arena.fetch(new Request(url));
    expect(missing.status).toBe(401);
    expect((await payload(missing)).error.code).toBe('HOST_UNAUTHORIZED');

    const markerOnly = await arena.fetch(new Request(url, {
      headers: { 'x-debate-host-authorized': '1' },
    }));
    expect(markerOnly.status).toBe(401);

    const wrongSecret = await arena.fetch(new Request(url, {
      headers: {
        'x-debate-host-authorized': '1',
        'x-debate-internal-auth': 'wrong-token-that-is-still-long-enough-123456',
      },
    }));
    expect(wrongSecret.status).toBe(401);

    const authorized = await arena.fetch(new Request(url, { headers: hostHeaders() }));
    expect(authorized.status).toBe(200);
    expect((await payload(authorized)).currentEventId).toBe('demo');
  });

  it('persists audience stance and barrage across Durable Object wakes', async () => {
    const storage = new MemoryStorage();
    const first = new DebateArena(state(storage), env());
    const deviceHeaders = { 'x-device-token': 'worker-test-device' };
    const current = await first.fetch(new Request('https://worker/debate-arena/api/events/current', {
      headers: deviceHeaders,
    }));
    expect(current.status).toBe(200);
    const eventId = (await payload(current)).snapshot.event.id as string;

    const stance = await first.fetch(new Request(`https://worker/api/events/${eventId}/stance`, {
      method: 'POST',
      headers: { ...deviceHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ target: 'affirmative', idempotencyKey: 'worker-test-vote-0001' }),
    }));
    expect(stance.status).toBe(200);

    const barrage = await first.fetch(new Request(`https://worker/api/events/${eventId}/barrages`, {
      method: 'POST',
      headers: { ...deviceHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Durable Object 弹幕验收', clientMessageId: 'worker-test-barrage-0001' }),
    }));
    expect(barrage.status).toBe(200);
    const barrageId = (await payload(barrage)).barrage.id as string;

    const afterWake = new DebateArena(state(storage), env());
    const restored = await afterWake.fetch(new Request('https://worker/api/events/current/view'));
    const restoredBody = await payload(restored);
    expect(restoredBody.snapshot.counts.affirmative).toBe(1);
    expect(restoredBody.snapshot.barrages).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: barrageId, content: 'Durable Object 弹幕验收' }),
    ]));

    const deleted = await afterWake.fetch(new Request(
      `https://worker/api/events/${eventId}/barrages/${barrageId}`,
      { method: 'DELETE', headers: hostHeaders() },
    ));
    expect(deleted.status).toBe(200);
    expect((await payload(deleted)).snapshot.barrages).toHaveLength(0);
  });

  it('creates, lists and directly advances a new activity through REST', async () => {
    const arena = new DebateArena(state(new MemoryStorage()), env());
    const created = await arena.fetch(new Request('https://worker/api/host/events', {
      method: 'POST',
      headers: hostHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ title: 'Worker 验收场', topic: '边缘状态服务是否适合现场互动？' }),
    }));
    expect(created.status).toBe(201);
    const createdBody = await payload(created);
    const eventId = createdBody.snapshot.event.id as string;
    const version = createdBody.snapshot.version as number;

    const advanced = await arena.fetch(new Request(`https://worker/api/events/${eventId}/stage`, {
      method: 'PATCH',
      headers: hostHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ stage: 'debate', expectedVersion: version }),
    }));
    expect(advanced.status).toBe(200);
    expect((await payload(advanced)).snapshot.event.stage).toBe('debate');
  });

  it('rejects barrage before debate and rejects all audience writes to a stale activity', async () => {
    const arena = new DebateArena(state(new MemoryStorage()), env());
    const created = await arena.fetch(new Request('https://worker/api/host/events', {
      method: 'POST',
      headers: hostHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ title: '切换验收场', topic: '活动切换是否应该隔离观众写入？' }),
    }));
    const eventId = (await payload(created)).snapshot.event.id as string;
    const audienceHeaders = { 'x-device-token': 'stale-audience', 'content-type': 'application/json' };

    const notOpen = await arena.fetch(new Request(`https://worker/api/events/${eventId}/barrages`, {
      method: 'POST',
      headers: audienceHeaders,
      body: JSON.stringify({ content: '大厅阶段不应发送', clientMessageId: 'not-open-barrage-0001' }),
    }));
    expect(notOpen.status).toBe(409);
    expect((await payload(notOpen)).error.code).toBe('BARRAGE_NOT_OPEN');

    const staleBarrage = await arena.fetch(new Request('https://worker/api/events/demo/barrages', {
      method: 'POST',
      headers: audienceHeaders,
      body: JSON.stringify({ content: '旧活动不应接收', clientMessageId: 'stale-barrage-0001' }),
    }));
    expect(staleBarrage.status).toBe(409);
    expect((await payload(staleBarrage)).error.code).toBe('EVENT_NOT_CURRENT');

    const staleStance = await arena.fetch(new Request('https://worker/api/events/demo/stance', {
      method: 'POST',
      headers: audienceHeaders,
      body: JSON.stringify({ target: 'affirmative', idempotencyKey: 'stale-vote-0001' }),
    }));
    expect(staleStance.status).toBe(409);
    expect((await payload(staleStance)).error.code).toBe('EVENT_NOT_CURRENT');
  });

  it('rejects request bodies larger than the bounded JSON limit without Content-Length', async () => {
    const arena = new DebateArena(state(new MemoryStorage()), env());
    const request = new Request('https://worker/api/host/events', {
      method: 'POST',
      headers: hostHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ topic: 'x'.repeat(17 * 1024) }),
    });
    expect(request.headers.get('content-length')).toBeNull();
    const response = await arena.fetch(request);
    expect(response.status).toBe(413);
    expect((await payload(response)).error.code).toBe('REQUEST_TOO_LARGE');
  });
});
