import { describe, expect, it } from 'vitest';
import { dictionaries, interpolate, resolveLocale, translate } from './messages';

describe('i18n messages', () => {
  it('keeps both dictionaries complete', () => {
    expect(Object.keys(dictionaries.en).sort()).toEqual(Object.keys(dictionaries['zh-CN']).sort());
  });

  it('interpolates named values without dropping unknown placeholders', () => {
    expect(interpolate('{side}领先 {count}', { side: '正方', count: 3 })).toBe('正方领先 3');
    expect(interpolate('{known} {missing}', { known: 'yes' })).toBe('yes {missing}');
    expect(translate('en', 'audience.round', { number: 2, side: 'For' })).toBe('Round 2 · For');
  });

  it('resolves stored locale before supported browser languages', () => {
    expect(resolveLocale('en', ['zh-CN'])).toBe('en');
    expect(resolveLocale(null, ['fr-FR', 'en-US'])).toBe('en');
    expect(resolveLocale('invalid', ['fr-FR'])).toBe('zh-CN');
  });
});
