import type { Barrage } from '../types';

export const BARRAGE_MOTION = {
  trackCount: 5,
  maxOnScreen: 10,
  maxPending: 48,
  dispatchIntervalMs: 140,
  pixelsPerSecond: 180,
  safeGapPx: 96,
  minDurationSeconds: 8,
  maxDurationSeconds: 12,
  minEstimatedWidthPx: 190,
  maxEstimatedWidthPx: 520,
} as const;

export function estimatedBarrageWidth(barrage: Pick<Barrage, 'content' | 'nickname'>): number {
  const contentWidth = Array.from(barrage.content).length * 15;
  const nicknameWidth = Array.from(barrage.nickname).length * 10;
  return Math.min(520, Math.max(190, contentWidth + nicknameWidth + 66));
}

export function barrageDurationSeconds(streamWidth: number, barrageWidth: number): number {
  return (streamWidth + barrageWidth) / barrageVelocityPxPerSecond(streamWidth);
}

export function barrageVelocityPxPerSecond(streamWidth: number): number {
  const slowestReadableVelocity =
    (streamWidth + BARRAGE_MOTION.maxEstimatedWidthPx) / BARRAGE_MOTION.maxDurationSeconds;
  const fastestReadableVelocity =
    (streamWidth + BARRAGE_MOTION.minEstimatedWidthPx) / BARRAGE_MOTION.minDurationSeconds;

  if (slowestReadableVelocity > fastestReadableVelocity) return fastestReadableVelocity;
  return Math.min(
    fastestReadableVelocity,
    Math.max(slowestReadableVelocity, BARRAGE_MOTION.pixelsPerSecond),
  );
}

export function trackReleaseDelayMs(streamWidth: number, barrageWidth: number): number {
  return (
    ((barrageWidth + BARRAGE_MOTION.safeGapPx) / barrageVelocityPxPerSecond(streamWidth)) * 1000
  );
}

export function enqueueBarrages<T extends { id: string }>(
  current: T[],
  incoming: T[],
  limit: number = BARRAGE_MOTION.maxPending,
): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  incoming.forEach((item) => byId.set(item.id, item));
  return Array.from(byId.values()).slice(-limit);
}
