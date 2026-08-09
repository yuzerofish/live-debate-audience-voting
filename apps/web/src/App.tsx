import { AudiencePage } from './pages/AudiencePage';
import { HostPage } from './pages/HostPage';
import { ScreenPage } from './pages/ScreenPage';
import { AboutPage } from './pages/AboutPage';
import { HomePage } from './pages/HomePage';
import { SupportPage } from './pages/SupportPage';
import { LanguageSwitch } from './components/LanguageSwitch';
import { useI18n } from './i18n/I18nProvider';
import { appHref, currentAppPath } from './lib/navigation';

function NotFound(): JSX.Element {
  const { t } = useI18n();
  return (
    <main className="not-found">
      <LanguageSwitch className="not-found__language" />
      <span>{t('notFound.eyebrow')}</span>
      <h1>{t('notFound.title')}</h1>
      <p>{t('notFound.body')}</p>
      <nav>
        <a href={appHref('/screen')}>{t('nav.screen')}</a>
        <a href={appHref('/audience')}>{t('nav.audience')}</a>
        <a href={appHref('/host')}>{t('nav.host')}</a>
        <a href={appHref('/about')}>{t('nav.about')}</a>
        <a href={appHref('/support')}>{t('nav.support')}</a>
      </nav>
    </main>
  );
}

export default function App(): JSX.Element {
  const path = currentAppPath();
  if (path === '/') return <HomePage />;
  if (path === '/screen') return <ScreenPage />;
  if (path === '/audience') return <AudiencePage />;
  if (path === '/host') return <HostPage />;
  if (path === '/about') return <AboutPage />;
  if (path === '/support') return <SupportPage />;
  return <NotFound />;
}
