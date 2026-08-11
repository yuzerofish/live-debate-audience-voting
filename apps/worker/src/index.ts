import { createSeedEvent, DebateService } from '../../server/src/services/debate-service.js';
import { DurableEventRepository } from './durable-event-repository.js';
import { errorResponse, RestRouter } from './router.js';
import type { DurableObjectState, Env } from './runtime.js';

export class DebateArena {
  private readonly repository: DurableEventRepository;
  private readonly service: DebateService;
  private readonly router: RestRouter;
  private readonly ready: Promise<void>;

  constructor(private readonly state: DurableObjectState, env: Env) {
    this.repository = new DurableEventRepository(state.storage);
    this.service = new DebateService(this.repository, {
      barrageHistoryLimit: 300,
      participantLimit: 400,
      presenceGraceMs: 15_000,
      stanceIdempotencyLimit: 2_000,
    });
    this.router = new RestRouter(this.service, state.storage, env.DEBATE_SERVICE_TOKEN || '');
    this.ready = state.blockConcurrencyWhile(async () => {
      await this.repository.initialize();
      if (!(await this.repository.findCurrentId())) {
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const id = env.ARENA.idFromName('global');
    return env.ARENA.get(id).fetch(request);
  },
};
