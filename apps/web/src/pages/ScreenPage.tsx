import { useEffect, useState } from 'react';
import { BarrageLane } from '../components/BarrageLane';
import { Countdown } from '../components/Countdown';
import { JoinCard } from '../components/JoinCard';
import { PersuasionLine } from '../components/PersuasionLine';
import { ResultPanel } from '../components/ResultPanel';
import { Notice, StageChrome, StageKicker } from '../components/StageChrome';
import { useLiveEvent } from '../hooks/useLiveEvent';
import type { LiveSnapshot } from '../types';

function SpeakerClock({ startedAt }: { startedAt: string | null }): JSX.Element {
  const getElapsed = () =>
    startedAt ? Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000)) : 0;
  const [elapsed, setElapsed] = useState(getElapsed);

  useEffect(() => {
    const timer = window.setInterval(() => setElapsed(getElapsed()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;
  return <time>{`${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`}</time>;
}

function Proposition({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <div className="screen-proposition">
      <span>今晚辩题</span>
      <h1>{snapshot.event.title}</h1>
    </div>
  );
}

function LobbyView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="screen-main screen-main--lobby">
      <section className="screen-hero">
        <StageKicker stage="lobby" label="今夜，只问一个问题" />
        <Proposition snapshot={snapshot} />
        <div className="lobby-callout">
          <span className="live-orbit" aria-hidden="true"><i /></span>
          <div>
            <strong>观众正在入场</strong>
            <p>扫码后先坐稳，主持人即将开放初始站队</p>
          </div>
        </div>
        <div className="audience-arrival">
          <strong>{snapshot.counts.online}</strong>
          <span>位观众已在场</span>
        </div>
      </section>
      <JoinCard joinCode={snapshot.event.joinCode} />
    </main>
  );
}

function OpeningView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="screen-main screen-main--opening">
      <section className="opening-stage">
        <StageKicker stage="opening" label="今晚，观点正式上台" />
        <span className="opening-series">{snapshot.event.seriesName}</span>
        <Proposition snapshot={snapshot} />
        <div className="opening-cue" aria-label="正反双方即将开始交锋">
          <span>正方</span>
          <i aria-hidden="true"><b /></i>
          <strong>开场</strong>
          <i aria-hidden="true"><b /></i>
          <span>反方</span>
        </div>
        <p>笑声可以轻松，立场值得认真。</p>
      </section>
      <JoinCard joinCode={snapshot.event.joinCode} />
    </main>
  );
}

function InitialView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="screen-main screen-main--initial">
      <section className="screen-hero">
        <StageKicker stage="initial" label="第一印象，不必保留" />
        <Proposition snapshot={snapshot} />
        <p className="screen-direction">拿出手机，站到你此刻相信的那一边。</p>
        <PersuasionLine counts={snapshot.counts} hideNumbers />
      </section>
      <JoinCard joinCode={snapshot.event.joinCode} />
    </main>
  );
}

function DebateView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const round = snapshot.round;
  return (
    <main className="screen-main screen-main--debate">
      <section className="debate-stage">
        <div className="debate-title-row">
          <Proposition snapshot={snapshot} />
          <div className="round-index">
            <span>发言轮次</span>
            <strong>{String(round?.number ?? 0).padStart(2, '0')}</strong>
          </div>
        </div>

        <div className={`speaker-card speaker-card--${round?.side ?? 'affirmative'}`}>
          <div className="speaker-side">
            <i aria-hidden="true" />
            <span>{round?.side === 'negative' ? '反方发言' : '正方发言'}</span>
          </div>
          <strong>{round?.speaker ?? '等待主持人开始下一轮'}</strong>
          {round?.status === 'speaking' && <SpeakerClock startedAt={round.startedAt} />}
          <div className="speaker-wave" aria-hidden="true">
            {Array.from({ length: 18 }, (_, index) => <i key={index} />)}
          </div>
        </div>

        <PersuasionLine counts={snapshot.counts} hideNumbers />
        <div className="screen-insight">
          <span>本轮观点移动</span>
          <strong className={round && round.change.affirmative >= 0 ? 'text-affirmative' : 'text-negative'}>
            {round ? `${Math.abs(round.change.affirmative)} 位观众改变了立场` : '等待本轮数据'}
          </strong>
          <small>辩论过程中不展示精确总票，跟随中线感受现场变化</small>
        </div>
      </section>
      <aside className="screen-side-rail">
        <JoinCard joinCode={snapshot.event.joinCode} />
      </aside>
      <BarrageLane barrages={snapshot.barrages} />
    </main>
  );
}

function EndingView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="screen-main screen-main--ending">
      <section className="ending-stage">
        <StageKicker stage="ending" label="最后站队" />
        <Proposition snapshot={snapshot} />
        <Countdown endsAt={snapshot.event.lockEndsAt} />
        <p>倒计时结束后，当前立场将成为最终答案。</p>
        <PersuasionLine counts={snapshot.counts} hideNumbers />
      </section>
      <BarrageLane barrages={snapshot.barrages} />
    </main>
  );
}

function ResultView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="screen-main screen-main--result">
      <div className="result-heading">
        <StageKicker stage="result" label="观点落定" />
        <Proposition snapshot={snapshot} />
      </div>
      <ResultPanel snapshot={snapshot} />
      <BarrageLane barrages={snapshot.barrages} />
    </main>
  );
}

function ClosedView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const winner = snapshot.result?.winner;
  const winnerLabel = winner === 'affirmative' ? '正方' : winner === 'negative' ? '反方' : '双方';
  return (
    <main className="screen-main screen-main--closed">
      <section className="closed-stage">
        <StageKicker stage="closed" label="本场已落幕" />
        <span>{snapshot.event.seriesName}</span>
        <h1>谢谢你，让观点发生移动。</h1>
        <p>{snapshot.event.title}</p>
        <div className="closed-verdict">
          <small>说服力结果</small>
          <strong>{winnerLabel}</strong>
        </div>
      </section>
    </main>
  );
}

export function ScreenPage(): JSX.Element {
  const { snapshot, connection, notice } = useLiveEvent('screen');
  const stage = snapshot.event.stage;

  return (
    <StageChrome
      stage={stage}
      connection={connection}
      venue={snapshot.event.venue}
      roleLabel="现场大屏"
      className="screen-app"
    >
      {stage === 'lobby' && <LobbyView snapshot={snapshot} />}
      {stage === 'opening' && <OpeningView snapshot={snapshot} />}
      {stage === 'initial' && <InitialView snapshot={snapshot} />}
      {stage === 'debate' && <DebateView snapshot={snapshot} />}
      {stage === 'ending' && <EndingView snapshot={snapshot} />}
      {stage === 'result' && <ResultView snapshot={snapshot} />}
      {stage === 'closed' && <ClosedView snapshot={snapshot} />}
      <Notice>{notice}</Notice>
    </StageChrome>
  );
}
