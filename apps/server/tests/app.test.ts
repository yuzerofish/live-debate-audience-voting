import type { AddressInfo } from 'node:net';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from '../src/app.js';

const HOST_HEADERS = { 'x-host-key': 'demo-host' };

describe('Fastify and Socket.IO integration', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length) await closers.pop()?.();
  });

  it('只读快照不创建身份，显式加入后返回按浏览器身份定制的权威快照', async () => {
    const { app } = await buildServer();
    closers.push(() => app.close());
    const token = 'browser-token-api-0001';

    const current = await app.inject({
      method: 'GET',
      url: '/api/events/current',
      headers: { 'x-device-token': token },
    });
    expect(current.statusCode).toBe(200);
    expect(current.json()).toMatchObject({
      snapshot: {
        event: { id: 'demo', stage: 'lobby' },
        counts: { affirmative: 0, negative: 0, undecided: 0 },
        audience: { stance: 'undecided' },
      },
    });
    const joined = await app.inject({
      method: 'POST', url: '/api/events/demo/join', headers: { 'x-device-token': token }, payload: {},
    });
    expect(joined.json()).toMatchObject({
      deviceToken: token,
      snapshot: { counts: { undecided: 1 }, audience: { stance: 'undecided' } },
    });

    const unauthorized = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      payload: { stage: 'initial' },
    });
    expect(unauthorized.statusCode).toBe(401);

    const missingVersion = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'opening' },
    });
    expect(missingVersion.statusCode).toBe(400);
    expect(missingVersion.json().error.code).toBe('INVALID_EXPECTED_VERSION');

    const opening = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'opening', expectedVersion: await hostEventVersion(app, 'demo') },
    });
    expect(opening.json().snapshot.event.stage).toBe('opening');

    const opened = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'initial', expectedVersion: await hostEventVersion(app, 'demo') },
    });
    expect(opened.json().snapshot.event.stage).toBe('initial');

    const voted = await app.inject({
      method: 'POST',
      url: '/api/events/demo/stance',
      headers: { 'x-device-token': token },
      payload: { target: 'affirmative', idempotencyKey: 'api-vote-1' },
    });
    expect(voted.statusCode).toBe(200);
    expect(voted.json()).toMatchObject({
      vote: { changed: true, stance: 'affirmative' },
      snapshot: {
        counts: { affirmative: 1, undecided: 0 },
        audience: { stance: 'affirmative' },
      },
    });

    const barrage = await app.inject({
      method: 'POST',
      url: '/api/events/demo/barrages',
      headers: { 'x-device-token': token },
      payload: { content: '正方这句说到点上了' },
    });
    expect(barrage.statusCode).toBe(200);
    expect(barrage.json().snapshot.barrages[0]).toMatchObject({
      content: '正方这句说到点上了',
      side: 'affirmative',
      status: 'visible',
    });
  });

  it('将阶段变化通过指定 Socket 事件与 state:snapshot 广播', async () => {
    const { app } = await buildServer();
    await app.listen({ host: '127.0.0.1', port: 0 });
    closers.push(() => app.close());
    const address = app.server.address() as AddressInfo;
    const client = createClient(`http://127.0.0.1:${address.port}`, {
      transports: ['websocket'],
      auth: { deviceToken: 'browser-token-socket-0001' },
    });
    closers.push(async () => {
      client.disconnect();
    });

    await waitForEvent(client, 'event:snapshot');
    const openingChanged = waitForEvent(client, 'stage:changed');
    await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'opening', expectedVersion: await hostEventVersion(app, 'demo') },
    });
    await openingChanged;
    const stageChanged = waitForEvent(client, 'stage:changed');
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/stage',
      headers: HOST_HEADERS,
      payload: { stage: 'initial', expectedVersion: await hostEventVersion(app, 'demo') },
    });
    expect(response.statusCode).toBe(200);

    const eventPayload = (await stageChanged) as { snapshot: { event: { stage: string } } };
    expect(eventPayload.snapshot.event.stage).toBe('initial');

    const configuredEvent = waitForEvent(client, 'event:configured');
    const configured = await app.inject({
      method: 'PATCH',
      url: '/api/events/demo/config',
      headers: HOST_HEADERS,
      payload: { topic: 'AI 会让我们变得更善于表达吗？' },
    });
    expect(configured.statusCode).toBe(200);
    expect(configured.json().snapshot.event).toMatchObject({
      title: 'AI 会让我们变得更善于表达吗？',
      topic: 'AI 会让我们变得更善于表达吗？',
    });
    const configuredPayload = (await configuredEvent) as { snapshot: { event: { topic: string } } };
    expect(configuredPayload.snapshot.event.topic).toBe('AI 会让我们变得更善于表达吗？');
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

async function hostEventVersion(app: Awaited<ReturnType<typeof buildServer>>['app'], eventId: string): Promise<number> {
  const response = await app.inject({
    method: 'GET',
    url: `/api/host/events/${eventId}`,
    headers: HOST_HEADERS,
  });
  return response.json().snapshot.version as number;
}
