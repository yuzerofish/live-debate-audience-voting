import { useEffect, useState } from 'react';
import { BarrageLane } from '../components/BarrageLane';
import { Countdown } from '../components/Countdown';
import { JoinCard } from '../components/JoinCard';
import { PersuasionLine } from '../components/PersuasionLine';
import { ResultPanel } from '../components/ResultPanel';
import { LogoMark, Notice, StageChrome, StageKicker } from '../components/StageChrome';
import debateStageBackground from '../assets/debate-stage-background-v1.png';
import { withDebateVisualBaseline } from '../data/visual-baseline';
import { useLiveEvent } from '../hooks/useLiveEvent';
import { useI18n } from '../i18n/I18nProvider';
import { appHref } from '../lib/navigation';
import type { LiveSnapshot } from '../types';

function SpeakerClock({
  startedAt,
  fixedElapsedSeconds,
}: {
  startedAt: string | null;
  fixedElapsedSeconds?: number;
}): JSX.Element {
  const getElapsed = () =>
    fixedElapsedSeconds ??
    (startedAt ? Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000)) : 0);
  const [elapsed, setElapsed] = useState(getElapsed);

  useEffect(() => {
    if (fixedElapsedSeconds !== undefined) {
      setElapsed(fixedElapsedSeconds);
      return undefined;
    }
    const timer = window.setInterval(() => setElapsed(getElapsed()), 1000);
    return () => window.clearInterval(timer);
  }, [fixedElapsedSeconds, startedAt]);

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

function DebateStageView({
  snapshot,
  visualMode,
}: {
  snapshot: LiveSnapshot;
  visualMode: 'production' | 'baseline' | 'live-preview';
}): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const round = snapshot.round;
  const speakingRound = round?.status === 'speaking' ? round : null;

  return (
    <main className="screen-main screen-main--debate screen-main--debate-baseline">
      <div className="debate-baseline-canvas">
        <img className="debate-baseline-background" src={debateStageBackground} alt="" />

        <a className="debate-baseline-brand" href={appHref('/screen')} aria-label={t('brand.name')}>
          <LogoMark />
          <strong>{t('brand.name')}</strong>
        </a>

        <BarrageLane
          barrages={snapshot.barrages}
          mode={visualMode === 'baseline' ? 'baseline' : 'stage-live'}
          previewInitial={visualMode === 'live-preview'}
        />

        <header className="debate-baseline-question">
          <i className="debate-question-rule debate-question-rule--left" aria-hidden="true" />
          <span className="debate-question-chevron debate-question-chevron--left" aria-hidden="true">‹</span>
          <span className="debate-question-round-spacer" aria-hidden="true" hidden={!round} />
          <h1 title={snapshot.event.title}>{snapshot.event.title}</h1>
          <span className="debate-question-meta" hidden={!round}>
            <span className="debate-question-divider" aria-hidden="true">|</span>
            <span className="debate-question-round">
              {round ? t('screen.roundCompact', { number: String(round.number).padStart(2, '0') }) : ''}
            </span>
          </span>
          <span className="debate-question-chevron debate-question-chevron--right" aria-hidden="true">›</span>
          <i className="debate-question-rule debate-question-rule--right" aria-hidden="true" />
        </header>

        <section className={`debate-baseline-speaker debate-baseline-speaker--${speakingRound?.side ?? 'waiting'}`}>
          <strong className="debate-baseline-speaker__name">{speakingRound?.speaker ?? t('screen.waitingHost')}</strong>
          {speakingRound && (
            <>
              <div className="debate-baseline-speaker__meta">
                <span>{t('screen.speakingNow', { side: stanceLabel(speakingRound.side) })}</span>
                {visualMode === 'baseline'
                  ? <SpeakerClock key={speakingRound.id} startedAt={speakingRound.startedAt} fixedElapsedSeconds={102} />
                  : <SpeakerClock key={speakingRound.id} startedAt={speakingRound.startedAt} />}
              </div>
              <div className="debate-baseline-wave" aria-hidden="true">
                {Array.from({ length: 84 }, (_, index) => <i key={index} />)}
              </div>
            </>
          )}
        </section>

        <PersuasionLine counts={snapshot.counts} hideNumbers variant="stage-baseline" />
        <JoinCard joinCode={snapshot.event.joinCode} variant="screen-corner" />
      </div>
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
  const { snapshot, connection, notice, hasAuthoritativeSnapshot, retryConnection } = useLiveEvent('screen');
  const searchParams = new URLSearchParams(window.location.search);
  const visual = searchParams.get('visual');
  const visualFixture = visual === 'baseline' || visual === 'live';
  const displayedSnapshot = visualFixture ? withDebateVisualBaseline(snapshot) : snapshot;
  const stage = displayedSnapshot.event.stage;
  const debateVisualMode = visual === 'baseline' ? 'baseline' : visual === 'live' ? 'live-preview' : 'production';
  const isMockPreview = searchParams.get('mock') === '1';
  if (!hasAuthoritativeSnapshot && !isMockPreview) {
    const isUnavailable = connection === 'offline';
    return (
      <StageChrome stage="lobby" connection={connection} venue="" role="screen" roleLabel={t('role.screen')} className="screen-app">
        <main className="host-main"><section className={`host-unavailable ${isUnavailable ? '' : 'host-unavailable--connecting'}`} role={isUnavailable ? 'alert' : 'status'}>
          <h1>{t(isUnavailable ? 'error.liveUnavailableTitle' : 'connection.loadingTitle')}</h1>
          <p>{notice || t(isUnavailable ? 'error.liveUnavailableBody' : 'connection.loadingBody')}</p>
          {isUnavailable && <button className="primary-action" type="button" onClick={retryConnection}>{t('error.retry')}</button>}
        </section></main>
      </StageChrome>
    );
  }

  return (
    <StageChrome
      stage={stage}
      connection={connection}
      venue={displayedSnapshot.event.venue}
      role="screen"
      roleLabel={t('role.screen')}
      className={`screen-app ${stage === 'debate' ? 'screen-app--stage-redesign' : ''} ${visual === 'baseline' ? 'screen-app--visual-baseline' : ''}`}
    >
      {stage === 'lobby' && <LobbyView snapshot={displayedSnapshot} />}
      {stage === 'opening' && <OpeningView snapshot={displayedSnapshot} />}
      {stage === 'initial' && <InitialView snapshot={displayedSnapshot} />}
      {stage === 'debate' && <DebateStageView snapshot={displayedSnapshot} visualMode={debateVisualMode} />}
      {stage === 'ending' && <EndingView snapshot={displayedSnapshot} />}
      {stage === 'result' && <ResultView snapshot={displayedSnapshot} />}
      {stage === 'closed' && <ClosedView snapshot={displayedSnapshot} />}
      <Notice>{notice}</Notice>
    </StageChrome>
  );
}
