import { useEffect, useMemo, useRef, useState } from 'react';
import { useCountdown } from '../components/Countdown';
import { PersuasionLine } from '../components/PersuasionLine';
import { ResultPanel } from '../components/ResultPanel';
import { Notice, StageChrome } from '../components/StageChrome';
import { useLiveEvent } from '../hooks/useLiveEvent';
import type { ConnectionMode, LiveActions, LiveSnapshot, Side, Speaker, Stage } from '../types';
import { stageLabels } from '../types';

const stageOrder: Stage[] = ['lobby', 'opening', 'initial', 'debate', 'ending', 'result', 'closed'];

type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed';

type DialogIntent =
  | { kind: 'ending' }
  | { kind: 'finalize' }
  | { kind: 'close' }
  | { kind: 'ban'; nickname: string }
  | null;

interface StageBrief {
  audience: string;
  screen: string;
  host: string;
}

const stageBriefs: Record<Stage, StageBrief> = {
  lobby: {
    audience: '可扫码入场，暂不能站队',
    screen: '显示辩题与入场二维码',
    host: '核对辩题、名单和现场连接',
  },
  opening: {
    audience: '已入场，等待开放站队',
    screen: '显示正式开场与本场辩题',
    host: '完成开场串词，确认观众就位',
  },
  initial: {
    audience: '可提交初始立场',
    screen: '引导初始站队，不公开实时比例',
    host: '确认投票充分，再锁定初始票',
  },
  debate: {
    audience: '可改票、发送弹幕',
    screen: '显示发言轮次与观点趋势',
    host: '控制发言节奏，留意改票与弹幕',
  },
  ending: {
    audience: '可做最后一次改票',
    screen: '显示最后站队倒计时',
    host: '观察异常；需要时撤回最后站队',
  },
  result: {
    audience: '只读查看最终结果',
    screen: '显示胜方与转化结果',
    host: '确认结果已上屏，再关闭本场',
  },
  closed: {
    audience: '活动结束，只读查看',
    screen: '显示活动结束页',
    host: '无需继续操作',
  },
};

const saveStatusLabels: Record<SaveStatus, string> = {
  saved: '已保存',
  dirty: '有未保存修改',
  saving: '同步中',
  failed: '同步失败',
};

function formatElapsed(startedAt: string | null | undefined, now: number): string {
  if (!startedAt) return '00:00';
  const seconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const minutesPart = Math.floor(seconds / 60).toString().padStart(2, '0');
  const secondsPart = (seconds % 60).toString().padStart(2, '0');
  return `${minutesPart}:${secondsPart}`;
}

function SaveStatusBadge({ status }: { status: SaveStatus }): JSX.Element {
  return <span className={`save-status save-status--${status}`}>{saveStatusLabels[status]}</span>;
}

function StageProgress({ stage }: { stage: Stage }): JSX.Element {
  const currentIndex = stageOrder.indexOf(stage);
  const next = stageOrder[currentIndex + 1];
  return (
    <div className="stage-progress" aria-label={`当前为第 ${currentIndex + 1} 阶段，共 7 阶段`}>
      <span>流程 {currentIndex + 1} / 7</span>
      <div aria-hidden="true">
        {stageOrder.map((item, index) => (
          <i key={item} className={index < currentIndex ? 'is-complete' : index === currentIndex ? 'is-current' : ''} />
        ))}
      </div>
      <small>{next ? `下一阶段：${stageLabels[next]}` : '流程已完成'}</small>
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
  if (stage === 'lobby') {
    return <button className="primary-action command-action" disabled={busy} onClick={() => onAdvance('opening')}>开始正式开场</button>;
  }
  if (stage === 'opening') {
    return <button className="primary-action command-action" disabled={busy} onClick={() => onAdvance('initial')}>开放初始站队</button>;
  }
  if (stage === 'initial') {
    return <button className="primary-action command-action" disabled={busy} onClick={() => onAdvance('debate')}>锁定初始票，进入观点交锋</button>;
  }
  if (stage === 'debate') {
    return <button className="warning-action command-action" disabled={busy} onClick={onAskEnding}>开始最后站队（10 秒后锁票）</button>;
  }
  if (stage === 'ending') {
    return (
      <div className="ending-actions command-ending-actions">
        <button className="secondary-action" disabled={busy} onClick={onUndoEnding}>撤回最后站队</button>
        <button className="danger-action" disabled={busy} onClick={onAskFinalize}>立即锁票</button>
      </div>
    );
  }
  if (stage === 'result') {
    return <button className="danger-outline-action command-action" disabled={busy} onClick={onAskClose}>关闭本场活动</button>;
  }
  return (
    <div className="command-disabled-action">
      <button className="secondary-action command-action" disabled>活动已关闭</button>
      <small>本场流程已结束，没有后续操作</small>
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
  const stage = snapshot.event.stage;
  const brief = stageBriefs[stage];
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
          <span>{isMockPreview ? '演示预览：本页操作不会影响现场' : connection === 'connecting' ? '正在连接现场服务，推进操作暂请稍候' : '现场连接异常：当前数据可能不是最新，请恢复连接后再推进流程'}</span>
        </div>
      )}
      <div className="command-center__grid">
        <div className="command-stage">
          <span>当前场控</span>
          <div>
            <strong id="command-center-title">{stageLabels[stage]}</strong>
            {stage === 'ending' && <b className="command-countdown" aria-label={`距离锁票 ${seconds} 秒`}>{seconds}<small>秒</small></b>}
          </div>
          <p title={snapshot.event.title}>{snapshot.event.title}</p>
          <StageProgress stage={stage} />
        </div>

        <div className="command-cues">
          <article>
            <span>观众现在</span>
            <strong>{brief.audience}</strong>
          </article>
          <article>
            <span>大屏正在</span>
            <strong>{brief.screen}</strong>
          </article>
          <article className="command-cue--host">
            <span>你现在要做</span>
            <strong>{speaking ? '关注当前发言与现场异常' : brief.host}</strong>
          </article>
          {speaking && snapshot.round && (
            <div className={`command-live-round command-live-round--${snapshot.round.side}`}>
              <span><i />发言中</span>
              <strong>{snapshot.round.speaker}</strong>
              <small>第 {snapshot.round.number} 轮 · {snapshot.round.side === 'affirmative' ? '正方' : '反方'} · {formatElapsed(snapshot.round.startedAt, now)}</small>
            </div>
          )}
        </div>

        <div className="command-next">
          <span>主要下一步</span>
          <NextStageControl
            stage={stage}
            busy={busy || (connection === 'connecting' && !isMockPreview)}
            onAdvance={onAdvance}
            onAskEnding={onAskEnding}
            onUndoEnding={onUndoEnding}
            onAskFinalize={onAskFinalize}
            onAskClose={onAskClose}
          />
          {busy && <small className="command-busy">正在同步现场状态…</small>}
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
  const stage = snapshot.event.stage;
  const effective = snapshot.counts.affirmative + snapshot.counts.negative;
  const affirmativePercent = effective ? Math.round((snapshot.counts.affirmative / effective) * 100) : 0;
  const negativePercent = effective ? 100 - affirmativePercent : 0;
  const conversionDelta = snapshot.conversion.affirmative - snapshot.conversion.negative;
  const conversionLead = conversionDelta > 0
    ? `正方 +${conversionDelta}`
    : conversionDelta < 0
      ? `反方 +${Math.abs(conversionDelta)}`
      : '双方持平';

  const metrics = stage === 'lobby' || stage === 'opening'
    ? [
        { label: '当前在线', value: snapshot.counts.online, note: '近期保持连接', tone: 'neutral' as const },
        { label: '等待站队', value: snapshot.counts.undecided, note: '站队尚未开放', tone: 'amber' as const },
      ]
    : stage === 'initial'
      ? [
          { label: '已提交立场', value: effective, note: '本轮累计票数', tone: 'amber' as const },
          { label: '尚未站队', value: snapshot.counts.undecided, note: '可继续等待', tone: 'neutral' as const },
          { label: '正方', value: snapshot.counts.affirmative, note: `${affirmativePercent}%`, tone: 'affirmative' as const },
          { label: '反方', value: snapshot.counts.negative, note: `${negativePercent}%`, tone: 'negative' as const },
        ]
      : [
          { label: '已记录票数', value: effective, note: '包含已离线观众', tone: 'amber' as const },
          { label: '当前在线', value: snapshot.counts.online, note: '连接人数估算', tone: 'neutral' as const },
          { label: '尚未站队', value: snapshot.counts.undecided, note: '当前没有立场', tone: 'neutral' as const },
          { label: '净转化领先', value: conversionLead, note: '相对初始立场', tone: 'amber' as const },
        ];

  return (
    <section className="work-panel stage-data" aria-labelledby="stage-data-title">
      <div className="work-panel__head">
        <div>
          <span>阶段相关数据</span>
          <strong id="stage-data-title">{stage === 'lobby' || stage === 'opening' ? '入场情况' : stage === 'initial' ? '初始站队' : '实时立场'}</strong>
        </div>
        <small>数据版本 {snapshot.version}</small>
      </div>
      <div className={`stage-metrics stage-metrics--${metrics.length}`}>
        {metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}
      </div>
      {effective === 0 ? (
        <div className="vote-empty" role="status">
          <div aria-hidden="true"><i /><i /></div>
          <strong>还没有站队数据</strong>
          <span>正方 0 票 · 反方 0 票；产生首票后显示比例</span>
        </div>
      ) : (
        <PersuasionLine counts={snapshot.counts} compact className="host-persuasion" />
      )}
      <p className="data-definition">在线人数是当前连接估算；票数会保留已离线观众的历史站队，因此两者可能不一致。</p>
    </section>
  );
}

function roundDisabledReason(snapshot: LiveSnapshot, hasSpeaker: boolean): string | null {
  if (snapshot.event.stage === 'lobby' || snapshot.event.stage === 'opening') {
    return '完成开场和初始站队，进入观点交锋后可开始发言。';
  }
  if (snapshot.event.stage === 'initial') return '先锁定初始票并进入观点交锋，发言控制随后解锁。';
  if (snapshot.event.stage === 'ending') return '最后站队期间不再开始新发言；撤回最后站队后可继续。';
  if (snapshot.event.stage === 'result' || snapshot.event.stage === 'closed') return '结果已揭晓，本场不再开始新发言。';
  if (!hasSpeaker) return '该方暂无参赛者；请在活动设置中至少添加 1 人并保存。';
  return null;
}

function RoundControl({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  const [side, setSide] = useState<Side>('affirmative');
  const sideSpeakers = snapshot.speakers.filter((speaker) => speaker.side === side);
  const [speakerId, setSpeakerId] = useState(sideSpeakers[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const speaking = snapshot.round?.status === 'speaking';
  const disabledReason = roundDisabledReason(snapshot, sideSpeakers.length > 0);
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
          <span>发言控制</span>
          <strong id="round-control-title">{speaking ? `第 ${snapshot.round?.number} 轮进行中` : snapshot.round?.status === 'complete' ? `第 ${snapshot.round.number} 轮已记录` : '准备下一轮'}</strong>
        </div>
        <span className={`control-status ${speaking ? 'is-live' : ''}`}><i />{speaking ? '正在计时' : '等待开始'}</span>
      </div>
      {speaking && snapshot.round ? (
        <div className={`active-speaker active-speaker--${snapshot.round.side}`}>
          <div>
            <span>{snapshot.round.side === 'affirmative' ? '正方发言' : '反方发言'}</span>
            <strong>{snapshot.round.speaker}</strong>
            <small>第 {snapshot.round.number} 轮 · {formatElapsed(snapshot.round.startedAt, now)}</small>
          </div>
          <button type="button" disabled={busy} onClick={() => void run(actions.endRound)}>结束发言并记录变化</button>
          {busy && <small className="inline-help">正在保存本轮数据…</small>}
        </div>
      ) : (
        <div className="round-form">
          <div className="side-segment" aria-label="发言方">
            <button className={side === 'affirmative' ? 'is-active' : ''} type="button" onClick={() => setSide('affirmative')} aria-pressed={side === 'affirmative'} aria-describedby={disabledReason ? 'round-disabled-reason' : undefined} disabled={disabled || busy}>正方</button>
            <button className={side === 'negative' ? 'is-active' : ''} type="button" onClick={() => setSide('negative')} aria-pressed={side === 'negative'} aria-describedby={disabledReason ? 'round-disabled-reason' : undefined} disabled={disabled || busy}>反方</button>
          </div>
          <label className="field-label" htmlFor="speaker-name">选择本轮发言者</label>
          <select className="text-field speaker-select" id="speaker-name" value={speakerId} onChange={(event) => setSpeakerId(event.target.value)} disabled={disabled || busy} aria-describedby={disabledReason ? 'round-disabled-reason' : undefined}>
            {sideSpeakers.length === 0 && <option value="">该方暂无参赛者</option>}
            {sideSpeakers.map((speaker) => <option key={speaker.id} value={speaker.id}>{speaker.name}</option>)}
          </select>
          <button className="primary-action" type="button" onClick={() => selectedSpeaker && void run(() => actions.startRound(selectedSpeaker.name, side))} aria-describedby={disabledReason ? 'round-disabled-reason' : undefined} disabled={disabled || busy || !selectedSpeaker}>开始发言</button>
          {disabledReason && <p className="control-lock-reason" id="round-disabled-reason"><i aria-hidden="true" />{disabledReason}</p>}
          {!disabledReason && busy && <p className="inline-help">正在同步发言状态…</p>}
        </div>
      )}
    </section>
  );
}

function SpeakerSetup({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  const [draft, setDraft] = useState<Speaker[]>(snapshot.speakers);
  const [name, setName] = useState('');
  const [side, setSide] = useState<Side>('affirmative');
  const [status, setStatus] = useState<SaveStatus>('saved');
  const locked = snapshot.event.stage === 'result' || snapshot.event.stage === 'closed' || snapshot.round?.status === 'speaking';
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

  const lockedReason = snapshot.event.stage === 'result' || snapshot.event.stage === 'closed'
    ? '结果已揭晓，名单不可修改。新活动开始后可重新配置。'
    : '当前有人发言；结束本轮后可修改名单。';

  return (
    <section className="settings-card speaker-setup" aria-labelledby="speaker-setup-title">
      <div className="settings-card__head">
        <div><span>参赛人员</span><strong id="speaker-setup-title">{draft.length} 人</strong></div>
        <SaveStatusBadge status={dirty && status === 'saved' ? 'dirty' : status} />
      </div>
      <p className="speaker-setup__hint">发言控制会按阵营显示可选人员；每方至少保留 1 人。</p>
      <div className="speaker-rosters">
        {(['affirmative', 'negative'] as Side[]).map((rosterSide) => {
          const roster = draft.filter((speaker) => speaker.side === rosterSide);
          return (
            <div className={`speaker-roster speaker-roster--${rosterSide}`} key={rosterSide}>
              <strong>{rosterSide === 'affirmative' ? '正方' : '反方'}</strong>
              <div>
                {roster.map((speaker) => (
                  <span className="speaker-chip" key={speaker.id}>
                    {speaker.name}
                    <button type="button" aria-label={`移除${speaker.name}`} title={locked ? lockedReason : roster.length <= 1 ? '每方至少保留 1 人' : `移除${speaker.name}`} disabled={locked || roster.length <= 1 || status === 'saving'} onClick={() => updateDraft((current) => current.filter((item) => item.id !== speaker.id))}>×</button>
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="speaker-add-row">
        <input className="text-field" value={name} maxLength={40} placeholder="输入参赛者姓名" disabled={locked || status === 'saving'} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') addSpeaker(); }} />
        <select className="text-field" value={side} disabled={locked || status === 'saving'} onChange={(event) => setSide(event.target.value as Side)} aria-label="参赛者阵营">
          <option value="affirmative">正方</option>
          <option value="negative">反方</option>
        </select>
        <button className="secondary-action" type="button" disabled={locked || status === 'saving' || !name.trim()} title={!name.trim() ? '输入姓名后可添加' : undefined} onClick={addSpeaker}>添加</button>
      </div>
      {!locked && !name.trim() && <small className="inline-help">输入姓名并选择阵营后可添加。</small>}
      <button className="primary-action speaker-save" type="button" disabled={locked || !dirty || status === 'saving'} onClick={() => void save()}>{status === 'saving' ? '正在同步…' : status === 'failed' ? '重试保存名单' : '保存参赛者名单'}</button>
      {locked && <small className="setting-lock-reason">{lockedReason}</small>}
      {!locked && !dirty && status !== 'failed' && <small className="setting-saved-reason">当前名单已与现场同步，无需重复保存。</small>}
      {status === 'failed' && <small className="setting-error">同步失败，修改仍保留在本页。检查现场连接后重试。</small>}
    </section>
  );
}

function TopicSetup({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  const [topic, setTopic] = useState(snapshot.event.title);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const locked = snapshot.round?.status === 'speaking' || snapshot.event.stage === 'result' || snapshot.event.stage === 'closed';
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

  const lockedReason = snapshot.round?.status === 'speaking'
    ? '当前有人发言；结束本轮后可修改辩题。'
    : '结果已揭晓，辩题不可修改。新活动开始后可重新配置。';
  const invalidReason = clean.length < 4 ? '辩题至少需要 4 个字。' : !dirty ? '当前辩题已与现场同步，无需重复保存。' : null;

  return (
    <section className="settings-card topic-setup" aria-labelledby="topic-setup-title">
      <div className="settings-card__head">
        <div><span>本场辩题</span><strong id="topic-setup-title">同步至大屏与观众端</strong></div>
        <SaveStatusBadge status={dirty && status === 'saved' ? 'dirty' : status} />
      </div>
      <label className="field-label" htmlFor="event-topic">辩题内容 · {topic.length}/80</label>
      <textarea id="event-topic" className="topic-field" value={topic} maxLength={80} disabled={locked || status === 'saving'} onChange={(event) => { setTopic(event.target.value); setStatus(event.target.value.trim() === snapshot.event.title ? 'saved' : 'dirty'); }} />
      <button className="primary-action topic-save" type="button" disabled={locked || clean.length < 4 || !dirty || status === 'saving'} onClick={() => void save()}>{status === 'saving' ? '正在同步…' : status === 'failed' ? '重试保存辩题' : '保存并同步辩题'}</button>
      {locked && <small className="setting-lock-reason">{lockedReason}</small>}
      {!locked && invalidReason && <small className="setting-saved-reason">{invalidReason}</small>}
      {status === 'failed' && <small className="setting-error">同步失败，修改仍保留在本页。检查现场连接后重试。</small>}
    </section>
  );
}

function ModerationPanel({
  snapshot,
  actions,
  connection,
  isMockPreview,
  onAskBan,
}: {
  snapshot: LiveSnapshot;
  actions: LiveActions;
  connection: ConnectionMode;
  isMockPreview: boolean;
  onAskBan: (nickname: string) => void;
}): JSX.Element {
  const items = snapshot.barrages.slice().reverse();
  const visibleCount = items.filter((item) => item.status === 'visible').length;
  const connectionIssue = connection !== 'live' && !isMockPreview;

  return (
    <section className="work-panel moderation-panel" aria-labelledby="moderation-title">
      <div className="work-panel__head">
        <div><span>弹幕治理</span><strong id="moderation-title">最近消息</strong></div>
        <span className="moderation-count">{visibleCount} 条可见</span>
      </div>
      {connectionIssue && (
        <div className="moderation-connection-warning" role="status">
          <i aria-hidden="true" />
          <span>连接异常，无法确认是否有新消息。恢复连接后列表会自动更新。</span>
        </div>
      )}
      <div className="moderation-list">
        {items.length === 0 ? (
          <div className={`moderation-empty ${connectionIssue ? 'moderation-empty--error' : ''}`}>
            <i aria-hidden="true" />
            <strong>{connectionIssue ? '暂时无法获取弹幕' : '暂无弹幕消息'}</strong>
            <span>{connectionIssue ? '当前列表为空不代表现场没有消息。' : '观众发送后会实时出现在这里。'}</span>
          </div>
        ) : items.map((item) => (
          <article className={`moderation-item ${item.status === 'hidden' ? 'is-hidden' : ''}`} key={item.id}>
            <div>
              <span><i className={`side-dot side-dot--${item.side ?? 'neutral'}`} />{item.nickname}{item.status === 'hidden' && <b>已禁言</b>}</span>
              <p title={item.content}>{item.content}</p>
            </div>
            <div className="moderation-actions">
              <button type="button" onClick={() => void actions.deleteBarrage(item.id)}>移除消息</button>
              {item.status === 'visible' && <button className="moderation-ban" type="button" onClick={() => onAskBan(item.nickname)}>禁言观众</button>}
            </div>
          </article>
        ))}
      </div>
      <p className="moderation-footnote">移除只处理单条消息；禁言会隐藏该观众现有弹幕并阻止继续发送。</p>
    </section>
  );
}

function ActivitySettings({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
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
        <span><i aria-hidden="true">{open ? '−' : '+'}</i><strong>活动设置</strong><small>{snapshot.event.title} · {snapshot.speakers.length} 位参赛者</small></span>
        <b>{open ? '收起设置' : '展开设置'}</b>
      </button>
      {open && (
        <div className="host-settings__content" id="host-settings-content">
          <TopicSetup snapshot={snapshot} actions={actions} />
          <SpeakerSetup snapshot={snapshot} actions={actions} />
        </div>
      )}
    </section>
  );
}

function ConfirmDialog({ intent, onCancel, onConfirm }: { intent: Exclude<DialogIntent, null>; onCancel: () => void; onConfirm: () => void }): JSX.Element {
  const copy = intent.kind === 'ending'
    ? {
        eyebrow: '阶段推进 · 需确认',
        title: '开始最后站队？',
        body: '观众将有最后 10 秒改票。倒计时结束后自动锁票并揭晓结果；期间可以撤回。',
        confirm: '开始最后站队',
        tone: 'warning',
      }
    : intent.kind === 'finalize'
      ? {
          eyebrow: '高风险操作',
          title: '现在立即锁票？',
          body: '这会跳过剩余倒计时并立即揭晓结果，之后不能重新开放站队。',
          confirm: '立即锁票并揭晓',
          tone: 'danger',
        }
      : intent.kind === 'close'
        ? {
            eyebrow: '高风险操作',
            title: '关闭本场活动？',
            body: '关闭后大屏与观众端进入活动结束页，本场所有操作停止，结果仍可只读查看。',
            confirm: '确认关闭活动',
            tone: 'danger',
          }
        : {
            eyebrow: '观众治理 · 需确认',
            title: `禁言“${intent.nickname}”？`,
            body: '该观众现有弹幕会被隐藏，并且不能继续发送。当前系统没有解除禁言入口。',
            confirm: '确认禁言',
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
          <button type="button" className="secondary-action" onClick={onCancel} autoFocus>取消</button>
          <button type="button" className={copy.tone === 'warning' ? 'warning-action' : 'danger-action'} onClick={onConfirm}>{copy.confirm}</button>
        </div>
      </section>
    </div>
  );
}

export function HostPage(): JSX.Element {
  const { snapshot, connection, notice, actions } = useLiveEvent('host');
  const [dialog, setDialog] = useState<DialogIntent>(null);
  const [stageBusy, setStageBusy] = useState(false);
  const seconds = useCountdown(snapshot.event.lockEndsAt);
  const isMockPreview = new URLSearchParams(window.location.search).get('mock') === '1';

  const runStageAction = async (action: () => Promise<void>) => {
    if (stageBusy) return;
    setStageBusy(true);
    try {
      await action();
    } finally {
      setStageBusy(false);
    }
  };

  useEffect(() => {
    if (snapshot.event.stage === 'ending' && snapshot.event.lockEndsAt && seconds === 0 && !stageBusy) {
      void runStageAction(actions.finalize);
    }
  }, [actions, seconds, snapshot.event.lockEndsAt, snapshot.event.stage, stageBusy]);

  const confirmDialog = () => {
    const intent = dialog;
    if (!intent) return;
    setDialog(null);
    if (intent.kind === 'ending') void runStageAction(actions.beginEnding);
    if (intent.kind === 'finalize') void runStageAction(actions.finalize);
    if (intent.kind === 'close') void runStageAction(actions.closeEvent);
    if (intent.kind === 'ban') void actions.banAudience(intent.nickname);
  };

  const liveWorkspace = useMemo(() => {
    if (snapshot.event.stage === 'result') return <ResultPanel snapshot={snapshot} compact />;
    if (snapshot.event.stage === 'closed') {
      return (
        <section className="host-closed-panel">
          <span>活动已关闭</span>
          <strong>结果保留，只读查看</strong>
          <p>大屏与观众端已进入活动结束页，所有站队和配置操作停止。</p>
        </section>
      );
    }
    return null;
  }, [snapshot]);

  return (
    <StageChrome stage={snapshot.event.stage} connection={connection} venue={snapshot.event.venue} roleLabel="主持控制台" className="host-app">
      <main className="host-main">
        <CommandCenter
          snapshot={snapshot}
          connection={connection}
          seconds={seconds}
          busy={stageBusy}
          isMockPreview={isMockPreview}
          onAdvance={(stage) => void runStageAction(() => actions.setStage(stage))}
          onAskEnding={() => setDialog({ kind: 'ending' })}
          onUndoEnding={() => void runStageAction(actions.undoEnding)}
          onAskFinalize={() => setDialog({ kind: 'finalize' })}
          onAskClose={() => setDialog({ kind: 'close' })}
        />

        {liveWorkspace ?? (
          <section className="host-workbench" aria-label="现场主要工作区">
            <StageData snapshot={snapshot} />
            <RoundControl snapshot={snapshot} actions={actions} />
            <ModerationPanel snapshot={snapshot} actions={actions} connection={connection} isMockPreview={isMockPreview} onAskBan={(nickname) => setDialog({ kind: 'ban', nickname })} />
          </section>
        )}

        <ActivitySettings snapshot={snapshot} actions={actions} />
      </main>
      {dialog && <ConfirmDialog intent={dialog} onCancel={() => setDialog(null)} onConfirm={confirmDialog} />}
      <Notice>{notice}</Notice>
    </StageChrome>
  );
}
