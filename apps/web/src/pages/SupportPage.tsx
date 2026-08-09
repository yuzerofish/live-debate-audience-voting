import supportQr from '../assets/support-wechat-qr.png';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { LogoMark } from '../components/StageChrome';
import { useI18n } from '../i18n/I18nProvider';
import { appHref } from '../lib/navigation';

const collaborationEmail = '986486700@qq.com';

export function SupportPage(): JSX.Element {
  const { t } = useI18n();
  const collaborationHref = `mailto:${collaborationEmail}?subject=${encodeURIComponent(t('support.mailSubject'))}`;

  return (
    <div className="support-app">
      <a className="home-skip-link" href="#support-main">{t('support.skip')}</a>

      <header className="support-header">
        <a className="home-brand" href={appHref('/')} aria-label={t('brand.homeAria')}>
          <LogoMark />
          <span>
            <strong>{t('brand.name')}</strong>
            <small>SUPPORT THE ARENA</small>
          </span>
        </a>

        <nav className="support-nav" aria-label={t('support.navAria')}>
          <a href={appHref('/')}>{t('support.backHome')}</a>
          <a href={appHref('/about')}>{t('nav.about')}</a>
          <a className="support-nav-cta" href={collaborationHref}>
            {t('support.collaborate')}
            <span aria-hidden="true">↗</span>
          </a>
          <LanguageSwitch />
        </nav>
      </header>

      <main id="support-main">
        <section className="support-hero" aria-labelledby="support-title">
          <div className="support-copy">
            <p className="support-kicker"><span aria-hidden="true" />{t('support.kicker')}</p>
            <h1 id="support-title">
              {t('support.titleFirst')}
              <em>{t('support.titleSecond')}</em>
            </h1>
            <p className="support-intro">{t('support.intro')}</p>

            <div className="support-token-pitch" aria-label={t('support.scaleAria')}>
              <div className="support-token-pitch-value">
                <span>{t('support.from')}</span>
                <strong>{t('support.smallGesture')}</strong>
                <small>{t('support.smallGestureNote')}</small>
              </div>
              <div className="support-token-pitch-arrow" aria-hidden="true">
                <i />
                <span>→</span>
              </div>
              <div className="support-token-pitch-value support-token-pitch-value--end">
                <span>{t('support.to')}</span>
                <strong>{t('support.coffee')}</strong>
                <small>{t('support.coffeeNote')}</small>
              </div>
              <p>{t('support.useSummary')}</p>
            </div>
          </div>

          <aside className="support-donation" aria-labelledby="donation-title">
            <div className="support-donation-heading">
              <div>
                <p>WECHAT SUPPORT</p>
                <h2 id="donation-title">{t('support.scanTitle')}</h2>
              </div>
              <span>{t('support.amount')}</span>
            </div>

            <div className="support-qr-stage">
              <span className="support-qr-corner support-qr-corner--one" aria-hidden="true" />
              <span className="support-qr-corner support-qr-corner--two" aria-hidden="true" />
              <img src={supportQr} alt={t('about.supportQrAlt')} />
            </div>

            <p className="support-scan-copy">{t('support.scanCopy')}</p>
            <p className="support-safety">{t('about.supportSafety')}</p>
          </aside>
        </section>

        <section className="support-token-story" aria-labelledby="support-story-title">
          <div className="support-token-heading">
            <p>WHERE IT GOES</p>
            <h2 id="support-story-title">{t('support.storyTitle')}</h2>
          </div>

          <div className="support-token-scale">
            <div className="support-token-mark support-token-mark--start">
              <span>{t('support.maintain')}</span>
              <strong>{t('support.maintainTitle')}</strong>
              <p>{t('support.maintainBody')}</p>
            </div>
            <div className="support-token-track" aria-hidden="true">
              <i />
              <span />
              <i />
            </div>
            <div className="support-token-mark support-token-mark--end">
              <span>{t('support.improve')}</span>
              <strong>{t('support.improveTitle')}</strong>
              <p>{t('support.improveBody')}</p>
            </div>
          </div>

          <p className="support-token-note">{t('support.voluntary')}</p>
        </section>

        <section className="support-collaboration" aria-labelledby="collaboration-title">
          <div>
            <p>HAVE A PROJECT?</p>
            <h2 id="collaboration-title">{t('support.projectTitle')}</h2>
          </div>
          <p>{t('support.projectBody')}</p>
          <a href={collaborationHref}>
            {t('support.collaborate')}
            <span>{collaborationEmail}</span>
            <i aria-hidden="true">↗</i>
          </a>
        </section>
      </main>

      <footer className="support-footer">
        <a className="home-brand home-brand--footer" href={appHref('/')}>
          <LogoMark />
          <strong>{t('brand.name')}</strong>
        </a>
        <p>{t('support.thanks')}</p>
        <span>SUPPORT INDEPENDENT MAKING</span>
      </footer>
    </div>
  );
}
