import { describe, expect, it } from 'vitest';
import { getMockSnapshot } from '../data/mock';
import { reconcileLiveSnapshot } from './liveSnapshot';

describe('reconcileLiveSnapshot', () => {
  it('拒绝同一活动的旧版本快照', () => {
    const current = { ...getMockSnapshot('debate'), version: 12 };
    const older = { ...current, version: 11, barrages: [] };
    expect(reconcileLiveSnapshot(older, current)).toBe(current);
  });

  it('忽略旧活动迟到响应', () => {
    const current = { ...getMockSnapshot('debate'), version: 5 };
    const stale = {
      ...getMockSnapshot('debate'),
      version: 99,
      event: { ...current.event, id: 'old-event' },
    };
    expect(reconcileLiveSnapshot(stale, current)).toBe(current);
  });

  it('权威切场时整体替换，避免混入上一场弹幕', () => {
    const current = {
      ...getMockSnapshot('debate'),
      event: { ...getMockSnapshot('debate').event, id: 'event-a' },
    };
    const next = {
      ...getMockSnapshot('lobby'),
      event: { ...getMockSnapshot('lobby').event, id: 'event-b' },
      barrages: [],
    };
    expect(reconcileLiveSnapshot(next, current, true)).toBe(next);
  });
});
