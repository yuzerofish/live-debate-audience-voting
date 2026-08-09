import { describe, expect, it } from 'vitest';
import {
  BARRAGE_MOTION,
  barrageDurationSeconds,
  barrageVelocityPxPerSecond,
  enqueueBarrages,
  trackReleaseDelayMs,
} from './barrageScheduler';

describe('barrage scheduler', () => {
  it('keeps a desktop traversal within the readable 8–12 second window', () => {
    expect(barrageDurationSeconds(1600, 300)).toBeCloseTo(10.56, 2);
    expect(barrageDurationSeconds(1300, 300)).toBeCloseTo(8.89, 2);
    expect(barrageDurationSeconds(420, 190)).toBeCloseTo(BARRAGE_MOTION.minDurationSeconds, 4);
    expect(barrageDurationSeconds(420, 520)).toBeCloseTo(12.33, 2);
    expect(barrageDurationSeconds(2400, 520)).toBe(BARRAGE_MOTION.maxDurationSeconds);
  });

  it('holds a track until the previous chip and safety gap have cleared the entry edge', () => {
    expect(trackReleaseDelayMs(1600, 300)).toBeCloseTo(2200, 0);
    expect(trackReleaseDelayMs(420, 190)).toBeCloseTo(3750.82, 2);
    expect(trackReleaseDelayMs(420, 520)).toBeGreaterThan(trackReleaseDelayMs(420, 190));
  });

  it('uses one viewport velocity so a later chip cannot catch the previous chip', () => {
    expect(barrageVelocityPxPerSecond(1600)).toBe(180);
    expect(barrageVelocityPxPerSecond(420)).toBeCloseTo(76.25, 2);
    expect(barrageVelocityPxPerSecond(2400)).toBeCloseTo(243.33, 2);
  });

  it('deduplicates bursts and keeps the newest pending messages within the queue limit', () => {
    const queued = enqueueBarrages(
      [{ id: '1' }, { id: '2' }],
      [{ id: '2' }, { id: '3' }, { id: '4' }, { id: '5' }],
      4,
    );
    expect(queued.map((item) => item.id)).toEqual(['2', '3', '4', '5']);
  });
});
