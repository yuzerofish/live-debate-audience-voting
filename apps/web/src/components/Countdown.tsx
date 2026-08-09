import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';

export function useCountdown(endsAt: string | null): number {
  const calculate = () => {
    if (!endsAt) return 0;
    return Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 1000));
  };
  const [seconds, setSeconds] = useState(calculate);

  useEffect(() => {
    setSeconds(calculate());
    if (!endsAt) return;
    const timer = window.setInterval(() => setSeconds(calculate()), 250);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  return seconds;
}

export function Countdown({ endsAt, label }: { endsAt: string | null; label?: string }): JSX.Element {
  const { t } = useI18n();
  const seconds = useCountdown(endsAt);
  return (
    <div className="countdown" role="timer" aria-live="polite">
      <span>{label ?? t('countdown.default')}</span>
      <strong>{String(seconds).padStart(2, '0')}</strong>
      <small>{t('common.second')}</small>
    </div>
  );
}
