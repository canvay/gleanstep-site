# Gleanstep · 拾阶

个人名片 + 博客 + 工具/作品集的内容型网站。仙侠风视觉:宣纸米白 / 墨黑打底,朱砂红点睛。

## 技术栈

- [Astro 7.4.10](https://astro.build) — Islands 架构,页面默认零 JS(仅首页右栏 diorama 按需加载 3D 脚本,博客列表页仅加载页内标签筛选小脚本)
- [@astrojs/mdx 8.1.6](https://docs.astro.build/en/guides/integrations-guide/mdx/) — 博客 `.md` / `.mdx` 渲染与 MDX 组件
- [@astrojs/rss 4.0.20](https://docs.astro.build/en/guides/integrations-guide/rss/) + [@astrojs/sitemap 3.7.8](https://docs.astro.build/en/guides/integrations-guide/sitemap/) — 全文 RSS 与 sitemap 分发
- [Tailwind CSS 4.3.5](https://tailwindcss.com) — 原子样式 + 主题令牌
- [Three.js 0.170.0](https://threejs.org) — 首页右栏正交悬浮岛少年登山 diorama(透明背景融画,昼夜跟随 ThemeToggle)
- Shiki 4.6(Astro 内置)— 代码高亮亮/暗双主题 `github-light` / `github-dark`,由 `html.dark` 切换 CSS 变量
- 字体:全站自托管子集化霞鹜文楷 LXGW WenKai(中文与英文/数字,woff2,版本 v1.530,SIL OFL-1.1;按页面用字拆分为多个互不重叠的 <100KB 分片,含 core / pages / shared / 文章独立分片,core 已并入「作品」等全站固定文案)+ 代码 Intel One Mono(官方 woff2,SIL OFL 1.1,用于代码与等宽标识);均位于 `src/assets/fonts/`,由 `scripts/subset-fonts.py` 生成 `src/styles/font-faces.css`,全站 `data-font-gate` 门禁,亮/暗双态生效

## 常用命令

包管理器:**pnpm 12.18.0**(`package.json` 已通过 `packageManager` 字段固定版本)

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 本地开发(`localhost:4321/gleanstep-site/`,含 base 前缀) |
| `pnpm build` | 构建到 `./dist/` |
| `pnpm test` | 单元测试(`tests/`,覆盖博客 schema、数据层与展示纯逻辑、字体资产与门禁、#32 性能红线) + 产物验收自检(`scripts/check-home-acceptance.mjs`,需先 `pnpm build`;覆盖 Issue #4/#5/#6/#16/#18/#24/#29/#32/#34/#36、左栏字号方案 B / 印章 S2、顶栏「首页/博客/作品/关于」导航与吸顶/窄屏适配、详情页右侧栏 sticky 目录与移动端折叠目录、两篇转载文章入库/排序/归档/来源链接、缩放提示、底2 页脚、草稿不泄漏与内页无 InkCanvas、字体分片与门禁、关于页简介修订稿与 timeline、/projects 两作品入口与配图、旧 /tools 占位与导航隐藏的 `dist/` 产物检查,本机有 Python fontTools/brotli 时还会校验字体字形覆盖) |
| `pnpm test:unit` | 仅跑 `tests/` 下的 Node 内置测试(无需先构建,直接验证博客 schema、数据层与展示纯逻辑) |
| `pnpm preview` | 本地预览构建产物(同样带 base 前缀) |

## 部署(GitHub Pages)

- 推送到 `main` 分支后,GitHub Actions(`.github/workflows/deploy.yml`)自动构建并部署
- 仓库设置:**Settings → Pages → Source 选 GitHub Actions**(推送后设置一次)
- `astro.config.mjs` 中 `site` / `base` 按仓库名配置;若迁往 Cloudflare Pages 等自定义域托管,去掉 `base` 即可

## 目录

```text
src/
  content.config.ts  Content Collections 定义(blog 集合,loader + schema)
  content/blog/      博客文章目录(gleanstep-origin.mdx: 首篇《Gleanstep 缘起》;api-database-design.mdx: 第二篇转载《API 与数据库设计》;caching-strategies-in-production.mdx: 第三篇转载《生产环境缓存策略》;thoughts-on-language-learning.mdx: 第四篇《关于语言学习的浅薄思考》)
  pages/        路由:index(首页)/ blog/index(列表+页内标签筛选+年份归档)/ blog/[...slug](文章详情)/ rss.xml(全文 RSS)/ projects/index(配图作品展示页)/ about(简介+timeline)/ tools/index(旧占位页,导航隐藏)
  components/   SiteHeader(全站通栏顶栏)/ SiteFooter(底2 页脚落款)/ ArticleToc(详情页 h2/h3 目录列表)/ InkCanvas(水墨 Canvas,仅首页)/ ImmortalDiorama(右栏 diorama 与淡墨 HUD)/ SealLink(印章入口)/ ThemeToggle(明暗切换)
  layouts/      BaseLayout(meta、全站顶栏、明暗切换、底2 页脚)/ BlogLayout(博客内页壳,沿用 BaseLayout 且不铺 InkCanvas)
  lib/          base.ts(base 感知路径前缀)/ blog-schema.ts(frontmatter 校验)/ blog-content.ts(.md/.mdx 发现、原始 date 预校验与草稿/标签标记提取)/ blog-loader.ts(glob loader)/ blog-core.ts(纯数据逻辑)/ blog-view.ts(导语提取、目录过滤、上下篇等展示纯逻辑)/ blog.ts(astro:content 取数入口)
  scripts/      immortal-mountain.js(Three.js 场景、32 片落瓣与主题联动)
  styles/       global.css(配色令牌、文楷+Intel One Mono 字体栈、暗色模式、Shiki 双主题变量切换)/ font-faces.css(由 subset-fonts.py 生成的分片 @font-face 与 unicode-range)
  assets/fonts/ 霞鹜文楷分片化 woff2(core/pages/shared/文章分片) + Intel One Mono 官方 woff2 + OFL.txt / OFL-IntelOneMono.txt
  assets/projects/ 作品页两张 WebP 运行首页截图(tvbox_coach.webp / tvbox_hub.webp,单张 ≤80KB)
public/logos/   站点 logo(SVG)
scripts/        check-home-acceptance.mjs(首页与全站基座、字体门禁、关于页 timeline、/projects 与旧 /tools 验收自检) / subset-fonts.py(先 pnpm build 再生成文楷分片与 font-faces.css)
tests/          blog-schema / blog-data / blog-loader / blog-content / blog-view / issue24-reprints / issue29-font-assets / issue29-font-gate / issue32-font-gate-perf 单元测试(node --test)
design/         home-layout-prototype.html(首页布局原型 v3,仅布局参照,不参与构建)
```

## 文档

| 文档 | 说明 |
| --- | --- |
| [开发计划（Issue #2）](https://github.com/canvay/gleanstep-site/issues/2) | 开发计划与已定口径:页面规划、首页视觉/构图规格(A1–A11、B1–B19)、里程碑 M1–M4、部署方案 |

## 约定

- 性能红线(已定并达标):移动首页 LCP ≤ 1500ms、性能分 ≥ 65;PR #35 实测性能分 70、LCP 1011.7/907.5ms、CLS 0(记录见 Issue #27);首页仅预加载单个 ~25KB 文楷 core 分片,字体门禁无 JS 兜底,新增页面用字须重新运行 scripts/subset-fonts.py 子集化
- 暗色模式:「夜行山色」,手动切换 + 跟随系统;diorama 昼夜通过 `html.dark` 联动,不设独立昼夜按钮
- 首页左栏字号(方案 B):站名「拾阶」`clamp(58px, 5.8vw, 84px)`(1440px 实得 84px)、`letter-spacing: 0.12em`、`line-height: 1.06`,tagline `clamp(16px, 1.35vw, 19px)`、`letter-spacing: 0.18em`、`line-height: 1.45`,均保持 Regular 400;站名↔tagline 28px、站名↔印章 24px、tagline 微下沉 `0.35em`;移动端 `<768px` 用 `h1 clamp(48px, 12vw, 58px)`、tagline 16px、栏间距 20px
- 印章入口(印章 S2):`SealLink.astro` 内纯 CSS + 内联 SVG 实现 48×48px(移动端 44×44px)朱砂实底微残白文方印,常驻微倾斜 `-4°`,1px 反白细内框 + 克制飞白与 `feTurbulence` 纸纹(约 6%–10%);印文四字「拾阶之印」按 2×2 自右向左竖读(右上拾、右下阶、左上之、左下印,16px),亮态朱砂 `#B63B2C` / 米白 `#F6F2EA`,暗态 `#C94D3D` / `#F0E8DC`;无圆角、无 `box-shadow`、无外层硬边框,悬停在倾斜基础上落印 `translateY(1px) scale(0.96)` 并支持 `prefers-reduced-motion`;SVG 设 `aria-hidden="true"`,链接保留 `aria-label`
- 顶栏:logo 左,「首页 / 博客 / 作品 / 关于」＋ GitHub / ThemeToggle 收拢靠右,操作区前加极淡分隔线;「首页」指向站点首页(带 base),「作品」指向 `/projects/`(带 base),旧 `/tools/` 从导航隐藏,当前页对应栏目 `aria-current="page"`(首页仅根路径选中);全站顶栏始终吸顶(`position: sticky; top: 0`),保留文档流占位不遮挡首屏正文,滚动时以 `--color-bg` 88% 底 + `backdrop-filter: blur(12px)` 毛玻璃托住可读性,亮/暗双态自适应;移动端收紧导航间距/字号(≤359px 再收紧一次)保证 4 项导航不溢出、不挤压 logo 与右侧图标;正文 h2/h3 与列表页年份锚点均留出基于 `--header-height` 的 `scroll-margin-top` 补偿
- 首页右栏 diorama:透明透出全屏 InkCanvas,无硬边框/圆角/投影;淡墨 HUD 仅保留加速/暂停并落右下角,支持拖拽轻转视角;画布内滚轮/双指缩放 0.7×–1.6×(到达边界后放行页面滚动),HUD 上方常驻淡墨操作提示(桌面「拖拽旋转 · 滚轮缩放」/移动「单指旋转 · 双指缩放」),首次拖拽或滚轮交互后淡出至 0.35(0.45s 过渡,`prefers-reduced-motion` 兼容)
- 底部小字(底2):左「© 2026 拾阶」/ 右「慢笔记事，不问归期」,11.5px,上方 8% 透明 1px 细线,移动端居中叠两行,不放邮箱(不恢复 `<footer>`)
- 移动端与减动效:上下堆叠(先 42vh 紧凑 diorama,后竖排站名/tagline 与入口),HUD 收敛为右下 11px 小胶囊,允许单指拖拽旋转;移动端与 `prefers-reduced-motion` 下直接落山脚草地起步、`fade=1` 静帧终态,少年保持 `hero.scale = 0.40`(见 Issue #6)
- 博客 frontmatter(`src/lib/blog-schema.ts`):`title` 必填非空 string、`date` 必填有效 ISO 日期/时间戳(拒绝 `2026-02-30` 这类非法日期)、`tags` 必填 `string[]`、`draft` 布尔缺省 `false`、`description` 可选 string;缺必填字段或类型错误时构建直接失败
- 博客 loader 同时匹配 `.md` 与 `.mdx`(`**/*.{md,mdx}`),原始 frontmatter date 预校验覆盖两类文件;已接入 `@astrojs/mdx` 8.1.6,两类文件均走详情页渲染与 RSS 全文输出,`.mdx` 内可直接使用 MDX 组件
- 博客数据读取统一走 `src/lib/blog.ts`:`getPublishedPosts()` 返回按 `date` 倒序的全部已发布文章(首版不分页),`getPostBySlug()` 仅返回已发布文章;`draft: true` 在数据层默认排除,列表/归档/RSS/sitemap/`getStaticPaths` 均须从这两个接口取数,另导出 `groupPostsByYear` / `getAllTags` / `filterPostsByTag` 供归档与标签筛选复用(这些辅助函数同样默认排除 `draft: true`)
- 博客列表页(`/blog/`,公开路径 `/gleanstep-site/blog/`):无卡片纯文字目录流,按 UTC 年份倒序分组、组内 `date` 倒序,首版无分页;每条 1 行导语优先取 `description`,无则取正文首段纯文本(去 frontmatter / MDX 导入导出 / JSX 块 / Markdown 标记,按码点截断至 64 字),CSS 单行省略;页内标签筛选(按钮 `aria-pressed` + 重置,默认「全部」,仅非草稿标签)与年份锚点归档合并在同一页,筛选后隐藏空年份组与对应年份入口;页头右侧有低调「RSS 订阅」文字入口(指向 `/gleanstep-site/rss.xml`);空文章集合显示「尚未落笔」空状态
- 文章详情页(`/blog/[...slug]/`):`getStaticPaths` 仅从 `getPublishedPosts()` 生成非草稿静态页;渲染 `.md`/`.mdx` 与 MDX 组件;Shiki 输出 `--shiki-light*`/`--shiki-dark*` CSS 变量,`global.css` 用 `.dark` 选择器切换代码块背景与文字(不写死单色),随 ThemeToggle 即时切换;目录只保留正文 `h2`/`h3` 并锚点跳转:桌面端(≥1024px)正文与目录两栏布局,240px 右侧栏 `position: sticky`、`top: calc(var(--header-height) + 24px)`、`max-height: calc(100dvh - var(--header-height) - 48px)` + `overflow-y: auto` 保证长目录可滚动可达底部,不与吸顶顶栏重叠;移动端/窄屏目录不占正文宽度,位于标题下方为默认收起的 `<details>` 折叠块(`summary` 文案「目录」);h2/h3 均带基于 `--header-height` 的 `scroll-margin-top`;上一篇为更早发布、下一篇为更晚发布(均仅非草稿,首/末篇不渲染对应方向,无空链接);仅输出 `title`(标题加站点后缀)与 `description`(优先 frontmatter,缺失回退正文首段/站点默认)元信息,不显示阅读时长/字数,不做 canonical/OG
- 分发:`src/pages/rss.xml.ts` 用 `@astrojs/rss` + Astro Container 渲染 `.md`/`.mdx` 全文写入 `content:encoded`(条目仅非草稿,绝对链接带 `/gleanstep-site` 前缀,`description` 优先 frontmatter 否则首段);`@astrojs/sitemap` 生成的 `sitemap-index.xml` / `sitemap-0.xml` 已自带 base 前缀,仅包含构建出的非草稿页面(草稿不生成静态页故不出现),无需额外 `serialize`
- 内页沿用全站基座:`BaseLayout` 统一渲染 `SiteHeader`、霞鹜文楷 + Intel One Mono、全站 `data-font-gate` 字体门禁、亮暗双态与 `SiteFooter`(底2 落款,无邮箱);博客内页(列表/归档/详情)使用 `BlogLayout`(内含 `<main data-blog-main>`,不铺 `InkCanvas`),关于页/作品页/旧工具占位页同样不铺 `InkCanvas`
- 关于页(`/about/`):简介修订稿(去掉重复任职与教育,逐字由 `scripts/check-home-acceptance.mjs` 校验)+ 轴上 timeline(3 段任职倒序:九方 2026-08 至 2026-10 / 平安健康 2019-05 至 2026-08 / 享途 2016-03 至 2019-04;教育 2009-09 至 2013-07,上海大学 / 信息与计算科学本科另起 13px 淡墨小字行),日期用 Intel One Mono,不透露姓名与联系方式,不出现作品链接
- 作品展示页(`/projects/`):视觉方向 A「拾阶双录·左图右名」,860px 版心,展示 `tvbox_coach` / `tvbox_hub` 两个 GitHub 入口(`target="_blank"` + `rel="noopener noreferrer"`,序号在链接外,`↗` 由 `a::after` 输出)与两张项目运行首页截图(WebP,源图位于 `src/assets/projects/`,单张 ≤80KB,`alt=""`、`loading="lazy"`、`decoding="async"`、暗态淡墨滤镜);两作品链接仅在该页出现,旧 `/tools/` 恢复 PR #35 前占位文案并从导航隐藏
- 首篇《Gleanstep 缘起》(`src/content/blog/gleanstep-origin.mdx`):已公开(无 `draft`;纯「缘起」叙事、不配图、无 h1,标题由详情页模板渲染);验收检查会扫描 `src/content/blog/` 中 `draft: true` 的文章并确认其 slug/标题/导语不出现在 `dist/`(列表、归档、详情、RSS、sitemap 与静态产物),该规则对以后新增的草稿仍适用
- 第二、三篇转载文章(`api-database-design.mdx` 本站日期 2026-12-27、`caching-strategies-in-production.mdx` 本站日期 2026-12-28;作者 Ritesh Roushan,来源为 Obsidian Clippings 剪藏):`draft: false`,标签含「转载」,frontmatter 额外保留 `author` / `source` / `sourcePublished` 作来源信息(不参与排序,不改 blog schema);正文开头与结尾均有转载声明与可点击原文链接(新窗口 + `noopener noreferrer`);列表页按既有 `date` 倒序展示,转载条目额外渲染「转载」标注与「原文来源」链接(`extractOriginalSourceUrl` 从正文转载声明的原文链接提取,仅对 `转载` 标签条目生效),标签筛选「转载」可筛出两篇;原剪藏仅做必要的渲染兼容处理(代码块语言、`<span>@</span>` 避免正文邮箱生成 `mailto:` 自动链接、`&lt;10ms` 转义、修正第二篇被误包进代码围栏的标题),并已按分片化脚本重新子集化文楷分片覆盖新增正文用字
- 第四篇《关于语言学习的浅薄思考》(`src/content/blog/thoughts-on-language-learning.mdx`):已公开(无 `draft`;本站日期 2026-12-31,标签 语言学习/思考/语言本质,由 Obsidian 笔记《语言学习的思考》改写为连贯论述文章,不配图、无 h1、无双链与外部引用);列表/2026 归档/RSS/sitemap/详情页与文楷独有字分片均按既有约定自动生成
- `astro.config.mjs`:保留 `site: https://canvay.github.io` 与 `base: /gleanstep-site`;接入 `mdx()` 与 `sitemap()`,Shiki 配置 `themes: { light: 'github-light', dark: 'github-dark' }`、`defaultColor: false`;新增页面/博客界面文案/文章内容后须先 `pnpm build`,再用完整霞鹜文楷 v1.530(`LXGWWenKai-Regular.ttf`)与官方 Intel One Mono woff2 运行 `python scripts/subset-fonts.py --lxgw-source <path> --intel-one-mono <path>`,重新生成互不重叠的 `src/assets/fonts/lxgw-wenkai-*.woff2` 分片与 `src/styles/font-faces.css`(单分片 <100KB、core 单分片且已并入全站固定文案「作品」等;验收检查的字体覆盖也会校验文章源文件字符,本机无 Python fontTools/brotli 时对应检查会跳过)
- 提交规范:feat / fix / content / style / docs 前缀
