import supportQr from '../assets/support-wechat-qr.png';
import { LogoMark } from '../components/StageChrome';
import { appHref } from '../lib/navigation';

const collaborationEmail = '986486700@qq.com';

export function SupportPage(): JSX.Element {
  return (
    <div className="support-app">
      <a className="home-skip-link" href="#support-main">跳到主要内容</a>

      <header className="support-header">
        <a className="home-brand" href={appHref('/')} aria-label="返回观点擂台首页">
          <LogoMark />
          <span>
            <strong>观点擂台</strong>
            <small>SUPPORT THE ARENA</small>
          </span>
        </a>

        <nav className="support-nav" aria-label="赞助页导航">
          <a href={appHref('/')}>返回官网</a>
          <a href={appHref('/about')}>关于系统</a>
          <a className="support-nav-cta" href={`mailto:${collaborationEmail}?subject=${encodeURIComponent('观点擂台合作')}`}>
            欢迎合作
            <span aria-hidden="true">↗</span>
          </a>
        </nav>
      </header>

      <main id="support-main">
        <section className="support-hero" aria-labelledby="support-title">
          <div className="support-copy">
            <p className="support-kicker"><span aria-hidden="true" />一场由好奇心驱动的独立创作</p>
            <h1 id="support-title">
              捐出一个 token，
              <em>让一个好想法继续长大。</em>
            </h1>
            <p className="support-intro">
              观点擂台还在生长。你的支持，会被用在设计、模型调用、前端实现与持续打磨上，让下一次灵感不只停在一句“要不试试”。
            </p>

            <div className="support-token-pitch" aria-label="从一个 token 到一亿 token 的支持价值">
              <div className="support-token-pitch-value">
                <span>从</span>
                <strong>1 token</strong>
                <small>每一个都算数</small>
              </div>
              <div className="support-token-pitch-arrow" aria-hidden="true">
                <i />
                <span>→</span>
              </div>
              <div className="support-token-pitch-value support-token-pitch-value--end">
                <span>到</span>
                <strong>1 亿 token</strong>
                <small>≈ ¥30 · 一杯咖啡</small>
              </div>
              <p>一杯咖啡的支持，能让我们继续制作一座高级网站。</p>
            </div>
          </div>

          <aside className="support-donation" aria-labelledby="donation-title">
            <div className="support-donation-heading">
              <div>
                <p>WECHAT SUPPORT</p>
                <h2 id="donation-title">扫二维码，支持一点点</h2>
              </div>
              <span>金额自定</span>
            </div>

            <div className="support-qr-stage">
              <span className="support-qr-corner support-qr-corner--one" aria-hidden="true" />
              <span className="support-qr-corner support-qr-corner--two" aria-hidden="true" />
              <img src={supportQr} alt="微信收款二维码" />
            </div>

            <p className="support-scan-copy">微信扫码后，输入你愿意支持的金额。</p>
            <p className="support-safety">支付前请自行核对收款人和金额；本站不会采集你的支付信息。</p>
          </aside>
        </section>

        <section className="support-token-story" aria-labelledby="token-story-title">
          <div className="support-token-heading">
            <p>FROM ONE TOKEN</p>
            <h2 id="token-story-title">一杯咖啡，也能让创作继续向前。</h2>
          </div>

          <div className="support-token-scale">
            <div className="support-token-mark support-token-mark--start">
              <span>1</span>
              <strong>token</strong>
              <p>这是一次认真回应：我看见了，也愿意支持。</p>
            </div>
            <div className="support-token-track" aria-hidden="true">
              <i />
              <span />
              <i />
            </div>
            <div className="support-token-mark support-token-mark--end">
              <span>1 亿</span>
              <strong>token · 约 ¥30</strong>
              <p>大约一杯咖啡，能支持我们继续制作一座高级网站。</p>
            </div>
          </div>

          <p className="support-token-note">这不是网站报价或服务购买，而是给独立创作的一点燃料。</p>
        </section>

        <section className="support-collaboration" aria-labelledby="collaboration-title">
          <div>
            <p>BEYOND A DONATION</p>
            <h2 id="collaboration-title">想一起做点更大的事？</h2>
          </div>
          <p>如果你有品牌、活动、产品或内容合作，也欢迎直接来信。比起一份标准方案，我们更想先听听你真正想解决的问题。</p>
          <a href={`mailto:${collaborationEmail}?subject=${encodeURIComponent('观点擂台合作')}`}>
            欢迎合作
            <span>{collaborationEmail}</span>
            <i aria-hidden="true">↗</i>
          </a>
        </section>
      </main>

      <footer className="support-footer">
        <a className="home-brand home-brand--footer" href={appHref('/')}>
          <LogoMark />
          <strong>观点擂台</strong>
        </a>
        <p>谢谢你让一个还在生长的想法，多走了一步。</p>
        <span>SUPPORT INDEPENDENT MAKING</span>
      </footer>
    </div>
  );
}
