import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = resolve(appRoot, 'dist');
const siteRoot = 'https://yusually.it.com/debate-arena/';
const pages = JSON.parse(await readFile(resolve(appRoot, 'src/content/seo-pages.json'), 'utf8'));
const product = JSON.parse(await readFile(resolve(appRoot, 'src/content/product.json'), 'utf8'));
const template = await readFile(resolve(distRoot, 'index.html'), 'utf8');
const locales = ['zh-CN', 'en'];

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

const routeUrl = (route) => route === '/' ? siteRoot : `${siteRoot}${route.slice(1)}/`;
const jsonForHtml = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

function websiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: '观点擂台',
    alternateName: 'Guandian Arena · Live Debate Audience Voting',
    url: siteRoot,
    inLanguage: locales,
    description: pages['/'].locales['zh-CN'].description,
  };
}

function applicationSchema() {
  const zh = product.locales['zh-CN'];
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: '观点擂台',
    alternateName: 'Guandian Arena · Live Debate Audience Voting',
    url: siteRoot,
    applicationCategory: 'EventManagementApplication',
    operatingSystem: 'Web browser',
    browserRequirements: 'Requires a modern web browser with JavaScript for live participation',
    isAccessibleForFree: true,
    inLanguage: locales,
    description: zh.definition,
    featureList: zh.features.map((feature) => feature.title),
    sameAs: product.repositoryUrl,
    image: `${siteRoot}brand/guandian-arena-mark.png`,
  };
}

function faqSchema() {
  const locale = 'zh-CN';
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: locale,
    mainEntity: product.locales[locale].faq.map((item) => ({
      '@type': 'Question',
      inLanguage: locale,
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', inLanguage: locale, text: item.answer },
    })),
  };
}

function featureMarkup(content) {
  return content.features
    .map((feature) => `<article><h3>${escapeHtml(feature.title)}</h3><p>${escapeHtml(feature.detail)}</p></article>`)
    .join('');
}

function overviewMarkup(locale) {
  const content = product.locales[locale];
  return `<section lang="${locale}" class="seo-static-page__locale">
    <p>${escapeHtml(content.eyebrow)}</p>
    <h2>${escapeHtml(content.definitionTitle)}</h2>
    <p>${escapeHtml(content.definition)}</p>
    <h2>${escapeHtml(content.featuresTitle)}</h2>
    <div>${featureMarkup(content)}</div>
    <h2>${escapeHtml(content.scenariosTitle)}</h2>
    <ul>${content.scenarios.map((scenario) => `<li>${escapeHtml(scenario)}</li>`).join('')}</ul>
  </section>`;
}

function homeMarkup() {
  return `<main class="seo-static-page">
    <header><a href="/debate-arena/">观点擂台</a><nav><a href="/debate-arena/about/">产品说明与 FAQ</a><a href="/debate-arena/support/">支持与合作</a></nav></header>
    <h1 lang="zh-CN">观点擂台</h1>
    ${overviewMarkup('zh-CN')}
    ${overviewMarkup('en')}
    <p><a href="/debate-arena/about/">阅读完整产品说明与常见问题</a> · <a href="${product.repositoryUrl}">查看 GitHub 源代码</a></p>
  </main>`;
}

function faqMarkup(locale) {
  const content = product.locales[locale];
  return `<section lang="${locale}"><h2>${escapeHtml(content.faqTitle)}</h2>${content.faq
    .map((item) => `<section><h3>${escapeHtml(item.question)}</h3><p>${escapeHtml(item.answer)}</p></section>`)
    .join('')}</section>`;
}

function aboutMarkup() {
  const zh = product.locales['zh-CN'];
  const en = product.locales.en;
  return `<main class="seo-static-page">
    <header><a href="/debate-arena/">观点擂台</a><nav><a href="/debate-arena/support/">支持与合作</a></nav></header>
    <article lang="zh-CN"><p>${escapeHtml(zh.eyebrow)}</p><h1>站哪边，现场见。</h1><h2>${escapeHtml(zh.definitionTitle)}</h2><p>${escapeHtml(zh.definition)}</p></article>
    <article lang="en"><p>${escapeHtml(en.eyebrow)}</p><h2>Pick a side. See it live.</h2><h3>${escapeHtml(en.definitionTitle)}</h3><p>${escapeHtml(en.definition)}</p></article>
    ${faqMarkup('zh-CN')}
    ${faqMarkup('en')}
    <p>源代码已公开，但仓库当前没有附加开源许可证；复制、修改、分发或商用前请联系作者确认。 <a href="${product.repositoryUrl}">查看 GitHub 仓库</a></p>
  </main>`;
}

function supportMarkup() {
  return `<main class="seo-static-page">
    <header><a href="/debate-arena/">观点擂台</a></header>
    <section lang="zh-CN"><h1>支持与合作</h1><p>这里提供观点擂台的自愿支持与项目合作入口。启用 JavaScript 后可查看完整页面。</p></section>
    <section lang="en"><h2>Support and collaboration</h2><p>This page provides voluntary support and project collaboration options. Enable JavaScript to view the complete experience.</p></section>
  </main>`;
}

function functionalMarkup(route) {
  const labels = {
    '/screen': ['现场大屏', 'Stage screen'],
    '/audience': ['观众扫码投票', 'Audience voting'],
    '/host': ['主持控制台', 'Host console'],
  };
  const [zh, en] = labels[route];
  return `<main class="seo-static-page">
    <h1 lang="zh-CN">${zh}</h1><p lang="zh-CN">这是观点擂台单场活动的实时功能页，需要启用 JavaScript 才能连接现场状态。</p>
    <h2 lang="en">${en}</h2><p lang="en">This is a live event view. Enable JavaScript to connect to the current event state.</p>
    <p><a href="/debate-arena/">返回产品首页 / Back to product home</a></p>
  </main>`;
}

function replaceMetadata(html, route) {
  const page = pages[route];
  const localized = page.locales['zh-CN'];
  const canonical = routeUrl(route);
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(localized.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${escapeHtml(localized.description)}" />`)
    .replace(/<meta name="robots" content="[^"]*" \/>/, `<meta name="robots" content="${page.robots}" />`)
    .replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${canonical}" />`)
    .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${escapeHtml(localized.title)}" />`)
    .replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${escapeHtml(localized.description)}" />`)
    .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${canonical}" />`)
    .replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${escapeHtml(localized.title)}" />`)
    .replace(/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${escapeHtml(localized.description)}" />`);
}

for (const route of Object.keys(pages)) {
  const markup = route === '/'
    ? homeMarkup()
    : route === '/about'
      ? aboutMarkup()
      : route === '/support'
        ? supportMarkup()
        : functionalMarkup(route);
  const schemas = route === '/'
    ? [websiteSchema(), applicationSchema()]
    : route === '/about'
      ? [applicationSchema(), faqSchema()]
      : [];
  let output = replaceMetadata(template, route)
    .replace('<div id="root"></div>', `<div id="root">${markup}</div>`);
  if (schemas.length) {
    output = output.replace('</head>', `${schemas.map((schema) => `<script type="application/ld+json">${jsonForHtml(schema)}</script>`).join('')}\n  </head>`);
  }
  const target = route === '/' ? resolve(distRoot, 'index.html') : resolve(distRoot, route.slice(1), 'index.html');
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, output);
}

console.log(`Prerendered ${Object.keys(pages).length} routes for ${siteRoot}`);
