# 长期参考｜余弦の博客与 GitHub 项目

[实站](https://blog.cosine.ren/) · [关于作者](https://blog.cosine.ren/about) · [个人 GitHub：yusixian](https://github.com/yusixian) · [项目组织：cosZone](https://github.com/cosZone) · [文章 RSS](https://blog.cosine.ren/rss.xml)

首次核对：2026-12-15。主页最值得借鉴的是**如何让背景有个性，同时让访客一眼找到人和入口**。余弦的站点以阅读为主，DcElysion 主页以个人介绍和跳转为主，不需要搬入文章流或侧栏。

## 先看页面，再看实现

| 想解决的问题 | 对照样本 | 回到主页怎么判断 |
| --- | --- | --- |
| 背景很亮或很杂，名字和操作还能否看清？ | [首页](https://blog.cosine.ren/)用压暗的插画承托白色站名，顶部放导航，波浪边界以下才展示作者侧栏和置顶文章。 | 对照 [Home.svelte](../src/components/Home.svelte) 的头像、简介和社交入口。分别看动态壁纸、静态海报与亮色随机图；文字对比度不应依赖某一帧恰好够暗。 |
| 窄屏应该留下什么？ | [文章页](https://blog.cosine.ren/post/astro-lqip-implementation)在桌面滚动后保留胶囊导航和侧边目录；390px 下，顶栏只露出菜单、品牌、搜索与主题入口，正文独占一列。 | 主页不需要照搬菜单。先保留身份和主要去向，天气、音乐按需展开。用长城市名和长歌名检查窄屏，关面板后焦点应回到原入口。 |
| 关掉面板会不会打断播放？ | [歌单](https://blog.cosine.ren/music)是作者表达音乐偏好的内容页。主题里的 [useAudioPlayer](https://github.com/cosZone/astro-koharu/blob/e91d3859f72d18a47a149507f00b77b4c2b7ad72/src/hooks/useAudioPlayer.ts) 则单独持有音频元素，把控制交给共享播放逻辑。 | 对照 [播放器](../src/lib/music.ts)、[面板](../src/components/MusicPanel.svelte)与[封面](../src/components/AlbumCover.svelte)。播放中切到天气再回来，曲目和进度应连续；封面失败也不应挤走控制区。 |
| 装饰效果应该退到什么程度？ | 主题把动效强度集中为[活泼、克制、减少三档](https://github.com/cosZone/astro-koharu/blob/e91d3859f72d18a47a149507f00b77b4c2b7ad72/src/lib/config/motion.ts)。 | 学习统一决策，不必新增三档设置。检查系统减少动态效果、视频失败和省流量场景下，头像、海报和入口能否独立成立。具体加载策略以[开发指南](development.md)为准。 |

## 主题之外的练习样本

- **视觉实验**：[粒子拆解文章](https://blog.cosine.ren/post/dynamic-particle-system-tech-analysis)配合 [p5-three-lab](https://github.com/yusixian/p5-three-lab) 和 [cosine-toolbox 的工具注册表](https://github.com/yusixian/cosine-toolbox/blob/main/src/tools/index.ts) 阅读。先在独立示例里比较静态图与粒子版的辨识度、耗电和帧率，再决定效果是否值得进入首屏。
- **展示与操作提示**：[n90-max-showroom](https://github.com/yusixian/n90-max-showroom) 用分段展示、视角切换和拖动提示引导探索。可对照“换一张壁纸”和“恢复默认”的发现成本，不借用展厅素材。
- **音乐与工具入口**：[cosine-music](https://github.com/yusixian/cosine-music) 是独立音乐推荐项目，另有[后端](https://github.com/yusixian/cosine-music-backend)，不是博客播放器。比较完整音乐站与轻量面板各自需要哪些信息，主页继续使用本地歌单快照。
- **评审与验收**：[案间](https://github.com/yusixian/anjian)可参考定点批注和版本对照；[agent-skills](https://github.com/yusixian/agent-skills/blob/main/README.zh-CN.md) 将视觉验收与性能分析分开。前者回答「哪里不好用」，后者回答「哪项资源或交互变慢了」。这两项不需要安装到项目中。

## 复查方式

相关改版时，从[主题更新记录](https://github.com/cosZone/astro-koharu/blob/main/CHANGELOG.md)或[个人仓库列表](https://github.com/yusixian?tab=repositories)找变化，先看实站，再核对对应提交。主题是公开示例，并不等于实站源码。只有发现影响主页取舍的变化时，才记录日期、来源、观察和决定；不自动同步代码、素材或依赖。

博客端的阅读、动态、写作与跨项目索引见配套仓库 `DcElysion-blog/docs/agent-reference/cosine.md`，主页开发不依赖该仓库。
