import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { appHref } from '../lib/navigation';

interface JoinCardProps {
  joinCode: string;
}

export function JoinCard({ joinCode }: JoinCardProps): JSX.Element {
  const { t } = useI18n();
  const [image, setImage] = useState<string>('');

  useEffect(() => {
    const targetUrl = new URL(appHref('/audience'), window.location.origin);
    targetUrl.searchParams.set('join', joinCode);
    void QRCode.toDataURL(targetUrl.toString(), {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#101426', light: '#FFFFFF' },
    }).then(setImage);
  }, [joinCode]);

  return (
    <aside className="join-card">
      <span className="join-card__eyebrow">{t('join.eyebrow')}</span>
      <div className="join-card__qr">
        {image ? <img src={image} alt={t('join.qrAlt')} /> : <span className="qr-loading">{t('join.loading')}</span>}
      </div>
      <strong>{t('join.title')}</strong>
      <p>{t('join.body')}</p>
      <div className="join-code">
        <span>{t('join.code')}</span>
        <b>{joinCode}</b>
      </div>
    </aside>
  );
}
