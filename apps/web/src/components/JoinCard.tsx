import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { appHref } from '../lib/navigation';

interface JoinCardProps {
  joinCode: string;
}

export function JoinCard({ joinCode }: JoinCardProps): JSX.Element {
  const [image, setImage] = useState<string>('');

  useEffect(() => {
    const targetUrl = new URL(appHref('/audience'), window.location.origin);
    targetUrl.searchParams.set('join', joinCode);
    const target = targetUrl.toString();
    void QRCode.toDataURL(target, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#101426', light: '#FFFFFF' },
    }).then(setImage);
  }, [joinCode]);

  return (
    <aside className="join-card">
      <span className="join-card__eyebrow">观众入口</span>
      <div className="join-card__qr">
        {image ? <img src={image} alt="扫码进入观众端" /> : <span className="qr-loading">生成中</span>}
      </div>
      <strong>扫码站队</strong>
      <p>无需注册，打开即进入当前场</p>
      <div className="join-code">
        <span>入场码</span>
        <b>{joinCode}</b>
      </div>
    </aside>
  );
}
