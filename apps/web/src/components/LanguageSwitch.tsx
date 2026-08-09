import { useI18n } from '../i18n/I18nProvider';

export function LanguageSwitch({ className = '' }: { className?: string }): JSX.Element {
  const { locale, setLocale, t } = useI18n();
  return (
    <div className={`language-switch ${className}`} role="group" aria-label={t('language.selector')}>
      <button
        type="button"
        lang="zh-CN"
        aria-pressed={locale === 'zh-CN'}
        title={t('language.chinese')}
        onClick={() => setLocale('zh-CN')}
      >中</button>
      <button
        type="button"
        lang="en"
        aria-pressed={locale === 'en'}
        title={t('language.english')}
        onClick={() => setLocale('en')}
      >EN</button>
    </div>
  );
}
