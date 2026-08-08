import fastifyCors from '@fastify/cors';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { DomainError } from './domain/errors.js';
import type { EventPhase, PublicParticipant, SpeakerRecord, Stance } from './domain/types.js';
import { toLiveSnapshot } from './presentation/live-snapshot.js';
import { InMemoryEventRepository } from './repositories/in-memory-event-repository.js';
import { createSeedEvent, DebateService, type DebateServiceOptions } from './services/debate-service.js';

export interface BuildServerOptions extends DebateServiceOptions {
  hostKey?: string;
  logger?: boolean;
  seed?: boolean;
}

interface SocketContext {
  eventId: string;
  token: string;
  audience: PublicParticipant;
}

type Ack = (response: unknown) => void;

function recordBody(body: unknown): Record<string, unknown> {
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

function stringValue(body: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    if (typeof body[key] === 'string') return body[key];
  }
  return undefined;
}

function requiredString(body: Record<string, unknown>, ...keys: string[]): string {
  const value = stringValue(body, ...keys);
  if (!value) throw new DomainError('INVALID_REQUEST', `缺少字段 ${keys[0]}`, 400);
  return value;
}

function deviceToken(request: FastifyRequest, body?: Record<string, unknown>): string | undefined {
  const header = request.headers['x-device-token'];
  if (typeof header === 'string') return header;
  return body ? stringValue(body, 'deviceToken', 'token') : undefined;
}

function committedStance(value: unknown): Stance {
  if (value !== 'affirmative' && value !== 'negative') {
    throw new DomainError('INVALID_STANCE', '立场必须为 affirmative 或 negative', 400);
  }
  return value;
}

function clientStageToPhase(stage: unknown): EventPhase {
  const mapping: Record<string, EventPhase> = {
    opening: 'opening',
    initial: 'initial_voting',
    initial_voting: 'initial_voting',
    debate: 'debating',
    debating: 'debating',
  };
  const phase = typeof stage === 'string' ? mapping[stage] : undefined;
  if (!phase) throw new DomainError('INVALID_STAGE', '通用阶段接口仅支持开场、开放初始站队或锁定进入辩论', 400);
  return phase;
}

function errorPayload(error: unknown) {
  if (error instanceof DomainError) {
    return {
      statusCode: error.statusCode,
      body: { error: { code: error.code, message: error.message, details: error.details } },
    };
  }
  const message = error instanceof Error ? error.message : '未知服务端错误';
  return { statusCode: 500, body: { error: { code: 'INTERNAL_ERROR', message } } };
}

export async function buildServer(options: BuildServerOptions = {}): Promise<{
  app: FastifyInstance;
  io: SocketIOServer;
  service: DebateService;
}> {
  const app = Fastify({ logger: options.logger ?? false });
  await app.register(fastifyCors, { origin: true, credentials: true });

  const repository = new InMemoryEventRepository();
  const service = new DebateService(repository, options);
  if (options.seed ?? true) await repository.add(createSeedEvent(options.clock));

  const io = new SocketIOServer(app.server, {
    cors: { origin: true, credentials: true },
    transports: ['websocket', 'polling'],
  });
  const hostKey = options.hostKey ?? 'demo-host';

  const requireHost = async (request: FastifyRequest) => {
    if (request.headers['x-host-key'] !== hostKey) {
      throw new DomainError('HOST_UNAUTHORIZED', '主持人密钥无效', 401);
    }
  };

  function response(snapshot: Awaited<ReturnType<DebateService['getSnapshot']>>, participant?: PublicParticipant) {
    return { snapshot: toLiveSnapshot(snapshot, participant) };
  }

  service.onMutation((notice) => {
    for (const socket of io.sockets.sockets.values()) {
      const context = socket.data.context as SocketContext | undefined;
      if (!context || context.eventId !== notice.eventId) continue;
      if (notice.name === 'vote:changed') {
        const vote = notice.payload as { participantId?: string; stance?: Stance };
        if (vote.participantId === context.audience.id && vote.stance) {
          context.audience = { ...context.audience, currentStance: vote.stance };
        }
      }
      if (notice.name === 'participant:muted') {
        const mutation = notice.payload as { participantId?: string; muted?: boolean };
        if (mutation.participantId === context.audience.id && typeof mutation.muted === 'boolean') {
          context.audience = { ...context.audience, muted: mutation.muted };
        }
      }
      const payload = { data: notice.payload, snapshot: toLiveSnapshot(notice.snapshot, context.audience) };
      socket.emit(notice.name, payload);
      socket.emit('state:snapshot', payload);
    }
  });

  app.setErrorHandler((error, _request, reply) => {
    const payload = errorPayload(error);
    void reply.status(payload.statusCode).send(payload.body);
  });

  app.get('/health', async () => ({ ok: true }));

  app.get('/api/events/current', async (request) => {
    const eventId = await service.currentEventId();
    const joined = await service.join(eventId, deviceToken(request));
    return { ...response(joined.snapshot, joined.participant), deviceToken: joined.token };
  });

  app.get<{ Params: { eventId: string } }>('/api/events/:eventId', async (request) => {
    const joined = await service.join(request.params.eventId, deviceToken(request));
    return { ...response(joined.snapshot, joined.participant), deviceToken: joined.token };
  });

  app.get<{ Params: { eventId: string } }>('/api/events/:eventId/snapshot', async (request) => {
    const joined = await service.join(request.params.eventId, deviceToken(request));
    return { ...response(joined.snapshot, joined.participant), deviceToken: joined.token };
  });

  app.post<{ Params: { eventId: string } }>('/api/events/:eventId/join', async (request) => {
    const body = recordBody(request.body);
    const joined = await service.join(request.params.eventId, deviceToken(request, body));
    return {
      deviceToken: joined.token,
      participant: joined.participant,
      ...response(joined.snapshot, joined.participant),
    };
  });

  app.post<{ Params: { eventId: string } }>('/api/events/:eventId/stance', async (request) => {
    const body = recordBody(request.body);
    const joined = await service.join(request.params.eventId, deviceToken(request, body));
    const target = committedStance(stringValue(body, 'target', 'targetStance', 'stance'));
    const idempotencyKey = requiredString(body, 'idempotencyKey');
    const result = await service.setStance(request.params.eventId, joined.token, target, idempotencyKey);
    const participant = { ...joined.participant, currentStance: result.vote.stance };
    return { vote: result.vote, ...response(result.snapshot, participant) };
  });

  app.post<{ Params: { eventId: string } }>('/api/events/:eventId/barrages', async (request) => {
    const body = recordBody(request.body);
    const joined = await service.join(request.params.eventId, deviceToken(request, body));
    const result = await service.sendBarrage(
      request.params.eventId,
      joined.token,
      requiredString(body, 'content'),
    );
    return { barrage: result.barrage, ...response(result.snapshot, joined.participant) };
  });

  app.patch<{ Params: { eventId: string } }>(
    '/api/events/:eventId/stage',
    { preHandler: requireHost },
    async (request) => {
      const body = recordBody(request.body);
      const snapshot = await service.setStage(
        request.params.eventId,
        clientStageToPhase(body.stage ?? body.phase),
      );
      return response(snapshot);
    },
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/opening/start',
    { preHandler: requireHost },
    async (request) => response(await service.startOpening(request.params.eventId)),
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/initial/open',
    { preHandler: requireHost },
    async (request) => response(await service.openInitialVoting(request.params.eventId)),
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/initial/lock',
    { preHandler: requireHost },
    async (request) => response(await service.lockInitialVoting(request.params.eventId)),
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/rounds/start',
    { preHandler: requireHost },
    async (request) => {
      const body = recordBody(request.body);
      const snapshot = await service.startRound(request.params.eventId, {
        speakerName: requiredString(body, 'speaker', 'speakerName'),
        speakerSide: committedStance(stringValue(body, 'side', 'speakerSide')),
      });
      return response(snapshot);
    },
  );

  app.put<{ Params: { eventId: string } }>(
    '/api/events/:eventId/speakers',
    { preHandler: requireHost },
    async (request) => {
      const body = recordBody(request.body);
      if (!Array.isArray(body.speakers)) throw new DomainError('INVALID_REQUEST', '缺少参赛者名单', 400);
      const speakers = body.speakers.map((raw) => {
        const item = recordBody(raw);
        return {
          id: requiredString(item, 'id'),
          name: requiredString(item, 'name'),
          side: committedStance(item.side),
        } satisfies SpeakerRecord;
      });
      return response(await service.configureSpeakers(request.params.eventId, speakers));
    },
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/rounds/end',
    { preHandler: requireHost },
    async (request) => response(await service.endRound(request.params.eventId)),
  );

  app.delete<{ Params: { eventId: string; barrageId: string } }>(
    '/api/events/:eventId/barrages/:barrageId',
    { preHandler: requireHost },
    async (request) => response(await service.deleteBarrage(request.params.eventId, request.params.barrageId)),
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/moderation/ban',
    { preHandler: requireHost },
    async (request) => {
      const body = recordBody(request.body);
      const snapshot = await service.setMutedByNickname(
        request.params.eventId,
        requiredString(body, 'nickname'),
        true,
      );
      return response(snapshot);
    },
  );

  app.post<{ Params: { eventId: string; participantId: string } }>(
    '/api/events/:eventId/participants/:participantId/mute',
    { preHandler: requireHost },
    async (request) => {
      const body = recordBody(request.body);
      const snapshot = await service.setMuted(
        request.params.eventId,
        request.params.participantId,
        body.muted !== false,
      );
      return response(snapshot);
    },
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/ending/start',
    { preHandler: requireHost },
    async (request) => response(await service.startEnding(request.params.eventId)),
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/ending/undo',
    { preHandler: requireHost },
    async (request) => response(await service.undoEnding(request.params.eventId)),
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/ending/finalize',
    { preHandler: requireHost },
    async (request) => response(await service.finalizeEnding(request.params.eventId)),
  );

  app.patch<{ Params: { eventId: string } }>(
    '/api/events/:eventId/config',
    { preHandler: requireHost },
    async (request) => {
      const body = recordBody(request.body);
      return response(
        await service.configureEvent(request.params.eventId, {
          topic: requiredString(body, 'topic'),
        }),
      );
    },
  );

  const closeEventHandler = async (request: FastifyRequest<{ Params: { eventId: string } }>) =>
    response(await service.closeEvent(request.params.eventId));

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/close',
    { preHandler: requireHost },
    closeEventHandler,
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/ending/close',
    { preHandler: requireHost },
    closeEventHandler,
  );

  async function prepareSocket(socket: Socket): Promise<SocketContext> {
    const suppliedToken =
      typeof socket.handshake.auth.deviceToken === 'string'
        ? socket.handshake.auth.deviceToken
        : typeof socket.handshake.headers['x-device-token'] === 'string'
          ? socket.handshake.headers['x-device-token']
          : undefined;
    const eventId =
      typeof socket.handshake.auth.eventId === 'string'
        ? socket.handshake.auth.eventId
        : await service.currentEventId();
    const joined = await service.join(eventId, suppliedToken);
    const context = { eventId, token: joined.token, audience: joined.participant };
    socket.data.context = context;
    await socket.join(`event:${eventId}`);
    await service.setPresence(eventId, joined.token, socket.id, true);
    const connectedSnapshot = await service.getSnapshot(eventId);
    socket.emit('state:snapshot', { snapshot: toLiveSnapshot(connectedSnapshot, joined.participant) });
    socket.emit('event:snapshot', { snapshot: toLiveSnapshot(connectedSnapshot, joined.participant) });
    return context;
  }

  async function socketCommand(socket: Socket, ack: Ack | undefined, operation: () => Promise<unknown>) {
    try {
      const result = await operation();
      ack?.({ ok: true, ...((result && typeof result === 'object' ? result : { data: result }) as object) });
    } catch (error) {
      const payload = errorPayload(error);
      ack?.({ ok: false, ...payload.body });
      socket.emit('command:error', payload.body);
    }
  }

  io.on('connection', (socket) => {
    void prepareSocket(socket)
      .then((context) => {
        socket.on('vote:set', (raw: unknown, ack?: Ack) => {
          void socketCommand(socket, ack, async () => {
            const body = recordBody(raw);
            const result = await service.setStance(
              context.eventId,
              context.token,
              committedStance(stringValue(body, 'target', 'targetStance', 'stance')),
              requiredString(body, 'idempotencyKey'),
            );
            context.audience = { ...context.audience, currentStance: result.vote.stance };
            return { vote: result.vote, snapshot: toLiveSnapshot(result.snapshot, context.audience) };
          });
        });

        socket.on('barrage:send', (raw: unknown, ack?: Ack) => {
          void socketCommand(socket, ack, async () => {
            const body = recordBody(raw);
            const result = await service.sendBarrage(
              context.eventId,
              context.token,
              requiredString(body, 'content'),
            );
            return { barrage: result.barrage, snapshot: toLiveSnapshot(result.snapshot, context.audience) };
          });
        });
      })
      .catch((error) => {
        socket.emit('command:error', errorPayload(error).body);
        socket.disconnect(true);
      });

    socket.on('disconnect', () => {
      const context = socket.data.context as SocketContext | undefined;
      if (context) void service.setPresence(context.eventId, context.token, socket.id, false).catch(() => undefined);
    });
  });

  app.addHook('onClose', async () => {
    service.close();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  });

  return { app, io, service };
}
