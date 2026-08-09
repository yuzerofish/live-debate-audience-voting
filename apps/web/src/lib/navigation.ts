const baseUrl = import.meta.env.BASE_URL;
const isSubpathBuild = baseUrl !== '/';

const knownViews = new Set(['screen', 'audience', 'host', 'about', 'support']);

export function appHref(path: string): string {
  if (!isSubpathBuild) return path;
  if (path === '/') return baseUrl;

  const view = path.replace(/^\//, '');
  if (['about', 'support'].includes(view)) return `${baseUrl}${view}/`;
  const params = new URLSearchParams({ view });
  params.set('mock', '1');
  return `${baseUrl}?${params.toString()}`;
}

export function currentAppPath(): string {
  const view = new URLSearchParams(window.location.search).get('view');
  if (view && knownViews.has(view)) return `/${view}`;

  if (!isSubpathBuild) return window.location.pathname.replace(/\/$/, '') || '/';

  const basePath = new URL(baseUrl, window.location.origin).pathname.replace(/\/$/, '');
  const relativePath = window.location.pathname.slice(basePath.length).replace(/\/$/, '');
  return relativePath || '/';
}
