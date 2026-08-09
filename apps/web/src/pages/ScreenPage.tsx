import { useEffect, useState } from 'react';
import { BarrageLane } from '../components/BarrageLane';
import { Countdown } from '../components/Countdown';
import { JoinCard } from '../components/JoinCard';
import { PersuasionLine } from '../components/PersuasionLine';
import { ResultPanel } from '../components/ResultPanel';
import { Notice, StageChrome, StageKicker } from '../components/StageChrome';
import { useLiveEvent } from '../hooks/useLiveEvent';
import { useI18n } from '../i18n/I18nProvider';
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
  const { t } = useI18n();
  return (
    <div className="screen-proposition">
      <span>{t('screen.questionTonight')}</span>
      <h1>{snapshot.event.title}</h1>
    </div>
  );
}

function LobbyView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { t } = useI18n();
  return (
    <main className="screen-main screen-main--lobby">
      <section className="screen-hero">
        <StageKicker stage="lobby" label={t('screen.lobbyKicker')} />
        <Proposition snapshot={snapshot} />
        <div className="lobby-callout">
          <span className="live-orbit" aria-hidden="true"><i /></span>
          <div>
            <strong>{t('screen.arriving')}</strong>
            <p>{t('screen.scanAudience')}</p>
          </div>
        </div>
        <div className="audience-arrival">
          <strong>{snapshot.counts.online}</strong>
          <span>{t('screen.audienceOnSite')}</span>
        </div>
      </section>
      <JoinCard joinCode={snapshot.event.joinCode} />
    </main>
  );
}

function OpeningView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  return (
    <main className="screen-main screen-main--opening">
      <section className="opening-stage">
        <StageKicker stage="opening" label={t('screen.openingKicker')} />
        <span className="opening-series">{snapshot.event.seriesName}</span>
        <Proposition snapshot={snapshot} />
        <div className="opening-cue" aria-label={t('screen.openingAria')}>
          <span>{stanceLabel('affirmative')}</span>
          <i aria-hidden="true"><b /></i>
          <strong>{t('screen.opening')}</strong>
          <i aria-hidden="true"><b /></i>
          <span>{stanceLabel('negative')}</span>
        </div>
        <p>{t('screen.openingReady')}</p>
      </section>
      <JoinCard joinCode={snapshot.event.joinCode} />
    </main>
  );
}

function InitialView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { t } = useI18n();
  return (
    <main className="screen-main screen-main--initial">
      <section className="screen-hero">
        <StageKicker stage="initial" label={t('screen.initialKicker')} />
        <Proposition snapshot={snapshot} />
        <p className="screen-direction">{t('screen.initialDirection')}</p>
        <PersuasionLine counts={snapshot.counts} hideNumbers />
      </section>
      <JoinCard joinCode={snapshot.event.joinCode} />
    </main>
  );
}

function DebateView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const round = snapshot.round;
  return (
    <main className="screen-main screen-main--debate">
      <section className="debate-stage">
        <div className="debate-title-row">
          <Proposition snapshot={snapshot} />
          <div className="round-index">
            <span>{t('screen.roundLabel')}</span>
            <strong>{String(round?.number ?? 0).padStart(2, '0')}</strong>
          </div>
        </div>

        <div className={`speaker-card speaker-card--${round?.side ?? 'affirmative'}`}>
          <div className="speaker-side">
            <i aria-hidden="true" />
            <span>{t('screen.speaking', { side: stanceLabel(round?.side ?? 'affirmative') })}</span>
          </div>
          <strong>{round?.speaker ?? t('screen.waitingHost')}</strong>
          {round?.status === 'speaking' && <SpeakerClock startedAt={round.startedAt} />}
          <div className="speaker-wave" aria-hidden="true">
            {Array.from({ length: 18 }, (_, index) => <i key={index} />)}
          </div>
        </div>

        <PersuasionLine counts={snapshot.counts} hideNumbers />
        <div className="screen-insight">
          <span>{t('screen.roundShift')}</span>
          <strong className={round && round.change.affirmative >= 0 ? 'text-affirmative' : 'text-negative'}>
            {round
              ? t(Math.abs(round.change.affirmative) === 1 ? 'screen.switched.one' : 'screen.switched.other', { count: Math.abs(round.change.affirmative) })
              : t('screen.waitingData')}
          </strong>
          <small>{t('screen.trendOnly')}</small>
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
  const { t } = useI18n();
  return (
    <main className="screen-main screen-main--ending">
      <section className="ending-stage">
        <StageKicker stage="ending" label={t('screen.endingKicker')} />
        <Proposition snapshot={snapshot} />
        <Countdown endsAt={snapshot.event.lockEndsAt} />
        <p>{t('screen.endingBody')}</p>
        <PersuasionLine counts={snapshot.counts} hideNumbers />
      </section>
      <BarrageLane barrages={snapshot.barrages} />
    </main>
  );
}

function ResultView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { t } = useI18n();
  return (
    <main className="screen-main screen-main--result">
      <div className="result-heading">
        <StageKicker stage="result" label={t('screen.resultKicker')} />
        <Proposition snapshot={snapshot} />
      </div>
      <ResultPanel snapshot={snapshot} />
      <BarrageLane barrages={snapshot.barrages} />
    </main>
  );
}

function ClosedView({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const winner = snapshot.result?.winner;
  const winnerLabel = winner === 'affirmative' || winner === 'negative' ? stanceLabel(winner) : t('screen.closedWinner');
  return (
    <main className="screen-main screen-main--closed">
      <section className="closed-stage">
        <StageKicker stage="closed" label={t('screen.closedKicker')} />
        <span>{snapshot.event.seriesName}</span>
        <h1>{t('screen.closedTitle')}</h1>
        <p>{snapshot.event.title}</p>
        <div className="closed-verdict">
          <small>{t('result.eyebrow')}</small>
          <strong>{winnerLabel}</strong>
        </div>
      </section>
    </main>
  );
}

export function ScreenPage(): JSX.Element {
  const { t } = useI18n();
  const { snapshot, connection, notice } = useLiveEvent('screen');
  const stage = snapshot.event.stage;

  return (
    <StageChrome
      stage={stage}
      connection={connection}
      venue={snapshot.event.venue}
      role="screen"
      roleLabel={t('role.screen')}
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
