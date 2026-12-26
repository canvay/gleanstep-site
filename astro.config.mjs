// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// GitHub Pages 项目站点部署:
//   site  = <username>.github.io 仓库域
//   base  = 仓库名(部署子路径)。迁往 Cloudflare Pages 等自定义域托管时,把 base 去掉即可。
const site = 'https://canvay.github.io';
const base = '/gleanstep-site';

// https://astro.build/config
export default defineConfig({
  site,
  base,
  integrations: [mdx(), sitemap()],
  markdown: {
    shikiConfig: {
      // 亮/暗双主题：Shiki 输出 --shiki-light / --shiki-dark CSS 变量，
      // 由 global.css 的 .dark 选择器切换，不写死单色代码块。
      themes: { light: 'github-light', dark: 'github-dark' },
      defaultColor: false,
      wrap: false,
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
