import { DomainError } from '../../server/src/domain/errors.js';
import type { EventPhase, PublicParticipant, SpeakerRecord, Stance } from '../../server/src/domain/types.js';
import { toLiveSnapshot } from '../../server/src/presentation/live-snapshot.js';
import type { DebateService } from '../../server/src/services/debate-service.js';
import { assertHostAuthorized } from './host-auth.js';
import type { DurableObjectStorage } from './runtime.js';

type JsonRecord = Record<string, unknown>;
const MAX_REQUEST_BODY_BYTES = 16 * 1024;

function recordBody(body: unknown): JsonRecord {
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as JsonRecord) : {};
}

function stringValue(body: JsonRecord, ...keys: string[]): string | undefined {
  for (const key of keys) if (typeof body[key] === 'string') return body[key];
  return undefined;
}

function requiredString(body: JsonRecord, ...keys: string[]): string {
  const value = stringValue(body, ...keys);
  if (!value) throw new DomainError('INVALID_REQUEST', `缺少字段 ${keys[0]}`, 400);
  return value;
}

function requiredInteger(body: JsonRecord, key: string): number {
  const value = body[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new DomainError('INVALID_EXPECTED_VERSION', `字段 ${key} 必须为正整数`, 400);
  }
  return value;
}

function committedStance(value: unknown): Stance {
  if (value !== 'affirmative' && value !== 'negative') {
    throw new DomainError('INVALID_STANCE', '立场必须为 affirmative 或 negative', 400);
  }
  return value;
}

function clientStageToPhase(stage: unknown): EventPhase {
  const stages: Record<string, EventPhase> = {
    lobby: 'lobby', opening: 'opening', initial: 'initial_voting', initial_voting: 'initial_voting',
    debate: 'debating', debating: 'debating',
  };
  const phase = typeof stage === 'string' ? stages[stage] : undefined;
  if (!phase) throw new DomainError('INVALID_STAGE', '通用阶段接口仅支持候场、开场、初始站队或正式辩论', 400);
  return phase;
}

function normalizePath(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === '/debate-arena/health') return '/health';
  if (path === '/debate-arena/api') return '/api';
  return path.startsWith('/debate-arena/api/') ? path.slice('/debate-arena'.length) : path;
}

function pathSegments(pathname: string): string[] {
  try {
    return normalizePath(pathname).split('/').filter(Boolean).map((value) => decodeURIComponent(value));
  } catch {
    throw new DomainError('INVALID_PATH', '请求路径编码无效', 400);
  }
}

async function requestBody(request: Request): Promise<JsonRecord> {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BODY_BYTES) {
    throw new DomainError('REQUEST_TOO_LARGE', '请求内容过大', 413);
  }
  const reader = request.body?.getReader();
  if (!reader) return {};
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_REQUEST_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new DomainError('REQUEST_TOO_LARGE', '请求内容过大', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(bytes);
  if (!text) return {};
  try {
    return recordBody(JSON.parse(text) as unknown);
  } catch {
    throw new DomainError('INVALID_JSON', '请求体必须是有效 JSON', 400);
  }
}

function deviceToken(request: Request, body?: JsonRecord): string | undefined {
  return request.headers.get('x-device-token') ?? (body ? stringValue(body, 'deviceToken', 'token') : undefined);
}

function liveResponse(snapshot: Awaited<ReturnType<DebateService['getSnapshot']>>, participant?: PublicParticipant) {
  return { snapshot: toLiveSnapshot(snapshot, participant) };
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function notFound(): never {
  throw new DomainError('ROUTE_NOT_FOUND', '请求接口不存在', 404);
}

export class RestRouter {
  private commandTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly service: DebateService,
    private readonly storage: DurableObjectStorage,
    private readonly internalServiceToken: string,
  ) {}

  async handle(request: Request): Promise<Response> {
    const method = request.method.toUpperCase();
    const parts = pathSegments(new URL(request.url).pathname);
    if (method === 'GET' && (this.isPath(parts, 'health') || this.isPath(parts, 'api', 'health'))) {
      return json({ ok: true, runtime: 'cloudflare-durable-object' });
    }
    if (this.startsWith(parts, 'api', 'host', 'events')) {
      this.requireHost(request);
      return this.handleHostEvents(method, parts, request);
    }
    if (this.startsWith(parts, 'api', 'events')) return this.handleEvents(method, parts, request);
    return notFound();
  }

  private async handleHostEvents(method: string, parts: string[], request: Request): Promise<Response> {
    if (parts.length === 3) {
      if (method === 'GET') return json(await this.service.listEvents());
      if (method === 'POST') {
        const body = await requestBody(request);
        const title = stringValue(body, 'title');
        const topic = requiredString(body, 'topic');
        return this.withCommandLock(async () => {
          const result = await this.service.createEvent(title ? { title, topic } : { topic });
          const { snapshot, ...collection } = result;
          return json({ ...collection, ...liveResponse(snapshot) }, 201);
        });
      }
      return notFound();
    }
    if (parts.length === 4 && parts[3] === 'current' && method === 'GET') {
      return json(liveResponse(await this.service.getSnapshot(await this.service.currentEventId())));
    }
    const eventId = parts[3];
    if (!eventId) return notFound();
    if (parts.length === 4 && method === 'GET') {
      return json(liveResponse(await this.service.getSnapshot(eventId)));
    }
    if (parts.length === 5 && parts[4] === 'activate' && method === 'POST') {
      return this.withCommandLock(async () => {
        const result = await this.service.activateEvent(eventId);
        const { snapshot, ...collection } = result;
        return json({ ...collection, ...liveResponse(snapshot) });
      });
    }
    return notFound();
  }

  private async handleEvents(method: string, parts: string[], request: Request): Promise<Response> {
    if (parts.length === 3 && parts[2] === 'current' && method === 'GET') {
      const eventId = await this.service.currentEventId();
      const joined = await this.service.join(eventId, deviceToken(request));
      return json({ ...liveResponse(joined.snapshot, joined.participant), deviceToken: joined.token });
    }
    if (parts.length === 4 && parts[2] === 'current' && parts[3] === 'view' && method === 'GET') {
      return json(liveResponse(await this.service.getSnapshot(await this.service.currentEventId())));
    }
    const eventId = parts[2];
    if (!eventId || eventId === 'current') return notFound();
    const tail = parts.slice(3).join('/');
    if (!tail && method === 'GET') {
      const joined = await this.service.join(eventId, deviceToken(request));
      return json({ ...liveResponse(joined.snapshot, joined.participant), deviceToken: joined.token });
    }
    if (tail === 'snapshot' && method === 'GET') {
      const joined = await this.service.join(eventId, deviceToken(request));
      return json({ ...liveResponse(joined.snapshot, joined.participant), deviceToken: joined.token });
    }
    if (tail === 'join' && method === 'POST') {
      const body = await requestBody(request);
      const joined = await this.service.join(eventId, deviceToken(request, body));
      return json({ deviceToken: joined.token, participant: joined.participant, ...liveResponse(joined.snapshot, joined.participant) });
    }
    if (tail === 'stance' && method === 'POST') {
      return this.withCommandLock(async () => {
        await this.assertCurrentEvent(eventId);
        const body = await requestBody(request);
        const joined = await this.service.join(eventId, deviceToken(request, body));
        const target = committedStance(stringValue(body, 'target', 'targetStance', 'stance'));
        const result = await this.service.setStance(eventId, joined.token, target, requiredString(body, 'idempotencyKey'));
        return json({
          vote: result.vote,
          ...liveResponse(result.snapshot, { ...joined.participant, currentStance: result.vote.stance }),
        });
      });
    }
    if (tail === 'barrages' && method === 'POST') {
      return this.withCommandLock(async () => {
        await this.assertCurrentEvent(eventId);
        await this.assertBarrageOpen(eventId);
        const body = await requestBody(request);
        const result = await this.service.submitBarrage(
          eventId,
          deviceToken(request, body),
          requiredString(body, 'content'),
          stringValue(body, 'clientMessageId', 'idempotencyKey'),
        );
        return json({
          barrage: result.barrage, created: result.created, deviceToken: result.token,
          ...liveResponse(result.snapshot, result.participant),
        });
      });
    }
    return this.withCommandLock(() => this.handleHostMutation(method, parts, eventId, tail, request));
  }

  private async handleHostMutation(
    method: string, parts: string[], eventId: string, tail: string, request: Request,
  ): Promise<Response> {
    this.requireHost(request);
    if (tail === 'stage' && method === 'PATCH') {
      const body = await requestBody(request);
      return json(liveResponse(await this.service.setStage(
        eventId, clientStageToPhase(body.stage ?? body.phase), requiredInteger(body, 'expectedVersion'),
      )));
    }
    if (tail === 'opening/start' && method === 'POST') return json(liveResponse(await this.service.startOpening(eventId)));
    if (tail === 'initial/open' && method === 'POST') return json(liveResponse(await this.service.openInitialVoting(eventId)));
    if (tail === 'initial/lock' && method === 'POST') return json(liveResponse(await this.service.lockInitialVoting(eventId)));
    if (tail === 'rounds/start' && method === 'POST') {
      const body = await requestBody(request);
      return json(liveResponse(await this.service.startRound(eventId, {
        speakerName: requiredString(body, 'speaker', 'speakerName'),
        speakerSide: committedStance(stringValue(body, 'side', 'speakerSide')),
      })));
    }
    if (tail === 'speakers' && method === 'PUT') {
      const body = await requestBody(request);
      if (!Array.isArray(body.speakers)) throw new DomainError('INVALID_REQUEST', '缺少参赛者名单', 400);
      const speakers = body.speakers.map((raw) => {
        const item = recordBody(raw);
        return {
          id: requiredString(item, 'id'), name: requiredString(item, 'name'), side: committedStance(item.side),
        } satisfies SpeakerRecord;
      });
      return json(liveResponse(await this.service.configureSpeakers(eventId, speakers)));
    }
    if (tail === 'rounds/end' && method === 'POST') return json(liveResponse(await this.service.endRound(eventId)));
    if (parts.length === 5 && parts[3] === 'barrages' && method === 'DELETE') {
      return json(liveResponse(await this.service.deleteBarrage(eventId, parts[4]!)));
    }
    if (tail === 'moderation/ban' && method === 'POST') {
      const body = await requestBody(request);
      return json(liveResponse(await this.service.setMutedByNickname(eventId, requiredString(body, 'nickname'), true)));
    }
    if (parts.length === 6 && parts[3] === 'participants' && parts[5] === 'mute' && method === 'POST') {
      const body = await requestBody(request);
      return json(liveResponse(await this.service.setMuted(eventId, parts[4]!, body.muted !== false)));
    }
    if (tail === 'ending/start' && method === 'POST') {
      const snapshot = await this.service.startEnding(eventId);
      if (snapshot.ending) await this.storage.setAlarm(new Date(snapshot.ending.deadlineAt));
      return json(liveResponse(snapshot));
    }
    if (tail === 'ending/undo' && method === 'POST') {
      const snapshot = await this.service.undoEnding(eventId);
      await this.storage.deleteAlarm();
      return json(liveResponse(snapshot));
    }
    if (tail === 'ending/finalize' && method === 'POST') {
      const snapshot = await this.service.finalizeEnding(eventId);
      await this.storage.deleteAlarm();
      return json(liveResponse(snapshot));
    }
    if (tail === 'config' && method === 'PATCH') {
      const body = await requestBody(request);
      return json(liveResponse(await this.service.configureEvent(eventId, { topic: requiredString(body, 'topic') })));
    }
    if ((tail === 'close' || tail === 'ending/close') && method === 'POST') {
      return json(liveResponse(await this.service.closeEvent(eventId)));
    }
    return notFound();
  }

  private requireHost(request: Request): void {
    assertHostAuthorized(request, this.internalServiceToken);
  }

  private async assertCurrentEvent(eventId: string): Promise<void> {
    if (await this.service.currentEventId() !== eventId) {
      throw new DomainError('EVENT_NOT_CURRENT', '活动已切换，请刷新后重试', 409);
    }
  }

  private async assertBarrageOpen(eventId: string): Promise<void> {
    const { event } = await this.service.getSnapshot(eventId);
    if (event.phase === 'debating') return;
    if (event.phase === 'lobby' || event.phase === 'opening' || event.phase === 'initial_voting') {
      throw new DomainError('BARRAGE_NOT_OPEN', '正式辩论开始后才能发送弹幕', 409);
    }
    throw new DomainError('BARRAGE_CLOSED', '当前活动的弹幕通道已关闭', 409);
  }

  private async withCommandLock<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.commandTail.then(operation, operation);
    this.commandTail = result.then(() => undefined, () => undefined);
    return result;
  }

  private startsWith(parts: readonly string[], ...prefix: string[]): boolean {
    return prefix.every((part, index) => parts[index] === part);
  }

  private isPath(parts: readonly string[], ...path: string[]): boolean {
    return parts.length === path.length && path.every((part, index) => parts[index] === part);
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof DomainError) {
    const details = error.details ? { details: error.details } : {};
    return json({ error: { code: error.code, message: error.message, ...details } }, error.statusCode);
  }
  const message = error instanceof Error ? error.message : '未知服务端错误';
  return json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
}
