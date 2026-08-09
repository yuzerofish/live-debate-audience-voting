<p align="center">
  <img src="apps/web/public/brand/guandian-arena-mark.png" width="88" alt="观点擂台 logo" />
</p>

<h1 align="center">Live Debate Audience Voting</h1>

<p align="center">
  观点擂台：一套面向线下辩论、论坛和互动活动的实时观众投票系统。
</p>

<p align="center">
  <a href="https://yusually.it.com/debate-arena/">在线体验</a>
  ·
  <a href="#本地运行">本地运行</a>
  ·
  <a href="#支持这个项目">支持项目</a>
</p>

## 这是什么

观点擂台把现场大屏、观众投票和主持控制台放在同一场活动里。观众可以扫码加入、选择立场、发送弹幕；主持人负责推进流程、控制发言、查看票数和处理现场消息。

系统包含七个固定阶段：待开场、正式开场、初始站队、观点交锋、最后站队、结果揭晓和活动结束。最后站队开始后有 10 秒倒计时，结果会根据立场变化和最终票数生成。

## 界面预览

中文：

![观点擂台中文首页](artifacts/visual-review/i18n/home-zh-CN-1600x900.png)

English:

![Opinion Arena English home](artifacts/visual-review/i18n/home-en-1600x900.png)

## 主要功能

- 实时观众投票与立场变化统计
- 主持人场控台、发言轮次和倒计时
- 舞台大屏、入场二维码和实时票数
- 弹幕发送、删除与观众禁言
- 辩题、正反方选手和活动信息配置
- 断线重连与本地演示模式

## 页面入口

| 路径 | 用途 |
| --- | --- |
| `/` | 项目官网 |
| `/screen` | 现场大屏 |
| `/audience` | 观众端 |
| `/host` | 主持控制台 |
| `/about` | 系统说明 |
| `/support` | 支持与合作 |

## 技术栈

- React 18、TypeScript、Vite
- Fastify、Socket.IO
- npm workspaces
- Vitest

## 本地运行

需要 Node.js 22 或更高版本。

```bash
npm install
npm run dev
```

启动后访问：

- 官网：`http://127.0.0.1:5173/`
- 主持控制台：`http://127.0.0.1:5173/host`
- 现场大屏：`http://127.0.0.1:5173/screen`
- 服务端：`http://127.0.0.1:3000/`

常用检查：

```bash
npm run typecheck
npm test
npm run build
```

## 支持这个项目

如果你喜欢这个项目，可以用微信扫码支持我们继续维护和完善。金额随意。

<p align="center">
  <img src="apps/web/src/assets/support-wechat-qr.png" width="300" alt="微信支持二维码" />
</p>

支持完全自愿；不支持也可以继续免费使用和改造开源代码。

## 合作

如果你想把它用在辩论赛、论坛、学校活动或品牌现场，可以发邮件到 [986486700@qq.com](mailto:986486700@qq.com)。

## 使用说明

这个仓库目前没有附加开源许可证。你可以阅读和运行代码；如需复制、修改、分发或用于商业项目，请先联系作者。
