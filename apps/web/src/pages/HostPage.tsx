import { useEffect, useMemo, useState } from 'react';
import { useCountdown } from '../components/Countdown';
import { PersuasionLine } from '../components/PersuasionLine';
import { ResultPanel } from '../components/ResultPanel';
import { Notice, StageChrome } from '../components/StageChrome';
import { useLiveEvent } from '../hooks/useLiveEvent';
import type { LiveActions, LiveSnapshot, Side, Stage } from '../types';
import { stageLabels } from '../types';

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
    <article className={`metric-card metric-card--${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

function StageTimeline({ stage }: { stage: Stage }): JSX.Element {
  const stages: Stage[] = ['lobby', 'initial', 'debate', 'ending', 'result'];
  const currentIndex = stages.indexOf(stage);
  return (
    <ol className="stage-timeline" aria-label="活动进度">
      {stages.map((item, index) => (
        <li key={item} className={index < currentIndex ? 'is-complete' : index === currentIndex ? 'is-current' : ''}>
          <i aria-hidden="true">{index < currentIndex ? '✓' : index + 1}</i>
          <span>{stageLabels[item]}</span>
        </li>
      ))}
    </ol>
  );
}

function NextStageControl({
  snapshot,
  actions,
  onAskEnding,
}: {
  snapshot: LiveSnapshot;
  actions: LiveActions;
  onAskEnding: () => void;
}): JSX.Element {
  const stage = snapshot.event.stage;
  if (stage === 'lobby') {
    return <button className="primary-action" onClick={() => void actions.setStage('initial')}>开放初始站队</button>;
  }
  if (stage === 'initial') {
    return (
      <button className="primary-action" onClick={() => void actions.setStage('debate')}>
        锁定初始票，进入交锋
      </button>
    );
  }
  if (stage === 'debate') {
    return <button className="danger-action" onClick={onAskEnding}>结束比赛并锁票</button>;
  }
  if (stage === 'ending') {
    return (
      <div className="ending-actions">
        <button className="secondary-action" onClick={() => void actions.undoEnding()}>撤销结束</button>
        <button className="danger-action" onClick={() => void actions.finalize()}>立即锁票</button>
      </div>
    );
  }
  return <button className="secondary-action" disabled>结果已锁定</button>;
}

function RoundControl({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  const [speaker, setSpeaker] = useState('林晓棠');
  const [side, setSide] = useState<Side>('affirmative');
  const speaking = snapshot.round?.status === 'speaking';
  const disabled = snapshot.event.stage !== 'debate';

  return (
    <section className="control-card round-control">
      <div className="control-card__head">
        <div>
          <span>发言控制</span>
          <strong>{speaking ? `第 ${snapshot.round?.number} 轮进行中` : '准备下一轮'}</strong>
        </div>
        <span className={`control-status ${speaking ? 'is-live' : ''}`}><i />{speaking ? '正在计时' : '等待开始'}</span>
      </div>
      {speaking ? (
        <div className={`active-speaker active-speaker--${snapshot.round?.side}`}>
          <div>
            <span>{snapshot.round?.side === 'affirmative' ? '正方发言' : '反方发言'}</span>
            <strong>{snapshot.round?.speaker}</strong>
          </div>
          <button type="button" onClick={() => void actions.endRound()}>结束发言并保存快照</button>
        </div>
      ) : (
        <>
          <label className="field-label" htmlFor="speaker-name">发言者</label>
          <input
            className="text-field"
            id="speaker-name"
            value={speaker}
            onChange={(event) => setSpeaker(event.target.value)}
            disabled={disabled}
          />
          <div className="side-segment" aria-label="发言方">
            <button
              className={side === 'affirmative' ? 'is-active' : ''}
              type="button"
              onClick={() => setSide('affirmative')}
              aria-pressed={side === 'affirmative'}
              disabled={disabled}
            >正方</button>
            <button
              className={side === 'negative' ? 'is-active' : ''}
              type="button"
              onClick={() => setSide('negative')}
              aria-pressed={side === 'negative'}
              disabled={disabled}
            >反方</button>
          </div>
          <button
            className="primary-action"
            type="button"
            onClick={() => void actions.startRound(speaker.trim() || '未命名发言者', side)}
            disabled={disabled}
          >开始发言</button>
        </>
      )}
    </section>
  );
}

function ModerationPanel({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  const visible = snapshot.barrages.slice().reverse();
  return (
    <section className="control-card moderation-panel">
      <div className="control-card__head">
        <div>
          <span>弹幕治理</span>
          <strong>最近消息</strong>
        </div>
        <span className="moderation-count">{visible.filter((item) => item.status === 'visible').length} 条可见</span>
      </div>
      <div className="moderation-list">
        {visible.map((item) => (
          <article className={`moderation-item ${item.status === 'hidden' ? 'is-hidden' : ''}`} key={item.id}>
            <div>
              <span><i className={`side-dot side-dot--${item.side ?? 'neutral'}`} />{item.nickname}</span>
              <p>{item.content}</p>
            </div>
            <div className="moderation-actions">
              <button type="button" onClick={() => void actions.deleteBarrage(item.id)}>删除</button>
              <button type="button" onClick={() => void actions.banAudience(item.nickname)}>禁言</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function EndingDialog({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }): JSX.Element {
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onCancel}>
      <section
        className="confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ending-dialog-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="dialog-icon" aria-hidden="true">!</span>
        <span>结束流程</span>
        <h2 id="ending-dialog-title">准备锁定最终立场？</h2>
        <p>确认后进入 10 秒撤销窗口。倒计时结束，最终结果不可重新开放。</p>
        <div>
          <button type="button" className="secondary-action" onClick={onCancel} autoFocus>再等等</button>
          <button type="button" className="danger-action" onClick={onConfirm}>开始 10 秒倒计时</button>
        </div>
      </section>
    </div>
  );
}

export function HostPage(): JSX.Element {
  const { snapshot, connection, notice, actions } = useLiveEvent('host');
  const [askingEnding, setAskingEnding] = useState(false);
  const seconds = useCountdown(snapshot.event.lockEndsAt);
  const effective = snapshot.counts.affirmative + snapshot.counts.negative;
  const affirmativePercent = effective ? Math.round((snapshot.counts.affirmative / effective) * 100) : 0;
  const negativePercent = effective ? 100 - affirmativePercent : 0;

  useEffect(() => {
    if (snapshot.event.stage === 'ending' && snapshot.event.lockEndsAt && seconds === 0) {
      void actions.finalize();
    }
  }, [actions, seconds, snapshot.event.lockEndsAt, snapshot.event.stage]);

  const conversionLead = useMemo(() => {
    const delta = snapshot.conversion.affirmative - snapshot.conversion.negative;
    if (delta > 0) return `正方领先 ${delta}`;
    if (delta < 0) return `反方领先 ${Math.abs(delta)}`;
    return '双方持平';
  }, [snapshot.conversion]);

  return (
    <StageChrome
      stage={snapshot.event.stage}
      connection={connection}
      venue={snapshot.event.venue}
      roleLabel="主持控制台"
      className="host-app"
    >
      <main className="host-main">
        <section className="host-overview">
          <div className="host-title">
            <div>
              <span>{snapshot.event.seriesName}</span>
              <h1>{snapshot.event.title}</h1>
            </div>
            <div className="host-stage-control">
              {snapshot.event.stage === 'ending' && <strong className="host-countdown">{seconds}s</strong>}
              <NextStageControl
                snapshot={snapshot}
                actions={actions}
                onAskEnding={() => setAskingEnding(true)}
              />
            </div>
          </div>
          <StageTimeline stage={snapshot.event.stage} />
        </section>

        <section className="metrics-grid">
          <MetricCard label="当前在线" value={snapshot.counts.online} note="近期保持连接" />
          <MetricCard label="有效站队" value={effective} note="离线不撤票" tone="amber" />
          <MetricCard label="正方" value={`${snapshot.counts.affirmative} · ${affirmativePercent}%`} note="精确实时票" tone="affirmative" />
          <MetricCard label="反方" value={`${snapshot.counts.negative} · ${negativePercent}%`} note="精确实时票" tone="negative" />
          <MetricCard label="无初始立场" value={snapshot.counts.initialUnaligned} note="不计净转化" />
          <MetricCard label="净转化" value={conversionLead} note={`正 ${snapshot.conversion.affirmative > 0 ? '+' : ''}${snapshot.conversion.affirmative} / 反 ${snapshot.conversion.negative > 0 ? '+' : ''}${snapshot.conversion.negative}`} tone="amber" />
        </section>

        {snapshot.event.stage === 'result' ? (
          <ResultPanel snapshot={snapshot} compact />
        ) : (
          <section className="host-live-board">
            <div className="host-live-board__head">
              <div>
                <span>实时立场</span>
                <strong>精确数据仅主持台可见</strong>
              </div>
              <span>版本 {snapshot.version}</span>
            </div>
            <PersuasionLine counts={snapshot.counts} compact />
          </section>
        )}

        <div className="host-control-grid">
          <RoundControl snapshot={snapshot} actions={actions} />
          <ModerationPanel snapshot={snapshot} actions={actions} />
        </div>
      </main>
      {askingEnding && (
        <EndingDialog
          onCancel={() => setAskingEnding(false)}
          onConfirm={() => {
            setAskingEnding(false);
            void actions.beginEnding();
          }}
        />
      )}
      <Notice>{notice}</Notice>
    </StageChrome>
  );
}
