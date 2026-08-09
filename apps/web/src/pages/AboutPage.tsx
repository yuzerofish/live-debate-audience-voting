import { useEffect, useRef, useState } from 'react';
import supportQr from '../assets/support-wechat-qr.png';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { LogoMark } from '../components/StageChrome';
import productContent from '../content/product.json';
import { useI18n } from '../i18n/I18nProvider';
import { appHref } from '../lib/navigation';

export function AboutPage(): JSX.Element {
  const { locale, t } = useI18n();
  const content = productContent.locales[locale];
  const repositoryUrl = productContent.repositoryUrl;
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const resetTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetTimer.current) window.clearTimeout(resetTimer.current);
  }, []);

  const copyRepositoryUrl = async () => {
    try {
      await navigator.clipboard.writeText(repositoryUrl);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }

    if (resetTimer.current) window.clearTimeout(resetTimer.current);
    resetTimer.current = window.setTimeout(() => setCopyState('idle'), 1800);
  };

  return (
    <div className="about-app">
      <header className="about-topbar">
        <a href={appHref('/audience')} className="brand-lockup" aria-label={t('about.brandAria')}>
          <LogoMark />
          <span><strong>{t('brand.name')}</strong><small>{t('about.role')}</small></span>
        </a>
        <nav aria-label={t('nav.aboutAria')}>
          <a href={appHref('/audience')}>{t('nav.backAudience')}</a>
          <a href="#support">{t('nav.support')}</a>
          <LanguageSwitch />
        </nav>
      </header>

      <main className="about-main">
        <section className="about-hero" aria-labelledby="about-title">
          <div>
            <span>{t('about.eyebrow')}</span>
            <h1 id="about-title">{t('about.title')}</h1>
          </div>
          <p>{t('about.intro')}</p>
        </section>

        <div className="about-grid">
          <article className="about-card about-card--repository">
            <span>{t('about.openSource')}</span>
            <h2>{t('about.repositoryTitle')}</h2>
            <p>{t('about.repositoryBody')}</p>
            <div className="about-repository-address">
              <a href={repositoryUrl} target="_blank" rel="noopener noreferrer">
                {repositoryUrl}
              </a>
              <button
                type="button"
                data-state={copyState}
                onClick={() => void copyRepositoryUrl()}
              >
                <span aria-live="polite">
                  {copyState === 'copied' ? t('about.copied') : copyState === 'failed' ? t('about.copyFailed') : t('about.copy')}
                </span>
              </button>
            </div>
          </article>

          <article className="about-card about-card--support" id="support">
            <div className="about-support-copy">
              <span>{t('nav.support')}</span>
              <h2>{t('about.supportTitle')}</h2>
              <p>{t('about.supportBody')}</p>
              <small>{t('about.supportSafety')}</small>
            </div>
            <div className="about-support-qr">
              <img src={supportQr} alt={t('about.supportQrAlt')} />
            </div>
          </article>
        </div>

        <section className="faq-section" aria-labelledby="faq-title">
          <div className="faq-section__head">
            <span>FAQ</span>
            <h2 id="faq-title">{content.faqTitle}</h2>
            <p>{content.definition}</p>
          </div>
          <div className="faq-list">
            {content.faq.map((item) => (
              <details key={item.question}>
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
