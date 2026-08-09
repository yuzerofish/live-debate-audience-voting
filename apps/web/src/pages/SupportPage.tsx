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
          <a href={appHref('/')}>回到首页</a>
          <a href={appHref('/about')}>这个系统</a>
          <a className="support-nav-cta" href={`mailto:${collaborationEmail}?subject=${encodeURIComponent('观点擂台合作')}`}>
            聊聊合作
            <span aria-hidden="true">↗</span>
          </a>
        </nav>
      </header>

      <main id="support-main">
        <section className="support-hero" aria-labelledby="support-title">
          <div className="support-copy">
            <p className="support-kicker"><span aria-hidden="true" />这个网站，是我们一行一行做出来的</p>
            <h1 id="support-title">
              如果你喜欢这个网站，
              <em>可以请我们喝杯咖啡。</em>
            </h1>
            <p className="support-intro">
              页面要调，文案要改，模型 token 也会慢慢用完。要是你看完觉得“这东西挺有意思”，可以扫右边的码。金额随意。
            </p>

            <div className="support-token-pitch" aria-label="从一个 token 到一亿 token 的捐赠说明">
              <div className="support-token-pitch-value">
                <span>从</span>
                <strong>1 token</strong>
                <small>心意我们收到了</small>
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
              <p>大约 1 亿 token，我们就能再认真做出一座高级网站。</p>
            </div>
          </div>

          <aside className="support-donation" aria-labelledby="donation-title">
            <div className="support-donation-heading">
              <div>
                <p>WECHAT SUPPORT</p>
                <h2 id="donation-title">扫这个码就行</h2>
              </div>
              <span>金额随你</span>
            </div>

            <div className="support-qr-stage">
              <span className="support-qr-corner support-qr-corner--one" aria-hidden="true" />
              <span className="support-qr-corner support-qr-corner--two" aria-hidden="true" />
              <img src={supportQr} alt="微信收款二维码" />
            </div>

            <p className="support-scan-copy">微信扫码，金额你来填。</p>
            <p className="support-safety">付款前记得核对收款人和金额。这个页面不会留下你的支付信息。</p>
          </aside>
        </section>

        <section className="support-token-story" aria-labelledby="token-story-title">
          <div className="support-token-heading">
            <p>WHERE IT GOES</p>
            <h2 id="token-story-title">30 块不算多，但够我们往前做一截。</h2>
          </div>

          <div className="support-token-scale">
            <div className="support-token-mark support-token-mark--start">
              <span>1</span>
              <strong>token</strong>
              <p>你愿意支持，我们已经很开心。</p>
            </div>
            <div className="support-token-track" aria-hidden="true">
              <i />
              <span />
              <i />
            </div>
            <div className="support-token-mark support-token-mark--end">
              <span>1 亿</span>
              <strong>token · 约 ¥30</strong>
              <p>模型能多跑几轮，页面也能继续往下做。</p>
            </div>
          </div>

          <p className="support-token-note">这不是网站报价。真想一起做个网站，直接来聊。</p>
        </section>

        <section className="support-collaboration" aria-labelledby="collaboration-title">
          <div>
            <p>HAVE A PROJECT?</p>
            <h2 id="collaboration-title">有项目，也可以直接找我们。</h2>
          </div>
          <p>网站或活动现场，都可以聊。先说你想做什么，我们再一起看看怎么做。</p>
          <a href={`mailto:${collaborationEmail}?subject=${encodeURIComponent('观点擂台合作')}`}>
            聊聊合作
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
        <p>谢谢。真的。</p>
        <span>SUPPORT INDEPENDENT MAKING</span>
      </footer>
    </div>
  );
}
