import { describe, expect, it } from 'vitest';
import { ArenaCoordinator, DebateArena, EventShard } from '../src/index.js';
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
  putCount = 0;

  async get<T>(key: string): Promise<T | undefined> {
    const value = this.values.get(key);
    return value === undefined ? undefined : structuredClone(value) as T;
  }

  async put<T>(keyOrEntries: string | Record<string, unknown>, value?: T): Promise<void> {
    this.putCount += 1;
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
  return { ARENA: namespace, EVENT_SHARD: namespace, COORDINATOR: namespace, DEBATE_SERVICE_TOKEN: SECRET };
}

function coordinatorHarness() {
  const legacy = new Map<string, DebateArena>();
  const shards = new Map<string, EventShard>();
  let environment!: Env;
  const namespace = <T>(instances: Map<string, T>, create: (storage: MemoryStorage) => T): DurableObjectNamespace => ({
    idFromName: (name: string) => ({ name }) as DurableObjectId,
    get: (id: DurableObjectId) => {
      const name = (id as { name: string }).name;
      let instance = instances.get(name);
      if (!instance) {
        instance = create(new MemoryStorage());
        instances.set(name, instance);
      }
      return { fetch: (request: Request) => (instance as { fetch(request: Request): Promise<Response> }).fetch(request) };
    },
  });
  const arenaNamespace = namespace(legacy, (storage) => new DebateArena(state(storage), environment));
  const shardNamespace = namespace(shards, (storage) => new EventShard(state(storage), environment));
  const emptyNamespace: DurableObjectNamespace = { idFromName: () => ({}), get: () => ({ fetch: async () => new Response(null, { status: 501 }) }) };
  environment = { ARENA: arenaNamespace, EVENT_SHARD: shardNamespace, COORDINATOR: emptyNamespace, DEBATE_SERVICE_TOKEN: SECRET };
  return new ArenaCoordinator(state(new MemoryStorage()), environment);
}

function hostHeaders(extra: HeadersInit = {}): Headers {
  const headers = new Headers(extra);
  headers.set('x-debate-host-authorized', '1');
  headers.set('x-debate-internal-auth', SECRET);
  return headers;
}

function jsonHeaders(extra: HeadersInit = {}): Headers {
  const headers = new Headers(extra);
  headers.set('content-type', 'application/json');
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

  it('keeps health, audience reads, stance and barrage public', async () => {
    const arena = new DebateArena(state(new MemoryStorage()), env());
    const health = await arena.fetch(new Request('https://worker/debate-arena/health'));
    expect(health.status).toBe(200);

    const current = await arena.fetch(new Request('https://worker/debate-arena/api/events/current', {
      headers: { 'x-device-token': 'public-audience' },
    }));
    expect(current.status).toBe(200);
    const eventId = (await payload(current)).snapshot.event.id as string;

    const joined = await arena.fetch(new Request(`https://worker/api/events/${eventId}/join`, {
      method: 'POST',
      headers: jsonHeaders({ 'x-device-token': 'public-audience' }),
      body: '{}',
    }));
    expect(joined.status).toBe(200);

    const view = await arena.fetch(new Request('https://worker/debate-arena/api/events/current/view'));
    expect(view.status).toBe(200);

    const stance = await arena.fetch(new Request(`https://worker/api/events/${eventId}/stance`, {
      method: 'POST',
      headers: jsonHeaders({ 'x-device-token': 'public-audience' }),
      body: JSON.stringify({ target: 'negative', idempotencyKey: 'public-vote-0001' }),
    }));
    expect(stance.status).toBe(200);

    const barrage = await arena.fetch(new Request(`https://worker/api/events/${eventId}/barrages`, {
      method: 'POST',
      headers: jsonHeaders({ 'x-device-token': 'public-audience' }),
      body: JSON.stringify({ content: '公开弹幕', clientMessageId: 'public-barrage-0001' }),
    }));
    expect(barrage.status).toBe(200);
  });

  it('keeps all snapshot routes strictly read-only until explicit join', async () => {
    const storage = new MemoryStorage();
    const arena = new DebateArena(state(storage), env());
    await arena.fetch(new Request('https://worker/health'));
    const writesAfterInitialization = storage.putCount;

    for (let index = 0; index < 12; index += 1) {
      for (const path of ['/api/events/current', '/api/events/current/view', '/api/events/demo', '/api/events/demo/snapshot']) {
        const response = await arena.fetch(new Request(`https://worker${path}`, {
          headers: { 'x-device-token': `read-only-device-${index}` },
        }));
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toContain('application/json');
      }
    }
    expect(storage.putCount).toBe(writesAfterInitialization);
    expect((await payload(await arena.fetch(new Request('https://worker/api/host/events', { headers: hostHeaders() })))).events[0].participantCount).toBe(0);

    const firstJoin = await arena.fetch(new Request('https://worker/api/events/demo/join', {
      method: 'POST', headers: jsonHeaders({ 'x-device-token': 'explicit-join-device' }), body: '{}',
    }));
    const retryJoin = await arena.fetch(new Request('https://worker/api/events/demo/join', {
      method: 'POST', headers: jsonHeaders({ 'x-device-token': 'explicit-join-device' }), body: '{}',
    }));
    expect(firstJoin.status).toBe(200);
    expect((await payload(retryJoin)).participant.id).toBe((await payload(firstJoin)).participant.id);
    expect((await payload(await arena.fetch(new Request('https://worker/api/host/events', { headers: hostHeaders() })))).events[0].participantCount).toBe(1);
  });

  it('requires both trusted proxy headers for host reads and representative host writes', async () => {
    const protectedRequests = [
      () => new Request('https://worker/debate-arena/api/host/events'),
      () => new Request('https://worker/api/host/events', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ title: '未授权活动', topic: '不能创建' }),
      }),
      () => new Request('https://worker/api/host/events/demo/activate', { method: 'POST' }),
      () => new Request('https://worker/api/events/demo/stage', {
        method: 'PATCH',
        headers: jsonHeaders(),
        body: JSON.stringify({ stage: 'debate', expectedVersion: 1 }),
      }),
      () => new Request('https://worker/api/events/demo/barrages/unknown', { method: 'DELETE' }),
      () => new Request('https://worker/api/events/demo/ending/start', { method: 'POST' }),
    ];
    const forgedHeaders: HeadersInit[] = [
      {},
      { 'x-debate-host-authorized': '1' },
      { 'x-debate-internal-auth': SECRET },
      { 'x-host-key': 'demo-host' },
      {
        'x-debate-host-authorized': '1',
        'x-debate-internal-auth': 'wrong-token-that-is-still-long-enough-123456',
      },
    ];

    for (const makeRequest of protectedRequests) {
      for (const forged of forgedHeaders) {
        const arena = new DebateArena(state(new MemoryStorage()), env());
        const request = makeRequest();
        for (const [name, value] of new Headers(forged)) request.headers.set(name, value);
        const response = await arena.fetch(request);
        expect(response.status, `${request.method} ${request.url} with ${JSON.stringify(forged)}`).toBe(401);
        expect((await payload(response)).error.code).toBe('HOST_UNAUTHORIZED');
      }
    }
  });

  it('accepts host reads and representative writes only when both proxy headers are correct', async () => {
    const arena = new DebateArena(state(new MemoryStorage()), env());
    const listed = await arena.fetch(new Request('https://worker/api/host/events', { headers: hostHeaders() }));
    expect(listed.status).toBe(200);

    const created = await arena.fetch(new Request('https://worker/api/host/events', {
      method: 'POST',
      headers: hostHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ title: '双头授权活动', topic: '授权是否有效？' }),
    }));
    expect(created.status).toBe(201);
    const eventId = (await payload(created)).snapshot.event.id as string;

    const activated = await arena.fetch(new Request(`https://worker/api/host/events/${eventId}/activate`, {
      method: 'POST', headers: hostHeaders(),
    }));
    expect(activated.status).toBe(200);

    const current = await arena.fetch(new Request(`https://worker/api/host/events/${eventId}`, {
      headers: hostHeaders(),
    }));
    const version = (await payload(current)).snapshot.version as number;
    const advanced = await arena.fetch(new Request(`https://worker/api/events/${eventId}/stage`, {
      method: 'PATCH',
      headers: hostHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ stage: 'debate', expectedVersion: version }),
    }));
    expect(advanced.status).toBe(200);

    const ending = await arena.fetch(new Request(`https://worker/api/events/${eventId}/ending/start`, {
      method: 'POST', headers: hostHeaders(),
    }));
    expect(ending.status).toBe(200);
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

describe('ArenaCoordinator activity sharding', () => {
  it('keeps legacy data readable and isolates newly created activities by shard', async () => {
    const coordinator = coordinatorHarness();
    const create = async (title: string, topic: string) => {
      const response = await coordinator.fetch(new Request('https://worker/api/host/events', {
        method: 'POST', headers: hostHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ title, topic }),
      }));
      expect(response.status).toBe(201);
      return (await payload(response)).snapshot.event.id as string;
    };
    const firstId = await create('分片活动一', '活动一是否独立？');
    const secondId = await create('分片活动二', '活动二是否独立？');
    expect(firstId).not.toBe(secondId);

    const joined = await coordinator.fetch(new Request(`https://worker/api/events/${firstId}/join`, {
      method: 'POST', headers: jsonHeaders({ 'x-device-token': 'shard-one-device' }), body: '{}',
    }));
    expect(joined.status).toBe(200);
    const first = await payload(await coordinator.fetch(new Request(`https://worker/api/events/${firstId}/snapshot`)));
    const second = await payload(await coordinator.fetch(new Request(`https://worker/api/events/${secondId}/snapshot`)));
    expect(first.snapshot.counts.undecided).toBe(1);
    expect(second.snapshot.counts.undecided).toBe(0);

    const activated = await coordinator.fetch(new Request(`https://worker/api/host/events/${firstId}/activate`, {
      method: 'POST', headers: hostHeaders(),
    }));
    expect(activated.status).toBe(200);
    const current = await payload(await coordinator.fetch(new Request('https://worker/api/events/current/view')));
    expect(current.snapshot.event.id).toBe(firstId);
    const listed = await payload(await coordinator.fetch(new Request('https://worker/api/host/events', { headers: hostHeaders() })));
    expect(listed.events.map((event: { id: string }) => event.id)).toEqual(expect.arrayContaining(['demo', firstId, secondId]));
  });
});
