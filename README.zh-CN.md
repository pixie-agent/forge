# Forge

[English](README.md) | [简体中文](README.zh-CN.md)

**Forge 把你输入的一句话变成一个真实的网站。** 用日常语言描述你的想法,Forge 会替你规划、设计并搭建一个多页面的网站,然后一键发布到互联网。不用写代码,也不用自己搭服务器。

[![Forge:描述一个想法,得到一个可上线的网站](docs/images/app.webp)](https://app.1forgen.site)

**立即试用:[app.1forgen.site](https://app.1forgen.site)** · [GitHub 源码](https://github.com/pixie-agent/forge) · [价格](https://app.1forgen.site/pricing)

注册即送 **5 个免费积分**,每次生成或修改消耗 **1 个积分**,**不需要信用卡**。

## Forge 能替你做什么

| 你想要… | 这样对 Forge 说… |
| --- | --- |
| 给店铺、工作室或活动做一个网站 | 「帮我做一个社区烘焙工作室的官网,展示招牌面包、价格和预约方式。」 |
| 一个展示作品的个人作品集 | 「给一位独立产品设计师做作品集,要有案例页和联系方式。」 |
| 一个能接受预约的产品页 | 「给一款家庭机器人做落地页,包含功能、用户评价和免费预约体验。」 |
| 修改页面上的某处内容 | 「把首屏调暗一点,把预约按钮移到顶部。」 |

- **描述一下,就建好了。** 写下一句话,Forge 会规划页面、编写代码并完成构建。
- **用对话来修改。** 用日常语言提出修改要求,也可以贴一张参考图,一边生成一边看预览更新。
- **一键上线。** 每个项目都有一个公开地址 `<slug>.app.1forgen.site`;付费方案还可以绑定自己的域名。
- **自己掌控。** 保存版本、把线上站点切回之前的版本,或者导出完整源码留底。

## 用 Forge 做出来的网站

以下都是用 Forge 生成并发布的真实站点。点开看看,或者在首页克隆一份,改成你自己的。

| 站点 | 是什么 | 截图 |
| --- | --- | --- |
| [拾雾茶事](https://l71mvc27.app.1forgen.site/) | 茶馆:当季茶单、茶空间、预约到店 | [![拾雾茶事 —— 用 Forge 做的茶馆网站](docs/images/l71mvc27.webp)](https://l71mvc27.app.1forgen.site/) |
| [Folio](https://75emd1b5.app.1forgen.site/) | 设计师作品集:个人简介、作品、经历、联系卡片 | [![Folio —— 用 Forge 做的作品集网站](docs/images/75emd1b5.webp)](https://75emd1b5.app.1forgen.site/) |
| [伴伴家庭机器人](https://uf02z00r.app.1forgen.site/) | 家庭机器人产品页:功能、用户评价、预约体验 | [![伴伴家庭机器人 —— 用 Forge 做的产品网站](docs/images/uf02z00r.webp)](https://uf02z00r.app.1forgen.site/) |

想看当前的完整案例,打开 [app.1forgen.site](https://app.1forgen.site) 滚动到「精选案例」。

## 如何开始

1. 打开 [app.1forgen.site](https://app.1forgen.site),用邮箱或 Google 注册。
2. 用一句话描述你想要什么 —— 一家店铺、一份作品集、一个活动页、一个产品。
3. 看 Forge 把它建出来,然后继续提修改要求,直到满意。
4. 满意后发布,公开链接立刻生效。

## 积分与价格

积分是生成或修改一次所消耗的额度。**注册即送 5 个积分,不需要信用卡** —— 够做五个网站,或者把一个网站打磨五轮。用完后可以购买一次性充值包,也可以按月订阅。任务失败或被你停止时,不扣积分。

## 给开发者

Forge 是由 [Pixie Agent](https://github.com/pixie-agent) 维护的 AI 应用生成与托管平台。用户用自然语言描述需求,Agent 在隔离工作区内规划、编写并构建多文件 React 应用,Cloudflare Worker 负责账号、任务、数据和发布。

> **许可说明:** Forge 平台源码按 [PolyForm Noncommercial 1.0.0](LICENSE) 开放,仅授权非商业用途。商业部署、企业内部使用、付费集成或托管服务需要取得 [书面商业授权](COMMERCIAL-LICENSE.md)。Forge 生成应用中附带的平台模板采用 Apache-2.0,详见 `agent/template/LICENSE`。

线上实例:[app.1forgen.site](https://app.1forgen.site)

从这里开始是平台本身的内容:它由什么组成、如何在本地运行、如何自托管,以及源码的许可方式。只想在线使用 Forge 的话不需要了解这些 —— 打开 [app.1forgen.site](https://app.1forgen.site) 直接开始。

## 功能

- 自然语言生成和对话式修改多文件 React 应用
- 规划、代码变更和构建进度实时推送,SSE 失败时自动回落轮询
- 版本历史、草稿预览、一键发布和源码导出
- D1 平台元数据、R2 构建产物、KV,以及每项目 × 每环境的 Durable Object SQLite
- 图片与文本附件、执行中追加要求、失败断点恢复
- 邮箱验证、Google 登录、积分和 Creem 计费
- GA4、Stripe 等生成期连接器
- 11 种语言的界面(中文、英文、日文、韩文、俄文、西班牙文、法文、德文、意大利文、葡萄牙文、荷兰文),以及独立管理后台

## 架构

```text
浏览器
  │
  ▼
Cloudflare Worker(Hono)
  ├─ Web SPA / API / SSE / 发布与预览
  ├─ D1:账号、项目、任务、版本和计费元数据
  ├─ R2:源码快照、构建产物、附件对象
  ├─ KV:生成应用键值数据
  └─ Durable Object SQLite:每项目 × 每环境的应用数据
  │
  │ POST /run + X-Agent-Secret
  ▼
Google Cloud Run Agent
  ├─ pi coding agent
  ├─ 一次性工作目录
  ├─ Vite + React 模板和确定性构建
  └─ 进度、断点、成功或失败回调
```

Worker 创建任务后通过 `waitUntil` 派发 Agent,不依赖到 Cloud Run 的长连接返回结果。Agent 通过受 `X-Agent-Secret` 保护的内部接口持续回调;最终 `commit` 或 `fail` 回调决定任务终态。

详细设计见 [docs/FORGE2.md](docs/FORGE2.md)。首次公开仓库前按 [公开发布检查表](docs/PUBLIC_RELEASE_CHECKLIST.md) 完成组织设置和最终审查。

## 目录

```text
src/                    Cloudflare Worker、API 和 Durable Object
web/                    React 管理与用户界面
agent/                  Cloud Run Agent
agent/template/         复制进生成应用的 React 模板
scripts/                部署守卫和运营脚本
docs/                   架构、连接器和自托管文档
db/                     新库 schema、增量迁移与种子数据
wrangler.jsonc          Pixie Agent 维护环境配置
wrangler.example.jsonc  自托管配置模板
```

## 环境要求

- Node.js 22.19 或更高版本(低于 23)
- npm 10 或更高版本
- Cloudflare 账号和 Wrangler CLI,本地开发由项目依赖提供
- 一个兼容 OpenAI、Anthropic Messages 或 OpenAI Responses 方言的模型服务
- 完整部署 Agent 时需要 Google Cloud CLI 和 Cloud Run

仓库包含四份独立 lockfile。安装全部依赖:

```bash
nvm use
npm run bootstrap
```

## 本地开发

复制本地配置:

```bash
cp .dev.vars.example .dev.vars
cp agent/.env.example agent/.env
```

编辑两个文件,保证 Worker 和 Agent 使用相同的 `AGENT_SECRET`,并在 `agent/.env` 中配置模型地址、模型 ID 和 API key。`.dev.vars` 中的 `AGENT_URL` 与 `AGENT_URL_FREE` 都应指向 `http://localhost:8080`;顶层维护者配置已有生产免费执行体地址,只覆盖 `AGENT_URL` 会让本地免费任务误派到生产。真实配置文件已被 `.gitignore` 排除。

初始化本地 D1:

```bash
npm run db:init:local
```

分别启动三个进程:

```bash
# 终端 A:Agent,http://localhost:8080
npm run dev:agent

# 终端 B:Worker,http://localhost:8787
npm run dev

# 终端 C:Web,http://localhost:5173
npm run dev:web
```

访问 `http://localhost:5173`。预览页由 Worker 提供,应通过 `http://localhost:8787/p/<token>/` 验证。发布页位于 `<slug>.app.1forgen.site`(staging 为 `<slug>.app-staging.1forgen.site`),按 `Host` 头分流,本地没有对应的路径形态——发布链路请在 staging 上验证(见 `docs/FORGE2.md` §25)。旧的 `/s/<slug>/` 路径会 301 到子域名。

新建本地数据库时,如果没有配置 Resend 或 Google OAuth,邮箱注册会创建待验证账号但无法收到邮件。仅限本地开发,可以在注册后手动完成验证并补充试用积分:

```bash
npx wrangler d1 execute DB --local --command="UPDATE users SET email_verified = 1, credits = 20 WHERE email = 'you@example.com'"
```

替换邮箱后重新登录。不要对远程数据库使用这个开发命令。

## 校验

```bash
npm run check
```

该命令检查 Worker、Web 和 Agent 类型,并构建 Web、Agent 和生成应用模板。GitHub Actions 在 `main`、`staging` 和所有 pull request 上执行同一命令。

## 自托管

不要直接使用仓库中的 Pixie Agent 生产资源配置。请从模板开始创建自己的 Cloudflare 和 Google Cloud 资源:

```bash
cp wrangler.example.jsonc wrangler.jsonc
```

替换模板中的 D1、KV、R2、Agent URL、公开 URL 和邮件配置,然后设置所需 secrets。完整步骤和安全边界见 [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md)。

## 安全边界

- Worker 与 Agent 双向请求使用共享的 `X-Agent-Secret`。
- 生成页面使用不带 `allow-same-origin` 的 CSP sandbox,无法读取 Forge 主站 cookie。
- 发布应用的数据 API 不读取 Forge 登录 cookie,适合公开站点数据,不应存放机密信息。
- 管理后台只有设置 `ADMIN_PASSWORD` 后才启用。
- `.dev.vars`、`.env`、云凭据、本地数据库和 `.wrangler/` 不得提交。

漏洞请按 [SECURITY.md](SECURITY.md) 私下报告,不要公开提交利用细节或凭据。

## 贡献

请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。变更记录见 [CHANGELOG.md](CHANGELOG.md)。外部代码贡献在合并前需要完成 Pixie Agent 的贡献者许可安排,以便项目同时提供非商业源码许可和单独的商业授权。

## 许可证

- Forge 平台:[PolyForm Noncommercial License 1.0.0](LICENSE)
- 商业使用:[COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)
- 生成应用模板:[Apache License 2.0](agent/template/LICENSE)
- 第三方组件:[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

公开源代码不代表获得商业使用权,也不授予 Forge 或 Pixie Agent 商标权。
