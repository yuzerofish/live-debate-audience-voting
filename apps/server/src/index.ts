import { buildServer } from './app.js';

const port = Number.parseInt(process.env.PORT ?? '3000', 10);
const host = process.env.HOST ?? '127.0.0.1';

const { app } = await buildServer({
  hostKey: process.env.HOST_KEY ?? 'demo-host',
  logger: process.env.NODE_ENV !== 'test',
});

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
