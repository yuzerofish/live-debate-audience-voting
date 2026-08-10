import type { LiveSnapshot } from '../types';
import { liveApi } from './api';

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

const POLL_INTERVAL_MS = 900;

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

  const schedule = () => {
    if (!stopped) timer = window.setTimeout(poll, POLL_INTERVAL_MS);
  };

  const poll = async () => {
    if (stopped) return;
    try {
      const snapshot = await (role === 'host'
        ? liveApi.getHostCurrent()
        : role === 'screen'
          ? liveApi.getCurrentView()
          : liveApi.getCurrent());
      if (!snapshot) {
        handlers.onActivity();
        return;
      }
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
    } catch {
      if (connected) connected = false;
      handlers.onDisconnected();
    } finally {
      schedule();
    }
  };

  return {
    connect() {
      if (!stopped) return;
      stopped = false;
      void poll();
    },
    disconnect() {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    },
  };
}
