import { describe, expect, it } from 'vitest';
import { appHrefForBase } from './navigation';

describe('appHrefForBase', () => {
  it('keeps live role routes live in subpath builds', () => {
    expect(appHrefForBase('/host', '/debate-arena/')).toBe('/debate-arena/?view=host');
    expect(appHrefForBase('/audience', '/debate-arena/')).toBe('/debate-arena/?view=audience');
    expect(appHrefForBase('/screen', '/debate-arena/')).toBe('/debate-arena/?view=screen');
    expect(appHrefForBase('/host', '/debate-arena/')).not.toContain('mock=1');
  });

  it('uses clean paths in root deployments', () => {
    expect(appHrefForBase('/host', '/')).toBe('/host');
  });
});
