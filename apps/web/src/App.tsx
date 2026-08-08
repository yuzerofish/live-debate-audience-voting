import { AudiencePage } from './pages/AudiencePage';
import { HostPage } from './pages/HostPage';
import { ScreenPage } from './pages/ScreenPage';
import { AboutPage } from './pages/AboutPage';
import { HomePage } from './pages/HomePage';

function NotFound(): JSX.Element {
  return (
    <main className="not-found">
      <span>观点擂台</span>
      <h1>这里没有正在进行的页面</h1>
      <p>请选择你在现场中的位置。</p>
      <nav>
        <a href="/screen">现场大屏</a>
        <a href="/audience">观众入口</a>
        <a href="/host">主持控制台</a>
        <a href="/about">关于系统</a>
      </nav>
    </main>
  );
}

export default function App(): JSX.Element {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  if (path === '/') return <HomePage />;
  if (path === '/screen') return <ScreenPage />;
  if (path === '/audience') return <AudiencePage />;
  if (path === '/host') return <HostPage />;
  if (path === '/about') return <AboutPage />;
  return <NotFound />;
}
