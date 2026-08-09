import type { LiveSnapshot } from '../types';
import { useI18n } from '../i18n/I18nProvider';
import { PersuasionLine } from './PersuasionLine';

export function ResultPanel({ snapshot, compact = false }: { snapshot: LiveSnapshot; compact?: boolean }): JSX.Element {
  const { stanceLabel, t } = useI18n();
  const winner = snapshot.result?.winner ?? 'draw';
  const winnerLabel = winner === 'draw' ? t('result.draw') : stanceLabel(winner);
  const decidedBy =
    snapshot.result?.decidedBy === 'popularity'
      ? t('result.reason.popularity')
      : snapshot.result?.decidedBy === 'draw'
        ? t('result.reason.draw')
        : t('result.reason.conversion');

  return (
    <section className={`result-panel result-panel--${winner} ${compact ? 'result-panel--compact' : ''}`}>
      <div className="result-burst" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <span className="result-eyebrow">{t('result.eyebrow')}</span>
      <h2>{winnerLabel}</h2>
      <p>{decidedBy}</p>
      <div className="conversion-score">
        <div>
          <span>{t('result.affirmativeConversion')}</span>
          <strong>{snapshot.conversion.affirmative > 0 ? '+' : ''}{snapshot.conversion.affirmative}</strong>
        </div>
        <i>VS</i>
        <div>
          <span>{t('result.negativeConversion')}</span>
          <strong>{snapshot.conversion.negative > 0 ? '+' : ''}{snapshot.conversion.negative}</strong>
        </div>
      </div>
      <PersuasionLine counts={snapshot.counts} compact hideNumbers={false} />
      <small className="result-note">{t('result.note')}</small>
    </section>
  );
}
