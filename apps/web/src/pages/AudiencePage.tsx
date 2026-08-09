import { useState } from 'react';
import { Countdown } from '../components/Countdown';
import { PersuasionLine } from '../components/PersuasionLine';
import { ResultPanel } from '../components/ResultPanel';
import { Notice, StageChrome, StageKicker } from '../components/StageChrome';
import { useLiveEvent } from '../hooks/useLiveEvent';
import { useI18n } from '../i18n/I18nProvider';
import type { LiveActions, LiveSnapshot, Side } from '../types';

function AudienceIdentity({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const stance = snapshot.audience.stance;
  return (
    <div className={`audience-identity audience-identity--${stance}`}>
      <div className="avatar-glyph" aria-hidden="true">{snapshot.audience.nickname.slice(0, 1)}</div>
      <div>
        <span>{snapshot.audience.nickname}</span>
        <strong>{stance === 'undecided' ? t('audience.waitingStance') : t('audience.currentStance', { side: stanceLabel(stance) })}</strong>
      </div>
      <i aria-hidden="true" />
    </div>
  );
}

function StanceButtons({
  snapshot,
  onChange,
  disabled = false,
}: {
  snapshot: LiveSnapshot;
  onChange: (side: Side) => void;
  disabled?: boolean;
}): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="stance-buttons">
      <button
        className={`stance-button stance-button--affirmative ${snapshot.audience.stance === 'affirmative' ? 'is-active' : ''}`}
        type="button"
        onClick={() => onChange('affirmative')}
        aria-pressed={snapshot.audience.stance === 'affirmative'}
        data-current-label={t('common.current')}
        disabled={disabled}
      >
        <span>{t('audience.supportMotion')}</span>
        <strong>{t('audience.voteAffirmative')}</strong>
        <i aria-hidden="true">→</i>
      </button>
      <button
        className={`stance-button stance-button--negative ${snapshot.audience.stance === 'negative' ? 'is-active' : ''}`}
        type="button"
        onClick={() => onChange('negative')}
        aria-pressed={snapshot.audience.stance === 'negative'}
        data-current-label={t('common.current')}
        disabled={disabled}
      >
        <span>{t('audience.opposeMotion')}</span>
        <strong>{t('audience.voteNegative')}</strong>
        <i aria-hidden="true">→</i>
      </button>
    </div>
  );
}

function BarrageComposer({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  const { t } = useI18n();
  const [content, setContent] = useState('');
  const send = () => {
    if (!content.trim()) return;
    void actions.sendBarrage(content);
    setContent('');
  };

  return (
    <section className="audience-barrage">
      <div className="section-heading">
        <div>
          <span>{t('audience.barrageTitle')}</span>
          <strong>{t('audience.barragePrompt')}</strong>
        </div>
        <small>{content.length}/80</small>
      </div>
      {snapshot.audience.muted ? (
        <div className="muted-message">{t('audience.muted')}</div>
      ) : (
        <div className="barrage-composer">
          <label htmlFor="barrage-content" className="sr-only">{t('audience.barrageInput')}</label>
          <input
            id="barrage-content"
            value={content}
            maxLength={80}
            onChange={(event) => setContent(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') send();
            }}
            placeholder={t('audience.barragePlaceholder')}
          />
          <button type="button" onClick={send} disabled={!content.trim()} aria-label={t('audience.sendBarrageAria')}>{t('audience.send')}</button>
        </div>
      )}
      <div className="audience-barrage__latest">
        {snapshot.barrages.filter((item) => item.status === 'visible').slice(-3).reverse().map((item) => (
          <p key={item.id}><strong>{item.nickname}</strong>{item.content}</p>
        ))}
      </div>
    </section>
  );
}

function AudienceLobby({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { t } = useI18n();
  return (
    <main className="audience-main audience-main--lobby">
      <StageKicker stage="lobby" />
      <span className="audience-question-label">{t('audience.questionTonight')}</span>
      <h1>{snapshot.event.title}</h1>
      <div className="audience-waiting">
        <span className="live-orbit"><i /></span>
        <div>
          <strong>{t('audience.welcome')}</strong>
          <p>{t('audience.hostPreparing')}</p>
        </div>
      </div>
      <AudienceIdentity snapshot={snapshot} />
    </main>
  );
}

function AudienceOpening({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  return (
    <main className="audience-main audience-main--opening">
      <StageKicker stage="opening" label={t('audience.openingKicker')} />
      <span className="audience-question-label">{t('audience.questionTonight')}</span>
      <h1>{snapshot.event.title}</h1>
      <div className="audience-opening-cue">
        <span>{stanceLabel('affirmative')}</span>
        <i aria-hidden="true" />
        <strong>{t('audience.openingListen')}</strong>
        <i aria-hidden="true" />
        <span>{stanceLabel('negative')}</span>
      </div>
      <p className="stance-hint">{t('audience.openingHint')}</p>
      <AudienceIdentity snapshot={snapshot} />
    </main>
  );
}

function AudienceInitial({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  const { t } = useI18n();
  return (
    <main className="audience-main">
      <StageKicker stage="initial" label={t('audience.initialKicker')} />
      <span className="audience-question-label">{t('audience.initialQuestion')}</span>
      <h1>{snapshot.event.title}</h1>
      <StanceButtons snapshot={snapshot} onChange={(side) => void actions.changeStance(side)} />
      <p className="stance-hint">{t('audience.initialHint')}</p>
      <AudienceIdentity snapshot={snapshot} />
    </main>
  );
}

function AudienceDebate({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const speakingSide = snapshot.round?.side === 'negative' ? stanceLabel('negative') : stanceLabel('affirmative');
  return (
    <main className="audience-main audience-main--debate">
      <AudienceIdentity snapshot={snapshot} />
      <div className="mobile-round-card">
        <span>{t('audience.round', { number: snapshot.round?.number ?? 0, side: t('screen.speaking', { side: speakingSide }) })}</span>
        <strong>{snapshot.round?.speaker ?? t('audience.waitingSpeaker')}</strong>
        <i aria-hidden="true" />
      </div>
      <section className="audience-question">
        <span>{t('audience.questionTonight')}</span>
        <h1>{snapshot.event.title}</h1>
      </section>
      <PersuasionLine counts={snapshot.counts} compact />
      <div className="switch-prompt">
        <strong>{snapshot.audience.stance === 'undecided' ? t('audience.chooseNow') : t('audience.switchPrompt')}</strong>
        <small>{t('audience.switchSuccess')}</small>
      </div>
      <StanceButtons snapshot={snapshot} onChange={(side) => void actions.changeStance(side)} />
      <BarrageComposer snapshot={snapshot} actions={actions} />
    </main>
  );
}

function AudienceEnding({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { t } = useI18n();
  return (
    <main className="audience-main audience-main--ending">
      <StageKicker stage="ending" label={t('audience.endingKicker')} />
      <h1>{snapshot.event.title}</h1>
      <Countdown endsAt={snapshot.event.lockEndsAt} label={t('countdown.locking')} />
      <AudienceIdentity snapshot={snapshot} />
      <StanceButtons snapshot={snapshot} onChange={() => undefined} disabled />
      <p className="stance-hint">{t('audience.endingHint')}</p>
    </main>
  );
}

function AudienceResult({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { t } = useI18n();
  return (
    <main className="audience-main audience-main--result">
      <AudienceIdentity snapshot={snapshot} />
      <section className="audience-question">
        <span>{t('audience.questionEvent')}</span>
        <h1>{snapshot.event.title}</h1>
      </section>
      <ResultPanel snapshot={snapshot} compact />
      <p className="result-thanks">{t('audience.thanks')}</p>
    </main>
  );
}

function AudienceClosed({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const { t } = useI18n();
  return (
    <main className="audience-main audience-main--closed">
      <StageKicker stage="closed" label={t('audience.closedKicker')} />
      <h1>{t('audience.closedTitle')}</h1>
      <p className="closed-topic">{snapshot.event.title}</p>
      <AudienceIdentity snapshot={snapshot} />
      <div className="audience-closed-note">
        <strong>{t('audience.closedState')}</strong>
        <span>{t('audience.closedNote')}</span>
      </div>
    </main>
  );
}

export function AudiencePage(): JSX.Element {
  const { t } = useI18n();
  const { snapshot, connection, notice, actions } = useLiveEvent('audience');
  const stage = snapshot.event.stage;
  return (
    <StageChrome
      stage={stage}
      connection={connection}
      venue={snapshot.event.venue}
      role="audience"
      roleLabel={t('role.audience')}
      className="audience-app"
    >
      {stage === 'lobby' && <AudienceLobby snapshot={snapshot} />}
      {stage === 'opening' && <AudienceOpening snapshot={snapshot} />}
      {stage === 'initial' && <AudienceInitial snapshot={snapshot} actions={actions} />}
      {stage === 'debate' && <AudienceDebate snapshot={snapshot} actions={actions} />}
      {stage === 'ending' && <AudienceEnding snapshot={snapshot} />}
      {stage === 'result' && <AudienceResult snapshot={snapshot} />}
      {stage === 'closed' && <AudienceClosed snapshot={snapshot} />}
      <Notice>{notice}</Notice>
    </StageChrome>
  );
}
