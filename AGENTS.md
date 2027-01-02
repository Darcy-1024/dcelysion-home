# DcElysion-home 协作约定

独立 Astro + Svelte 主页项目，日常开发与构建不依赖博客源码。依赖版本与命令以 `package.json` 为准；使用项目固定 pnpm，Windows 通过 `corepack pnpm` 调用。

## 开发与验证

- 常规局部改动按需运行 `corepack pnpm check`、`corepack pnpm test`、`corepack pnpm build`；发布前完整离线验收运行 `corepack pnpm verify`。
- `corepack pnpm verify:browser`（含 `verify:browser:route` / `verify:browser:wallpaper`）属于可选本地模拟回归，用于核查路由与壁纸交互，不等同于线上验收。
- `corepack pnpm sync:blog` 会覆盖部分主页同步资料，仅在明确需要同步博客数据时执行。
- 壁纸派生资源检查使用 `corepack pnpm wallpapers:check`；修改壁纸源时保留原始媒体与授权边界，不把派生产物生成当作普通构建。
- 更多开发与部署细节按需查阅 [docs/development.md](docs/development.md) 与 [docs/ASSETS.md](docs/ASSETS.md)。

## 视觉与交互参考

- **体验优先**：面向用户的界面美观度、文案表达与交互合理性优先；后端逻辑、构建脚本、字体/资源分包及既有实现应服务于前端体验，而不是反向限制或妥协设计。
- 主页优先沿用现有视觉语言、首屏节奏与移动端布局；调整主页首屏、移动端入口、音乐或动效时，可将 [余弦の博客与 GitHub 项目](docs/cosine.md) 作为按需参考（对照实站与源码，保留本站独立构建与交互习惯）。

## Git 与发布边界

- 日常协作遵循 [CONTRIBUTING.md](CONTRIBUTING.md)（Issue → 分支 → Conventional Commits → PR → Squash 合并）；该流程不自动授予远程写入权限。
- Git 提交/推送与 Cloudflare 部署分别判断授权，未获授权时保留本地改动并说明状态。
- 获授权执行正式部署时，统一使用 `corepack pnpm deploy`（内含 `pnpm verify && wrangler deploy`），避免裸跑 `wrangler deploy` 绕过前置校验。
