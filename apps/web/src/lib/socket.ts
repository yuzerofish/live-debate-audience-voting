import type { LiveSnapshot } from '../types';
import { ApiError, liveApi } from './api';

interface LiveSocketHandlers {
  onSnapshot: (snapshot: LiveSnapshot) => void;
  onConnected: () => void;
  onReconnecting: () => void;
  onDisconnected: () => void;
  onActivity: () => void;
  onActivityActivated: (eventId: string | null) => void;
}

type ClientRole = 'screen' | 'audience' | 'host';

export interface LiveConnection {
  connect(): void;
  retry(): void;
  disconnect(): void;
}

const POLL_INTERVAL_MS: Record<ClientRole, number> = {
  audience: 4_000,
  host: 1_500,
  screen: 1_500,
};

const MAX_BACKOFF_MS = 30_000;
const OFFLINE_FAILURE_THRESHOLD = 3;

function jittered(milliseconds: number): number {
  return Math.round(milliseconds * (0.8 + Math.random() * 0.4));
}

export function createLiveSocket(
  role: ClientRole,
  handlers: LiveSocketHandlers,
): LiveConnection {
  let stopped = true;
  let connected = false;
  let timer: number | null = null;
  let lastSnapshotKey = '';
  let failureCount = 0;
  let inFlight = false;

  const schedule = (delay = POLL_INTERVAL_MS[role]) => {
    if (!stopped && document.visibilityState === 'visible' && navigator.onLine) {
      timer = window.setTimeout(poll, jittered(delay));
    }
  };

  const poll = async () => {
    if (stopped || inFlight || document.visibilityState !== 'visible' || !navigator.onLine) return;
    timer = null;
    inFlight = true;
    let nextDelay = POLL_INTERVAL_MS[role];
    try {
      const snapshot = await (role === 'host'
        ? liveApi.getHostCurrent()
        : liveApi.getCurrentView());
      if (!snapshot) {
        failureCount = 0;
        if (!connected) {
          connected = true;
          handlers.onConnected();
        }
        handlers.onActivity();
        return;
      }
      failureCount = 0;
      if (!connected) {
        connected = true;
        handlers.onConnected();
      }
      const snapshotKey = `${snapshot.event.id}:${snapshot.version}`;
      if (snapshotKey !== lastSnapshotKey) {
        lastSnapshotKey = snapshotKey;
        handlers.onSnapshot(snapshot);
      }
    } catch (error) {
      if (connected) connected = false;
      failureCount += 1;
      if (failureCount < OFFLINE_FAILURE_THRESHOLD) handlers.onReconnecting();
      if (failureCount === OFFLINE_FAILURE_THRESHOLD) handlers.onDisconnected();
      if (error instanceof ApiError && (error.status === 429 || error.code === 'EVENT_CAPACITY_REACHED')) {
        nextDelay = MAX_BACKOFF_MS;
      } else if (error instanceof ApiError && error.status === 401) {
        nextDelay = MAX_BACKOFF_MS;
      } else if (error instanceof ApiError && error.status === 404) {
        nextDelay = 15_000;
        handlers.onActivityActivated(null);
      } else {
        nextDelay = Math.min(MAX_BACKOFF_MS, POLL_INTERVAL_MS[role] * 2 ** Math.min(failureCount, 4));
      }
    } finally {
      inFlight = false;
      schedule(nextDelay);
    }
  };

  const resume = (delay = 500) => {
    if (stopped || document.visibilityState !== 'visible' || !navigator.onLine || inFlight) return;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(poll, jittered(delay));
  };

  const handleResume = () => resume();
  const handleOffline = () => {
    connected = false;
    failureCount = OFFLINE_FAILURE_THRESHOLD;
    handlers.onDisconnected();
  };

  return {
    connect() {
      if (!stopped) return;
      stopped = false;
      document.addEventListener('visibilitychange', handleResume);
      window.addEventListener('online', handleResume);
      window.addEventListener('offline', handleOffline);
      resume(0);
    },
    retry() {
      failureCount = 0;
      connected = false;
      handlers.onReconnecting();
      resume(0);
    },
    disconnect() {
      stopped = true;
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
      window.removeEventListener('offline', handleOffline);
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    },
  };
}
