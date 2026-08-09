import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getMockSnapshot } from '../data/mock';
import { getDeviceToken, liveApi } from '../lib/api';
import { createLiveSocket } from '../lib/socket';
import { useI18n } from '../i18n/I18nProvider';
import type {
  Barrage,
  ConnectionMode,
  LiveActions,
  LiveSnapshot,
  Side,
  Stage,
  Stance,
} from '../types';

type ClientRole = 'screen' | 'audience' | 'host';

const STANCE_KEY = 'live-debate-current-stance';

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

function mergeSnapshot(next: LiveSnapshot, current: LiveSnapshot): LiveSnapshot {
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
  const snapshotRef = useRef(snapshot);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  const accept = useCallback((incoming: LiveSnapshot) => {
    setSnapshot((current) => mergeSnapshot(incoming, current));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const current = await liveApi.getCurrent();
      if (current) {
        accept(current);
        setConnection('live');
      }
    } catch {
      setConnection('demo');
    }
  }, [accept]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('mock') === '1') {
      setConnection('demo');
      return;
    }
    let active = true;
    void liveApi
      .getCurrent()
      .then((current) => {
        if (!active) return;
        if (current) {
          accept(current);
          setConnection('live');
        } else {
          setConnection('demo');
        }
      })
      .catch(() => {
        if (active) setConnection('demo');
      });

    const socket = createLiveSocket(getDeviceToken(), {
      onSnapshot: (next) => {
        if (!active) return;
        accept(next);
        setConnection('live');
      },
      onConnected: () => {
        if (active) setConnection('live');
      },
      onDisconnected: () => {
        if (active) setConnection('demo');
      },
      onActivity: () => {
        if (active) void refresh();
      },
    });
    socket.connect();

    return () => {
      active = false;
      socket.disconnect();
    };
  }, [accept, refresh]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const mutate = useCallback(
    async (
      optimistic: (current: LiveSnapshot) => LiveSnapshot,
      remote: (current: LiveSnapshot) => Promise<LiveSnapshot | null>,
      successMessage?: string,
    ) => {
      const before = snapshotRef.current;
      const optimisticValue = optimistic(before);
      setSnapshot(optimisticValue);
      snapshotRef.current = optimisticValue;
      try {
        const incoming = await remote(before);
        if (incoming) accept(incoming);
        if (successMessage) setNotice(successMessage);
      } catch {
        setConnection('demo');
        if (successMessage) setNotice(`${successMessage}${t('notice.demoSuffix')}`);
      }
    },
    [accept, t],
  );

  const synchronizeConfiguration = useCallback(
    async (
      remote: (current: LiveSnapshot) => Promise<LiveSnapshot | null>,
      successMessage: string,
      failureMessage: string,
    ) => {
      const before = snapshotRef.current;
      try {
        const incoming = await remote(before);
        if (!incoming) throw new Error('Missing synchronized snapshot');
        accept(incoming);
        setNotice(successMessage);
      } catch (error) {
        setConnection('demo');
        setNotice(failureMessage);
        throw error;
      }
    },
    [accept],
  );

  const actions = useMemo<LiveActions>(
    () => ({
      setStage: async (stage) => {
        await mutate(
          (current) => {
            const mock = getMockSnapshot(stage);
            return {
              ...current,
              event: { ...current.event, stage, lockEndsAt: mock.event.lockEndsAt },
              counts: mock.counts,
              round: mock.round,
              result: mock.result,
              version: current.version + 1,
            };
          },
          (current) => liveApi.setStage(current.event.id, stage),
        );
      },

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
        const previous = snapshotRef.current.audience.stance;
        if (previous === target) return;
        window.localStorage.setItem(STANCE_KEY, target);
        await mutate(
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
              version: current.version + 1,
            };
          },
          (current) => liveApi.changeStance(current.event.id, target),
          t('notice.stanceChanged', { side: stanceLabel(target) }),
        );
      },

      sendBarrage: async (content) => {
        const clean = content.trim().slice(0, 80);
        if (!clean) return;
        await mutate(
          (current) => {
            const barrage: Barrage = {
              id: `local-${Date.now()}`,
              nickname: current.audience.nickname,
              content: clean,
              side: current.audience.stance === 'undecided' ? null : current.audience.stance,
              createdAt: new Date().toISOString(),
              status: 'visible',
            };
            return {
              ...current,
              barrages: [...current.barrages, barrage].slice(-24),
              version: current.version + 1,
            };
          },
          (current) => liveApi.sendBarrage(current.event.id, clean),
          t('notice.barrageSent'),
        );
      },

      deleteBarrage: async (id) => {
        await mutate(
          (current) => ({
            ...current,
            barrages: current.barrages.filter((item) => item.id !== id),
            version: current.version + 1,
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
            version: current.version + 1,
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
            version: current.version + 1,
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
            version: current.version + 1,
          }),
          (current) => liveApi.endRound(current.event.id),
          t('notice.roundSaved'),
        );
      },

      beginEnding: async () => {
        await mutate(
          (current) => ({
            ...current,
            event: {
              ...current.event,
              stage: 'ending',
              lockEndsAt: new Date(Date.now() + 10_000).toISOString(),
            },
            version: current.version + 1,
          }),
          (current) => liveApi.beginEnding(current.event.id),
        );
      },

      undoEnding: async () => {
        await mutate(
          (current) => ({
            ...current,
            event: { ...current.event, stage: 'debate', lockEndsAt: null },
            version: current.version + 1,
          }),
          (current) => liveApi.undoEnding(current.event.id),
          t('notice.endingUndone'),
        );
      },

      finalize: async () => {
        await mutate(
          (current) => ({
            ...current,
            event: { ...current.event, stage: 'result', lockEndsAt: null },
            result: resultFor(current),
            version: current.version + 1,
          }),
          (current) => liveApi.finalize(current.event.id),
        );
      },

      closeEvent: async () => {
        await mutate(
          (current) => ({
            ...current,
            event: { ...current.event, stage: 'closed', lockEndsAt: null },
            version: current.version + 1,
          }),
          (current) => liveApi.closeEvent(current.event.id),
          t('notice.eventClosed'),
        );
      },
    }),
    [mutate, stanceLabel, synchronizeConfiguration, t],
  );

  return { snapshot, connection, notice, actions };
}
