import { randomUUID } from 'node:crypto';
import { createSeedEvent, DebateService } from '../../server/src/services/debate-service.js';
import { DurableEventRepository } from './durable-event-repository.js';
import { errorResponse, RestRouter } from './router.js';
import type { DurableObjectState, Env } from './runtime.js';

class ArenaRuntime {
  private readonly repository: DurableEventRepository;
  private readonly service: DebateService;
  private readonly router: RestRouter;
  private readonly ready: Promise<void>;

  constructor(private readonly state: DurableObjectState, env: Env, seedLegacy: boolean) {
    this.repository = new DurableEventRepository(state.storage);
    this.service = new DebateService(this.repository, {
      barrageHistoryLimit: 300,
      participantLimit: 400,
      participantActiveWindowMs: 30 * 60_000,
      presenceGraceMs: 15_000,
      stanceIdempotencyLimit: 2_000,
    });
    this.router = new RestRouter(this.service, state.storage, env.DEBATE_SERVICE_TOKEN || '');
    this.ready = state.blockConcurrencyWhile(async () => {
      await this.repository.initialize();
      if (seedLegacy && !(await this.repository.findCurrentId())) {
        const seed = createSeedEvent();
        await this.repository.add(seed);
        await this.service.startOpening(seed.id);
        await this.service.openInitialVoting(seed.id);
        await this.service.lockInitialVoting(seed.id);
      }
      await this.restoreEndingAlarm();
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method.toUpperCase() === 'OPTIONS') return new Response(null, { status: 204 });
    try {
      await this.ready;
      return await this.router.handle(request);
    } catch (error) {
      return errorResponse(error);
    }
  }

  async alarm(): Promise<void> {
    await this.ready;
    const now = Date.now();
    let nextDeadline: number | null = null;
    const collection = await this.service.listEvents();
    for (const summary of collection.events) {
      if (summary.phase !== 'ending_countdown') continue;
      const snapshot = await this.service.getSnapshot(summary.id);
      const deadline = snapshot.ending ? Date.parse(snapshot.ending.deadlineAt) : Number.NaN;
      if (!Number.isFinite(deadline)) continue;
      if (deadline <= now) await this.service.finalizeEnding(summary.id);
      else nextDeadline = nextDeadline === null ? deadline : Math.min(nextDeadline, deadline);
    }
    if (nextDeadline === null) await this.state.storage.deleteAlarm();
    else await this.state.storage.setAlarm(nextDeadline);
  }

  private async restoreEndingAlarm(): Promise<void> {
    let deadline: number | null = null;
    const collection = await this.service.listEvents();
    for (const summary of collection.events) {
      if (summary.phase !== 'ending_countdown') continue;
      const snapshot = await this.service.getSnapshot(summary.id);
      const candidate = snapshot.ending ? Date.parse(snapshot.ending.deadlineAt) : Number.NaN;
      if (Number.isFinite(candidate)) deadline = deadline === null ? candidate : Math.min(deadline, candidate);
    }
    if (deadline !== null) await this.state.storage.setAlarm(Math.max(deadline, Date.now()));
  }
}

export class DebateArena extends ArenaRuntime {
  constructor(state: DurableObjectState, env: Env) { super(state, env, true); }
}

export class EventShard extends ArenaRuntime {
  constructor(state: DurableObjectState, env: Env) { super(state, env, false); }
}

interface CoordinatorIndex {
  schemaVersion: 1;
  currentId: string;
  shards: Record<string, string>;
}

const COORDINATOR_KEY = 'arena-coordinator:v1';
const LEGACY_SHARD = 'legacy:global';

export class ArenaCoordinator {
  private readonly ready: Promise<void>;
  private index: CoordinatorIndex = { schemaVersion: 1, currentId: '', shards: {} };

  constructor(private readonly state: DurableObjectState, private readonly env: Env) {
    this.ready = state.blockConcurrencyWhile(async () => {
      this.index = await state.storage.get<CoordinatorIndex>(COORDINATOR_KEY) ?? this.index;
      if (!this.index.currentId) await this.importLegacyIndex();
    });
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    const url = new URL(request.url);
    const path = this.normalizePath(url.pathname);
    if (request.method === 'GET' && (path === '/health' || path === '/api/health')) {
      return Response.json({ ok: true, runtime: 'cloudflare-sharded-durable-object', currentEventId: this.index.currentId });
    }
    if (request.method === 'GET' && path === '/api/host/events') return this.listEvents(request);
    if (request.method === 'POST' && path === '/api/host/events') return this.createEvent(request);

    const activating = request.method === 'POST' && /^\/api\/host\/events\/[^/]+\/activate$/u.test(path);
    const eventId = this.eventIdFor(path);
    const targetEventId = eventId || this.index.currentId;
    if (!targetEventId) return Response.json({ error: { code: 'EVENT_NOT_FOUND', message: '当前没有可用活动' } }, { status: 404 });
    const shard = this.index.shards[targetEventId];
    if (!shard) return Response.json({ error: { code: 'EVENT_NOT_FOUND', message: '活动不存在' } }, { status: 404 });
    const response = await this.stub(shard).fetch(request);
    if (activating && response.ok) {
      this.index.currentId = targetEventId;
      await this.persist();
    }
    return response;
  }

  private async importLegacyIndex(): Promise<void> {
    const response = await this.stub(LEGACY_SHARD).fetch(new Request('https://internal/api/host/events', {
      headers: this.internalHostHeaders(),
    }));
    if (!response.ok) throw new Error(`legacy index import failed: ${response.status}`);
    const body = await response.json() as { currentEventId?: string; events?: Array<{ id: string }> };
    for (const event of body.events ?? []) this.index.shards[event.id] = LEGACY_SHARD;
    this.index.currentId = body.currentEventId ?? body.events?.[0]?.id ?? '';
    await this.persist();
  }

  private async createEvent(request: Request): Promise<Response> {
    const shardName = `event:${randomUUID()}`;
    const response = await this.stub(shardName).fetch(request);
    if (!response.ok) return response;
    const cloned = response.clone();
    const body = await cloned.json() as { snapshot?: { event?: { id?: string } } };
    const eventId = body.snapshot?.event?.id;
    if (!eventId) return Response.json({ error: { code: 'INVALID_SHARD_RESPONSE', message: '活动分片初始化失败' } }, { status: 502 });
    this.index.shards[eventId] = shardName;
    this.index.currentId = eventId;
    await this.persist();
    return response;
  }

  private async listEvents(request: Request): Promise<Response> {
    const byShard = new Map<string, string[]>();
    for (const [eventId, shard] of Object.entries(this.index.shards)) {
      const ids = byShard.get(shard) ?? [];
      ids.push(eventId);
      byShard.set(shard, ids);
    }
    const collections = await Promise.all([...byShard.keys()].map(async (shard) => {
      const response = await this.stub(shard).fetch(new Request(request.url, { headers: request.headers }));
      return response.ok ? await response.json() as { events?: Array<Record<string, unknown>> } : { events: [] };
    }));
    const events = collections.flatMap((collection) => collection.events ?? [])
      .filter((event) => typeof event.id === 'string' && this.index.shards[event.id]);
    return Response.json({
      currentEventId: this.index.currentId,
      events: events.map((event) => ({ ...event, isCurrent: event.id === this.index.currentId })),
    }, { headers: { 'cache-control': 'no-store' } });
  }

  private eventIdFor(path: string): string | null {
    const host = /^\/api\/host\/events\/([^/]+)/u.exec(path)?.[1];
    if (host && host !== 'current') return decodeURIComponent(host);
    const audience = /^\/api\/events\/([^/]+)/u.exec(path)?.[1];
    if (audience && audience !== 'current') return decodeURIComponent(audience);
    return null;
  }

  private stub(shard: string) {
    const namespace = shard === LEGACY_SHARD ? this.env.ARENA : this.env.EVENT_SHARD;
    const name = shard === LEGACY_SHARD ? 'global' : shard;
    return namespace.get(namespace.idFromName(name));
  }

  private normalizePath(path: string): string {
    if (path === '/debate-arena/health') return '/health';
    return path.startsWith('/debate-arena/api/') ? path.slice('/debate-arena'.length) : path;
  }

  private internalHostHeaders(): Headers {
    return new Headers({
      'x-debate-host-authorized': '1',
      'x-debate-internal-auth': this.env.DEBATE_SERVICE_TOKEN,
    });
  }

  private async persist(): Promise<void> { await this.state.storage.put(COORDINATOR_KEY, this.index); }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const id = env.COORDINATOR.idFromName('current-index');
    return env.COORDINATOR.get(id).fetch(request);
  },
};
