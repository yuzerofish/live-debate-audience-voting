import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = resolve(appRoot, 'dist');
const siteRoot = 'https://yusually.it.com/debate-arena/';
const repositoryUrl = 'https://github.com/yuzerofish/live-debate-audience-voting';
const pages = JSON.parse(await readFile(resolve(appRoot, 'src/content/seo-pages.json'), 'utf8'));
const product = JSON.parse(await readFile(resolve(appRoot, 'src/content/product.json'), 'utf8'));
const failures = [];
const renderedPages = new Map();
const schemasByRoute = new Map();
const assert = (condition, message) => { if (!condition) failures.push(message); };

function parseSchemas(html, route) {
  const schemas = [];
  const pattern = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  for (const match of html.matchAll(pattern)) {
    try {
      schemas.push(JSON.parse(match[1]));
    } catch (error) {
      failures.push(`${route}: invalid JSON-LD (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  return schemas;
}

function schemaOfType(schemas, type) {
  return schemas.find((schema) => schema['@type'] === type);
}

assert(Object.keys(pages).length === 6, 'metadata: expected exactly six product routes');
assert(product.repositoryUrl === repositoryUrl, 'product: repository URL drifted');
assert(product.locales['zh-CN'].faq.length === 10, 'product: expected 10 Chinese FAQ entries');
assert(product.locales.en.faq.length === 10, 'product: expected 10 English FAQ entries');

for (const [route, page] of Object.entries(pages)) {
  const file = route === '/' ? resolve(distRoot, 'index.html') : resolve(distRoot, route.slice(1), 'index.html');
  const html = await readFile(file, 'utf8');
  const canonical = route === '/' ? siteRoot : `${siteRoot}${route.slice(1)}/`;
  const localized = page.locales['zh-CN'];
  const schemas = parseSchemas(html, route);
  renderedPages.set(route, html);
  schemasByRoute.set(route, schemas);

  assert(html.includes(`<title>${localized.title}</title>`), `${route}: missing exact title`);
  assert(html.includes(`name="description" content="${localized.description}"`), `${route}: missing exact description`);
  assert(html.includes(`rel="canonical" href="${canonical}"`), `${route}: wrong canonical`);
  assert(html.includes(`property="og:url" content="${canonical}"`), `${route}: wrong og:url`);
  assert(html.includes(`name="robots" content="${page.robots}"`), `${route}: wrong robots meta`);
  assert(html.includes('property="og:locale" content="zh_CN"'), `${route}: wrong default og:locale`);
  assert(html.includes('property="og:locale:alternate" content="en_US"'), `${route}: wrong default alternate locale`);
  assert(html.includes('property="og:image:alt" content="观点擂台品牌标志"'), `${route}: missing image alt`);
  assert(html.includes('/debate-arena/assets/'), `${route}: built assets do not use production base`);
  assert(!html.includes('localhost'), `${route}: localhost leaked into production HTML`);

  if (route === '/' || route === '/about') {
    assert(!page.robots.includes('noindex'), `${route}: public content unexpectedly noindex`);
  } else {
    assert(page.robots.includes('noindex'), `${route}: non-product route must be noindex`);
    assert(schemas.length === 0, `${route}: noindex route unexpectedly contains JSON-LD`);
  }
}

const home = renderedPages.get('/');
const about = renderedPages.get('/about');
const support = renderedPages.get('/support');
assert(home.includes('<h1 lang="zh-CN">观点擂台</h1>'), 'home: static H1 does not match the React page identity');
assert(home.includes('让观众在现场表达立场，也看见观点如何变化'), 'home: missing static Chinese product definition');
assert(home.includes('Let an audience take a side and see how opinions change'), 'home: missing static English product definition');
assert(about.includes('<h1>站哪边，现场见。</h1>'), 'about: static H1 does not match the React page identity');
assert(about.includes('源代码已公开，但仓库当前没有附加开源许可证'), 'about: missing source permission notice');
assert(support.includes('Support and collaboration'), 'support: missing static English summary');

for (const locale of ['zh-CN', 'en']) {
  for (const item of product.locales[locale].faq) {
    assert(about.includes(item.question), `about: FAQ not visible: ${item.question}`);
    assert(about.includes(item.answer), `about: FAQ answer not visible: ${item.question}`);
  }
}

const homeSchemas = schemasByRoute.get('/');
const aboutSchemas = schemasByRoute.get('/about');
assert(homeSchemas.length === 2, 'home: expected exactly WebSite and WebApplication JSON-LD');
assert(aboutSchemas.length === 2, 'about: expected exactly WebApplication and FAQPage JSON-LD');

const website = schemaOfType(homeSchemas, 'WebSite');
const homeApplication = schemaOfType(homeSchemas, 'WebApplication');
const aboutApplication = schemaOfType(aboutSchemas, 'WebApplication');
const faqPage = schemaOfType(aboutSchemas, 'FAQPage');
assert(website?.['@context'] === 'https://schema.org', 'home: WebSite schema context missing');
assert(website?.url === siteRoot, 'home: WebSite URL mismatch');
assert(Array.isArray(website?.inLanguage) && website.inLanguage.join(',') === 'zh-CN,en', 'home: WebSite languages mismatch');
for (const [route, application] of [['/', homeApplication], ['/about', aboutApplication]]) {
  assert(application?.['@context'] === 'https://schema.org', `${route}: WebApplication schema context missing`);
  assert(application?.url === siteRoot, `${route}: WebApplication URL mismatch`);
  assert(application?.sameAs === repositoryUrl, `${route}: WebApplication repository mismatch`);
  assert(application?.isAccessibleForFree === true, `${route}: WebApplication free-access flag mismatch`);
  assert(application?.featureList?.length === 4, `${route}: WebApplication feature list mismatch`);
}
assert(faqPage?.['@context'] === 'https://schema.org', 'about: FAQPage schema context missing');
assert(faqPage?.inLanguage === 'zh-CN', 'about: FAQPage must describe the default visible language');
assert(faqPage?.mainEntity?.length === product.locales['zh-CN'].faq.length, 'about: FAQPage question count mismatch');
for (const item of product.locales['zh-CN'].faq) {
  const question = faqPage?.mainEntity?.find((entity) => entity.name === item.question);
  assert(question?.['@type'] === 'Question', `about: FAQ schema question missing: ${item.question}`);
  assert(question?.acceptedAnswer?.text === item.answer, `about: FAQ schema answer mismatch: ${item.question}`);
}

const unsupportedClaims = [
  '已开源',
  '持续开源',
  '开源现场辩论',
  '开源项目',
  '免费使用和改造开源代码',
  'OPEN SOURCE',
  'open-source real-time',
  'open-source, real-time',
  'open-source project',
  'open-source code remains free',
];
const allRenderedHtml = [...renderedPages.values()].join('\n');
for (const claim of unsupportedClaims) {
  assert(!allRenderedHtml.includes(claim), `rendered HTML: unsupported licensing claim remains: ${claim}`);
}

const robots = await readFile(resolve(distRoot, 'robots.txt'), 'utf8');
const sitemap = await readFile(resolve(distRoot, 'sitemap.xml'), 'utf8');
assert(robots.includes(`Sitemap: ${siteRoot}sitemap.xml`), 'robots.txt: sitemap URL mismatch');
assert(sitemap.includes(`<loc>${siteRoot}</loc>`), 'sitemap.xml: home URL mismatch');
assert(sitemap.includes(`<loc>${siteRoot}about/</loc>`), 'sitemap.xml: about URL missing');
for (const route of ['/screen/', '/audience/', '/host/', '/support/']) {
  assert(!sitemap.includes(`<loc>${siteRoot}${route.slice(1)}</loc>`), `sitemap.xml: noindex route included: ${route}`);
}

if (failures.length) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log(`SEO validation passed for ${Object.keys(pages).length} routes, parsed JSON-LD, 20 visible bilingual FAQ entries, crawler controls, licensing claims, and production base.`);
