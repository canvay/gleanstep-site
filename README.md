# Gleanstep · 拾阶

个人名片 + 博客 + 工具/作品集的内容型网站。仙侠风视觉:宣纸米白 / 墨黑打底,朱砂红点睛。

## 技术栈

- [Astro 7.4.10](https://astro.build) — Islands 架构,页面默认零 JS(仅首页右栏 diorama 按需加载 3D 脚本)
- [Tailwind CSS 4.3.5](https://tailwindcss.com) — 原子样式 + 主题令牌
- [Three.js 0.170.0](https://threejs.org) — 首页右栏正交悬浮岛少年登山 diorama(透明背景融画,昼夜跟随 ThemeToggle)
- 字体:全站自托管子集化霞鹜文楷 LXGW WenKai(woff2,版本 v1.530,SIL OFL-1.1;位于 `src/assets/fonts/`,覆盖当前站点字符)

## 常用命令

包管理器:**pnpm 12.18.0**(`package.json` 已通过 `packageManager` 字段固定版本)

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 本地开发(`localhost:4321/gleanstep-site/`,含 base 前缀) |
| `pnpm build` | 构建到 `./dist/` |
| `pnpm test` | 单元测试(`tests/`,覆盖博客 schema 与数据层) + 产物验收自检(`scripts/check-home-acceptance.mjs`,需先 `pnpm build`;覆盖 Issue #4/#5/#6/#16、左栏字号方案 B / 印章 S2、顶栏靠右、缩放提示、底2 页脚与内页无 InkCanvas 的 `dist/` 产物检查,本机有 Python fontTools/brotli 时还会校验字体字形覆盖) |
| `pnpm test:unit` | 仅跑 `tests/` 下的 Node 内置测试(无需先构建,直接验证博客 schema 与数据层) |
| `pnpm preview` | 本地预览构建产物(同样带 base 前缀) |

## 部署(GitHub Pages)

- 推送到 `main` 分支后,GitHub Actions(`.github/workflows/deploy.yml`)自动构建并部署
- 仓库设置:**Settings → Pages → Source 选 GitHub Actions**(推送后设置一次)
- `astro.config.mjs` 中 `site` / `base` 按仓库名配置;若迁往 Cloudflare Pages 等自定义域托管,去掉 `base` 即可

## 目录

```text
src/
  content.config.ts  Content Collections 定义(blog 集合,loader + schema)
  content/blog/      博客 Markdown 文章目录(首篇由后续块加入;空目录用 .gitkeep 占位)
  pages/        路由:index(首页)/ blog / tools / about
  components/   SiteHeader(全站通栏顶栏)/ SiteFooter(底2 页脚落款)/ InkCanvas(水墨 Canvas,仅首页)/ ImmortalDiorama(右栏 diorama 与淡墨 HUD)/ SealLink(印章入口)/ ThemeToggle(明暗切换)
  layouts/      BaseLayout(meta、全站顶栏、明暗切换、底2 页脚)/ BlogLayout(博客内页壳,沿用 BaseLayout 且不铺 InkCanvas)
  lib/          base.ts(base 感知路径前缀)/ blog-schema.ts(frontmatter 校验)/ blog-content.ts(.md/.mdx 发现与原始 date 预校验)/ blog-loader.ts(glob loader)/ blog-core.ts(纯数据逻辑)/ blog.ts(astro:content 取数入口)
  scripts/      immortal-mountain.js(Three.js 场景、32 片落瓣与主题联动)
  styles/       global.css(配色令牌、文楷字体、暗色模式)
  assets/fonts/ 霞鹜文楷子集化 woff2 + OFL.txt
public/logos/   站点 logo(SVG)
scripts/        check-home-acceptance.mjs(首页与全站基座验收自检)
tests/          blog-schema / blog-data / blog-loader 单元测试(node --test)
design/         home-layout-prototype.html(首页布局原型 v3,仅布局参照,不参与构建)
```

## 文档

| 文档 | 说明 |
| --- | --- |
| [开发计划（Issue #2）](https://github.com/canvay/gleanstep-site/issues/2) | 开发计划与已定口径:页面规划、首页视觉/构图规格(A1–A11、B1–B19)、里程碑 M1–M4、部署方案 |

## 约定

- 性能红线:本轮暂缓、暂不考虑性能红线,仅备查(原口径 1:主文档 JS ≤ 30 KB gzip、仅右侧 3D 视窗一个岛、Lighthouse 移动分 ≥ 95 等,不作为当前验收口径;见 Issue #2 A10)
- 暗色模式:「夜行山色」,手动切换 + 跟随系统;diorama 昼夜通过 `html.dark` 联动,不设独立昼夜按钮
- 首页左栏字号(方案 B):站名「拾阶」`clamp(58px, 5.8vw, 84px)`(1440px 实得 84px)、`letter-spacing: 0.12em`、`line-height: 1.06`,tagline `clamp(16px, 1.35vw, 19px)`、`letter-spacing: 0.18em`、`line-height: 1.45`,均保持 Regular 400;站名↔tagline 28px、站名↔印章 24px、tagline 微下沉 `0.35em`;移动端 `<768px` 用 `h1 clamp(48px, 12vw, 58px)`、tagline 16px、栏间距 20px
- 印章入口(印章 S2):`SealLink.astro` 内纯 CSS + 内联 SVG 实现 48×48px(移动端 44×44px)朱砂实底微残白文方印,常驻微倾斜 `-4°`,1px 反白细内框 + 克制飞白与 `feTurbulence` 纸纹(约 6%–10%);印文四字「拾阶之印」按 2×2 自右向左竖读(右上拾、右下阶、左上之、左下印,16px),亮态朱砂 `#B63B2C` / 米白 `#F6F2EA`,暗态 `#C94D3D` / `#F0E8DC`;无圆角、无 `box-shadow`、无外层硬边框,悬停在倾斜基础上落印 `translateY(1px) scale(0.96)` 并支持 `prefers-reduced-motion`;SVG 设 `aria-hidden="true"`,链接保留 `aria-label`
- 顶栏:logo 左,「博客 / 工具 / 关于」＋ GitHub / ThemeToggle 收拢靠右,操作区前加极淡分隔线
- 首页右栏 diorama:透明透出全屏 InkCanvas,无硬边框/圆角/投影;淡墨 HUD 仅保留加速/暂停并落右下角,支持拖拽轻转视角;画布内滚轮/双指缩放 0.7×–1.6×(到达边界后放行页面滚动),HUD 上方常驻淡墨操作提示(桌面「拖拽旋转 · 滚轮缩放」/移动「单指旋转 · 双指缩放」),首次拖拽或滚轮交互后淡出至 0.35(0.45s 过渡,`prefers-reduced-motion` 兼容)
- 底部小字(底2):左「© 2026 拾阶」/ 右「慢笔记事，不问归期」,11.5px,上方 8% 透明 1px 细线,移动端居中叠两行,不放邮箱(不恢复 `<footer>`)
- 移动端与减动效:上下堆叠(先 42vh 紧凑 diorama,后竖排站名/tagline 与入口),HUD 收敛为右下 11px 小胶囊,允许单指拖拽旋转;移动端与 `prefers-reduced-motion` 下直接落山脚草地起步、`fade=1` 静帧终态,少年保持 `hero.scale = 0.40`(见 Issue #6)
- 博客 frontmatter(`src/lib/blog-schema.ts`):`title` 必填非空 string、`date` 必填有效 ISO 日期/时间戳(拒绝 `2026-02-30` 这类非法日期)、`tags` 必填 `string[]`、`draft` 布尔缺省 `false`、`description` 可选 string;缺必填字段或类型错误时构建直接失败
- 博客 loader 同时匹配 `.md` 与 `.mdx`(`**/*.{md,mdx}`),原始 frontmatter date 预校验覆盖两类文件;当前未安装 `@astrojs/mdx` 集成,`.mdx` 的渲染与静态页需 #17 接入 `@astrojs/mdx` 后启用(构建时未装集成会提示 `No entry type found` 并跳过该文件)
- 博客数据读取统一走 `src/lib/blog.ts`:`getPublishedPosts()` 返回按 `date` 倒序的全部已发布文章(首版不分页),`getPostBySlug()` 仅返回已发布文章;`draft: true` 在数据层默认排除,列表/归档/RSS/sitemap/`getStaticPaths` 均须从这两个接口取数,另导出 `groupPostsByYear` / `getAllTags` / `filterPostsByTag` 供归档与标签筛选复用(这些辅助函数同样默认排除 `draft: true`)
- 内页沿用全站基座:`BaseLayout` 统一渲染 `SiteHeader`、霞鹜文楷、亮暗双态与 `SiteFooter`(底2 落款,无邮箱);博客内页(列表/归档/详情)使用 `BlogLayout`(内含 `<main data-blog-main>`,不铺 `InkCanvas`),占位页(博客/工具/关于)同样不铺 `InkCanvas`
- 提交规范:feat / fix / content / style / docs 前缀
