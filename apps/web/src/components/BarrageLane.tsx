import type { Barrage } from '../types';

export function BarrageLane({ barrages }: { barrages: Barrage[] }): JSX.Element {
  const visible = barrages.filter((item) => item.status === 'visible').slice(-8);
  return (
    <section className="barrage-lane" aria-label="现场弹幕" aria-live="polite">
      <div className="barrage-lane__label">
        <span />
        现场声音
      </div>
      <div className="barrage-stream">
        {visible.map((item, index) => (
          <div
            className={`barrage-chip barrage-chip--${item.side ?? 'neutral'}`}
            key={item.id}
            style={{ '--barrage-index': index } as React.CSSProperties}
          >
            <strong>{item.nickname}</strong>
            <span>{item.content}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
