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
| `pnpm test` | 首页验收自检(`scripts/check-home-acceptance.mjs`,需先 `pnpm build`;覆盖 Issue #4/#5/#6 的 `dist/` 产物检查,本机有 Python fontTools/brotli 时还会校验字体字形覆盖) |
| `pnpm preview` | 本地预览构建产物(同样带 base 前缀) |

## 部署(GitHub Pages)

- 推送到 `main` 分支后,GitHub Actions(`.github/workflows/deploy.yml`)自动构建并部署
- 仓库设置:**Settings → Pages → Source 选 GitHub Actions**(推送后设置一次)
- `astro.config.mjs` 中 `site` / `base` 按仓库名配置;若迁往 Cloudflare Pages 等自定义域托管,去掉 `base` 即可

## 目录

```text
src/
  pages/        路由:index(首页)/ blog / tools / about
  components/   SiteHeader(全站通栏顶栏)/ InkCanvas(水墨 Canvas)/ ImmortalDiorama(右栏 diorama 与淡墨 HUD)/ SealLink(印章入口)/ ThemeToggle(明暗切换)
  layouts/      BaseLayout(meta、全站顶栏、明暗切换)
  lib/          base.ts(base 感知路径前缀)
  scripts/      immortal-mountain.js(Three.js 场景、32 片落瓣与主题联动)
  styles/       global.css(配色令牌、文楷字体、暗色模式)
  assets/fonts/ 霞鹜文楷子集化 woff2 + OFL.txt
public/logos/   站点 logo(SVG)
scripts/        check-home-acceptance.mjs(首页验收自检)
design/         home-layout-prototype.html(首页布局原型 v3,仅布局参照,不参与构建)
```

## 文档

| 文档 | 说明 |
| --- | --- |
| [开发计划（Issue #2）](https://github.com/canvay/gleanstep-site/issues/2) | 开发计划与已定口径:页面规划、首页视觉/构图规格(A1–A11、B1–B19)、里程碑 M1–M4、部署方案 |

## 约定

- 性能红线:本轮暂缓、暂不考虑性能红线,仅备查(原口径 1:主文档 JS ≤ 30 KB gzip、仅右侧 3D 视窗一个岛、Lighthouse 移动分 ≥ 95 等,不作为当前验收口径;见 Issue #2 A10)
- 暗色模式:「夜行山色」,手动切换 + 跟随系统;diorama 昼夜通过 `html.dark` 联动,不设独立昼夜按钮
- 首页右栏 diorama:透明透出全屏 InkCanvas,无硬边框/圆角/投影;淡墨 HUD 仅保留加速/暂停并落右下角,支持拖拽轻转视角
- 移动端与减动效:上下堆叠(先 42vh 紧凑 diorama,后竖排站名/tagline 与入口),HUD 收敛为右下 11px 小胶囊,允许单指拖拽旋转;移动端与 `prefers-reduced-motion` 下直接落山脚草地起步、`fade=1` 静帧终态,少年保持 `hero.scale = 0.40`(见 Issue #6)
- 提交规范:feat / fix / content / style / docs 前缀
