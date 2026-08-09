import { AudiencePage } from './pages/AudiencePage';
import { HostPage } from './pages/HostPage';
import { ScreenPage } from './pages/ScreenPage';
import { AboutPage } from './pages/AboutPage';
import { HomePage } from './pages/HomePage';
import { SupportPage } from './pages/SupportPage';
import { appHref, currentAppPath } from './lib/navigation';

function NotFound(): JSX.Element {
  return (
    <main className="not-found">
      <span>观点擂台</span>
      <h1>这里没有正在进行的页面</h1>
      <p>请选择你在现场中的位置。</p>
      <nav>
        <a href={appHref('/screen')}>现场大屏</a>
        <a href={appHref('/audience')}>观众入口</a>
        <a href={appHref('/host')}>主持控制台</a>
        <a href={appHref('/about')}>关于系统</a>
        <a href={appHref('/support')}>支持我们</a>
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
