import type { LiveSnapshot } from '../types';
import { PersuasionLine } from './PersuasionLine';

export function ResultPanel({ snapshot, compact = false }: { snapshot: LiveSnapshot; compact?: boolean }): JSX.Element {
  const winner = snapshot.result?.winner ?? 'draw';
  const winnerLabel = winner === 'affirmative' ? '正方' : winner === 'negative' ? '反方' : '平局';
  const decidedBy =
    snapshot.result?.decidedBy === 'popularity'
      ? '净转化持平，最终人气决胜'
      : snapshot.result?.decidedBy === 'draw'
        ? '净转化与最终人气均相同'
        : '以净转化判定说服力胜方';

  return (
    <section className={`result-panel result-panel--${winner} ${compact ? 'result-panel--compact' : ''}`}>
      <div className="result-burst" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <span className="result-eyebrow">本场说服力胜方</span>
      <h2>{winnerLabel}</h2>
      <p>{decidedBy}</p>
      <div className="conversion-score">
        <div>
          <span>正方净转化</span>
          <strong>{snapshot.conversion.affirmative > 0 ? '+' : ''}{snapshot.conversion.affirmative}</strong>
        </div>
        <i>VS</i>
        <div>
          <span>反方净转化</span>
          <strong>{snapshot.conversion.negative > 0 ? '+' : ''}{snapshot.conversion.negative}</strong>
        </div>
      </div>
      <PersuasionLine counts={snapshot.counts} compact hideNumbers={false} />
      <small className="result-note">最终人气包含初始快照后入场的观众</small>
    </section>
  );
}
