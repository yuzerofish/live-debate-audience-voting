import { useEffect, useMemo, useRef, useState } from 'react';
import { useCountdown } from '../components/Countdown';
import { PersuasionLine } from '../components/PersuasionLine';
import { ResultPanel } from '../components/ResultPanel';
import { Notice, StageChrome } from '../components/StageChrome';
import { useLiveEvent } from '../hooks/useLiveEvent';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';
import type {
  ConnectionMode,
  HostEventSummary,
  LiveActions,
  LiveSnapshot,
  Side,
  Speaker,
  Stage,
} from '../types';

const stageOrder: Stage[] = ['lobby', 'opening', 'initial', 'debate', 'ending', 'result', 'closed'];

type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed';

type DialogIntent =
  | { kind: 'ending' }
  | { kind: 'finalize' }
  | { kind: 'close' }
  | { kind: 'ban'; nickname: string }
  | null;

interface StageBriefKeys {
  audience: MessageKey;
  screen: MessageKey;
  host: MessageKey;
}

const stageBriefKeys: Record<Stage, StageBriefKeys> = {
  lobby: {
    audience: 'host.brief.lobby.audience',
    screen: 'host.brief.lobby.screen',
    host: 'host.brief.lobby.host',
  },
  opening: {
    audience: 'host.brief.opening.audience',
    screen: 'host.brief.opening.screen',
    host: 'host.brief.opening.host',
  },
  initial: {
    audience: 'host.brief.initial.audience',
    screen: 'host.brief.initial.screen',
    host: 'host.brief.initial.host',
  },
  debate: {
    audience: 'host.brief.debate.audience',
    screen: 'host.brief.debate.screen',
    host: 'host.brief.debate.host',
  },
  ending: {
    audience: 'host.brief.ending.audience',
    screen: 'host.brief.ending.screen',
    host: 'host.brief.ending.host',
  },
  result: {
    audience: 'host.brief.result.audience',
    screen: 'host.brief.result.screen',
    host: 'host.brief.result.host',
  },
  closed: {
    audience: 'host.brief.closed.audience',
    screen: 'host.brief.closed.screen',
    host: 'host.brief.closed.host',
  },
};

const saveStatusKeys: Record<SaveStatus, MessageKey> = {
  saved: 'host.save.saved',
  dirty: 'host.save.dirty',
  saving: 'host.save.saving',
  failed: 'host.save.failed',
};

function formatElapsed(startedAt: string | null | undefined, now: number): string {
  if (!startedAt) return '00:00';
  const seconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const minutesPart = Math.floor(seconds / 60).toString().padStart(2, '0');
  const secondsPart = (seconds % 60).toString().padStart(2, '0');
  return `${minutesPart}:${secondsPart}`;
}

function SaveStatusBadge({ status }: { status: SaveStatus }): JSX.Element {
  const { t } = useI18n();
  return <span className={`save-status save-status--${status}`}>{t(saveStatusKeys[status])}</span>;
}

function StageProgress({ stage }: { stage: Stage }): JSX.Element {
  const { stageLabel, t } = useI18n();
  const currentIndex = stageOrder.indexOf(stage);
  const next = stageOrder[currentIndex + 1];
  return (
    <div className="stage-progress" aria-label={t('host.progressDetailAria', { current: currentIndex + 1, total: stageOrder.length })}>
      <span>{t('host.progress', { current: currentIndex + 1, total: stageOrder.length })}</span>
      <div aria-hidden="true">
        {stageOrder.map((item, index) => (
          <i key={item} className={index < currentIndex ? 'is-complete' : index === currentIndex ? 'is-current' : ''} />
        ))}
      </div>
      <small>{next ? t('host.nextStage', { stage: stageLabel(next) }) : t('host.flowComplete')}</small>
    </div>
  );
}

function NextStageControl({
  stage,
  busy,
  onAdvance,
  onAskEnding,
  onUndoEnding,
  onAskFinalize,
  onAskClose,
}: {
  stage: Stage;
  busy: boolean;
  onAdvance: (stage: Stage) => void;
  onAskEnding: () => void;
  onUndoEnding: () => void;
  onAskFinalize: () => void;
  onAskClose: () => void;
}): JSX.Element {
  const { t } = useI18n();
  if (stage === 'lobby') {
    return <button className="primary-action command-action" disabled={busy} onClick={() => onAdvance('opening')}>{t('host.startOpening')}</button>;
  }
  if (stage === 'opening') {
    return <button className="primary-action command-action" disabled={busy} onClick={() => onAdvance('initial')}>{t('host.openInitial')}</button>;
  }
  if (stage === 'initial') {
    return <button className="primary-action command-action" disabled={busy} onClick={() => onAdvance('debate')}>{t('host.startDebate')}</button>;
  }
  if (stage === 'debate') {
    return <button className="warning-action command-action" disabled={busy} onClick={onAskEnding}>{t('host.askEnding')}</button>;
  }
  if (stage === 'ending') {
    return (
      <div className="ending-actions command-ending-actions">
        <button className="secondary-action" disabled={busy} onClick={onUndoEnding}>{t('host.undoEnding')}</button>
        <button className="danger-action" disabled={busy} onClick={onAskFinalize}>{t('host.lockNow')}</button>
      </div>
    );
  }
  if (stage === 'result') {
    return <button className="danger-outline-action command-action" disabled={busy} onClick={onAskClose}>{t('host.closeEvent')}</button>;
  }
  return (
    <div className="command-disabled-action">
      <button className="secondary-action command-action" disabled>{t('host.closed')}</button>
      <small>{t('host.closedNoNext')}</small>
    </div>
  );
}

function CommandCenter({
  snapshot,
  connection,
  seconds,
  busy,
  isMockPreview,
  onAdvance,
  onAskEnding,
  onUndoEnding,
  onAskFinalize,
  onAskClose,
}: {
  snapshot: LiveSnapshot;
  connection: ConnectionMode;
  seconds: number;
  busy: boolean;
  isMockPreview: boolean;
  onAdvance: (stage: Stage) => void;
  onAskEnding: () => void;
  onUndoEnding: () => void;
  onAskFinalize: () => void;
  onAskClose: () => void;
}): JSX.Element {
  const { stageLabel, stanceLabel, t } = useI18n();
  const stage = snapshot.event.stage;
  const brief = stageBriefKeys[stage];
  const speaking = snapshot.round?.status === 'speaking';
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!speaking) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [speaking]);

  return (
    <section className={`command-center command-center--${stage}`} aria-labelledby="command-center-title">
      {connection !== 'live' && (
        <div className={`command-connection command-connection--${isMockPreview ? 'preview' : 'warning'}`} role="status">
          <i aria-hidden="true" />
          <span>{isMockPreview ? t('host.previewNotice') : connection === 'connecting' ? t('host.connectingNotice') : t('host.connectionIssueNotice')}</span>
        </div>
      )}
      <div className="command-center__grid">
        <div className="command-stage">
          <span>{t('host.currentControl')}</span>
          <div>
            <strong id="command-center-title">{stageLabel(stage)}</strong>
            {stage === 'ending' && <b className="command-countdown" aria-label={t('host.lockCountdownAria', { seconds })}>{seconds}<small>{t('common.second')}</small></b>}
          </div>
          <p title={snapshot.event.title}>{snapshot.event.title}</p>
          <StageProgress stage={stage} />
        </div>

        <div className="command-cues">
          <article>
            <span>{t('host.audienceNow')}</span>
            <strong>{t(brief.audience)}</strong>
          </article>
          <article>
            <span>{t('host.screenNow')}</span>
            <strong>{t(brief.screen)}</strong>
          </article>
          <article className="command-cue--host">
            <span>{t('host.hostNow')}</span>
            <strong>{speaking ? t('host.watchLiveRound') : t(brief.host)}</strong>
          </article>
          {speaking && snapshot.round && (
            <div className={`command-live-round command-live-round--${snapshot.round.side}`}>
              <span><i />{t('host.speaking')}</span>
              <strong>{snapshot.round.speaker}</strong>
              <small>{t('host.roundMeta', { number: snapshot.round.number, side: stanceLabel(snapshot.round.side), elapsed: formatElapsed(snapshot.round.startedAt, now) })}</small>
            </div>
          )}
        </div>

        <div className="command-next">
          <span>{t('host.primaryNext')}</span>
          <NextStageControl
            stage={stage}
            busy={busy || (connection === 'connecting' && !isMockPreview)}
            onAdvance={onAdvance}
            onAskEnding={onAskEnding}
            onUndoEnding={onUndoEnding}
            onAskFinalize={onAskFinalize}
            onAskClose={onAskClose}
          />
          {busy && <small className="command-busy">{t('host.syncingLive')}</small>}
        </div>
      </div>
    </section>
  );
}

function MetricCard({
  label,
  value,
  note,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  note: string;
  tone?: 'neutral' | 'affirmative' | 'negative' | 'amber';
}): JSX.Element {
  return (
    <article className={`stage-metric stage-metric--${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

function StageData({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const stage = snapshot.event.stage;
  const effective = snapshot.counts.affirmative + snapshot.counts.negative;
  const affirmativePercent = effective ? Math.round((snapshot.counts.affirmative / effective) * 100) : 0;
  const negativePercent = effective ? 100 - affirmativePercent : 0;
  const conversionDelta = snapshot.conversion.affirmative - snapshot.conversion.negative;
  const conversionLead = conversionDelta > 0
    ? t('host.conversionLead', { side: stanceLabel('affirmative'), count: conversionDelta })
    : conversionDelta < 0
      ? t('host.conversionLead', { side: stanceLabel('negative'), count: Math.abs(conversionDelta) })
      : t('host.conversionEven');

  const metrics = stage === 'lobby' || stage === 'opening'
    ? [
        { label: t('host.online'), value: snapshot.counts.online, note: t('host.onlineNote'), tone: 'neutral' as const },
        { label: t('host.waitingToVote'), value: snapshot.counts.undecided, note: t('host.voteNotOpen'), tone: 'amber' as const },
      ]
    : stage === 'initial'
      ? [
          { label: t('host.submittedStances'), value: effective, note: t('host.roundVoteTotal'), tone: 'amber' as const },
          { label: stanceLabel('undecided'), value: snapshot.counts.undecided, note: t('host.canWait'), tone: 'neutral' as const },
          { label: stanceLabel('affirmative'), value: snapshot.counts.affirmative, note: `${affirmativePercent}%`, tone: 'affirmative' as const },
          { label: stanceLabel('negative'), value: snapshot.counts.negative, note: `${negativePercent}%`, tone: 'negative' as const },
        ]
      : [
          { label: t('host.recordedVotes'), value: effective, note: t('host.includesOffline'), tone: 'amber' as const },
          { label: t('host.online'), value: snapshot.counts.online, note: t('host.connectionEstimate'), tone: 'neutral' as const },
          { label: stanceLabel('undecided'), value: snapshot.counts.undecided, note: t('host.noCurrentStance'), tone: 'neutral' as const },
          { label: t('host.netConversionLead'), value: conversionLead, note: t('host.relativeToInitial'), tone: 'amber' as const },
        ];

  return (
    <section className="work-panel stage-data" aria-labelledby="stage-data-title">
      <div className="work-panel__head">
        <div>
          <span>{t('host.stageData')}</span>
          <strong id="stage-data-title">{stage === 'lobby' || stage === 'opening' ? t('host.admissionData') : stage === 'initial' ? t('host.initialVoteData') : t('host.liveStance')}</strong>
        </div>
        <small>{t('host.dataVersion', { version: snapshot.version })}</small>
      </div>
      <div className={`stage-metrics stage-metrics--${metrics.length}`}>
        {metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}
      </div>
      {effective === 0 ? (
        <div className="vote-empty" role="status">
          <div aria-hidden="true"><i /><i /></div>
          <strong>{t('host.noVoteData')}</strong>
          <span>{t('host.noVoteDataBody', { affirmative: stanceLabel('affirmative'), negative: stanceLabel('negative') })}</span>
        </div>
      ) : (
        <PersuasionLine counts={snapshot.counts} compact className="host-persuasion" />
      )}
      <p className="data-definition">{t('host.dataDefinition')}</p>
    </section>
  );
}

function roundDisabledReasonKey(snapshot: LiveSnapshot, hasSpeaker: boolean, writeDisabled: boolean): MessageKey | null {
  if (writeDisabled) return 'host.writeOffline';
  if (snapshot.event.stage === 'lobby' || snapshot.event.stage === 'opening') {
    return 'host.roundLockedBeforeInitial';
  }
  if (snapshot.event.stage === 'initial') return 'host.roundLockedInitial';
  if (snapshot.event.stage === 'ending') return 'host.roundLockedEnding';
  if (snapshot.event.stage === 'result' || snapshot.event.stage === 'closed') return 'host.roundLockedResult';
  if (!hasSpeaker) return 'host.roundLockedNoSpeaker';
  return null;
}

function RoundControl({ snapshot, actions, writeDisabled }: { snapshot: LiveSnapshot; actions: LiveActions; writeDisabled: boolean }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const [side, setSide] = useState<Side>('affirmative');
  const sideSpeakers = snapshot.speakers.filter((speaker) => speaker.side === side);
  const [speakerId, setSpeakerId] = useState(sideSpeakers[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const speaking = snapshot.round?.status === 'speaking';
  const disabledReasonKey = roundDisabledReasonKey(snapshot, sideSpeakers.length > 0, writeDisabled);
  const disabledReason = disabledReasonKey ? t(disabledReasonKey) : null;
  const disabled = Boolean(disabledReason);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!sideSpeakers.some((speaker) => speaker.id === speakerId)) setSpeakerId(sideSpeakers[0]?.id ?? '');
  }, [sideSpeakers, speakerId]);

  useEffect(() => {
    if (!speaking) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [speaking]);

  const selectedSpeaker = sideSpeakers.find((speaker) => speaker.id === speakerId);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="work-panel round-control" aria-labelledby="round-control-title">
      <div className="work-panel__head">
        <div>
          <span>{t('host.roundControl')}</span>
          <strong id="round-control-title">{speaking ? t('host.roundInProgress', { number: snapshot.round?.number ?? 0 }) : snapshot.round?.status === 'complete' ? t('host.roundRecorded', { number: snapshot.round.number }) : t('host.prepareRound')}</strong>
        </div>
        <span className={`control-status ${speaking ? 'is-live' : ''}`}><i />{speaking ? t('host.timing') : t('host.waiting')}</span>
      </div>
      {speaking && snapshot.round ? (
        <div className={`active-speaker active-speaker--${snapshot.round.side}`}>
          <div>
            <span>{t('screen.speaking', { side: stanceLabel(snapshot.round.side) })}</span>
            <strong>{snapshot.round.speaker}</strong>
            <small>{t('host.roundElapsed', { number: snapshot.round.number, elapsed: formatElapsed(snapshot.round.startedAt, now) })}</small>
          </div>
          <button type="button" disabled={busy || writeDisabled} onClick={() => void run(actions.endRound)}>{t('host.endRound')}</button>
          {busy && <small className="inline-help">{t('host.savingRound')}</small>}
        </div>
      ) : (
        <div className="round-form">
          <div className="side-segment" aria-label={t('host.speakerSideAria')}>
            <button className={side === 'affirmative' ? 'is-active' : ''} type="button" onClick={() => setSide('affirmative')} aria-pressed={side === 'affirmative'} aria-describedby={disabledReason ? 'round-disabled-reason' : undefined} disabled={disabled || busy}>{stanceLabel('affirmative')}</button>
            <button className={side === 'negative' ? 'is-active' : ''} type="button" onClick={() => setSide('negative')} aria-pressed={side === 'negative'} aria-describedby={disabledReason ? 'round-disabled-reason' : undefined} disabled={disabled || busy}>{stanceLabel('negative')}</button>
          </div>
          <label className="field-label" htmlFor="speaker-name">{t('host.chooseSpeaker')}</label>
          <select className="text-field speaker-select" id="speaker-name" value={speakerId} onChange={(event) => setSpeakerId(event.target.value)} disabled={disabled || busy} aria-describedby={disabledReason ? 'round-disabled-reason' : undefined}>
            {sideSpeakers.length === 0 && <option value="">{t('host.configureSideFirst')}</option>}
            {sideSpeakers.map((speaker) => <option key={speaker.id} value={speaker.id}>{speaker.name}</option>)}
          </select>
          <button className="primary-action" type="button" onClick={() => selectedSpeaker && void run(() => actions.startRound(selectedSpeaker.name, side))} aria-describedby={disabledReason ? 'round-disabled-reason' : undefined} disabled={disabled || busy || !selectedSpeaker}>{t('host.startSpeaking')}</button>
          {disabledReason && <p className="control-lock-reason" id="round-disabled-reason"><i aria-hidden="true" />{disabledReason}</p>}
          {!disabledReason && busy && <p className="inline-help">{t('host.syncingRound')}</p>}
        </div>
      )}
    </section>
  );
}

function SpeakerSetup({ snapshot, actions, writeDisabled }: { snapshot: LiveSnapshot; actions: LiveActions; writeDisabled: boolean }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const [draft, setDraft] = useState<Speaker[]>(snapshot.speakers);
  const [name, setName] = useState('');
  const [side, setSide] = useState<Side>('affirmative');
  const [status, setStatus] = useState<SaveStatus>('saved');
  const locked = writeDisabled || snapshot.event.stage === 'result' || snapshot.event.stage === 'closed' || snapshot.round?.status === 'speaking';
  const signature = JSON.stringify(snapshot.speakers);
  const dirty = JSON.stringify(draft) !== signature;

  useEffect(() => {
    if (status !== 'saved') return;
    setDraft(snapshot.speakers);
  }, [signature, snapshot.speakers, status]);

  const updateDraft = (updater: (current: Speaker[]) => Speaker[]) => {
    setDraft((current) => updater(current));
    setStatus('dirty');
  };

  const addSpeaker = () => {
    const clean = name.trim();
    if (!clean || draft.some((speaker) => speaker.name === clean) || locked) return;
    updateDraft((current) => [...current, { id: `speaker-${Date.now()}`, name: clean, side }]);
    setName('');
  };

  const save = async () => {
    setStatus('saving');
    try {
      await actions.configureSpeakers(draft);
      setStatus('saved');
    } catch {
      setStatus('failed');
    }
  };

  const lockedReason = writeDisabled
    ? t('host.writeOffline')
    : snapshot.event.stage === 'result' || snapshot.event.stage === 'closed'
    ? t('host.speakersLockedResult')
    : t('host.speakersLockedRound');

  return (
    <section className="settings-card speaker-setup" aria-labelledby="speaker-setup-title">
      <div className="settings-card__head">
        <div><span>{t('host.speakers')}</span><strong id="speaker-setup-title">{t(draft.length === 1 ? 'common.person.one' : 'common.person.other', { count: draft.length })}</strong></div>
        <SaveStatusBadge status={dirty && status === 'saved' ? 'dirty' : status} />
      </div>
      <p className="speaker-setup__hint">{t('host.speakerHint')}</p>
      <div className="speaker-rosters">
        {(['affirmative', 'negative'] as Side[]).map((rosterSide) => {
          const roster = draft.filter((speaker) => speaker.side === rosterSide);
          return (
            <div className={`speaker-roster speaker-roster--${rosterSide}`} key={rosterSide}>
              <strong>{stanceLabel(rosterSide)}</strong>
              <div>
                {roster.map((speaker) => (
                  <span className="speaker-chip" key={speaker.id}>
                    {speaker.name}
                    <button type="button" aria-label={t('host.removeSpeaker', { speaker: speaker.name })} title={locked ? lockedReason : roster.length <= 1 ? t('host.keepOneSpeaker') : t('host.removeSpeaker', { speaker: speaker.name })} disabled={locked || roster.length <= 1 || status === 'saving'} onClick={() => updateDraft((current) => current.filter((item) => item.id !== speaker.id))}>×</button>
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="speaker-add-row">
        <input className="text-field" value={name} maxLength={40} placeholder={t('host.speakerPlaceholder')} disabled={locked || status === 'saving'} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') addSpeaker(); }} />
        <select className="text-field" value={side} disabled={locked || status === 'saving'} onChange={(event) => setSide(event.target.value as Side)} aria-label={t('host.speakerSideAria')}>
          <option value="affirmative">{stanceLabel('affirmative')}</option>
          <option value="negative">{stanceLabel('negative')}</option>
        </select>
        <button className="secondary-action" type="button" disabled={locked || status === 'saving' || !name.trim()} title={!name.trim() ? t('host.addSpeakerTitle') : undefined} onClick={addSpeaker}>{t('host.add')}</button>
      </div>
      {!locked && !name.trim() && <small className="inline-help">{t('host.addSpeakerHint')}</small>}
      <button className="primary-action speaker-save" type="button" disabled={locked || !dirty || status === 'saving'} onClick={() => void save()}>{status === 'saving' ? t('host.saving') : status === 'failed' ? t('host.retrySaveSpeakers') : t('host.saveSpeakers')}</button>
      {locked && <small className="setting-lock-reason">{lockedReason}</small>}
      {!locked && !dirty && status !== 'failed' && <small className="setting-saved-reason">{t('host.speakersSynced')}</small>}
      {status === 'failed' && <small className="setting-error">{t('host.saveFailed')}</small>}
    </section>
  );
}

function TopicSetup({ snapshot, actions, writeDisabled }: { snapshot: LiveSnapshot; actions: LiveActions; writeDisabled: boolean }): JSX.Element {
  const { t } = useI18n();
  const [topic, setTopic] = useState(snapshot.event.title);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const locked = writeDisabled || snapshot.round?.status === 'speaking' || snapshot.event.stage === 'result' || snapshot.event.stage === 'closed';
  const clean = topic.trim();
  const dirty = clean !== snapshot.event.title;

  useEffect(() => {
    if (status !== 'saved') return;
    setTopic(snapshot.event.title);
  }, [snapshot.event.title, status]);

  const save = async () => {
    setStatus('saving');
    try {
      await actions.configureEvent(clean);
      setStatus('saved');
    } catch {
      setStatus('failed');
    }
  };

  const lockedReason = writeDisabled
    ? t('host.writeOffline')
    : snapshot.round?.status === 'speaking'
    ? t('host.topicLockedRound')
    : t('host.topicLockedResult');
  const invalidReason = clean.length < 4 ? t('host.topicMinLength') : !dirty ? t('host.topicSynced') : null;

  return (
    <section className="settings-card topic-setup" aria-labelledby="topic-setup-title">
      <div className="settings-card__head">
        <div><span>{t('host.topic')}</span><strong id="topic-setup-title">{t('host.topicSync')}</strong></div>
        <SaveStatusBadge status={dirty && status === 'saved' ? 'dirty' : status} />
      </div>
      <label className="field-label" htmlFor="event-topic">{t('host.topicCount', { count: topic.length })}</label>
      <textarea id="event-topic" className="topic-field" value={topic} maxLength={80} disabled={locked || status === 'saving'} onChange={(event) => { setTopic(event.target.value); setStatus(event.target.value.trim() === snapshot.event.title ? 'saved' : 'dirty'); }} />
      <button className="primary-action topic-save" type="button" disabled={locked || clean.length < 4 || !dirty || status === 'saving'} onClick={() => void save()}>{status === 'saving' ? t('host.saving') : status === 'failed' ? t('host.retrySaveTopic') : t('host.saveTopic')}</button>
      {locked && <small className="setting-lock-reason">{lockedReason}</small>}
      {!locked && invalidReason && <small className="setting-saved-reason">{invalidReason}</small>}
      {status === 'failed' && <small className="setting-error">{t('host.saveFailed')}</small>}
    </section>
  );
}

function ModerationPanel({
  snapshot,
  actions,
  connection,
  isMockPreview,
  writeDisabled,
  onAskBan,
}: {
  snapshot: LiveSnapshot;
  actions: LiveActions;
  connection: ConnectionMode;
  isMockPreview: boolean;
  writeDisabled: boolean;
  onAskBan: (nickname: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const items = snapshot.barrages.slice().reverse();
  const visibleCount = items.filter((item) => item.status === 'visible').length;
  const connectionIssue = connection !== 'live' && !isMockPreview;

  return (
    <section className="work-panel moderation-panel" aria-labelledby="moderation-title">
      <div className="work-panel__head">
        <div><span>{t('host.moderation')}</span><strong id="moderation-title">{t('host.latestMessages')}</strong></div>
        <span className="moderation-count">{t(visibleCount === 1 ? 'common.message.one' : 'common.message.other', { count: visibleCount })}</span>
      </div>
      {connectionIssue && (
        <div className="moderation-connection-warning" role="status">
          <i aria-hidden="true" />
          <span>{t('host.moderationConnectionIssue')}</span>
        </div>
      )}
      <div className="moderation-list">
        {items.length === 0 ? (
          <div className={`moderation-empty ${connectionIssue ? 'moderation-empty--error' : ''}`}>
            <i aria-hidden="true" />
            <strong>{connectionIssue ? t('host.moderationUnavailable') : t('host.moderationEmpty')}</strong>
            <span>{connectionIssue ? t('host.moderationUnavailableBody') : t('host.moderationEmptyBody')}</span>
          </div>
        ) : items.map((item) => (
          <article className={`moderation-item ${item.status === 'hidden' ? 'is-hidden' : ''}`} key={item.id}>
            <div>
              <span><i className={`side-dot side-dot--${item.side ?? 'neutral'}`} />{item.nickname}{item.status === 'hidden' && <b>{t('host.muted')}</b>}</span>
              <p title={item.content}>{item.content}</p>
            </div>
            <div className="moderation-actions">
              <button type="button" disabled={writeDisabled} onClick={() => void actions.deleteBarrage(item.id)}>{t('host.delete')}</button>
              {item.status === 'visible' && <button className="moderation-ban" type="button" disabled={writeDisabled} onClick={() => onAskBan(item.nickname)}>{t('host.mute')}</button>}
            </div>
          </article>
        ))}
      </div>
      <p className="moderation-footnote">{t('host.moderationFootnote')}</p>
    </section>
  );
}

function ActivitySettings({ snapshot, actions, writeDisabled }: { snapshot: LiveSnapshot; actions: LiveActions; writeDisabled: boolean }): JSX.Element {
  const { t } = useI18n();
  const [open, setOpen] = useState(snapshot.event.stage === 'lobby');
  const previousStage = useRef(snapshot.event.stage);

  useEffect(() => {
    if (snapshot.event.stage === 'lobby' && previousStage.current !== 'lobby') setOpen(true);
    if (previousStage.current === 'lobby' && snapshot.event.stage !== 'lobby') setOpen(false);
    previousStage.current = snapshot.event.stage;
  }, [snapshot.event.stage]);

  return (
    <section className={`host-settings ${open ? 'is-open' : ''}`}>
      <button className="host-settings__toggle" type="button" aria-expanded={open} aria-controls="host-settings-content" onClick={() => setOpen((current) => !current)}>
        <span><i aria-hidden="true">{open ? '−' : '+'}</i><strong>{t('host.eventSettings')}</strong><small>{t('host.settingsSummary', { title: snapshot.event.title, count: snapshot.speakers.length })}</small></span>
        <b>{open ? t('host.collapseSettings') : t('host.expandSettings')}</b>
      </button>
      {open && (
        <div className="host-settings__content" id="host-settings-content">
          <TopicSetup snapshot={snapshot} actions={actions} writeDisabled={writeDisabled} />
          <SpeakerSetup snapshot={snapshot} actions={actions} writeDisabled={writeDisabled} />
        </div>
      )}
    </section>
  );
}

function HostActivityBar({
  events,
  currentEventId,
  snapshot,
  pending,
  stageBusy,
  onRequestSwitch,
  onRequestCreate,
  onRequestStage,
}: {
  events: HostEventSummary[];
  currentEventId: string;
  snapshot: LiveSnapshot;
  pending: boolean;
  stageBusy: boolean;
  onRequestSwitch: (event: HostEventSummary) => void;
  onRequestCreate: () => void;
  onRequestStage: (stage: Stage) => void;
}): JSX.Element {
  const { stageLabel, t } = useI18n();
  const fallback: HostEventSummary = {
    id: snapshot.event.id,
    title: snapshot.event.seriesName,
    topic: snapshot.event.title,
    stage: snapshot.event.stage,
    phase: snapshot.event.stage,
    createdAt: '',
    updatedAt: '',
    participantCount: snapshot.counts.affirmative + snapshot.counts.negative + snapshot.counts.undecided,
    onlineCount: snapshot.counts.online,
    isCurrent: true,
  };
  const displayedEvents = events.length ? events : [fallback];
  const current = displayedEvents.find((event) => event.id === currentEventId) ?? fallback;
  const speaking = snapshot.round?.status === 'speaking';
  const stageLocked = speaking || ['debate', 'ending', 'result', 'closed'].includes(snapshot.event.stage);
  const activityLocked = speaking || snapshot.event.stage === 'ending';
  const busy = pending || stageBusy;

  return (
    <section className="host-activity-bar" aria-labelledby="host-activity-title">
      <div className="host-activity-bar__context">
        <span id="host-activity-title">{t('host.activity.current')}</span>
        <strong>{current.title}</strong>
        <p title={current.topic}>{current.topic}</p>
        <small>
          {stageLabel(current.stage)} · {t('host.activity.participants', { count: current.participantCount })}
        </small>
      </div>

      <label className="host-activity-field">
        <span>{t('host.activity.switchLabel')}</span>
        <select
          value={currentEventId || snapshot.event.id}
          disabled={busy || activityLocked || displayedEvents.length < 2}
          onChange={(event) => {
            const selected = displayedEvents.find((item) => item.id === event.target.value);
            if (selected && selected.id !== currentEventId) onRequestSwitch(selected);
          }}
        >
          {displayedEvents.map((event) => (
            <option key={event.id} value={event.id}>
              {event.title} · {stageLabel(event.stage)}
            </option>
          ))}
        </select>
      </label>

      <label className="host-activity-field">
        <span>{t('host.activity.stageLabel')}</span>
        <select
          value={snapshot.event.stage}
          disabled={busy || stageLocked}
          onChange={(event) => onRequestStage(event.target.value as Stage)}
        >
          {stageOrder.map((stage) => (
            <option key={stage} value={stage} disabled={!['lobby', 'opening', 'initial', 'debate'].includes(stage)}>
              {stageLabel(stage)}
            </option>
          ))}
        </select>
      </label>

      <button
        className="primary-action host-activity-bar__create"
        type="button"
        disabled={busy || activityLocked}
        onClick={onRequestCreate}
      >
        {snapshot.event.stage === 'closed' ? t('host.activity.createNext') : t('host.activity.create')}
      </button>

      <p className={`host-activity-bar__help ${stageLocked ? 'is-locked' : ''}`}>
        {speaking
          ? t('host.activity.lockedSpeaking')
          : snapshot.event.stage === 'debate'
            ? t('host.activity.lockedDebate')
            : snapshot.event.stage === 'ending'
              ? t('host.activity.lockedEnding')
              : t('host.activity.stageHelp')}
      </p>
    </section>
  );
}

function SwitchActivityDialog({
  event,
  pending,
  onCancel,
  onConfirm,
}: {
  event: HostEventSummary;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element {
  const { stageLabel, t } = useI18n();
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onCancel}>
      <section
        className="confirm-dialog host-activity-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="switch-activity-title"
        onKeyDown={(keyboardEvent) => { if (keyboardEvent.key === 'Escape' && !pending) onCancel(); }}
        onMouseDown={(mouseEvent) => mouseEvent.stopPropagation()}
      >
        <span className="dialog-icon" aria-hidden="true">↗</span>
        <span>{t('host.activity.switchEyebrow')}</span>
        <h2 id="switch-activity-title">{t('host.activity.switchTitle', { title: event.title })}</h2>
        <p>{t('host.activity.switchBody', { stage: stageLabel(event.stage) })}</p>
        <div>
          <button type="button" className="secondary-action" onClick={onCancel} disabled={pending} autoFocus>
            {t('host.activity.keepCurrent')}
          </button>
          <button type="button" className="primary-action" onClick={onConfirm} disabled={pending}>
            {pending ? t('host.activity.switching') : t('host.activity.confirmSwitch')}
          </button>
        </div>
      </section>
    </div>
  );
}

function StageJumpDialog({ pending, onCancel, onConfirm }: { pending: boolean; onCancel: () => void; onConfirm: () => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onCancel}>
      <section
        className="confirm-dialog confirm-dialog--warning host-activity-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stage-jump-title"
        onKeyDown={(keyboardEvent) => { if (keyboardEvent.key === 'Escape' && !pending) onCancel(); }}
        onMouseDown={(mouseEvent) => mouseEvent.stopPropagation()}
      >
        <span className="dialog-icon" aria-hidden="true">!</span>
        <span>{t('host.activity.stageConfirmEyebrow')}</span>
        <h2 id="stage-jump-title">{t('host.activity.stageConfirmTitle')}</h2>
        <p>{t('host.activity.stageConfirmBody')}</p>
        <div>
          <button type="button" className="secondary-action" onClick={onCancel} disabled={pending} autoFocus>{t('host.cancel')}</button>
          <button type="button" className="warning-action" onClick={onConfirm} disabled={pending}>
            {pending ? t('host.activity.stageChanging') : t('host.activity.stageConfirm')}
          </button>
        </div>
      </section>
    </div>
  );
}

function CreateActivityDialog({
  pending,
  onCancel,
  onCreate,
}: {
  pending: boolean;
  onCancel: () => void;
  onCreate: (title: string, topic: string) => Promise<boolean>;
}): JSX.Element {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const cleanTitle = title.trim();
  const cleanTopic = topic.trim();

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onCancel}>
      <form
        className="confirm-dialog host-activity-dialog host-activity-dialog--form"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-activity-title"
        onKeyDown={(keyboardEvent) => { if (keyboardEvent.key === 'Escape' && !pending) onCancel(); }}
        onMouseDown={(mouseEvent) => mouseEvent.stopPropagation()}
        onSubmit={(submitEvent) => {
          submitEvent.preventDefault();
          void onCreate(cleanTitle, cleanTopic).then((created) => { if (created) onCancel(); });
        }}
      >
        <span className="dialog-icon host-activity-dialog__create-icon" aria-hidden="true">＋</span>
        <span>{t('host.activity.createEyebrow')}</span>
        <h2 id="create-activity-title">{t('host.activity.createTitle')}</h2>
        <p>{t('host.activity.createBody')}</p>
        <div className="host-activity-dialog__fields">
          <label>
            <span>{t('host.activity.nameLabel')}</span>
            <input
              value={title}
              maxLength={60}
              aria-invalid={title.length > 0 && !cleanTitle}
              aria-describedby="create-activity-validation"
              placeholder={t('host.activity.namePlaceholder')}
              disabled={pending}
              onChange={(inputEvent) => setTitle(inputEvent.target.value)}
              autoFocus
            />
          </label>
          <label>
            <span>{t('host.activity.topicLabel')}</span>
            <textarea
              value={topic}
              maxLength={80}
              aria-invalid={topic.length > 0 && cleanTopic.length < 4}
              aria-describedby="create-activity-validation"
              placeholder={t('host.activity.topicPlaceholder')}
              disabled={pending}
              onChange={(inputEvent) => setTopic(inputEvent.target.value)}
            />
          </label>
        </div>
        <small className="host-activity-dialog__validation" id="create-activity-validation">{t('host.activity.validation')}</small>
        <div>
          <button type="button" className="secondary-action" onClick={onCancel} disabled={pending}>{t('host.cancel')}</button>
          <button type="submit" className="primary-action" disabled={pending || !cleanTitle || cleanTopic.length < 4}>
            {pending ? t('host.activity.creating') : t('host.activity.createAndSwitch')}
          </button>
        </div>
      </form>
    </div>
  );
}

function ConfirmDialog({
  intent,
  pending,
  onCancel,
  onConfirm,
}: {
  intent: Exclude<DialogIntent, null>;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const copy = intent.kind === 'ending'
    ? {
        eyebrow: t('host.dialog.ending.eyebrow'),
        title: t('host.dialog.ending.title'),
        body: t('host.dialog.ending.body'),
        confirm: t('host.dialog.ending.confirm'),
        tone: 'warning',
      }
    : intent.kind === 'finalize'
      ? {
          eyebrow: t('host.dialog.finalize.eyebrow'),
          title: t('host.dialog.finalize.title'),
          body: t('host.dialog.finalize.body'),
          confirm: t('host.dialog.finalize.confirm'),
          tone: 'danger',
        }
      : intent.kind === 'close'
        ? {
            eyebrow: t('host.dialog.close.eyebrow'),
            title: t('host.dialog.close.title'),
            body: t('host.dialog.close.body'),
            confirm: t('host.dialog.close.confirm'),
            tone: 'danger',
          }
        : {
            eyebrow: t('host.dialog.ban.eyebrow'),
            title: t('host.dialog.ban.title', { nickname: intent.nickname }),
            body: t('host.dialog.ban.body'),
            confirm: t('host.dialog.ban.confirm'),
            tone: 'danger',
          };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onCancel}>
      <section className={`confirm-dialog confirm-dialog--${copy.tone}`} role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" onMouseDown={(event) => event.stopPropagation()}>
        <span className="dialog-icon" aria-hidden="true">!</span>
        <span>{copy.eyebrow}</span>
        <h2 id="confirm-dialog-title">{copy.title}</h2>
        <p>{copy.body}</p>
        <div>
          <button type="button" className="secondary-action" onClick={onCancel} disabled={pending} autoFocus>{t('host.cancel')}</button>
          <button type="button" className={copy.tone === 'warning' ? 'warning-action' : 'danger-action'} onClick={onConfirm} disabled={pending}>{copy.confirm}</button>
        </div>
      </section>
    </div>
  );
}

export function HostPage(): JSX.Element {
  const { t } = useI18n();
  const {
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
  } = useLiveEvent('host');
  const [dialog, setDialog] = useState<DialogIntent>(null);
  const [switchingTo, setSwitchingTo] = useState<HostEventSummary | null>(null);
  const [creatingActivity, setCreatingActivity] = useState(false);
  const [confirmingDebate, setConfirmingDebate] = useState(false);
  const [stageBusy, setStageBusy] = useState(false);
  const seconds = useCountdown(snapshot.event.lockEndsAt);
  const isMockPreview = new URLSearchParams(window.location.search).get('mock') === '1';
  const writeDisabled = connection !== 'live' && !isMockPreview;

  const runStageAction = async (action: () => Promise<void | boolean>): Promise<boolean> => {
    if (stageBusy || writeDisabled) return false;
    setStageBusy(true);
    try {
      const result = await action();
      return result !== false;
    } finally {
      setStageBusy(false);
    }
  };

  useEffect(() => {
    if (snapshot.event.stage === 'ending' && snapshot.event.lockEndsAt && seconds === 0 && !stageBusy && !writeDisabled) {
      void runStageAction(actions.finalize);
    }
  }, [actions, seconds, snapshot.event.lockEndsAt, snapshot.event.stage, stageBusy, writeDisabled]);

  const confirmDialog = () => {
    const intent = dialog;
    if (!intent) return;
    if (intent.kind === 'ban') {
      setDialog(null);
      void actions.banAudience(intent.nickname);
      return;
    }
    const action = intent.kind === 'ending'
      ? actions.beginEnding
      : intent.kind === 'finalize'
        ? actions.finalize
        : actions.closeEvent;
    void runStageAction(action).then((completed) => {
      if (completed) setDialog(null);
    });
  };

  const liveWorkspace = useMemo(() => {
    if (snapshot.event.stage === 'result') return <ResultPanel snapshot={snapshot} compact />;
    if (snapshot.event.stage === 'closed') {
      return (
        <section className="host-closed-panel">
          <span>{t('host.closed')}</span>
          <strong>{t('host.closedReadOnly')}</strong>
          <p>{t('host.closedBody')}</p>
          <button className="primary-action host-closed-panel__next" type="button" disabled={writeDisabled} onClick={() => setCreatingActivity(true)}>
            {t('host.activity.createNext')}
          </button>
        </section>
      );
    }
    return null;
  }, [snapshot, t, writeDisabled]);

  if (!hasAuthoritativeSnapshot && connection === 'offline' && !isMockPreview) {
    return (
      <StageChrome stage="lobby" connection={connection} venue={t('host.unavailableVenue')} role="host" roleLabel={t('role.host')} className="host-app">
        <main className="host-main">
          <section className="host-unavailable" role="alert">
            <span>{t('host.unavailableEyebrow')}</span>
            <h1>{t('host.unavailableTitle')}</h1>
            <p>{notice || t('host.unavailableBody')}</p>
            <button className="primary-action" type="button" onClick={retryConnection}>{t('host.retryConnection')}</button>
          </section>
        </main>
      </StageChrome>
    );
  }

  if (hostEmpty && !isMockPreview) {
    return (
      <StageChrome stage="lobby" connection={connection} venue={t('host.unavailableVenue')} role="host" roleLabel={t('role.host')} className="host-app">
        <main className="host-main">
          <section className="host-unavailable host-empty-state">
            <span>{t('host.emptyEyebrow')}</span>
            <h1>{t('host.emptyTitle')}</h1>
            <p>{t('host.emptyBody')}</p>
            <button className="primary-action" type="button" disabled={activityPending} onClick={() => setCreatingActivity(true)}>{t('host.activity.create')}</button>
          </section>
        </main>
        {creatingActivity && (
          <CreateActivityDialog
            pending={activityPending}
            onCancel={() => { if (!activityPending) setCreatingActivity(false); }}
            onCreate={(title, topic) => actions.createEvent({ title, topic })}
          />
        )}
        <Notice>{notice}</Notice>
      </StageChrome>
    );
  }

  return (
    <StageChrome stage={snapshot.event.stage} connection={connection} venue={snapshot.event.venue} role="host" roleLabel={t('role.host')} className="host-app">
      <main className="host-main">
        <HostActivityBar
          events={hostEvents}
          currentEventId={currentEventId}
          snapshot={snapshot}
          pending={activityPending || connection !== 'live'}
          stageBusy={stageBusy}
          onRequestSwitch={setSwitchingTo}
          onRequestCreate={() => setCreatingActivity(true)}
          onRequestStage={(stage) => {
            if (stage === 'debate' && snapshot.event.stage !== 'debate') {
              setConfirmingDebate(true);
              return;
            }
            void runStageAction(() => actions.setStage(stage));
          }}
        />
        <CommandCenter
          snapshot={snapshot}
          connection={connection}
          seconds={seconds}
          busy={stageBusy || writeDisabled}
          isMockPreview={isMockPreview}
          onAdvance={(stage) => void runStageAction(() => actions.setStage(stage))}
          onAskEnding={() => setDialog({ kind: 'ending' })}
          onUndoEnding={() => void runStageAction(actions.undoEnding)}
          onAskFinalize={() => setDialog({ kind: 'finalize' })}
          onAskClose={() => setDialog({ kind: 'close' })}
        />

        {liveWorkspace ?? (
          <section className="host-workbench" aria-label={t('host.workspaceAria')}>
            <StageData snapshot={snapshot} />
            <RoundControl snapshot={snapshot} actions={actions} writeDisabled={writeDisabled} />
            <ModerationPanel snapshot={snapshot} actions={actions} connection={connection} isMockPreview={isMockPreview} writeDisabled={writeDisabled} onAskBan={(nickname) => setDialog({ kind: 'ban', nickname })} />
          </section>
        )}

        <ActivitySettings snapshot={snapshot} actions={actions} writeDisabled={writeDisabled} />
      </main>
      {dialog && <ConfirmDialog intent={dialog} pending={stageBusy} onCancel={() => { if (!stageBusy) setDialog(null); }} onConfirm={confirmDialog} />}
      {switchingTo && (
        <SwitchActivityDialog
          event={switchingTo}
          pending={activityPending}
          onCancel={() => { if (!activityPending) setSwitchingTo(null); }}
          onConfirm={() => {
            void actions.activateEvent(switchingTo.id).then((switched) => {
              if (switched) setSwitchingTo(null);
            });
          }}
        />
      )}
      {confirmingDebate && (
        <StageJumpDialog
          pending={stageBusy}
          onCancel={() => { if (!stageBusy) setConfirmingDebate(false); }}
          onConfirm={() => {
            void runStageAction(() => actions.setStage('debate')).then((changed) => {
              if (changed) setConfirmingDebate(false);
            });
          }}
        />
      )}
      {creatingActivity && (
        <CreateActivityDialog
          pending={activityPending}
          onCancel={() => { if (!activityPending) setCreatingActivity(false); }}
          onCreate={(title, topic) => actions.createEvent({ title, topic })}
        />
      )}
      <Notice>{notice}</Notice>
    </StageChrome>
  );
}
