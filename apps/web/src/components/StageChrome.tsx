import type { ConnectionMode, Stage } from '../types';
import { stageLabels } from '../types';
import { appHref } from '../lib/navigation';

interface StageChromeProps {
  stage: Stage;
  connection: ConnectionMode;
  venue: string;
  roleLabel: string;
  children: React.ReactNode;
  className?: string;
}

export function LogoMark(): JSX.Element {
  return (
    <span className="logo-mark" aria-hidden="true">
      <img src={`${import.meta.env.BASE_URL}brand/guandian-arena-mark.png`} alt="" />
    </span>
  );
}

export function ConnectionPill({ mode }: { mode: ConnectionMode }): JSX.Element {
  const label = mode === 'live' ? '现场同步' : mode === 'demo' ? '演示预览' : '正在连接';
  return (
    <span className={`connection-pill connection-pill--${mode}`}>
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

export function StageChrome({
  stage,
  connection,
  venue,
  roleLabel,
  children,
  className = '',
}: StageChromeProps): JSX.Element {
  return (
    <div className={`stage-shell ${className}`}>
      <header className="topbar">
        <a className="brand-lockup" href={appHref('/screen')} aria-label="观点擂台大屏">
          <LogoMark />
          <span>
            <strong>观点擂台</strong>
            <small>{roleLabel}</small>
          </span>
        </a>
        <div className="topbar-meta">
          <a className="about-link" href={appHref('/about')}>关于</a>
          <span className="venue-label">{venue}</span>
          <span className={`stage-pill stage-pill--${stage}`}>{stageLabels[stage]}</span>
          <ConnectionPill mode={connection} />
        </div>
      </header>
      {children}
    </div>
  );
}

export function Notice({ children }: { children: string | null }): JSX.Element | null {
  if (!children) return null;
  return (
    <div className="toast" role="status" aria-live="polite">
      {children}
    </div>
  );
}

export function StageKicker({ stage, label }: { stage: Stage; label?: string }): JSX.Element {
  return (
    <div className="stage-kicker">
      <span>{label ?? stageLabels[stage]}</span>
      <i aria-hidden="true" />
    </div>
  );
}
