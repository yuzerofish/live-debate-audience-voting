import type { LiveSnapshot } from '../types';
import { ApiError, liveApi } from './api';

interface LiveSocketHandlers {
  onSnapshot: (snapshot: LiveSnapshot) => void;
  onConnected: () => void;
  onDisconnected: () => void;
  onActivity: () => void;
  onActivityActivated: (eventId: string | null) => void;
}

type ClientRole = 'screen' | 'audience' | 'host';

export interface LiveConnection {
  connect(): void;
  disconnect(): void;
}

const POLL_INTERVAL_MS: Record<ClientRole, number> = {
  audience: 4_000,
  host: 1_500,
  screen: 1_500,
};

const MAX_BACKOFF_MS = 30_000;

function jittered(milliseconds: number): number {
  return Math.round(milliseconds * (0.8 + Math.random() * 0.4));
}

export function createLiveSocket(
  _deviceToken: string,
  role: ClientRole,
  eventId: string,
  handlers: LiveSocketHandlers,
): LiveConnection {
  let stopped = true;
  let connected = false;
  let timer: number | null = null;
  let lastVersion = -1;
  let failureCount = 0;
  let inFlight = false;

  const schedule = (delay = POLL_INTERVAL_MS[role]) => {
    if (!stopped && document.visibilityState === 'visible' && navigator.onLine) {
      timer = window.setTimeout(poll, jittered(delay));
    }
  };

  const poll = async () => {
    if (stopped || inFlight || document.visibilityState !== 'visible' || !navigator.onLine) return;
    inFlight = true;
    let nextDelay = POLL_INTERVAL_MS[role];
    try {
      const snapshot = await (role === 'host'
        ? liveApi.getHostCurrent()
        : liveApi.getCurrentView());
      if (!snapshot) {
        handlers.onActivity();
        return;
      }
      failureCount = 0;
      if (!connected) {
        connected = true;
        handlers.onConnected();
      }
      if (snapshot.event.id !== eventId) {
        handlers.onActivityActivated(snapshot.event.id);
        return;
      }
      if (snapshot.version !== lastVersion) {
        lastVersion = snapshot.version;
        handlers.onSnapshot(snapshot);
      }
    } catch (error) {
      if (connected) connected = false;
      handlers.onDisconnected();
      failureCount += 1;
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

  const resume = () => {
    if (stopped || document.visibilityState !== 'visible' || !navigator.onLine || inFlight) return;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(poll, jittered(500));
  };

  return {
    connect() {
      if (!stopped) return;
      stopped = false;
      document.addEventListener('visibilitychange', resume);
      window.addEventListener('online', resume);
      resume();
    },
    disconnect() {
      stopped = true;
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    },
  };
}
