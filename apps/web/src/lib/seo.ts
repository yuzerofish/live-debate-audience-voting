import metadata from '../content/seo-pages.json';
import type { Locale } from '../i18n/messages';

export type PublicPath = '/' | '/about' | '/screen' | '/audience' | '/host' | '/support';

interface LocalizedPageMetadata {
  title: string;
  description: string;
}

interface PageMetadata {
  robots: string;
  locales: Record<Locale, LocalizedPageMetadata>;
}

export const pageMetadata = metadata as Record<PublicPath, PageMetadata>;
const publicPaths = new Set<PublicPath>(Object.keys(pageMetadata) as PublicPath[]);
const productionSiteRoot = 'https://yusually.it.com/debate-arena/';

export function isPublicPath(path: string): path is PublicPath {
  return publicPaths.has(path as PublicPath);
}

function setMeta(selector: string, attributes: Record<string, string>): void {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement('meta');
    document.head.append(element);
  }
  Object.entries(attributes).forEach(([name, value]) => element?.setAttribute(name, value));
}

export function applyPageMetadata(path: PublicPath, locale: Locale): void {
  const page = pageMetadata[path];
  const localized = page.locales[locale];
  const canonical = path === '/' ? productionSiteRoot : `${productionSiteRoot}${path.slice(1)}/`;
  const image = `${productionSiteRoot}brand/guandian-arena-mark.png`;
  const imageAlt = locale === 'zh-CN' ? '观点擂台品牌标志' : 'Guandian Arena brand mark';

  document.title = localized.title;
  setMeta('meta[name="description"]', { name: 'description', content: localized.description });
  setMeta('meta[name="robots"]', { name: 'robots', content: page.robots });
  setMeta('meta[property="og:locale"]', { property: 'og:locale', content: locale === 'zh-CN' ? 'zh_CN' : 'en_US' });
  setMeta('meta[property="og:locale:alternate"]', { property: 'og:locale:alternate', content: locale === 'zh-CN' ? 'en_US' : 'zh_CN' });
  setMeta('meta[property="og:title"]', { property: 'og:title', content: localized.title });
  setMeta('meta[property="og:description"]', { property: 'og:description', content: localized.description });
  setMeta('meta[property="og:url"]', { property: 'og:url', content: canonical });
  setMeta('meta[property="og:image"]', { property: 'og:image', content: image });
  setMeta('meta[property="og:image:alt"]', { property: 'og:image:alt', content: imageAlt });
  setMeta('meta[name="twitter:title"]', { name: 'twitter:title', content: localized.title });
  setMeta('meta[name="twitter:description"]', { name: 'twitter:description', content: localized.description });
  setMeta('meta[name="twitter:image"]', { name: 'twitter:image', content: image });
  setMeta('meta[name="twitter:image:alt"]', { name: 'twitter:image:alt', content: imageAlt });

  let canonicalLink = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonicalLink) {
    canonicalLink = document.createElement('link');
    canonicalLink.rel = 'canonical';
    document.head.append(canonicalLink);
  }
  canonicalLink.href = canonical;
}
