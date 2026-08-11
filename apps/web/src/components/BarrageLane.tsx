import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import type { Barrage } from '../types';
import {
  BARRAGE_MOTION,
  barrageDurationSeconds,
  enqueueBarrages,
  estimatedBarrageWidth,
  trackReleaseDelayMs,
} from './barrageScheduler';

interface BarrageLaneProps {
  barrages: Barrage[];
  mode?: 'live' | 'baseline' | 'stage-live';
  previewInitial?: boolean;
}

interface ActiveBarrage {
  barrage: Barrage;
  track: number;
  duration: number;
  streamWidth: number;
}

interface PendingBarrage {
  barrage: Barrage;
  queuedAt: number;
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

function BaselineBarrageLane({ barrages }: { barrages: Barrage[] }): JSX.Element {
  const visible = barrages.filter((item) => item.status === 'visible').slice(-4);

  return (
    <section className="barrage-baseline" aria-hidden="true">
      {visible.map((barrage, index) => (
        <div
          className="barrage-baseline__item"
          key={barrage.id}
          style={{ '--barrage-baseline-index': index } as React.CSSProperties}
        >
          {barrage.content}
        </div>
      ))}
    </section>
  );
}

const STAGE_TRACK_COUNT = 4;
const STAGE_MAX_ON_SCREEN = 8;
const STAGE_DISPATCH_INTERVAL_MS = 900;
const STAGE_PIXELS_PER_SECOND = 190;
const STAGE_SAFE_GAP_PX = 120;
const STAGE_PENDING_TTL_MS = 12_000;

function StageLiveBarrageLane({
  barrages,
  previewInitial = false,
}: {
  barrages: Barrage[];
  previewInitial?: boolean;
}): JSX.Element {
  const streamRef = useRef<HTMLDivElement>(null);
  const visible = useMemo(() => barrages.filter((item) => item.status === 'visible'), [barrages]);
  const pendingRef = useRef<PendingBarrage[]>([]);
  const seenRef = useRef(new Set(previewInitial ? [] : visible.map((item) => item.id)));
  const trackAvailableAtRef = useRef(Array.from({ length: STAGE_TRACK_COUNT }, () => 0));
  const [active, setActive] = useState<ActiveBarrage[]>([]);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const queuedAt = performance.now();
    const incoming = visible
      .filter((item) => !seenRef.current.has(item.id))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    incoming.forEach((item) => seenRef.current.add(item.id));
    pendingRef.current.push(...incoming.map((barrage) => ({ barrage, queuedAt })));
  }, [visible]);

  useEffect(() => {
    const visibleIds = new Set(visible.map((item) => item.id));
    setActive((current) => current.filter((item) => visibleIds.has(item.barrage.id)));
    pendingRef.current = pendingRef.current.filter(({ barrage }) => visibleIds.has(barrage.id));
  }, [visible]);

  useEffect(() => {
    if (reducedMotion) return undefined;
    const timer = window.setInterval(() => {
      const now = performance.now();
      pendingRef.current = pendingRef.current.filter(({ queuedAt }) => now - queuedAt <= STAGE_PENDING_TTL_MS);
      if (pendingRef.current.length === 0) return;

      setActive((current) => {
        if (current.length >= STAGE_MAX_ON_SCREEN) return current;
        const track = trackAvailableAtRef.current.findIndex((availableAt) => availableAt <= now);
        if (track < 0) return current;

        const next = pendingRef.current.shift();
        if (!next) return current;
        const width = Math.min(620, Math.max(220, Array.from(next.barrage.content).length * 27 + 48));
        const streamWidth = streamRef.current?.clientWidth ?? 1600;
        const duration = (streamWidth + width) / STAGE_PIXELS_PER_SECOND;
        trackAvailableAtRef.current[track] =
          now + ((width + STAGE_SAFE_GAP_PX) / STAGE_PIXELS_PER_SECOND) * 1000;
        return [...current, { barrage: next.barrage, track, duration, streamWidth }];
      });
    }, STAGE_DISPATCH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  const staticItems = visible.slice(-4);

  return (
    <section className={`barrage-stage-live ${reducedMotion ? 'barrage-stage-live--static' : ''}`} aria-hidden="true">
      <div ref={streamRef} className="barrage-stage-live__stream">
        {reducedMotion
          ? staticItems.map((barrage, index) => (
              <div
                className="barrage-stage-live__item barrage-stage-live__item--static"
                key={barrage.id}
                style={{ '--barrage-track': index } as React.CSSProperties}
              >
                {barrage.content}
              </div>
            ))
          : active.map(({ barrage, track, duration, streamWidth }) => (
              <div
                className="barrage-stage-live__item"
                key={barrage.id}
                style={{
                  '--barrage-track': track,
                  '--barrage-duration': `${duration}s`,
                  '--barrage-stream-width': `${streamWidth}px`,
                } as React.CSSProperties}
                onAnimationEnd={() => setActive((current) => current.filter((item) => item.barrage.id !== barrage.id))}
              >
                {barrage.content}
              </div>
            ))}
      </div>
    </section>
  );
}

function LiveBarrageLane({ barrages }: { barrages: Barrage[] }): JSX.Element {
  const { t } = useI18n();
  const streamRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<Barrage[]>([]);
  const seenRef = useRef(new Set<string>());
  const trackAvailableAtRef = useRef(Array.from({ length: BARRAGE_MOTION.trackCount }, () => 0));
  const [active, setActive] = useState<ActiveBarrage[]>([]);
  const reducedMotion = useReducedMotion();
  const visible = useMemo(() => barrages.filter((item) => item.status === 'visible'), [barrages]);

  useEffect(() => {
    const incoming = visible
      .filter((item) => !seenRef.current.has(item.id))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    incoming.forEach((item) => seenRef.current.add(item.id));
    pendingRef.current = enqueueBarrages(pendingRef.current, incoming);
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
        if (current.length >= BARRAGE_MOTION.maxOnScreen) return current;
        const now = performance.now();
        const track = trackAvailableAtRef.current.findIndex((availableAt) => availableAt <= now);
        if (track < 0) return current;

        const barrage = pendingRef.current.shift();
        if (!barrage) return current;
        const width = estimatedBarrageWidth(barrage);
        const streamWidth = streamRef.current?.clientWidth ?? 1200;
        const duration = barrageDurationSeconds(streamWidth, width);
        trackAvailableAtRef.current[track] = now + trackReleaseDelayMs(streamWidth, width);
        return [...current, { barrage, track, duration, streamWidth }];
      });
    }, BARRAGE_MOTION.dispatchIntervalMs);
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  const staticItems = visible.slice(-3);

  return (
    <section className="barrage-lane" aria-label={t('barrage.aria')} aria-live="polite">
      <div className="barrage-lane__label">
        <span />
        {t('barrage.label')}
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
        {visible.length === 0 && <span className="barrage-empty">{t('barrage.empty')}</span>}
      </div>
    </section>
  );
}

export function BarrageLane({ barrages, mode = 'live', previewInitial = false }: BarrageLaneProps): JSX.Element {
  if (mode === 'baseline') return <BaselineBarrageLane barrages={barrages} />;
  if (mode === 'stage-live') return <StageLiveBarrageLane barrages={barrages} previewInitial={previewInitial} />;
  return <LiveBarrageLane barrages={barrages} />;
}
