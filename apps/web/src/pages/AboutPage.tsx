import { LogoMark } from '../components/StageChrome';
import { appHref } from '../lib/navigation';

const libraries = [
  { name: 'React', version: '18.3', role: '页面组件与交互状态', detail: '组织大屏、观众端与主持端三个界面。' },
  { name: 'Socket.IO', version: '4.8', role: '现场实时同步', detail: '把站队、轮次、弹幕和结果变化推送到所有设备。' },
  { name: 'Fastify', version: '5.2', role: '活动服务接口', detail: '提供匿名入场、投票、主持控制和弹幕治理接口。' },
  { name: 'Motion', version: '13', role: '舞台动效', detail: '驱动 PK 条、数字变化与麦克风位置过渡。' },
  { name: 'QRCode', version: '1.5', role: '扫码入场', detail: '在浏览器中生成当前活动的观众入口二维码。' },
  { name: 'Vite', version: '6', role: '前端开发与构建', detail: '提供本地开发服务器和生产资源打包。' },
  { name: 'TypeScript', version: '5.7', role: '类型约束', detail: '统一活动、立场、轮次和实时快照的数据结构。' },
  { name: 'Vitest', version: '2.1', role: '自动化测试', detail: '验证投票、轮次、结算与服务端规则。' },
];

const flows = [
  ['匿名入场', '浏览器生成设备身份，无需注册；一台设备始终只有一个当前立场。'],
  ['无限改票', '开放期间可反复切换正反方，系统更新当前人数而不是累计票数。'],
  ['轮次归因', '主持人从参赛者名单选择当轮发言者，结束时保存票数和净转化变化。'],
  ['实时互动', '弹幕默认即时上屏，主持人可以删除消息或对匿名观众禁言。'],
  ['结果口径', '优先比较初始站队后的净转化；相同时再比较最终人气。'],
];

const references = [
  { name: 'rc-bullets', href: 'https://github.com/zerosoul/rc-bullets', kind: '弹幕参考', detail: '参考轨道分配、运动时长和 React 内容承载；原仓库已提示基本停止维护，因此没有直接作为运行依赖。' },
  { name: 'fly-barrage', href: 'https://github.com/feiafei27/fly-barrage', kind: '弹幕参考', detail: '参考高密度 Web 弹幕的调度与防碰撞思路；当前现场规模无需引入完整渲染器。' },
  { name: 'Claper', href: 'https://github.com/ClaperCo/Claper', kind: '互动大屏参考', detail: '开源互动演示系统，包含实时反馈、投票和观众参与，适合作为大屏信息架构参考。' },
  { name: 'ARSnova', href: 'https://github.com/particify/arsnova', kind: '互动大屏参考', detail: '开源 Audience Response System，覆盖实时结果、评论、问答与主持管理。' },
];

export function AboutPage(): JSX.Element {
  return (
    <div className="about-app">
      <header className="about-topbar">
        <a href={appHref('/screen')} className="brand-lockup" aria-label="返回观点擂台">
          <LogoMark />
          <span><strong>观点擂台</strong><small>关于本系统</small></span>
        </a>
        <nav><a href={appHref('/screen')}>现场大屏</a><a href={appHref('/audience')}>观众入口</a><a href={appHref('/host')}>主持控制台</a><a href={appHref('/support')}>支持我们</a></nav>
      </header>
      <main className="about-main">
        <section className="about-hero">
          <span>OPEN SOURCE · LIVE INTERACTION</span>
          <h1>让一场辩论，<br />看见观点如何移动。</h1>
          <p>观点擂台是面向 300 人以内线下活动的实时互动系统。它不承载直播和推流，只专注扫码入场、匿名站队、弹幕、发言轮次与现场结算。</p>
        </section>

        <section className="about-section">
          <div className="about-section__title"><span>01</span><div><small>HOW IT WORKS</small><h2>一场活动如何运转</h2></div></div>
          <div className="about-flow">
            {flows.map(([title, detail]) => <article key={title}><strong>{title}</strong><p>{detail}</p></article>)}
          </div>
        </section>

        <section className="about-section">
          <div className="about-section__title"><span>02</span><div><small>OPEN SOURCE STACK</small><h2>我们使用的开源能力</h2></div></div>
          <div className="library-grid">
            {libraries.map((library) => (
              <article key={library.name}>
                <div><strong>{library.name}</strong><span>v{library.version}</span></div>
                <h3>{library.role}</h3>
                <p>{library.detail}</p>
              </article>
            ))}
          </div>
          <p className="about-license-note">这些项目保留各自的开源许可证与著作权；本系统只调用其公开能力，不包含直播 SDK、推流服务或平台私有 PK 组件。</p>
        </section>

        <section className="about-section">
          <div className="about-section__title"><span>03</span><div><small>RESEARCH REFERENCES</small><h2>调研过的开源项目</h2></div></div>
          <div className="reference-grid">
            {references.map((item) => (
              <a href={item.href} target="_blank" rel="noreferrer" key={item.name}>
                <small>{item.kind}</small><strong>{item.name}</strong><p>{item.detail}</p><span>查看 GitHub ↗</span>
              </a>
            ))}
          </div>
        </section>

        <section className="about-principle">
          <span>设计原则</span>
          <strong>我们记录的是“此刻站在哪一边”，不是一台设备投过多少次票。</strong>
        </section>
      </main>
    </div>
  );
}
