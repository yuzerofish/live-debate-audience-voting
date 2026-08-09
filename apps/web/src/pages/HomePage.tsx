import microphoneBattle from '../assets/pk-microphones.png';
import { LogoMark } from '../components/StageChrome';
import { appHref } from '../lib/navigation';

const storyBeats = [
  {
    index: '01',
    title: '先站到一边',
    description: '选择不是结论，只是诚实地说出此刻相信什么。',
  },
  {
    index: '02',
    title: '再听见彼此',
    description: '发言、笑声、反驳和沉默，让原本笃定的答案开始松动。',
  },
  {
    index: '03',
    title: '最后重新选择',
    description: '改变立场不是输，是你真的把另一个人听进去了。',
  },
];

const entrances = [
  {
    className: 'home-entry--screen',
    href: '/screen',
    eyebrow: '舞台端',
    title: '现场大屏',
    description: '把辩题、发言轮次、实时站队与现场声音投到舞台上。',
    action: '投到舞台',
  },
  {
    className: 'home-entry--audience',
    href: '/audience',
    eyebrow: '观众端',
    title: '我是观众',
    description: '加入站队，在每一次交锋后重新选择，也把一句话送进现场。',
    action: '进入观众席',
  },
  {
    className: 'home-entry--host',
    href: '/host',
    eyebrow: '主持端',
    title: '主持控制台',
    description: '推进比赛、控制发言、观察票数，并让现场保持有序。',
    action: '开始场控',
  },
  {
    className: 'home-entry--about',
    href: '/about',
    eyebrow: '系统说明',
    title: '了解观点擂台',
    description: '看看这套现场互动系统如何让每个角色都在同一场辩论里。',
    action: '了解更多',
  },
];

export function HomePage(): JSX.Element {
  return (
    <div className="home-app">
      <a className="home-skip-link" href="#home-main">跳到主要内容</a>

      <header className="home-header">
        <a className="home-brand" href={appHref('/')} aria-label="观点擂台首页">
          <LogoMark />
          <span>
            <strong>观点擂台</strong>
            <small>LIVE DEBATE</small>
          </span>
        </a>

        <nav className="home-nav" aria-label="官网导航">
          <a href="#soul">为什么辩论</a>
          <a href="#entrances">现场入口</a>
          <a href={appHref('/support')}>支持我们</a>
          <a href={appHref('/about')}>关于系统</a>
          <a className="home-nav-cta" href={appHref('/audience')}>
            进入现场
            <span aria-hidden="true">↗</span>
          </a>
        </nav>
      </header>

      <main id="home-main">
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-hero-copy">
            <p className="home-kicker">
              <span aria-hidden="true" />
              一场允许改变答案的现场辩论
            </p>
            <h1 id="home-title">
              不是为了赢过谁，
              <em>是让观点真的移动。</em>
            </h1>
            <p className="home-intro">
              一场好的辩论，不把人推回各自的答案。它让人听见理由，在犹豫里重新站队，也允许一句话改变原来的自己。
            </p>
            <div className="home-hero-actions">
              <a className="home-button home-button--primary" href={appHref('/audience')}>
                进入观众席
                <span aria-hidden="true">↗</span>
              </a>
              <a className="home-button home-button--quiet" href={appHref('/screen')}>
                打开现场大屏
              </a>
            </div>
          </div>

          <div className="home-hero-stage" aria-label="蓝方与红方在同一个现场相遇">
            <div className="home-stage-glow" aria-hidden="true" />
            <div className="home-position-line" aria-hidden="true">
              <span className="home-side-label home-side-label--blue">正方</span>
              <i className="home-line home-line--blue" />
              <span className="home-microphone-wrap">
                <img src={microphoneBattle} alt="" />
              </span>
              <i className="home-line home-line--red" />
              <span className="home-side-label home-side-label--red">反方</span>
            </div>
            <blockquote>
              “真正的交锋，发生在你愿意重选的那一刻。”
            </blockquote>
            <p>
              <span aria-hidden="true" />
              同一个现场 · 每个人都在场
            </p>
          </div>
        </section>

        <section className="home-soul" id="soul" aria-labelledby="soul-title">
          <header className="home-section-heading">
            <p>THE SOUL OF DEBATE</p>
            <h2 id="soul-title">辩论的灵魂，不在答案里。</h2>
          </header>
          <div className="home-story-beats">
            {storyBeats.map((beat) => (
              <article className="home-story-beat" key={beat.index}>
                <span>{beat.index}</span>
                <div>
                  <h3>{beat.title}</h3>
                  <p>{beat.description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="home-entrances" id="entrances" aria-labelledby="entrances-title">
          <div className="home-entrances-heading">
            <p>ENTER THE ARENA</p>
            <h2 id="entrances-title">今晚，你从哪里入场？</h2>
            <span>每个入口都在同一场辩论中实时相连。</span>
          </div>

          <div className="home-entry-grid">
            {entrances.map((entry) => (
              <a className={`home-entry ${entry.className}`} href={appHref(entry.href)} key={entry.href}>
                <span className="home-entry-eyebrow">{entry.eyebrow}</span>
                <div>
                  <h3>{entry.title}</h3>
                  <p>{entry.description}</p>
                </div>
                <span className="home-entry-action">
                  {entry.action}
                  <i aria-hidden="true">↗</i>
                </span>
              </a>
            ))}
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <a className="home-brand home-brand--footer" href={appHref('/')}>
          <LogoMark />
          <strong>观点擂台</strong>
        </a>
        <p><a href={appHref('/support')}>支持独立创作 · 请我们喝杯咖啡</a></p>
        <span>LIVE DEBATE · 现场互动辩论</span>
      </footer>
    </div>
  );
}
