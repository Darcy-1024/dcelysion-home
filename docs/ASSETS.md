# 素材与许可说明

本仓库采用"代码与素材分开授权"：源代码以 [MIT License](../LICENSE) 开源；壁纸、头像、品牌图片、字体、音乐等素材**不在** MIT 许可范围内。

## MIT 许可覆盖的内容

- `src/` 下的组件、脚本、样式与测试（`src/data/home.json` 中的个人资料除外，见下表）；`src/data/wallpaper-display.json` 等映射元数据随代码结构维护（具体个人资料与第三方素材本身不随 MIT 授权）
- `scripts/` 下的构建与维护脚本
- 根目录的配置文件，如 `astro.config.mjs`、`wrangler.jsonc`、`package.json`、`tsconfig.json`
- `docs/` 下的文字文档

## 不在 MIT 许可范围内的内容

| 内容 | 位置 | 说明 |
| --- | --- | --- |
| MiSans | `public/assets/fonts/misans/`、`resources/fonts/` | 遵守小米 MiSans 许可，见 `public/assets/fonts/MiSans-License.pdf`；分包维护说明见 `resources/fonts/README.md`。 |
| 霞鹜文楷 | `public/assets/fonts/LXGWWenKai-Regular.woff2` | 遵守 SIL OFL 1.1，见 `public/assets/fonts/LXGWWenKai-OFL.txt`；子集来自霞鹜文楷 Regular v1.530。 |
| 壁纸、头像、海报 | `public/assets/blog/`、`public/assets/wallpapers/`、`public/assets/wallpaper-display/`、外部壁纸视频 | 权利属于各自权利人，仅用于本个人站点展示；`public/assets/wallpaper-display/` 为原图派生的展示壁纸，同样受各自权利人限制、不随 MIT 授权；仓库尚未建立逐项作者与授权清单，不承诺可再分发或商用。 |
| 品牌与站点标识 | `public/assets/brand/`、`public/favicon.png`、`public/assets/public-security-beian.png` | DcElysion 名称与 Logo 属于站长，不随代码授权。 |
| 个人资料 | `src/data/home.json` 中的名称、简介、联系方式、链接 | 属于站长个人信息，复用时请替换为自己的内容。 |
| 音乐与封面 | `src/data/home.json` 中的外部地址 | 仓库不包含音频文件；外链不构成音乐或封面的使用授权。 |
| README 页面截图 | `docs/images/`、`docs/archive/*.png` | 来自本项目在线页面，包含第三方素材，不另行授予其中素材的使用权。 |

## 复用项目时

请替换个人资料、联系方式、备案信息、媒体地址及品牌内容，并确认所用素材的发布与再分发权限。字体继续遵守各自随附许可，不应移除版权及许可记录。

如需反馈素材署名或权利问题，可通过[主页](https://dcelysion.cn/)提供的邮箱联系。
