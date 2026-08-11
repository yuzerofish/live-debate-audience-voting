import { motion, useReducedMotion } from 'motion/react';
import microphoneBattle from '../assets/pk-microphones.png';
import { useI18n } from '../i18n/I18nProvider';
import type { Translator } from '../i18n/I18nProvider';
import type { Counts } from '../types';

interface PersuasionLineProps {
  counts: Counts;
  hideNumbers?: boolean;
  compact?: boolean;
  className?: string;
  variant?: 'default' | 'stage-baseline';
}

function sideMood(share: number, t: Translator): string {
  if (share > 0.58) return t('persuasion.mood.strongLead');
  if (share > 0.52) return t('persuasion.mood.slightLead');
  if (share >= 0.48) return t('persuasion.mood.even');
  if (share >= 0.42) return t('persuasion.mood.chasing');
  return t('persuasion.mood.comeback');
}

export function PersuasionLine({
  counts,
  hideNumbers = false,
  compact = false,
  className = '',
  variant = 'default',
}: PersuasionLineProps): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const reduceMotion = useReducedMotion();
  const total = counts.affirmative + counts.negative;
  const affirmativeShare = total ? counts.affirmative / total : 0.5;
  const splitNumber = Number((affirmativeShare * 100).toFixed(2));
  const split = `${splitNumber}%`;
  const markerPosition = `${Math.min(96, Math.max(4, splitNumber))}%`;
  const battleTransition = reduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 115, damping: 22, mass: 0.8 };
  const leftValue = hideNumbers ? sideMood(affirmativeShare, t) : `${Math.round(affirmativeShare * 100)}%`;
  const rightValue = hideNumbers
    ? sideMood(1 - affirmativeShare, t)
    : `${Math.round((1 - affirmativeShare) * 100)}%`;

  if (variant === 'stage-baseline') {
    return (
      <section
        className={`persuasion persuasion--stage-baseline ${className}`}
        style={{ '--persuasion-stage-split': split } as React.CSSProperties}
        aria-label={t('persuasion.aria', { affirmative: counts.affirmative, negative: counts.negative })}
      >
        <div className="persuasion-stage-labels">
          <strong>{stanceLabel('affirmative')} · {sideMood(affirmativeShare, t)}</strong>
          <strong>{stanceLabel('negative')} · {sideMood(1 - affirmativeShare, t)}</strong>
        </div>
        <div className="persuasion-stage-track" aria-hidden="true">
          <span className="persuasion-stage-fill persuasion-stage-fill--affirmative" />
          <span className="persuasion-stage-fill persuasion-stage-fill--negative" />
          <span className="persuasion-stage-marker">
            <img src={microphoneBattle} alt="" />
          </span>
        </div>
      </section>
    );
  }

  return (
    <section
      className={`persuasion ${compact ? 'persuasion--compact' : ''} ${className}`}
      style={{ '--persuasion-split': split } as React.CSSProperties}
      aria-label={t('persuasion.aria', { affirmative: counts.affirmative, negative: counts.negative })}
    >
      <div className="persuasion-head">
        <div className="persuasion-side persuasion-side--affirmative">
          <span>{stanceLabel('affirmative')}</span>
          <strong>{leftValue}</strong>
          {!hideNumbers && <small>{t(counts.affirmative === 1 ? 'common.person.one' : 'common.person.other', { count: counts.affirmative })}</small>}
        </div>
        <div className="persuasion-title">
          <span>{t('persuasion.title')}</span>
          <small>{t('persuasion.live')}</small>
        </div>
        <div className="persuasion-side persuasion-side--negative">
          <span>{stanceLabel('negative')}</span>
          <strong>{rightValue}</strong>
          {!hideNumbers && <small>{t(counts.negative === 1 ? 'common.person.one' : 'common.person.other', { count: counts.negative })}</small>}
        </div>
      </div>
      <div className="tug-track pk-track" aria-hidden="true">
        <motion.div
          className="tug-fill tug-fill--affirmative"
          initial={false}
          animate={{ width: split }}
          transition={battleTransition}
        />
        <motion.div
          className="tug-fill tug-fill--negative"
          initial={false}
          animate={{ width: `${100 - splitNumber}%` }}
          transition={battleTransition}
        />
        <span className="pk-track__shine" />
        <motion.span
          className="tug-marker pk-microphone-marker"
          initial={false}
          animate={{ left: markerPosition }}
          transition={battleTransition}
        >
          <img src={microphoneBattle} alt="" />
        </motion.span>
      </div>
      <div className="tug-axis" aria-hidden="true">
        <span>{stanceLabel('affirmative')}</span>
        <i>{t('persuasion.moving')}</i>
        <span>{stanceLabel('negative')}</span>
      </div>
    </section>
  );
}
