import debateSilhouette from '../assets/debate-silhouette-v1.png';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { LogoMark } from '../components/StageChrome';
import { useI18n } from '../i18n/I18nProvider';
import { appHref } from '../lib/navigation';

export function HomePage(): JSX.Element {
  const { stanceLabel, t } = useI18n();
  return (
    <main className="poster-home">
      <header className="poster-home__header">
        <a className="poster-home__brand" href={appHref('/')} aria-label={t('brand.homeAria')}>
          <LogoMark />
          <span>
            <strong>{t('brand.name')}</strong>
            <small>LIVE DEBATE</small>
          </span>
        </a>
        <nav aria-label={t('nav.homeAria')}>
          <a href={appHref('/about')}>{t('nav.about')}</a>
          <a href={appHref('/support')}>{t('nav.support')}</a>
          <LanguageSwitch />
        </nav>
      </header>

      <section className="poster-home__hero" aria-labelledby="poster-home-title">
        <div className="poster-home__title-block">
          <p>{t('home.tagline')}</p>
          <h1 id="poster-home-title">
            <span>{t('home.titleFirst')}</span>
            <span>{t('home.titleSecond')}</span>
          </h1>
          <div className="poster-home__position-line" aria-hidden="true">
            <span>{stanceLabel('affirmative')}</span><i /><b /><i /><span>{stanceLabel('negative')}</span>
          </div>
        </div>

        <div className="poster-home__subject" aria-hidden="true">
          <span className="poster-home__subject-halo" />
          <img src={debateSilhouette} alt="" />
        </div>

        <nav className="poster-home__entry-bar" aria-label={t('nav.functionAria')}>
          <a className="poster-home__entry poster-home__entry--screen" href={appHref('/screen')}>
            <strong>{t('home.entry.screen')}</strong>
            <small>{t('home.entry.screenHint')}</small>
            <i aria-hidden="true">→</i>
          </a>
          <a className="poster-home__entry poster-home__entry--audience" href={appHref('/audience')}>
            <strong>{t('home.entry.audience')}</strong>
            <small>{t('home.entry.audienceHint')}</small>
            <i aria-hidden="true">→</i>
          </a>
          <a className="poster-home__entry poster-home__entry--host" href={appHref('/host')}>
            <strong>{t('home.entry.host')}</strong>
            <small>{t('home.entry.hostHint')}</small>
            <i aria-hidden="true">→</i>
          </a>
        </nav>
      </section>
    </main>
  );
}
