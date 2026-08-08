import { motion, useReducedMotion } from 'motion/react';
import microphoneBattle from '../assets/pk-microphones.png';
import type { Counts } from '../types';

interface PersuasionLineProps {
  counts: Counts;
  hideNumbers?: boolean;
  compact?: boolean;
  className?: string;
}

function sideMood(share: number): string {
  if (share > 0.58) return '明显领先';
  if (share > 0.52) return '微弱领先';
  if (share >= 0.48) return '势均力敌';
  if (share >= 0.42) return '紧紧追赶';
  return '等待反击';
}

export function PersuasionLine({
  counts,
  hideNumbers = false,
  compact = false,
  className = '',
}: PersuasionLineProps): JSX.Element {
  const reduceMotion = useReducedMotion();
  const total = counts.affirmative + counts.negative;
  const affirmativeShare = total ? counts.affirmative / total : 0.5;
  const splitNumber = Number((affirmativeShare * 100).toFixed(2));
  const split = `${splitNumber}%`;
  const markerPosition = `${Math.min(96, Math.max(4, splitNumber))}%`;
  const battleTransition = reduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 115, damping: 22, mass: 0.8 };
  const leftValue = hideNumbers ? sideMood(affirmativeShare) : `${Math.round(affirmativeShare * 100)}%`;
  const rightValue = hideNumbers
    ? sideMood(1 - affirmativeShare)
    : `${Math.round((1 - affirmativeShare) * 100)}%`;

  return (
    <section
      className={`persuasion ${compact ? 'persuasion--compact' : ''} ${className}`}
      style={{ '--persuasion-split': split } as React.CSSProperties}
      aria-label={`说服力拉扯线，正方${counts.affirmative}人，反方${counts.negative}人`}
    >
      <div className="persuasion-head">
        <div className="persuasion-side persuasion-side--affirmative">
          <span>正方</span>
          <strong>{leftValue}</strong>
          {!hideNumbers && <small>{counts.affirmative} 人</small>}
        </div>
        <div className="persuasion-title">
          <span>说服力</span>
          <small>每一次改票，都让中线移动</small>
        </div>
        <div className="persuasion-side persuasion-side--negative">
          <span>反方</span>
          <strong>{rightValue}</strong>
          {!hideNumbers && <small>{counts.negative} 人</small>}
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
        <span>支持命题</span>
        <i>观点正在移动</i>
        <span>反对命题</span>
      </div>
    </section>
  );
}
