import type { ConnectionMode, Stage } from '../types';
import type { MessageKey } from '../i18n/messages';
import { useI18n } from '../i18n/I18nProvider';
import { appHref } from '../lib/navigation';
import { LanguageSwitch } from './LanguageSwitch';

interface StageChromeProps {
  stage: Stage;
  connection: ConnectionMode;
  venue: string;
  role: 'audience' | 'host' | 'screen';
  roleLabel: string;
  children: React.ReactNode;
  className?: string;
}

const roleHome = {
  audience: '/audience',
  host: '/host',
  screen: '/screen',
} as const;

const roleNavigation = {
  audience: [
    { href: '/about', label: 'nav.about' },
    { href: '/support', label: 'nav.support' },
  ],
  screen: [
    { href: '/about', label: 'nav.about' },
    { href: '/support', label: 'nav.support' },
  ],
  host: [
    { href: '/screen', label: 'nav.screen' },
    { href: '/audience', label: 'nav.audiencePreview' },
    { href: '/host', label: 'nav.host' },
    { href: '/about', label: 'nav.about' },
    { href: '/support', label: 'nav.support' },
  ],
} as const satisfies Record<StageChromeProps['role'], readonly { href: string; label: MessageKey }[]>;

export function LogoMark(): JSX.Element {
  return (
    <span className="logo-mark" aria-hidden="true">
      <img src={`${import.meta.env.BASE_URL}brand/guandian-arena-mark.png`} alt="" />
    </span>
  );
}

export function ConnectionPill({ mode }: { mode: ConnectionMode }): JSX.Element {
  const { connectionLabel } = useI18n();
  return (
    <span className={`connection-pill connection-pill--${mode}`}>
      <i aria-hidden="true" />
      {connectionLabel(mode)}
    </span>
  );
}

export function StageChrome({
  stage,
  connection,
  venue,
  role,
  roleLabel,
  children,
  className = '',
}: StageChromeProps): JSX.Element {
  const { stageLabel, t } = useI18n();
  const navigationLinks = roleNavigation[role].map((item) => (
    <a
      href={appHref(item.href)}
      key={item.href}
      aria-current={item.href === roleHome[role] ? 'page' : undefined}
    >
      {t(item.label)}
    </a>
  ));

  return (
    <div className={`stage-shell ${className}`}>
      <header className="topbar">
        <a
          className="brand-lockup"
          href={appHref(roleHome[role])}
          aria-label={`${t('brand.name')} · ${roleLabel}`}
        >
          <LogoMark />
          <span>
            <strong>{t('brand.name')}</strong>
            <small>{roleLabel}</small>
          </span>
        </a>
        <nav className="role-nav role-nav--desktop" aria-label={t('nav.roleAria', { role: roleLabel })}>
          {navigationLinks}
        </nav>
        {role === 'host' && (
          <details className="role-nav-menu">
            <summary aria-label={t('nav.hostMenuOpen')}>{t('nav.menu')}</summary>
            <nav aria-label={t('nav.hostMobileAria')}>{navigationLinks}</nav>
          </details>
        )}
        <div className="topbar-status" aria-label={t('nav.liveStatus')}>
          {role === 'host' && <span className="venue-label">{venue}</span>}
          {role !== 'audience' && <span className={`stage-pill stage-pill--${stage}`}>{stageLabel(stage)}</span>}
          {role !== 'audience' && <ConnectionPill mode={connection} />}
          <LanguageSwitch />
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
  const { stageLabel } = useI18n();
  return (
    <div className="stage-kicker">
      <span>{label ?? stageLabel(stage)}</span>
      <i aria-hidden="true" />
    </div>
  );
}
