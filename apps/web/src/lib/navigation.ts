const baseUrl = import.meta.env.BASE_URL;
const isSubpathBuild = baseUrl !== '/';

const knownViews = new Set(['screen', 'audience', 'host', 'about', 'support']);

export function appHref(path: string): string {
  return appHrefForBase(path, baseUrl);
}

export function appHrefForBase(path: string, targetBaseUrl: string): string {
  const subpathBuild = targetBaseUrl !== '/';
  if (!subpathBuild) return path;
  if (path === '/') return targetBaseUrl;

  const view = path.replace(/^\//, '');
  if (view === 'host') return `${targetBaseUrl}host/`;
  if (['about', 'support'].includes(view)) return `${targetBaseUrl}${view}/`;
  const params = new URLSearchParams({ view });
  return `${targetBaseUrl}?${params.toString()}`;
}

export function currentAppPath(): string {
  const view = new URLSearchParams(window.location.search).get('view');
  if (view && knownViews.has(view)) return `/${view}`;

  if (!isSubpathBuild) return window.location.pathname.replace(/\/$/, '') || '/';

  const basePath = new URL(baseUrl, window.location.origin).pathname.replace(/\/$/, '');
  const relativePath = window.location.pathname.slice(basePath.length).replace(/\/$/, '');
  return relativePath || '/';
}
