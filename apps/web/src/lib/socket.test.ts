import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMockSnapshot } from '../data/mock';
import { liveApi } from './api';
import { createLiveSocket } from './socket';

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function restoreGlobal(name: 'window' | 'document' | 'navigator', descriptor?: PropertyDescriptor): void {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else Reflect.deleteProperty(globalThis, name);
}

function handlers() {
  return {
    onSnapshot: vi.fn(),
    onConnected: vi.fn(),
    onReconnecting: vi.fn(),
    onDisconnected: vi.fn(),
    onActivity: vi.fn(),
    onActivityActivated: vi.fn(),
  };
}

describe('createLiveSocket', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        visibilityState: 'visible',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: true },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    restoreGlobal('window', originalWindow);
    restoreGlobal('document', originalDocument);
    restoreGlobal('navigator', originalNavigator);
  });

  it('keeps transient failures in reconnecting state and recovers without declaring an outage', async () => {
    const snapshot = getMockSnapshot('debate');
    vi.spyOn(liveApi, 'getCurrentView')
      .mockRejectedValueOnce(new DOMException('slow network', 'AbortError'))
      .mockRejectedValueOnce(new DOMException('slow network', 'AbortError'))
      .mockResolvedValue(snapshot);
    const events = handlers();
    const connection = createLiveSocket('screen', events);

    connection.connect();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(3_000);

    expect(events.onReconnecting).toHaveBeenCalledTimes(2);
    expect(events.onDisconnected).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(6_000);

    expect(events.onConnected).toHaveBeenCalledTimes(1);
    expect(events.onSnapshot).toHaveBeenCalledWith(snapshot);
    expect(events.onDisconnected).not.toHaveBeenCalled();
    connection.disconnect();
  });

  it('declares the connection offline only after three consecutive failures', async () => {
    vi.spyOn(liveApi, 'getCurrentView').mockRejectedValue(new TypeError('offline'));
    const events = handlers();
    const connection = createLiveSocket('screen', events);

    connection.connect();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(events.onDisconnected).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(6_000);
    expect(events.onReconnecting).toHaveBeenCalledTimes(2);
    expect(events.onDisconnected).toHaveBeenCalledTimes(1);
    connection.disconnect();
  });

  it('never starts a second snapshot request while one is still in flight', async () => {
    let finish!: (value: ReturnType<typeof getMockSnapshot>) => void;
    const pending = new Promise<ReturnType<typeof getMockSnapshot>>((resolve) => {
      finish = resolve;
    });
    const request = vi.spyOn(liveApi, 'getCurrentView').mockImplementation(() => pending);
    const events = handlers();
    const connection = createLiveSocket('screen', events);

    connection.connect();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(request).toHaveBeenCalledTimes(1);

    finish(getMockSnapshot('debate'));
    await Promise.resolve();
    connection.disconnect();
  });
});
