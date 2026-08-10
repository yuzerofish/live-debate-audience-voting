import type { LiveSnapshot } from '../types';

export function mergeLiveSnapshot(next: LiveSnapshot, current: LiveSnapshot): LiveSnapshot {
  return {
    ...current,
    ...next,
    event: { ...current.event, ...next.event },
    counts: { ...current.counts, ...next.counts },
    conversion: { ...current.conversion, ...next.conversion },
    barrages: Array.isArray(next.barrages) ? next.barrages : current.barrages,
    speakers: Array.isArray(next.speakers) ? next.speakers : current.speakers,
    audience: next.audience ? { ...current.audience, ...next.audience } : current.audience,
    round: next.round === undefined ? current.round : next.round,
    result: next.result === undefined ? current.result : next.result,
  };
}

export function reconcileLiveSnapshot(
  incoming: LiveSnapshot,
  current: LiveSnapshot,
  allowEventChange = false,
): LiveSnapshot {
  if (incoming.event.id !== current.event.id) {
    return allowEventChange ? incoming : current;
  }
  if (incoming.version < current.version) return current;
  return mergeLiveSnapshot(incoming, current);
}
