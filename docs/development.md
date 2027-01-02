# 开发与维护指南

独立个人主页，使用 Astro + Svelte + TypeScript。博客源码仅用于显式同步资料，日常开发与构建不依赖博客目录。

设计与交互参考：[余弦の博客与 GitHub 项目](cosine.md)（首屏、窄屏、音乐、动效与验收）。

## 本地运行

需要 Node.js >= 22.23.0、Corepack，项目固定使用 pnpm 11.22.0。

```powershell
cd dcelysion-home
corepack pnpm install
corepack pnpm dev --port 4322
```

浏览器访问 http://127.0.0.1:4322/ 。

```powershell
corepack pnpm check
corepack pnpm test
corepack pnpm build
corepack pnpm preview --port 4323
```

生产产物是 `dist/` 中的纯静态文件。部署使用 Cloudflare Workers 静态资源，主域名为 `https://dcelysion.cn`，同时保留 `https://home.dcelysion.cn` 作为兼容入口。

## 部署

独立 GitHub 仓库：`Darcy-1024/dcelysion-home`。Wrangler 版本固定在项目依赖中，发布配置见 `wrangler.jsonc`。

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm deploy
```

发布前需登录正确的 Cloudflare 账号（`corepack pnpm exec wrangler login`）。部署命令先构建，再上传 `dist/` 并绑定自定义域名；Git 推送与线上部署是独立步骤。

若在 Cloudflare 控制台连接仓库启用 Workers Builds，生产分支使用 `main`，构建命令使用 `corepack pnpm build`，部署命令使用 `corepack pnpm exec wrangler deploy`。

## 更新博客资料

```powershell
corepack pnpm sync:blog -- ..\DcElysion-blog
```

脚本调用所选博客仓库的 `scripts/export-home-sync.ts` 导出资料，并与 `src/lib/blog-route.ts` 比对两个站点域名、版本路径及探针路径、字节数和摘要。如有差异，同步在写入前停止。使用 `corepack pnpm sync:blog -- --check ..\DcElysion-blog` 可只读检查。常规构建只使用本站快照。

- `src/data/home.json`：可单独维护的资料快照；再次同步保留主页显示名、Logo 和默认动态壁纸，其余博客资料会覆盖。
- `public/assets/blog/`：76 张已配置随机壁纸（桌面 43 张、移动 33 张）与头像的本地副本；favicon 也来自博客。
- `sync:blog` 对壁纸类别（`DesktopWallpaper`、`MobileWallpaper`）具备同名哈希冲突阻断保护：目标文件与来源内容 SHA-256 相同则跳过复制；同名但 SHA-256 不同时报错阻断，不覆盖已有文件；不删除历史原图。
- 歌单、曲目顺序、封面与音频地址沿用博客，音频仍从现有媒体域加载；不会复制音频文件。
- 邮箱以 Base64 编码保存并在点击时解码。编码用于避免页面直接展示明文，不是加密或访问控制。

## 行为与维护

- 首屏默认播放 Elysia 动态壁纸，按 640px 断点选择横屏或竖屏视频；加载失败、禁止自动播放或减少动态效果时保留同一视频的静态海报。视频在挂载确定屏宽后立即请求并尝试播放，不等待海报、页面 load 或空闲。随机壁纸只在点击时按需加载，失败保留背景。天气初始化在首轮 DOM 更新后启动。博客自动测速等待视频开始播放或挂载满 1.2 秒，再于页面 load 后空闲执行；静态模式或视频失败无需等视频。
- 头像带三层波纹，悬停、键盘聚焦和触屏按压时上浮；减少动态效果时关闭波纹与上浮。
- 界面正文沿用博客 MiSans VF，主页名称用霞鹜文楷 Regular；字体以本地 WOFF2 加载。MiSans 按 `unicode-range` 分为常用包和其余字符包，保留原字体的 22,541 个字符及 150–700 可变字重，天气城市、新歌名按需加载对应包；常用包约 112 KiB，不再整包下载 8.46 MiB。文件名带内容哈希。文楷已更新至官方 [v1.530](https://github.com/lxgw/LxgwWenKai/releases/tag/v1.530)，由该版本 Regular TTF 生成，保留原子集及当前名称、简介的字符；修改名称时需更新该字体子集，未包含字符回退到 MiSans。文楷字体 URL 的版本参数用于更新浏览器缓存。
- `public/assets/blog/` 中的全部 76 张原图仍完整逐字节保留，保留原始像素、分辨率和文件内容，不做就地修改或替换。随机图库继续使用已有的点击按需加载策略。
- 为解决少数超大随机壁纸（如 `m10.avif` 16.53 MiB 在 10 Mbps 下超时、高分辨率桌面图解码内存过高）的弱网长尾等待问题，新增显式离线派生脚本 `scripts/prepare-wallpapers.ts`（`corepack pnpm wallpapers:prepare` / `corepack pnpm wallpapers:check`，不绑定进普通 `pnpm build`）。脚本使用 Python Pillow（`libavif` 4:4:4 色度采样并保留 ICC 色彩配置）将经人工画质裁决采用的首批 13 张候选（桌面 3 张、移动 10 张；由 52.33 MiB 降至 12.09 MiB）输出到独立目录 `public/assets/wallpaper-display/{desktop,mobile}/<name>.<hash>.avif`，并在 `src/data/wallpaper-display.json` 记录映射及 76 张原图 SHA-256 基线。
- `src/pages/index.astro` 在构建期完成展示 URL 映射（`Home.svelte` 保持零侵入）；`public/_headers` 为 `/assets/wallpaper-display/*` 配置 `public, max-age=31536000, immutable`。从 `src/data/wallpaper-display.json` 删除单条映射即可单张无痛回退原图。
- 天气直接从访客浏览器请求 UAPI，未指定城市时按网络出口 IP 估算；无需精确位置权限。手动城市和自动定位各自缓存 30 分钟，失败显示旧缓存或重试状态，请求 8 秒超时。网络代理可能影响城市判断。
- 天气依赖第三方服务当前的匿名访问及跨域策略，限流或网络故障不会影响主页和音乐。更换供应商只需修改 `src/lib/weather.ts`。
- 天气胶囊同时显示问候，天气面板显示对应的当前时间。问候使用设备时区，与访客系统时钟一致，手动天气城市不改变它：05:00–08:59 早上好、09:00–10:59 上午好、11:00–12:59 中午好、13:00–16:59 下午好、17:00–18:59 傍晚好，其余为晚上好。
- 问候和面板时钟使用设备时间，不再请求 IP 时区服务，也不读取旧的 IP 时区缓存；网络代理不会改变时间。静态首屏为“你好”，浏览器初始化后显示“设备时间”。
- 问候使用 `Intl` 计算设备时区的当地时间及夏令时，每分钟更新显示；返回页面时立即更新并重新读取设备时区。禁用存储仍可使用，组件卸载会清理计时器。
- 音乐模块在动态壁纸开始播放、失败或转为静态模式后，于页面 load 后空闲加载；缓冲时取消尚未开始的预取。主动打开面板直接加载，共用一个播放器。普通可见网络后台预载首曲和封面，但绝不自动播放；省流或隐藏时停止发起后台预取，主动操作正常。关闭面板继续播放，音量和模式只保存偏好，不恢复历史播放。
- 播放至少 5 秒、剩余不超过 20 秒时，预取下一首及封面，每轮最多一个备用音频。列表顺序循环，随机固定候选供切歌复用，单曲循环复用当前资源。预取不影响当前播放，切歌直接复用备用加载；后台失败静默，主动播放失败可重试。preload=auto 可能下载完整 FLAC，数量上限不是字节上限，不承诺无缝切歌。
- 天气和音乐面板互斥，支持 Esc、点击背景关闭、焦点返回与 Tab 焦点限制。手机面板位于底部，过高内容可以滚动。
- 界面没有登录、数据库或密钥。不会主动弹出位置权限请求。

本地缓存和偏好使用 `dcelysion-home:` 前缀；浏览器禁用存储时功能仍可使用，只是不记忆偏好。

## 字体与验收维护

MiSans 原文件保存在 `resources/fonts/MiSansVF.woff2`，不进入 `dist/`；生成文件为 `public/assets/fonts/misans/` 和 `src/styles/misans.css`。本站使用小米 MiSans 字体，官方许可随站点保存在 `public/assets/fonts/MiSans-License.pdf`，版权名称记录保留在各分包中；见[官方说明](https://hyperos.mi.com/font/en/faq/)。

普通安装、构建和博客同步不需要 Python。更新 MiSans 原文件或需要把新增页面文字归入常用包时，在 Python 环境执行：

```powershell
python -m pip install -r scripts/font-requirements.txt
python scripts/split-font.py
```

生成脚本检查全部字符覆盖、分包不重叠及可变字重轴一致。即使暂时不重生成，新文字也可从其余包加载。所有分包总计约 8.93 MiB，比原整包略大；收益来自浏览器只下载实际用到的包，不是缩减字体字符或字形质量。

博客入口先指向规范域 `blog.dcelysion.cn`。浏览器共用 2.5 秒期限读取两站的 32 KiB 探针与 `/__route/version.json`。测速在探针数据读完时停止，版本读取和摘要校验不计入耗时。双站提交和公开树一致时，海外站 `blog.elysion.moe` 足够快才会优先。版本或公开树不同、海外站元数据不可用，或规范域探针可用但元数据不可用时，入口保留规范域。如果规范域探针失败且取不到版本，已通过探针和生产版本校验的海外站可以接替。探针以及版本中的发布资格、提交与发布标识、公开树摘要、探针声明都通过才允许自动切到海外站。结果继续在当前标签页的会话内复用，旧格式缓存会失效。

浏览器回归先运行 `build`，再设置 `BLOG_ROUTE_BROWSER_RUNTIME` 为已安装、包含 Playwright 的运行时目录，执行 `node scripts/verify-blog-route-browser.mjs`。脚本使用本地服务和 Edge，测试时显式显示线路控件。正式构建应为博客入口可见、线路控件隐藏且自动测速开启。真实线上探针、版本、天气和媒体请求均被拦截，结果仅代表本地模拟。另验证缺少 `Intl.Segmenter` 时简介、天气和时钟仍能初始化，并保存桌面/手机截图和字体响应字节记录到 `.validation/blog-route-b/`。

可选浏览器回归入口需先设置 `BLOG_ROUTE_BROWSER_RUNTIME`，提供 `corepack pnpm verify:browser:route`、`corepack pnpm verify:browser:wallpaper` 与 `corepack pnpm verify:browser`。这些检查仍属于本地模拟/拦截环境验收，不代表线上实测。

离线综合验收可运行 `corepack pnpm verify`：依次执行 `check`、`test`、`build` 与 `tsx scripts/verify-assets.ts`，纯离线且不强绑 Playwright。`verify-assets.ts` 会校验 76 张原图的 SHA-256、展示映射与单文件 < 2 MiB 限制，并对重复哈希壁纸（如 `d14.avif` 与 `d40.avif`）输出非阻断 `[WARN]`。

## 验证

天气与音乐状态机的专项测试位于 `src/lib/*.test.ts`。它们使用模拟网络、时钟或音频，不会修改生产数据。

初版交付验证（2026-10-08，保留原记录）：

- Astro 检查：0 errors / 0 warnings / 0 hints；生产静态构建通过。
- 天气 8 项、音乐 8 项专项测试通过，覆盖超时、缓存隔离、存储失败、播放竞态、媒体错误及循环模式。
- 浏览器检查：1280×720 桌面与 390×844 手机布局无横向溢出；随机壁纸已加载、手动切换后图片不同，手机使用移动图库。
- 真实天气自动城市、手动查询北京、恢复自动定位可用；真实音乐已验证播放、歌单选曲、音量、进度及收起面板后继续播放。
- 面板互斥、Esc 关闭、Tab 焦点限制、焦点返回通过。减少动态效果样式已实现，尚未切换系统偏好做实机验证。
- QQ、邮箱、B站目标与博客配置一致；没有发送邮件或启动外部 QQ 客户端。

此验证不代表已上线；没有提交、推送、部署或绑定域名。

问候 IP 时区功能历史验证（2026-10-08，已由设备时间替代）：

- `corepack pnpm check`：0 errors / 0 warnings / 0 hints；`corepack pnpm build` 通过。
- `corepack pnpm test`：25 项通过，其中问候 9 项覆盖六段边界、跨时区与夏令时、非法数据、缓存过期、禁用存储、8 秒取消、请求竞态及失败回退。
- Edge 浏览器真实请求 ipapi.co 时区端点返回 HTTP 200，跨域头匹配本地页面；页面显示返回的 `America/Los_Angeles` 时区时间。
- 1280×720、390×844、320×700 页面无横向溢出，问候完整、天气面板在视口内；320px 和 390px 宽度下长城市名称省略，问候完整。模拟天气查询北京后问候时区保持不变；模拟时区请求失败显示设备时间。手动城市独立性及失败场景使用模拟网络，本次未重复初版真实天气与音乐验收。
