import { expect, test, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { getMockSnapshot } from '../../src/data/mock';

const screenshotRoot = resolve(process.cwd(), '../../artifacts/seo-validation');
const localeStorageKey = 'live-debate-locale';

test.beforeAll(async () => {
  await mkdir(screenshotRoot, { recursive: true });
});

async function startInChinese(page: Page): Promise<void> {
  await page.addInitScript(([key, locale]) => {
    if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, locale);
  }, [localeStorageKey, 'zh-CN']);
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
}

function collectRuntimeFailures(page: Page): {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  badResponses: string[];
} {
  const failures = {
    consoleErrors: [] as string[],
    pageErrors: [] as string[],
    failedRequests: [] as string[],
    badResponses: [] as string[],
  };
  page.on('console', (message) => {
    if (message.type() === 'error') failures.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => failures.pageErrors.push(error.message));
  page.on('requestfailed', (request) => failures.failedRequests.push(`${request.method()} ${request.url()}`));
  page.on('response', (response) => {
    if (response.status() >= 400 && /^https?:/.test(response.url())) {
      failures.badResponses.push(`${response.status()} ${response.url()}`);
    }
  });
  return failures;
}

function expectNoRuntimeFailures(failures: ReturnType<typeof collectRuntimeFailures>): void {
  expect(failures.pageErrors).toEqual([]);
  expect(failures.consoleErrors).toEqual([]);
  expect(failures.failedRequests).toEqual([]);
  expect(failures.badResponses).toEqual([]);
}

test('home and about preserve current UI while exposing localized SEO content', async ({ page }) => {
  await startInChinese(page);
  const failures = collectRuntimeFailures(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto('./', { waitUntil: 'networkidle' });
  await expect(page).toHaveTitle('观点擂台｜现场辩论实时投票与观众互动系统');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /扫码参与并实时改票/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow, max-image-preview:large');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://yusually.it.com/debate-arena/');
  await expect(page.locator('#poster-home-title')).toContainText('观点');
  await expect(page.locator('.product-overview')).toBeVisible();
  await expect(page.locator('.product-overview__features article')).toHaveCount(4);
  await expect(page.getByRole('link', { name: /GitHub/ })).toHaveAttribute('href', 'https://github.com/yuzerofish/live-debate-audience-voting');
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: resolve(screenshotRoot, 'home-desktop-1440x900.png'), fullPage: true });

  await page.locator('.language-switch button[lang="en"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Guandian Arena | Live Debate Audience Voting');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /source-available live debate voting system/);
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_US');
  await expect(page.locator('meta[property="og:locale:alternate"]')).toHaveAttribute('content', 'zh_CN');
  await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute('content', 'Guandian Arena brand mark');
  await expect(page.locator('#poster-home-title')).toContainText('Opinion');

  await page.goto('./about/', { waitUntil: 'networkidle' });
  await expect(page).toHaveTitle('Product Guide and FAQ | Guandian Arena');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://yusually.it.com/debate-arena/about/');
  await expect(page.locator('.about-card--repository')).toContainText('SOURCE AVAILABLE');
  await expect(page.locator('.faq-list details')).toHaveCount(10);
  const secondQuestion = page.locator('.faq-list details').nth(1);
  await secondQuestion.locator('summary').click();
  await expect(secondQuestion).toHaveAttribute('open', '');
  await expect(page.locator('.about-support-qr img')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: resolve(screenshotRoot, 'about-desktop-1440x900.png'), fullPage: true });

  expectNoRuntimeFailures(failures);
});

test('support and public pages remain usable at mobile width', async ({ page }) => {
  await startInChinese(page);
  const failures = collectRuntimeFailures(page);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('./', { waitUntil: 'networkidle' });
  await expect(page.locator('#poster-home-title')).toBeVisible();
  await expect(page.locator('.product-overview')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: resolve(screenshotRoot, 'home-mobile-390x844.png'), fullPage: true });

  await page.goto('./about/', { waitUntil: 'networkidle' });
  await expect(page.locator('.about-topbar nav')).toBeVisible();
  await expect(page.locator('.faq-list')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: resolve(screenshotRoot, 'about-mobile-390x844.png'), fullPage: true });

  await page.goto('./support/', { waitUntil: 'networkidle' });
  await expect(page).toHaveTitle('支持与合作｜观点擂台');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow, noarchive');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://yusually.it.com/debate-arena/support/');
  await expect(page.locator('#support-title')).toBeVisible();
  await expect(page.locator('.support-qr-stage img')).toBeVisible();
  await expect(page.locator('.support-token-note')).toContainText('公开 Demo');
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: resolve(screenshotRoot, 'support-mobile-390x844.png'), fullPage: true });

  expectNoRuntimeFailures(failures);
});

test('direct live routes remain usable and explicitly noindex', async ({ page }) => {
  await startInChinese(page);
  const failures = collectRuntimeFailures(page);

  for (const route of ['screen', 'audience', 'host']) {
    await page.goto(`./${route}/?mock=1`, { waitUntil: 'networkidle' });
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow, noarchive');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://yusually.it.com/debate-arena/${route}/`);
    await expect(page.locator('main')).toBeVisible();
  }

  expectNoRuntimeFailures(failures);
});

test('prerendered HTML is meaningful without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();

  await page.goto('./', { waitUntil: 'networkidle' });
  await expect(page.locator('.seo-static-page')).toBeVisible();
  await expect(page.locator('main h1')).toHaveText('观点擂台');
  await expect(page.locator('section[lang="en"]')).toContainText('Let an audience take a side');

  await page.goto('./about/', { waitUntil: 'networkidle' });
  await expect(page.locator('.seo-static-page')).toBeVisible();
  await expect(page.locator('section[lang="zh-CN"] h3')).toHaveCount(10);
  await expect(page.locator('section[lang="en"] h3')).toHaveCount(10);
  await expect(page.locator('main')).toContainText('仓库当前没有附加开源许可证');

  await context.close();
});

test('crawler control files are published for the production subpath', async ({ request, baseURL }) => {
  const robots = await request.get(new URL('robots.txt', baseURL).toString());
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain('Sitemap: https://yusually.it.com/debate-arena/sitemap.xml');

  const sitemap = await request.get(new URL('sitemap.xml', baseURL).toString());
  expect(sitemap.status()).toBe(200);
  const xml = await sitemap.text();
  expect(xml).toContain('https://yusually.it.com/debate-arena/');
  expect(xml).toContain('https://yusually.it.com/debate-arena/about/');
  expect(xml).not.toContain('/support/');
  expect(xml).not.toContain('/host/');
});

test('a slow initial snapshot stays in loading state and opens the live screen without a false outage', async ({ page, baseURL }) => {
  await startInChinese(page);
  const snapshot = getMockSnapshot('debate');
  let requestCount = 0;
  await page.route('**/debate-arena/api/events/current/view', async (route) => {
    requestCount += 1;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 2_500));
    await route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(snapshot),
    });
  });

  await page.goto(`${baseURL}?view=screen`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.host-unavailable h1')).toHaveText('正在接入现场');
  await expect(page.getByRole('button', { name: '重新连接' })).toHaveCount(0);
  await expect(page.locator('.debate-baseline-question h1')).toHaveText(snapshot.event.title, { timeout: 6_000 });
  expect(requestCount).toBe(1);
});
