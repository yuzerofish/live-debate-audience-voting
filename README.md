<p align="center">
  <img src="apps/web/public/brand/guandian-arena-mark.png" width="88" alt="观点擂台 logo" />
</p>

<h1 align="center">观点擂台 · Live Debate Audience Voting</h1>

<p align="center">
  一套源码公开的现场辩论实时投票与观众互动系统<br />
  A source-available audience voting and interaction system for live debates
</p>

<p align="center">
  <a href="https://yusually.it.com/debate-arena/">在线体验 / Live demo</a>
  ·
  <a href="https://yusually.it.com/debate-arena/about/">产品说明与 FAQ</a>
  ·
  <a href="https://yusually.it.com/debate-arena/support/">支持与合作</a>
  ·
  <a href="#本地运行--local-development">本地运行</a>
</p>

## 这是什么

观点擂台把现场大屏、观众投票和主持控制台放进同一场活动。观众扫描二维码后，可以匿名选择立场、实时改票并发送弹幕；主持人负责推进流程、控制发言、管理现场消息与锁票；大屏同步展示入场二维码、辩题、发言进度、观点变化和最终结果。

系统记录每台设备的“当前立场”，而不是累加重复投票。锁票前，观众可以被新的论点说服并改变选择，因此现场看到的不只是一次投票结果，也是观点在辩论过程中的变化。

## What it is

Guandian Arena connects audience phones, a host console, and a shared stage screen for live debates, forums, workshops, campus events, and participatory discussions.

People join from a QR code without downloading an app or creating an account. They can take a side, change their stance while voting remains open, and send moderated messages. The host advances the event, manages speakers and messages, and locks the final vote while the shared screen keeps the room in sync.

## 主要功能 / Features

- 观众扫码参与，无需下载 App 或注册账号
- 正反方实时站队与锁票前改票
- 主持控制台、七阶段活动流程和发言轮次
- 初始立场、最终立场与净转化结果
- 现场大屏、入场二维码和实时同步
- 弹幕发送、删除与匿名观众禁言
- 中英文界面、断线重连与本地演示模式
- QR-code participation, live stance switching, host controls, stage display, moderation, and bilingual UI

## 界面预览 / Screenshots

中文：

![观点擂台中文首页](artifacts/visual-review/i18n/home-zh-CN-1600x900.png)

English:

![Opinion Arena English home](artifacts/visual-review/i18n/home-en-1600x900.png)

## 页面与索引策略 / Routes and indexing

| 生产路径 | 用途 | 搜索索引 |
| --- | --- | --- |
| `/debate-arena/` | 产品首页 | `index, follow` |
| `/debate-arena/about/` | 中英文产品说明与 FAQ | `index, follow` |
| `/debate-arena/support/` | 自愿支持与合作入口 | `noindex, follow` |
| `/debate-arena/screen/` | 单场活动现场大屏 | `noindex, nofollow` |
| `/debate-arena/audience/` | 单场活动观众投票页 | `noindex, nofollow` |
| `/debate-arena/host/` | 单场活动主持控制台 | `noindex, nofollow` |

生产构建会为六条路由生成静态 HTML。首页与 About/FAQ 在不执行 JavaScript 时也包含中英文核心正文；实时功能仍由 React 在浏览器中接管。

## Google 与联网 AI 的语义基础

- 产品首页与 About 页拥有独立 canonical、description、Open Graph 和 Twitter metadata
- `robots.txt` 与 `sitemap.xml` 只引导抓取可公开索引的产品内容
- WebSite、WebApplication 与 FAQPage JSON-LD 描述产品、功能和中英文常见问题
- 10 个中文 FAQ 与 10 个英文 FAQ 同时存在于静态 HTML 和结构化数据
- 实时大屏、观众端、主持端与支持页采用明确的 `noindex` 策略

这些能力用于帮助搜索引擎和联网 AI 理解产品，不代表已经被 Google 收录、获得排名或被 AI 答案引用；实际结果需要在上线后通过 Search Console 和真实搜索结果继续验证。

## 技术栈 / Stack

- React 18、TypeScript、Vite
- Fastify、Socket.IO
- npm workspaces
- Vitest、Playwright

## 本地运行 / Local development

需要 Node.js 22 或更高版本。

```bash
npm install
npm run dev
```

本地入口：

- 官网：`http://127.0.0.1:5173/`
- 产品说明：`http://127.0.0.1:5173/about/`
- 主持控制台：`http://127.0.0.1:5173/host/`
- 现场大屏：`http://127.0.0.1:5173/screen/`
- 服务端：`http://127.0.0.1:3000/`

生产检查：

```bash
npm run typecheck
npm test
PUBLIC_BASE_PATH=/debate-arena/ npm run build
npm run validate:seo --workspace @debate/web
```

浏览器验证需要先启动生产预览：

```bash
PUBLIC_BASE_PATH=/debate-arena/ npm run preview --workspace @debate/web -- --port 4174 --strictPort
PREVIEW_URL=http://127.0.0.1:4174/debate-arena/ npm run test:browser --workspace @debate/web
```

默认生产 base 为 `/debate-arena/`。如需部署到其他子路径，需同步修改 `PUBLIC_BASE_PATH`、站点 URL、canonical、robots 与 sitemap 配置。

## 支持这个项目

如果你喜欢这个项目，可以用微信扫码支持我们继续维护和完善。金额随意。

<p align="center">
  <img src="apps/web/src/assets/support-wechat-qr.png" width="300" alt="微信支持二维码" />
</p>

支持完全自愿；不支持也可以继续体验公开 Demo，并按仓库当前使用说明阅读和运行代码。

## 合作与使用说明

如果你想把它用在辩论赛、论坛、学校活动或品牌现场，可以发邮件到 [986486700@qq.com](mailto:986486700@qq.com)。

这个仓库目前没有附加开源许可证。你可以阅读和运行代码；如需复制、修改、分发或用于商业项目，请先联系作者。
