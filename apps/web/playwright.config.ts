import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 60_000,
  use: {
    baseURL: process.env.PREVIEW_URL ?? 'http://127.0.0.1:4174/debate-arena/',
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  reporter: 'line',
});
