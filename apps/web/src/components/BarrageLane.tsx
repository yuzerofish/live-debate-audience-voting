import { useEffect, useMemo, useRef, useState } from 'react';
import type { Barrage } from '../types';

const TRACK_COUNT = 5;
const MAX_ON_SCREEN = 14;
const DISPATCH_INTERVAL_MS = 115;
const PIXELS_PER_SECOND = 560;
const SAFE_GAP_PX = 72;

interface ActiveBarrage {
  barrage: Barrage;
  track: number;
  duration: number;
  streamWidth: number;
}

function estimatedWidth(barrage: Barrage): number {
  const contentWidth = Array.from(barrage.content).length * 15;
  const nicknameWidth = Array.from(barrage.nickname).length * 10;
  return Math.min(520, Math.max(190, contentWidth + nicknameWidth + 66));
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return reduced;
}

function BarrageContent({ barrage }: { barrage: Barrage }): JSX.Element {
  return (
    <>
      <i aria-hidden="true" />
      <strong>{barrage.nickname}</strong>
      <span>{barrage.content}</span>
    </>
  );
}

export function BarrageLane({ barrages }: { barrages: Barrage[] }): JSX.Element {
  const streamRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<Barrage[]>([]);
  const seenRef = useRef(new Set<string>());
  const trackAvailableAtRef = useRef(Array.from({ length: TRACK_COUNT }, () => 0));
  const [active, setActive] = useState<ActiveBarrage[]>([]);
  const reducedMotion = useReducedMotion();
  const visible = useMemo(() => barrages.filter((item) => item.status === 'visible'), [barrages]);

  useEffect(() => {
    const incoming = visible
      .filter((item) => !seenRef.current.has(item.id))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    incoming.forEach((item) => seenRef.current.add(item.id));
    pendingRef.current.push(...incoming);
  }, [visible]);

  useEffect(() => {
    const visibleIds = new Set(visible.map((item) => item.id));
    setActive((current) => current.filter((item) => visibleIds.has(item.barrage.id)));
    pendingRef.current = pendingRef.current.filter((item) => visibleIds.has(item.id));
  }, [visible]);

  useEffect(() => {
    if (reducedMotion) return;
    const timer = window.setInterval(() => {
      if (pendingRef.current.length === 0) return;
      setActive((current) => {
        if (current.length >= MAX_ON_SCREEN) return current;
        const now = performance.now();
        const track = trackAvailableAtRef.current.findIndex((availableAt) => availableAt <= now);
        if (track < 0) return current;

        const barrage = pendingRef.current.shift();
        if (!barrage) return current;
        const width = estimatedWidth(barrage);
        const streamWidth = streamRef.current?.clientWidth ?? 1200;
        const duration = Math.max(2.8, Math.min(5.5, (streamWidth + width) / PIXELS_PER_SECOND));
        trackAvailableAtRef.current[track] = now + ((width + SAFE_GAP_PX) / PIXELS_PER_SECOND) * 1000;
        return [...current, { barrage, track, duration, streamWidth }];
      });
    }, DISPATCH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  const staticItems = visible.slice(-3);

  return (
    <section className="barrage-lane" aria-label="现场弹幕" aria-live="polite">
      <div className="barrage-lane__label">
        <span />
        现场声音
      </div>
      <div ref={streamRef} className={`barrage-stream ${reducedMotion ? 'barrage-stream--static' : ''}`}>
        {reducedMotion
          ? staticItems.map((barrage) => (
              <div className={`barrage-chip barrage-chip--static barrage-chip--${barrage.side ?? 'neutral'}`} key={barrage.id}>
                <BarrageContent barrage={barrage} />
              </div>
            ))
          : active.map(({ barrage, track, duration, streamWidth }) => (
              <div
                className={`barrage-chip barrage-chip--${barrage.side ?? 'neutral'}`}
                key={barrage.id}
                style={{
                  '--barrage-track': track,
                  '--barrage-duration': `${duration}s`,
                  '--barrage-stream-width': `${streamWidth}px`,
                } as React.CSSProperties}
                onAnimationEnd={() => {
                  setActive((current) => current.filter((item) => item.barrage.id !== barrage.id));
                }}
              >
                <BarrageContent barrage={barrage} />
              </div>
            ))}
        {visible.length === 0 && <span className="barrage-empty">等待第一条现场弹幕</span>}
      </div>
    </section>
  );
}
