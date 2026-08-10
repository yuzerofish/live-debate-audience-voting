import type { AddressInfo } from 'node:net';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from '../src/app.js';

const HOST_HEADERS = { 'x-host-key': 'demo-host' };

describe('host activity management and barrage contract', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length) await closers.pop()?.();
  });

  it('creates, lists and activates isolated activities behind host authentication', async () => {
    const { app } = await buildServer();
    closers.push(() => app.close());

    const unauthorized = await app.inject({ method: 'GET', url: '/api/host/events' });
    expect(unauthorized.statusCode).toBe(401);

    const hostCurrent = await app.inject({
      method: 'GET',
      url: '/api/host/events/current',
      headers: HOST_HEADERS,
    });
    expect(hostCurrent.statusCode).toBe(200);
    expect(hostCurrent.json()).not.toHaveProperty('deviceToken');
    expect(hostCurrent.json().snapshot.counts).toMatchObject({
      affirmative: 0,
      negative: 0,
      undecided: 0,
      online: 0,
    });

    const created = await app.inject({
      method: 'POST',
      url: '/api/host/events',
      headers: HOST_HEADERS,
      payload: {
        title: '第二场观点擂台',
        topic: 'AI 会让现场表达变得更真诚吗？',
      },
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json();
    const newEventId = createdBody.snapshot.event.id as string;
    expect(newEventId).not.toBe('demo');
    expect(createdBody).toMatchObject({
      currentEventId: newEventId,
      snapshot: {
        event: {
          id: newEventId,
          seriesName: '第二场观点擂台',
          stage: 'lobby',
        },
        counts: { undecided: 0, online: 0 },
      },
    });
    expect(createdBody.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'demo', isCurrent: false }),
      expect.objectContaining({ id: newEventId, isCurrent: true, participantCount: 0 }),
    ]));

    const activated = await app.inject({
      method: 'POST',
      url: '/api/host/events/demo/activate',
      headers: HOST_HEADERS,
    });
    expect(activated.statusCode).toBe(200);
    expect(activated.json()).toMatchObject({
      currentEventId: 'demo',
      snapshot: { event: { id: 'demo', stage: 'lobby' } },
    });
  });

  it('supports creating the first event from an empty host collection', async () => {
    const { app } = await buildServer({ seed: false });
    closers.push(() => app.close());
    const empty = await app.inject({ method: 'GET', url: '/api/host/events', headers: HOST_HEADERS });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({ currentEventId: null, events: [] });

    const created = await app.inject({
      method: 'POST',
      url: '/api/host/events',
      headers: HOST_HEADERS,
      payload: { title: '第一场', topic: '第一场活动能否从空状态直接创建？' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      currentEventId: created.json().snapshot.event.id,
      snapshot: { event: { seriesName: '第一场', stage: 'lobby' } },
    });
  });

  it('allows direct preparation-stage selection and locks rollback after debate begins', async () => {
    const { app, service } = await buildServer();
    closers.push(() => app.close());

    const initial = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'initial', expectedVersion: await hostEventVersion(app, 'demo') },
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json().snapshot.event.stage).toBe('initial');

    await app.inject({
      method: 'GET',
      url: '/api/events/current',
      headers: { 'x-device-token': 'stage-selection-audience-0001' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/events/demo/stance',
      headers: { 'x-device-token': 'stage-selection-audience-0001' },
      payload: { target: 'affirmative', idempotencyKey: 'stage-selection-vote' },
    });

    const opening = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'opening', expectedVersion: await hostEventVersion(app, 'demo') },
    });
    expect(opening.statusCode).toBe(200);
    expect(opening.json().snapshot.event.stage).toBe('opening');

    const debate = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'debate', expectedVersion: await hostEventVersion(app, 'demo') },
    });
    expect(debate.statusCode).toBe(200);
    expect(debate.json().snapshot.event.stage).toBe('debate');
    expect((await service.getSnapshot('demo')).initialSnapshot).toMatchObject({
      counts: { affirmative: 1, negative: 0, uncommitted: 0 },
    });

    const rollback = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'opening', expectedVersion: await hostEventVersion(app, 'demo') },
    });
    expect(rollback.statusCode).toBe(409);
    expect((await service.getSnapshot('demo')).event.phase).toBe('debating');
  });

  it('keeps host and screen sockets out of audience counts and announces activation globally', async () => {
    const { app, service } = await buildServer();
    await app.listen({ host: '127.0.0.1', port: 0 });
    closers.push(() => app.close());
    const address = app.server.address() as AddressInfo;

    const clients = (['host', 'screen'] as const).map((role) => createClient(`http://127.0.0.1:${address.port}`, {
      autoConnect: false,
      transports: ['websocket'],
      auth: {
        role,
        eventId: 'demo',
        deviceToken: `${role}-socket-token-0001`,
        ...(role === 'host' ? { hostKey: 'demo-host' } : {}),
      },
    }));
    closers.push(async () => clients.forEach((client) => client.disconnect()));

    await Promise.all(clients.map(async (client) => {
      const connected = waitForEvent(client, 'event:snapshot');
      client.connect();
      await connected;
    }));

    const authority = await service.getSnapshot('demo');
    expect(authority.counts.total).toBe(0);
    expect(authority.onlineCount).toBe(0);
    expect(authority.event.version).toBe(1);

    const activationNotices = clients.map((client) => waitForEvent(client, 'activity:activated'));
    const created = await app.inject({
      method: 'POST',
      url: '/api/host/events',
      headers: HOST_HEADERS,
      payload: { title: '切换测试', topic: '所有现场端都应该收到活动切换吗？' },
    });
    expect(created.statusCode).toBe(201);
    await Promise.all(activationNotices);

    const nextEventId = created.json().snapshot.event.id as string;
    const stageNotices = clients.map((client) => waitForEvent(client, 'stage:changed'));
    const stageChanged = await app.inject({
      method: 'PATCH',
      url: `/api/events/${nextEventId}/stage`,
      headers: HOST_HEADERS,
      payload: { stage: 'opening', expectedVersion: created.json().snapshot.version },
    });
    expect(stageChanged.statusCode).toBe(200);
    await Promise.all(stageNotices);
  });

  it('clears audience presence after an immediate socket disconnect', async () => {
    const { app, service } = await buildServer();
    await app.listen({ host: '127.0.0.1', port: 0 });
    closers.push(() => app.close());
    const address = app.server.address() as AddressInfo;
    const client = createClient(`http://127.0.0.1:${address.port}`, {
      autoConnect: false,
      transports: ['websocket'],
      auth: {
        role: 'audience',
        eventId: 'demo',
        deviceToken: 'quick-disconnect-audience-0001',
      },
    });
    closers.push(async () => {
      client.disconnect();
    });

    const connected = waitForEvent(client, 'connect');
    client.connect();
    await connected;
    client.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await waitForCondition(async () => (await service.getSnapshot('demo')).onlineCount === 0);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect((await service.getSnapshot('demo')).onlineCount).toBe(0);
  });

  it('validates before joining and deduplicates repeated barrage submissions', async () => {
    const { app, service } = await buildServer();
    closers.push(() => app.close());
    const token = 'barrage-contract-device-0001';

    const before = await service.getSnapshot('demo');
    const sensitive = await app.inject({
      method: 'POST',
      url: '/api/events/demo/barrages',
      headers: { 'x-device-token': token },
      payload: { content: '你去-死吧', clientMessageId: 'barrage-sensitive-0001' },
    });
    expect(sensitive.statusCode).toBe(422);
    const afterSensitive = await service.getSnapshot('demo');
    expect(afterSensitive.event.version).toBe(before.event.version);
    expect(afterSensitive.counts.total).toBe(0);
    expect(afterSensitive.barrages).toHaveLength(0);

    const first = await app.inject({
      method: 'POST',
      url: '/api/events/demo/barrages',
      headers: { 'x-device-token': token },
      payload: { content: '这轮的论点很清楚', clientMessageId: 'barrage-idempotent-0001' },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().created).toBe(true);

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/events/demo/barrages',
      headers: { 'x-device-token': token },
      payload: { content: '这轮的论点很清楚', clientMessageId: 'barrage-idempotent-0001' },
    });
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json().created).toBe(false);
    expect(duplicate.json().barrage.id).toBe(first.json().barrage.id);
    expect((await service.getSnapshot('demo')).barrages).toHaveLength(1);

    const conflict = await app.inject({
      method: 'POST',
      url: '/api/events/demo/barrages',
      headers: { 'x-device-token': token },
      payload: { content: '换一条不同内容', clientMessageId: 'barrage-idempotent-0001' },
    });
    expect(conflict.statusCode).toBe(409);
  });

  it('serializes concurrent create-and-activate responses without mixed current markers', async () => {
    const { app } = await buildServer();
    closers.push(() => app.close());

    const responses = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/host/events',
        headers: HOST_HEADERS,
        payload: { title: '并发活动 A', topic: '并发创建时响应是否保持一致？' },
      }),
      app.inject({
        method: 'POST',
        url: '/api/host/events',
        headers: HOST_HEADERS,
        payload: { title: '并发活动 B', topic: '并发创建时当前指针是否唯一？' },
      }),
    ]);

    for (const response of responses) {
      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(body.snapshot.event.id).toBe(body.currentEventId);
      expect(body.events.filter((event: { isCurrent: boolean }) => event.isCurrent)).toEqual([
        expect.objectContaining({ id: body.currentEventId }),
      ]);
    }
  });

  it('blocks activity switches while a round or ending countdown is active', async () => {
    const { app } = await buildServer({ endingDurationMs: 60_000 });
    closers.push(() => app.close());

    const created = await app.inject({
      method: 'POST',
      url: '/api/host/events',
      headers: HOST_HEADERS,
      payload: { title: '备用活动', topic: '主持人何时可以安全切换活动？' },
    });
    const targetId = created.json().snapshot.event.id as string;
    await app.inject({ method: 'POST', url: '/api/host/events/demo/activate', headers: HOST_HEADERS });
    await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'debate', expectedVersion: await hostEventVersion(app, 'demo') },
    });
    await app.inject({
      method: 'POST',
      url: '/api/events/demo/rounds/start',
      headers: HOST_HEADERS,
      payload: { speaker: '林晓棠', side: 'affirmative' },
    });

    const duringRound = await app.inject({
      method: 'POST',
      url: `/api/host/events/${targetId}/activate`,
      headers: HOST_HEADERS,
    });
    expect(duringRound.statusCode).toBe(409);
    expect(duringRound.json().error.code).toBe('ACTIVITY_SWITCH_LOCKED');

    await app.inject({ method: 'POST', url: '/api/events/demo/rounds/end', headers: HOST_HEADERS });
    await app.inject({ method: 'POST', url: '/api/events/demo/ending/start', headers: HOST_HEADERS });
    const duringEnding = await app.inject({
      method: 'POST',
      url: `/api/host/events/${targetId}/activate`,
      headers: HOST_HEADERS,
    });
    expect(duringEnding.statusCode).toBe(409);
    expect(duringEnding.json().error.code).toBe('ACTIVITY_SWITCH_LOCKED');
  });

  it('commits concurrent barrage retries exactly once and returns a deleted tombstone', async () => {
    const { app, service } = await buildServer();
    closers.push(() => app.close());
    const token = 'barrage-concurrency-device-0001';
    let createdNotices = 0;
    service.onMutation((notice) => {
      if (notice.name === 'barrage:created') createdNotices += 1;
    });
    const before = await service.getSnapshot('demo');

    const responses = await Promise.all(Array.from({ length: 20 }, () => app.inject({
      method: 'POST',
      url: '/api/events/demo/barrages',
      headers: { 'x-device-token': token },
      payload: { content: '并发重试只应落一条', clientMessageId: 'barrage-concurrent-0001' },
    })));
    expect(responses.every((response) => response.statusCode === 200)).toBe(true);
    expect(responses.filter((response) => response.json().created === true)).toHaveLength(1);
    const after = await service.getSnapshot('demo');
    expect(after.barrages).toHaveLength(1);
    expect(after.event.version).toBe(before.event.version + 1);
    expect(createdNotices).toBe(1);

    const barrageId = responses.at(0)?.json().barrage.id as string;
    await app.inject({
      method: 'DELETE',
      url: `/api/events/demo/barrages/${barrageId}`,
      headers: HOST_HEADERS,
    });
    const retryAfterDelete = await app.inject({
      method: 'POST',
      url: '/api/events/demo/barrages',
      headers: { 'x-device-token': token },
      payload: { content: '并发重试只应落一条', clientMessageId: 'barrage-concurrent-0001' },
    });
    expect(retryAfterDelete.statusCode).toBe(200);
    expect(retryAfterDelete.json()).toMatchObject({
      created: false,
      barrage: { id: barrageId },
      snapshot: { barrages: [] },
    });
    expect(retryAfterDelete.json().barrage.deletedAt).toEqual(expect.any(String));
    expect(createdNotices).toBe(1);
  });

  it('rejects stale direct-stage writes using the event version', async () => {
    const { app } = await buildServer();
    closers.push(() => app.close());
    const current = await app.inject({
      method: 'GET',
      url: '/api/host/events/current',
      headers: HOST_HEADERS,
    });
    const version = current.json().snapshot.version as number;

    const first = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'opening', expectedVersion: version },
    });
    expect(first.statusCode).toBe(200);
    const stale = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'initial', expectedVersion: version },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('EVENT_VERSION_CONFLICT');
  });
});

function waitForEvent(socket: ClientSocket, eventName: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(eventName, onEvent);
      reject(new Error(`Timed out waiting for ${eventName}`));
    }, 2_000);
    const onEvent = (payload: unknown) => {
      clearTimeout(timeout);
      resolve(payload);
    };
    socket.once(eventName, onEvent);
  });
}

async function waitForCondition(condition: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Timed out waiting for condition');
}

async function hostEventVersion(app: Awaited<ReturnType<typeof buildServer>>['app'], eventId: string): Promise<number> {
  const response = await app.inject({
    method: 'GET',
    url: `/api/host/events/${eventId}`,
    headers: HOST_HEADERS,
  });
  return response.json().snapshot.version as number;
}
