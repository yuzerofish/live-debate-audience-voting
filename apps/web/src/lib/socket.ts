import { io, type Socket } from 'socket.io-client';
import type { LiveSnapshot } from '../types';

const SOCKET_ROOT = import.meta.env.VITE_SOCKET_ROOT ?? window.location.origin;
const HOST_KEY = import.meta.env.VITE_HOST_KEY ?? 'demo-host';

interface LiveSocketHandlers {
  onSnapshot: (snapshot: LiveSnapshot) => void;
  onConnected: () => void;
  onDisconnected: () => void;
  onActivity: () => void;
  onActivityActivated: (eventId: string | null) => void;
}

type ClientRole = 'screen' | 'audience' | 'host';

function possibleSnapshot(payload: unknown): LiveSnapshot | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = payload as Record<string, unknown>;
  const candidate = (value.snapshot ?? value.data ?? payload) as Partial<LiveSnapshot>;
  return candidate.event && candidate.counts ? (candidate as LiveSnapshot) : null;
}

function activatedEventId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = payload as Record<string, unknown>;
  const data = value.data && typeof value.data === 'object' ? value.data as Record<string, unknown> : null;
  const id = value.eventId ?? value.currentEventId ?? data?.eventId ?? data?.currentEventId;
  return typeof id === 'string' ? id : null;
}

export function createLiveSocket(
  deviceToken: string,
  role: ClientRole,
  eventId: string,
  handlers: LiveSocketHandlers,
): Socket {
  const socket = io(SOCKET_ROOT, {
    autoConnect: false,
    transports: ['websocket', 'polling'],
    auth: { deviceToken, role, eventId, ...(role === 'host' ? { hostKey: HOST_KEY } : {}) },
    extraHeaders: { 'x-device-token': deviceToken },
    reconnectionDelayMax: 3000,
  });

  socket.on('connect', handlers.onConnected);
  socket.on('disconnect', handlers.onDisconnected);

  const events = [
    'state:snapshot',
    'event:snapshot',
    'vote:changed',
    'round:changed',
    'barrage:created',
    'barrage:deleted',
    'event:ending',
    'event:result',
  ];

  events.forEach((eventName) => {
    socket.on(eventName, (payload: unknown) => {
      const snapshot = possibleSnapshot(payload);
      if (snapshot) handlers.onSnapshot(snapshot);
      else handlers.onActivity();
    });
  });

  socket.on('activity:activated', (payload: unknown) => {
    handlers.onActivityActivated(activatedEventId(payload));
  });

  return socket;
}
