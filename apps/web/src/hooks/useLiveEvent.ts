import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getMockSnapshot } from '../data/mock';
import {
  ApiError,
  isConnectionError,
  liveApi,
  makeClientMessageId,
} from '../lib/api';
import { reconcileLiveSnapshot } from '../lib/liveSnapshot';
import { createLiveSocket, type LiveConnection } from '../lib/socket';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';
import type {
  ConnectionMode,
  HostEventCollection,
  HostEventSummary,
  LiveActions,
  LiveSnapshot,
  Side,
  Stage,
  Stance,
} from '../types';

type ClientRole = 'screen' | 'audience' | 'host';

const STANCE_KEY = 'live-debate-current-stance';

const API_ERROR_KEYS: Partial<Record<string, MessageKey>> = {
  HOST_UNAUTHORIZED: 'error.hostUnauthorized',
  EVENT_NOT_FOUND: 'error.eventNotFound',
  EVENT_NOT_CURRENT: 'error.eventVersionConflict',
  ACTIVITY_SWITCH_LOCKED: 'error.activitySwitchLocked',
  EVENT_VERSION_CONFLICT: 'error.eventVersionConflict',
  BARRAGE_SENSITIVE: 'error.barrageSensitive',
  INVALID_BARRAGE: 'error.barrageInvalid',
  BARRAGE_NOT_OPEN: 'error.barrageNotOpen',
  BARRAGE_CLOSED: 'error.barrageClosed',
  PARTICIPANT_MUTED: 'error.participantMuted',
  BARRAGE_RATE_LIMITED: 'error.barrageRateLimited',
  IDEMPOTENCY_CONFLICT: 'error.idempotencyConflict',
  ACTIVE_ROUND_EXISTS: 'error.activeRound',
  INVALID_PHASE_TRANSITION: 'error.invalidPhase',
};

function stageFromQuery(fallback: Stage): Stage {
  const value = new URLSearchParams(window.location.search).get('stage');
  return ['lobby', 'opening', 'initial', 'debate', 'ending', 'result', 'closed'].includes(value ?? '')
    ? (value as Stage)
    : fallback;
}

function defaultStage(role: ClientRole): Stage {
  if (role === 'audience') return 'initial';
  return 'debate';
}

function withRememberedStance(snapshot: LiveSnapshot): LiveSnapshot {
  const stance = window.localStorage.getItem(STANCE_KEY) as Stance | null;
  if (!stance || !['affirmative', 'negative', 'undecided'].includes(stance)) return snapshot;
  return { ...snapshot, audience: { ...snapshot.audience, stance } };
}

function resultFor(snapshot: LiveSnapshot): LiveSnapshot['result'] {
  if (snapshot.conversion.affirmative > snapshot.conversion.negative) {
    return { winner: 'affirmative', decidedBy: 'conversion' };
  }
  if (snapshot.conversion.negative > snapshot.conversion.affirmative) {
    return { winner: 'negative', decidedBy: 'conversion' };
  }
  if (snapshot.counts.affirmative > snapshot.counts.negative) {
    return { winner: 'affirmative', decidedBy: 'popularity' };
  }
  if (snapshot.counts.negative > snapshot.counts.affirmative) {
    return { winner: 'negative', decidedBy: 'popularity' };
  }
  return { winner: 'draw', decidedBy: 'draw' };
}

export function useLiveEvent(role: ClientRole): {
  snapshot: LiveSnapshot;
  connection: ConnectionMode;
  notice: string | null;
  hostEvents: HostEventSummary[];
  currentEventId: string;
  activityPending: boolean;
  hasAuthoritativeSnapshot: boolean;
  hostEmpty: boolean;
  retryConnection: () => void;
  actions: LiveActions;
} {
  const { stanceLabel, t } = useI18n();
  const initial = useMemo(
    () => withRememberedStance(getMockSnapshot(stageFromQuery(defaultStage(role)))),
    [role],
  );
  const [snapshot, setSnapshot] = useState<LiveSnapshot>(initial);
  const [connection, setConnection] = useState<ConnectionMode>('connecting');
  const [notice, setNotice] = useState<string | null>(null);
  const [hostEvents, setHostEvents] = useState<HostEventSummary[]>([]);
  const [currentEventId, setCurrentEventId] = useState(initial.event.id);
  const [activityPending, setActivityPending] = useState(false);
  const [hasAuthoritativeSnapshot, setHasAuthoritativeSnapshot] = useState(false);
  const [hostEmpty, setHostEmpty] = useState(false);
  const snapshotRef = useRef(snapshot);
  const mutationIdRef = useRef(0);
  const refreshGenerationRef = useRef(0);
  const activityEpochRef = useRef(0);
  const activityMutationRef = useRef(0);
  const stanceAttemptRef = useRef(0);
  const stancePendingRef = useRef(false);
  const barrageAttemptRef = useRef<{ eventId: string; content: string; id: string } | null>(null);
  const liveConnectionRef = useRef<LiveConnection | null>(null);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  const errorMessage = useCallback((error: unknown): string => {
    if (error instanceof ApiError) {
      const key = error.code ? API_ERROR_KEYS[error.code] : undefined;
      if (key) return t(key);
      if (error.status === 401 || error.status === 403) return t('error.hostUnauthorized');
      return t('error.operationFailed');
    }
    if (error instanceof DOMException && error.name === 'AbortError') return t('error.timeout');
    if (error instanceof TypeError) return t('error.connection');
    if (error instanceof Error && error.message) return error.message;
    return t('error.operationFailed');
  }, [t]);

  const accept = useCallback((incoming: LiveSnapshot, allowEventChange = false) => {
    const current = snapshotRef.current;
    const reconciled = reconcileLiveSnapshot(incoming, current, allowEventChange);
    if (reconciled === current) return false;
    snapshotRef.current = reconciled;
    setSnapshot(reconciled);
    setHasAuthoritativeSnapshot(true);
    if (role === 'host') {
      setHostEvents((events) => events.map((event) =>
        event.id === incoming.event.id
          ? {
              ...event,
              title: incoming.event.seriesName,
              topic: incoming.event.title,
              stage: incoming.event.stage,
              participantCount: incoming.counts.affirmative + incoming.counts.negative + incoming.counts.undecided,
              onlineCount: incoming.counts.online,
            }
          : event,
      ));
    }
    return true;
  }, [role]);

  const acceptAuthoritative = useCallback((incoming: LiveSnapshot) => {
    if (snapshotRef.current.event.id !== incoming.event.id) {
      activityEpochRef.current += 1;
      mutationIdRef.current += 1;
      refreshGenerationRef.current += 1;
      barrageAttemptRef.current = null;
      stanceAttemptRef.current += 1;
      stancePendingRef.current = false;
    }
    return accept(incoming, true);
  }, [accept]);

  const acceptHostCollection = useCallback((collection: HostEventCollection) => {
    setHostEvents(collection.events);
    setHostEmpty(!collection.currentEventId);
    if (collection.currentEventId) setCurrentEventId(collection.currentEventId);
  }, []);

  const refresh = useCallback(async (expectedEventId?: string | null) => {
    const generation = ++refreshGenerationRef.current;
    try {
      let current: LiveSnapshot | null;
      let collection: HostEventCollection | null = null;
      if (role === 'host') {
        collection = await liveApi.getHostEvents();
        if (generation !== refreshGenerationRef.current) return;
        const selectedEventId = expectedEventId || collection.currentEventId;
        if (!selectedEventId) {
          acceptHostCollection(collection);
          setConnection('live');
          return;
        }
        if (expectedEventId && collection.currentEventId !== expectedEventId) return;
        current = await liveApi.getHostEvent(selectedEventId);
      } else {
        current = await (role === 'screen' ? liveApi.getCurrentView() : liveApi.getCurrent());
      }
      if (generation !== refreshGenerationRef.current) return;
      if (expectedEventId && current?.event.id !== expectedEventId) return;
      if (current) {
        acceptAuthoritative(current);
        if (role === 'host') setCurrentEventId(current.event.id);
        setConnection('live');
      }
      if (collection) acceptHostCollection(collection);
    } catch (error) {
      if (generation !== refreshGenerationRef.current) return;
      const hostLoginUrl = import.meta.env.VITE_HOST_LOGIN_URL;
      if (
        role === 'host' &&
        hostLoginUrl &&
        error instanceof ApiError &&
        error.code === 'HOST_UNAUTHORIZED'
      ) {
        const login = new URL(hostLoginUrl, window.location.origin);
        login.searchParams.set('redirectTo', `${window.location.pathname}${window.location.search}`);
        window.location.assign(login);
        return;
      }
      setConnection('offline');
      if (role === 'host') setNotice(errorMessage(error));
    }
  }, [acceptAuthoritative, acceptHostCollection, errorMessage, role]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('mock') === '1') {
      setConnection('demo');
      setHasAuthoritativeSnapshot(true);
      return;
    }
    let active = true;
    const socket = createLiveSocket(role, {
      onSnapshot: (next) => {
        if (!active) return;
        acceptAuthoritative(next);
        setConnection('live');
      },
      onConnected: () => {
        if (active) setConnection('live');
      },
      onReconnecting: () => {
        if (active) setConnection('connecting');
      },
      onDisconnected: () => {
        if (active) setConnection('offline');
      },
      onActivity: () => {
        if (!active) return;
        if (role === 'host') void refresh();
        else setConnection('connecting');
      },
      onActivityActivated: (eventId) => {
        if (active && role === 'host') void refresh(eventId);
      },
    });
    liveConnectionRef.current = socket;

    if (role === 'host') {
      void refresh().finally(() => {
        if (active) socket.connect();
      });
    } else {
      socket.connect();
    }

    return () => {
      active = false;
      if (liveConnectionRef.current === socket) liveConnectionRef.current = null;
      socket.disconnect();
    };
  }, [acceptAuthoritative, refresh, role]);

  const retryConnection = useCallback(() => {
    setNotice(null);
    setConnection('connecting');
    liveConnectionRef.current?.retry();
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const isCurrentOperation = useCallback((eventId: string, epoch: number) => (
    snapshotRef.current.event.id === eventId && activityEpochRef.current === epoch
  ), []);

  const mutate = useCallback(
    async (
      optimistic: (current: LiveSnapshot) => LiveSnapshot,
      remote: (current: LiveSnapshot) => Promise<LiveSnapshot | null>,
      successMessage?: string,
    ): Promise<boolean> => {
      const mutationId = ++mutationIdRef.current;
      const before = snapshotRef.current;
      const eventId = before.event.id;
      const activityEpoch = activityEpochRef.current;
      const optimisticValue = optimistic(before);
      setSnapshot(optimisticValue);
      snapshotRef.current = optimisticValue;
      try {
        const incoming = await remote(before);
        if (!isCurrentOperation(eventId, activityEpoch)) return false;
        if (incoming) accept(incoming);
        if (successMessage) setNotice(successMessage);
        return true;
      } catch (error) {
        if (!isCurrentOperation(eventId, activityEpoch)) return false;
        if (
          mutationIdRef.current === mutationId &&
          snapshotRef.current === optimisticValue &&
          snapshotRef.current.event.id === before.event.id
        ) {
          snapshotRef.current = before;
          setSnapshot(before);
        }
        if (error instanceof ApiError && error.code === 'EVENT_NOT_CURRENT') void refresh();
        if (isConnectionError(error)) setConnection('offline');
        setNotice(errorMessage(error));
        return false;
      }
    },
    [accept, errorMessage, isCurrentOperation, refresh],
  );

  const synchronizeConfiguration = useCallback(
    async (
      remote: (current: LiveSnapshot) => Promise<LiveSnapshot | null>,
      successMessage: string,
      failureMessage: string,
    ) => {
      const before = snapshotRef.current;
      const eventId = before.event.id;
      const activityEpoch = activityEpochRef.current;
      try {
        const incoming = await remote(before);
        if (!incoming) throw new Error('Missing synchronized snapshot');
        if (!isCurrentOperation(eventId, activityEpoch)) return;
        accept(incoming);
        setNotice(successMessage);
      } catch (error) {
        if (!isCurrentOperation(eventId, activityEpoch)) return;
        if (isConnectionError(error)) setConnection('offline');
        setNotice(errorMessage(error) || failureMessage);
        throw error;
      }
    },
    [accept, errorMessage, isCurrentOperation],
  );

  const actions = useMemo<LiveActions>(
    () => ({
      activateEvent: async (eventId) => {
        if (role !== 'host' || !eventId || eventId === currentEventId) return true;
        const requestId = ++activityMutationRef.current;
        const startedAtEpoch = activityEpochRef.current;
        setActivityPending(true);
        try {
          const response = await liveApi.activateHostEvent(eventId);
          if (requestId !== activityMutationRef.current) return false;
          if (
            activityEpochRef.current !== startedAtEpoch &&
            snapshotRef.current.event.id !== response.snapshot.event.id
          ) return false;
          acceptHostCollection(response);
          acceptAuthoritative(response.snapshot);
          setCurrentEventId(response.currentEventId || response.snapshot.event.id);
          setConnection('live');
          setNotice(t('notice.activitySwitched', { title: response.snapshot.event.seriesName }));
          return true;
        } catch (error) {
          if (requestId !== activityMutationRef.current) return false;
          if (activityEpochRef.current !== startedAtEpoch) {
            return snapshotRef.current.event.id === eventId;
          }
          if (isConnectionError(error)) setConnection('offline');
          setNotice(errorMessage(error));
          return false;
        } finally {
          if (requestId === activityMutationRef.current) setActivityPending(false);
        }
      },

      createEvent: async (input) => {
        if (role !== 'host') return false;
        const title = input.title.trim();
        const topic = input.topic.trim();
        if (!title || topic.length < 4) {
          setNotice(t('host.activity.validation'));
          return false;
        }
        const requestId = ++activityMutationRef.current;
        const startedAtEpoch = activityEpochRef.current;
        setActivityPending(true);
        try {
          const created = await liveApi.createHostEvent({ title, topic });
          if (requestId !== activityMutationRef.current) return false;
          if (
            activityEpochRef.current !== startedAtEpoch &&
            snapshotRef.current.event.id !== created.snapshot.event.id
          ) return false;
          acceptHostCollection(created);
          acceptAuthoritative(created.snapshot);
          setCurrentEventId(created.currentEventId || created.snapshot.event.id);
          setConnection('live');
          setNotice(t('notice.activityCreated', { title: created.snapshot.event.seriesName }));
          return true;
        } catch (error) {
          if (requestId !== activityMutationRef.current) return false;
          if (activityEpochRef.current !== startedAtEpoch) {
            return snapshotRef.current.event.seriesName === title && snapshotRef.current.event.title === topic;
          }
          if (isConnectionError(error)) setConnection('offline');
          setNotice(errorMessage(error));
          return false;
        } finally {
          if (requestId === activityMutationRef.current) setActivityPending(false);
        }
      },

      setStage: async (stage) => mutate(
          (current) => ({
            ...current,
            event: { ...current.event, stage, lockEndsAt: null },
          }),
          (current) => liveApi.setStage(current.event.id, stage, current.version),
        ),

      configureEvent: async (topic) => {
        const clean = topic.trim().slice(0, 120);
        if (!clean) return;
        await synchronizeConfiguration(
          (current) => liveApi.configureEvent(current.event.id, clean),
          t('notice.topicUpdated'),
          t('notice.topicSyncFailed'),
        );
      },

      changeStance: async (target) => {
        const eventId = snapshotRef.current.event.id;
        const activityEpoch = activityEpochRef.current;
        const previous = snapshotRef.current.audience.stance;
        if (previous === target || stancePendingRef.current) return;
        const attempt = ++stanceAttemptRef.current;
        stancePendingRef.current = true;
        try {
          window.localStorage.setItem(STANCE_KEY, target);
          const changed = await mutate(
            (current) => {
              const counts = { ...current.counts };
              if (previous === 'affirmative') counts.affirmative = Math.max(0, counts.affirmative - 1);
              if (previous === 'negative') counts.negative = Math.max(0, counts.negative - 1);
              if (previous === 'undecided') counts.undecided = Math.max(0, counts.undecided - 1);
              counts[target] += 1;
              return {
                ...current,
                counts,
                audience: { ...current.audience, stance: target },
              };
            },
            (current) => liveApi.changeStance(current.event.id, target),
            t('notice.stanceChanged', { side: stanceLabel(target) }),
          );
          if (!changed && isCurrentOperation(eventId, activityEpoch)) {
            window.localStorage.setItem(STANCE_KEY, previous);
          }
        } finally {
          if (stanceAttemptRef.current === attempt) stancePendingRef.current = false;
        }
      },

      sendBarrage: async (content) => {
        const clean = content.trim().slice(0, 80);
        if (!clean) return false;
        const current = snapshotRef.current;
        const activityEpoch = activityEpochRef.current;
        const existingAttempt = barrageAttemptRef.current;
        const attempt = existingAttempt?.eventId === current.event.id && existingAttempt.content === clean
          ? existingAttempt
          : { eventId: current.event.id, content: clean, id: makeClientMessageId() };
        barrageAttemptRef.current = attempt;
        try {
          const incoming = await liveApi.sendBarrage(current.event.id, clean, attempt.id);
          if (!incoming) throw new Error(t('notice.barrageSyncFailed'));
          if (!isCurrentOperation(current.event.id, activityEpoch)) return false;
          accept(incoming);
          if (barrageAttemptRef.current === attempt) barrageAttemptRef.current = null;
          setNotice(t('notice.barrageSent'));
          return true;
        } catch (error) {
          if (!isCurrentOperation(current.event.id, activityEpoch)) return false;
          if (error instanceof ApiError && error.code === 'EVENT_NOT_CURRENT') void refresh();
          if (isConnectionError(error)) setConnection('offline');
          setNotice(errorMessage(error));
          return false;
        }
      },

      deleteBarrage: async (id) => {
        await mutate(
          (current) => ({
            ...current,
            barrages: current.barrages.filter((item) => item.id !== id),
          }),
          (current) => liveApi.deleteBarrage(current.event.id, id),
          t('notice.barrageRemoved'),
        );
      },

      banAudience: async (nickname) => {
        await mutate(
          (current) => ({
            ...current,
            barrages: current.barrages.map((item) =>
              item.nickname === nickname ? { ...item, status: 'hidden' as const } : item,
            ),
          }),
          (current) => liveApi.banAudience(current.event.id, nickname),
          t('notice.audienceMuted', { nickname }),
        );
      },

      startRound: async (speaker: string, side: Side) => {
        await mutate(
          (current) => ({
            ...current,
            event: { ...current.event, stage: 'debate' },
            round: {
              id: `round-${Date.now()}`,
              number: (current.round?.number ?? 0) + 1,
              speaker,
              side,
              status: 'speaking',
              startedAt: new Date().toISOString(),
              change: { affirmative: 0, negative: 0 },
            },
          }),
          (current) => liveApi.startRound(current.event.id, speaker, side),
          t('notice.roundStarted'),
        );
      },

      configureSpeakers: async (speakers) => {
        await synchronizeConfiguration(
          (current) => liveApi.configureSpeakers(current.event.id, speakers),
          t('notice.speakersSaved'),
          t('notice.speakersSyncFailed'),
        );
      },

      endRound: async () => {
        await mutate(
          (current) => ({
            ...current,
            round: current.round ? { ...current.round, status: 'complete' } : null,
          }),
          (current) => liveApi.endRound(current.event.id),
          t('notice.roundSaved'),
        );
      },

      beginEnding: async () => mutate(
          (current) => ({
            ...current,
            event: {
              ...current.event,
              stage: 'ending',
              lockEndsAt: new Date(Date.now() + 10_000).toISOString(),
            },
          }),
          (current) => liveApi.beginEnding(current.event.id),
        ),

      undoEnding: async () => mutate(
          (current) => ({
            ...current,
            event: { ...current.event, stage: 'debate', lockEndsAt: null },
          }),
          (current) => liveApi.undoEnding(current.event.id),
          t('notice.endingUndone'),
        ),

      finalize: async () => mutate(
          (current) => ({
            ...current,
            event: { ...current.event, stage: 'result', lockEndsAt: null },
            result: resultFor(current),
          }),
          (current) => liveApi.finalize(current.event.id),
        ),

      closeEvent: async () => mutate(
          (current) => ({
            ...current,
            event: { ...current.event, stage: 'closed', lockEndsAt: null },
          }),
          (current) => liveApi.closeEvent(current.event.id),
          t('notice.eventClosed'),
        ),
    }),
    [accept, acceptAuthoritative, acceptHostCollection, currentEventId, errorMessage, isCurrentOperation, mutate, refresh, role, stanceLabel, synchronizeConfiguration, t],
  );

  return {
    snapshot,
    connection,
    notice,
    hostEvents,
    currentEventId,
    activityPending,
    hasAuthoritativeSnapshot,
    hostEmpty,
    retryConnection,
    actions,
  };
}
