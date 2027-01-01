#!/usr/bin/env node
/**
 * 首页与全站基座验收检查（Issue #4/#5/#6/#16/#18/#24/#29/#32/#34/#36 + 左栏字号方案 B 与印章 S2）：针对 `pnpm build` 产出的 dist/ 做可重复的静态检查。
 * 用法：pnpm build && pnpm test
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  getBlogTags,
  getDraftLeakMarkers,
  isDraftSource,
  listBlogContentFiles,
} from '../src/lib/blog-content.ts';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');

const failures = [];
const checks = [];
const skipped = [];
const pass = (name) => checks.push(name);
const check = (name, fn) => {
  try {
    const result = fn();
    if (result === 'skip') {
      skipped.push(name);
      return;
    }
    if (result === false) throw new Error('returned false');
    pass(name);
  } catch (err) {
    failures.push(`${name}: ${err?.message ?? err}`);
  }
};

if (!existsSync(dist)) {
  console.error('未找到 dist/，请先运行 `pnpm build`。');
  process.exit(1);
}

const toPosixPath = (path) => path.split('\\').join('/');

const walk = (dir, ext) => {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path, ext));
    else if (!ext || entry.name.endsWith(ext)) out.push(path);
  }
  return out;
};

const htmlFiles = walk(dist, '.html').sort();
const cssFiles = walk(dist, '.css').sort();
const fontFiles = walk(dist, '.woff2').sort();
const jsFiles = walk(dist, '.js').sort();
const contentDir = join(root, 'src/content/blog');
const contentFiles = await listBlogContentFiles(contentDir);
const contentSources = new Map(contentFiles.map((file) => [file, readFileSync(file, 'utf8')]));
const publishedTags = new Set();
const draftMarkers = [];
for (const [file, source] of contentSources) {
  if (!isDraftSource(source)) {
    for (const tag of getBlogTags(source)) publishedTags.add(tag);
    continue;
  }
  const slug = toPosixPath(relative(contentDir, file)).replace(/\.mdx?$/, '');
  const markers = getDraftLeakMarkers(source, slug);
  if (markers) draftMarkers.push({ file, ...markers });
}
const jsText = jsFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
const dioramaSrc = readFileSync(join(root, 'src/scripts/immortal-mountain.js'), 'utf8');
const cssText = cssFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
const css = cssText.replace(/\s+/g, ' ');
const htmlByFile = new Map(htmlFiles.map((f) => [f, readFileSync(f, 'utf8')]));
const inlineCss = [...htmlByFile.values()]
  .flatMap((html) => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]))
  .join('\n');
const cssTextAll = `${cssText}\n${inlineCss}`;
const cssAll = cssTextAll.replace(/\s+/g, ' ');
const homePath = join(dist, 'index.html');
const home = htmlByFile.get(homePath) ?? '';
const headerRe = /<header\b[^>]*data-site-header[^>]*>[\s\S]*?<\/header>/;
const homeHeader = home.match(headerRe)?.[0] ?? '';

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`${name}="([^"]*)"`));
  return m?.[1] ?? '';
};
const stripTags = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const htmlToText = (html) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ');
const findFontToolsPython = () =>
  ['python', 'python3'].find((bin) => {
    const probe = spawnSync(bin, ['-c', 'import fontTools, brotli'], { encoding: 'utf8', env: process.env });
    return !probe.error && probe.status === 0;
  });
const readWoffCmap = (py, files) => {
  const pyArgs = [
    '-c',
    'import sys,json; from fontTools.ttLib import TTFont\nc=set()\nfor p in sys.argv[1:]:\n    c.update(TTFont(p).getBestCmap().keys())\nprint(json.dumps(sorted(c)))',
    ...files,
  ];
  const res = spawnSync(py, pyArgs, { encoding: 'utf8', env: process.env });
  if (res.status !== 0) throw new Error(`fontTools 读取失败：${res.stderr?.trim()}`);
  return new Set(JSON.parse(res.stdout));
};
const ruleBodies = (selector, source = cssAll) =>
  [...source.matchAll(new RegExp(`${selector}\\[[^\\]]*\\]\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]);
const braceBlock = (source, braceIndex) => {
  let depth = 1;
  let i = braceIndex + 1;
  for (; i < source.length && depth > 0; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') depth--;
  }
  return { body: source.slice(braceIndex + 1, i - 1), end: i };
};
const extractAtMedia = (pattern) =>
  [...cssAll.matchAll(pattern)]
    .map((m) => braceBlock(cssAll, m.index + m[0].length - 1).body)
    .join('\n');
const mobileCss = extractAtMedia(/@media\s*\((?:max-width:\s*767px|width\s*<=\s*767px)\)\s*\{/g);
const reducedMotionCss = extractAtMedia(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/g);
const desktopTocCss = extractAtMedia(/@media\s*\((?:min-width:\s*1024px|width\s*>=\s*1024px)\)\s*\{/g);
const stripAtMedia = (source) => {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const idx = source.indexOf('@media', i);
    if (idx === -1) {
      out += source.slice(i);
      break;
    }
    out += source.slice(i, idx);
    const brace = source.indexOf('{', idx);
    if (brace === -1) break;
    i = braceBlock(source, brace).end;
  }
  return out;
};
const baseCssAll = stripAtMedia(cssAll);

console.log(`检查 ${htmlFiles.length} 个 HTML、${cssFiles.length} 个 CSS、${jsFiles.length} 个 JS、${fontFiles.length} 个 woff2`);

// ---------- 基础页面存在 ----------
const sitePages = ['index.html', 'blog/index.html', 'projects/index.html', 'tools/index.html', 'about/index.html'];
const innerPages = sitePages.filter((p) => p !== 'index.html');
check('产物包含首页与 blog/projects/tools/about 页面', () => {
  for (const p of sitePages) {
    if (!htmlByFile.has(join(dist, p))) throw new Error(`缺少 dist/${p}`);
  }
});

// ---------- 撤除内容：旧导航、页脚、邮箱 ----------
const banned = ['履痕', '法器', '其人', '山不语', '阶自答', 'hello@gleanstep.com', 'mailto:'];
check('全站无「履痕/法器/其人」「山不语，阶自答」与邮箱', () => {
  for (const [file, html] of htmlByFile) {
    for (const word of banned) {
      if (html.includes(word)) throw new Error(`${relative(dist, file)} 含残留内容「${word}」`);
    }
  }
});

check('全站已移除 footer', () => {
  for (const [file, html] of htmlByFile) {
    if (/<footer\b/i.test(html)) throw new Error(`${relative(dist, file)} 仍有 <footer>`);
  }
});

// ---------- issue #16：全站基座（内页沿用顶栏/文楷/明暗/底2 页脚，不铺 InkCanvas） ----------
check('全站每页都有底2页脚落款', () => {
  for (const [file, html] of htmlByFile) {
    const footer = html.match(/<div\b[^>]*data-site-footer[^>]*>[\s\S]*?<\/div>/)?.[0] ?? '';
    if (!footer) throw new Error(`${relative(dist, file)} 缺少 data-site-footer 底2落款`);
    if (!footer.includes('© 2026 拾阶') || !footer.includes('慢笔记事，不问归期')) {
      throw new Error(`${relative(dist, file)} 底2落款文案不符`);
    }
  }
});

check('内页无 InkCanvas（无雾气与落瓣），首页保留氛围画布', () => {
  if (!home.includes('id="ink-canvas"')) throw new Error('首页缺少 InkCanvas');
  for (const p of innerPages) {
    const html = htmlByFile.get(join(dist, p));
    if (!html) throw new Error(`缺少 dist/${p}`);
    if (html.includes('ink-canvas')) throw new Error(`内页 dist/${p} 不应包含 InkCanvas`);
  }
});

check('博客内页基座（BlogLayout）存在无 InkCanvas 内页壳', () => {
  const blogHtml = htmlByFile.get(join(dist, 'blog/index.html')) ?? '';
  if (!/<main\b[^>]*data-blog-main[^>]*>/.test(blogHtml)) {
    throw new Error('博客内页缺少 data-blog-main 内页壳');
  }
  const rule = ruleBodies('.blog-main').join(' ');
  if (!/flex:\s*1/.test(rule) || !/flex-direction:\s*column/.test(rule)) {
    throw new Error('博客内页壳应纵向自适应撑开（flex:1 / column）以便页脚落底');
  }
});

// ---------- issue #18：草稿不泄漏到任何产物 ----------
check('草稿文章不泄漏到列表/详情/归档/RSS/sitemap/静态产物', () => {
  if (draftMarkers.length === 0) return true;
  const textArtifacts = walk(dist)
    .filter((file) => /\.(?:html|xml|js|css|json|txt|svg)$/i.test(file))
    .map((file) => ({
      path: toPosixPath(relative(dist, file)),
      text: readFileSync(file, 'utf8'),
    }));
  for (const draft of draftMarkers) {
    const label = toPosixPath(relative(root, draft.file));
    const slugRef = `blog/${draft.slug}`;
    const markersToFind = [
      ['标题', draft.title],
      ['导语', draft.description],
      ...draft.tags.filter((tag) => !publishedTags.has(tag)).map((tag) => ['标签', tag]),
    ];
    for (const artifact of textArtifacts) {
      if (artifact.path.startsWith(`${slugRef}/`)) {
        throw new Error(`${label} 是草稿，但产物中存在 ${artifact.path}`);
      }
      if (artifact.text.includes(slugRef)) {
        throw new Error(`${label} 是草稿，但 ${artifact.path} 引用了 ${slugRef}`);
      }
      for (const [name, value] of markersToFind) {
        if (value && artifact.text.includes(value)) {
          throw new Error(`${label} 是草稿，但 ${artifact.path} 含其${name}「${value}」`);
        }
      }
    }
  }
});

// ---------- issue #24：第二、三篇转载文章 ----------
const REPRINTS = [
  {
    slug: 'api-database-design',
    title: 'API 与数据库设计：从能跑的代码到可扩展的系统',
    date: '2026-12-27',
    author: 'Ritesh Roushan',
    source:
      'https://devxritesh.medium.com/api-database-design-from-code-that-works-to-systems-that-scale-675c567c23d9',
  },
  {
    slug: 'caching-strategies-in-production',
    title: '生产环境缓存策略：我们如何让 API 快了 67 倍',
    date: '2026-12-28',
    author: 'Ritesh Roushan',
    source:
      'https://devxritesh.medium.com/caching-strategies-in-production-how-we-made-our-api-67x-faster-4e514e042e0f?sk=603645eb6dcc7d014a6a22115c17136a',
  },
  {
    slug: 'load-balancing-horizontal-scaling-in-production',
    title: '生产环境负载均衡与水平扩展：从单台服务器到无限扩展',
    date: '2027-01-01',
    author: 'Ritesh Roushan',
    source:
      'https://devxritesh.medium.com/load-balancing-horizontal-scaling-in-production-from-one-server-to-unlimited-scale-2f6d211a939f?sk=a4e083b6313c4b190b0ac721f170b2ae',
  },
];
const listHtml = htmlByFile.get(join(dist, 'blog/index.html')) ?? '';
const rssXml = existsSync(join(dist, 'rss.xml')) ? readFileSync(join(dist, 'rss.xml'), 'utf8') : '';
const sitemapXml = walk(dist, '.xml')
  .filter((file) => /sitemap.*\.xml$/.test(file))
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n');
const listItems = [...listHtml.matchAll(/<li\b[^>]*data-post-item[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0]);
const itemForSlug = (slug) =>
  listItems.find((item) => item.includes(`href="/gleanstep-site/blog/${slug}/"`)) ?? '';

check('两篇转载文章均非 draft，且进入列表/2026 归档/详情/RSS/sitemap', () => {
  for (const reprint of REPRINTS) {
    const file = contentFiles.find((f) => toPosixPath(f).endsWith(`/${reprint.slug}.mdx`));
    if (!file) throw new Error(`缺少文章源文件 ${reprint.slug}.mdx`);
    const source = contentSources.get(file);
    if (isDraftSource(source)) throw new Error(`${reprint.slug} 不应是 draft`);
    if (!getBlogTags(source).includes('转载')) throw new Error(`${reprint.slug} 标签应含「转载」`);

    const detailPath = join(dist, 'blog', reprint.slug, 'index.html');
    const detail = htmlByFile.get(detailPath) ?? '';
    if (!detail) throw new Error(`缺少详情页 dist/blog/${reprint.slug}/index.html`);
    if (!detail.includes(reprint.title)) throw new Error(`${reprint.slug} 详情页缺少标题`);
    if (!detail.includes(`datetime="${reprint.date}"`)) throw new Error(`${reprint.slug} 详情页日期不符`);

    if (!listHtml.includes(reprint.title)) throw new Error(`列表页缺少《${reprint.title}》`);
    if (!itemForSlug(reprint.slug)) throw new Error(`列表页缺少 ${reprint.slug} 条目`);

    if (!new RegExp(`<section[^>]*id="y-2026"[^>]*>`).test(listHtml)) throw new Error('缺少 2026 年份归档');
    const publishedCount = contentFiles.filter((f) => !isDraftSource(contentSources.get(f))).length;
    if (!listHtml.includes(`共 ${publishedCount} 篇`)) throw new Error(`列表页总数应为 ${publishedCount} 篇`);

    if (!rssXml.includes(reprint.title) || !rssXml.includes(`/gleanstep-site/blog/${reprint.slug}/`)) {
      throw new Error(`RSS 未包含 ${reprint.slug}`);
    }
    if (!sitemapXml.includes(`/gleanstep-site/blog/${reprint.slug}/`)) {
      throw new Error(`sitemap 未包含 ${reprint.slug}`);
    }
  }
});

check('列表页按时间倒序展示：第三篇 → 第二篇 → 首篇，且「转载」标签可筛出两篇', () => {
  const order = [REPRINTS[1].title, REPRINTS[0].title, 'Gleanstep 缘起'].map((t) => listHtml.indexOf(t));
  if (order.some((idx) => idx === -1)) throw new Error('列表页缺少某篇文章标题');
  if (!(order[0] < order[1] && order[1] < order[2])) {
    throw new Error(`列表页顺序应为 第三篇→第二篇→首篇，实际位置 ${order.join(', ')}`);
  }
  if (!/<button\b[^>]*data-filter-tag="转载"[^>]*>转载<\/button>/.test(listHtml)) {
    throw new Error('列表页标签筛选缺少「转载」按钮');
  }
  for (const reprint of REPRINTS) {
    const item = itemForSlug(reprint.slug);
    if (!/data-tags="[^"]*转载/.test(item) && !/data-tags="[^"]*&quot;转载&quot;/.test(item)) {
      throw new Error(`${reprint.slug} 列表条目的 data-tags 不含「转载」`);
    }
    if (!item.includes('data-post-reprint')) throw new Error(`${reprint.slug} 列表条目缺少转载标注/来源链接`);
  }
  if (!listHtml.includes('data-filter-tag="随笔"')) throw new Error('首篇「随笔」标签筛选不应受影响');
});

check('列表页与详情页均可见「转载」标注与原文来源链接（可点击、新窗口）', () => {
  for (const reprint of REPRINTS) {
    const linkRe = new RegExp(
      `<a\\b[^>]*href="${reprint.source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>`,
    );
    const detail = htmlByFile.get(join(dist, 'blog', reprint.slug, 'index.html')) ?? '';
    if (!linkRe.test(detail)) throw new Error(`${reprint.slug} 详情页缺少原文来源链接`);
    if (!detail.includes('转载声明') || !detail.includes(reprint.author)) {
      throw new Error(`${reprint.slug} 详情页缺少转载声明/作者`);
    }
    if (!detail.includes('#转载')) throw new Error(`${reprint.slug} 详情页缺少 #转载 标签`);

    const item = itemForSlug(reprint.slug);
    if (!item.includes('>转载<')) throw new Error(`${reprint.slug} 列表条目缺少「转载」标注`);
    if (!linkRe.test(item)) throw new Error(`${reprint.slug} 列表条目缺少原文来源链接`);
    if (!item.includes('原文来源')) throw new Error(`${reprint.slug} 列表条目来源链接文案不清晰`);

    if (!rssXml.includes(reprint.source) || !rssXml.includes('转载声明')) {
      throw new Error(`RSS 未包含 ${reprint.slug} 的转载声明/原文来源链接`);
    }
  }
});

check('第五篇转载《生产环境负载均衡与水平扩展》进入 2027 归档并排在列表首位', () => {
  const latest = REPRINTS[2];
  if (!new RegExp(`<section[^>]*id="y-2027"[^>]*>`).test(listHtml)) throw new Error('缺少 2027 年份归档');
  if (!/<button\b[^>]*data-filter-tag="负载均衡"[^>]*>负载均衡<\/button>/.test(listHtml)) {
    throw new Error('列表页标签筛选缺少「负载均衡」按钮');
  }
  if (!(listItems[0] ?? '').includes(`href="/gleanstep-site/blog/${latest.slug}/"`)) {
    throw new Error(`${latest.slug} 未排在列表首位`);
  }
});

// ---------- 通栏顶栏（全站统一） ----------
check('全站均有通栏顶栏且包含 logo/导航/GitHub/ThemeToggle', () => {
  for (const [file, html] of htmlByFile) {
    const header = html.match(headerRe)?.[0];
    if (!header) throw new Error(`${relative(dist, file)} 缺少 data-site-header`);
    const headerIdx = html.search(/<header\b[^>]*data-site-header/);
    const mainIdx = html.search(/<main\b/);
    if (mainIdx !== -1 && headerIdx > mainIdx) {
      throw new Error(`${relative(dist, file)} 顶栏不在主内容上方`);
    }
    for (const label of ['博客', '作品', '关于']) {
      if (!new RegExp(`<a\\b[^>]*>${label}</a>`).test(header)) {
        throw new Error(`${relative(dist, file)} 顶栏缺少栏目「${label}」`);
      }
    }
    if (!/href="[^"]*\/blog\/"/.test(header) || !/href="[^"]*\/projects\/"/.test(header) || !/href="[^"]*\/about\/"/.test(header)) {
      throw new Error(`${relative(dist, file)} 顶栏栏目链接不完整`);
    }
    if (/href="[^"]*\/tools\/"/.test(header) || /<a\b[^>]*class="[^"]*nav-link[^"]*"[^>]*>工具<\/a>/.test(header)) {
      throw new Error(`${relative(dist, file)} 顶栏应隐藏工具栏目`);
    }
    if (!header.includes('gleanstep-logo.svg') || !header.includes('gleanstep-logo-reverse.svg')) {
      throw new Error(`${relative(dist, file)} 顶栏缺少现有站点 logo`);
    }
    if (!/href="https:\/\/github\.com\/canvay"/.test(header)) {
      throw new Error(`${relative(dist, file)} 顶栏 GitHub 链接不是 https://github.com/canvay`);
    }
    if (/href="https:\/\/github\.com"/.test(html)) {
      throw new Error(`${relative(dist, file)} 仍有旧 https://github.com 链接`);
    }
    if (!/id="theme-toggle"/.test(header)) throw new Error(`${relative(dist, file)} 顶栏缺少 ThemeToggle`);
    const toggle = header.match(/<button\b[^>]*id="theme-toggle"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? '';
    if (!toggle) throw new Error(`${relative(dist, file)} ThemeToggle 不是 button`);
    if (stripTags(toggle) !== '') throw new Error(`${relative(dist, file)} ThemeToggle 不应带文字`);
  }
});

check('顶栏高度令牌：桌面 56–64px，移动端 48–52px', () => {
  const vals = [...css.matchAll(/--header-height:\s*(\d+)px/g)].map((m) => Number(m[1]));
  const desktop = vals.filter((v) => v >= 56 && v <= 64);
  const mobile = vals.filter((v) => v >= 48 && v <= 52);
  if (!desktop.length) throw new Error(`缺少桌面 56–64px 高度（找到 ${vals.join(', ') || '无'}）`);
  if (!mobile.length) throw new Error(`缺少移动端 48–52px 高度（找到 ${vals.join(', ') || '无'}）`);
  if (!/@media\s*\((?:max-width\s*:\s*767px|width\s*<=\s*767px)\)/.test(cssAll)) {
    throw new Error('缺少移动端断点 767px');
  }
});

check('顶栏为通栏（header 宽 100%）', () => {
  if (!/\.site-header[^{}]*\{[^}]*width:\s*100%/.test(cssAll)) throw new Error('顶栏缺少 width:100%');
});

// ---------- issue #24：全站顶栏始终吸顶 ----------
check('顶栏始终吸顶（sticky / top:0 / 局部半透明毛玻璃底）且祖先无 overflow 失效', () => {
  const rule = ruleBodies('.site-header').join(' ');
  if (!/position:\s*sticky/.test(rule)) throw new Error('顶栏缺少 position: sticky');
  if (!/top:\s*0(?:px)?(?:\s|;|$)/.test(rule)) throw new Error('顶栏缺少 top: 0');
  if (/background(?:-color)?:\s*transparent/.test(rule)) {
    throw new Error('吸顶顶栏背景不能透明（会与滚动正文重叠）');
  }
  if (!/background-color:\s*color-mix\(in srgb,\s*var\(--color-bg\)\s*88%,\s*transparent\)/.test(rule)) {
    throw new Error('吸顶顶栏应恢复局部半透明底 color-mix(--color-bg 88%, transparent)');
  }
  if (!/backdrop-filter:\s*blur\(12px\)/.test(rule)) throw new Error('吸顶顶栏缺少毛玻璃 backdrop-filter: blur(12px)');
  if (!/border-bottom:\s*1px solid/.test(rule)) throw new Error('吸顶顶栏缺少分隔线');
  for (const [file, html] of htmlByFile) {
    if (!/<body\b[^>]*>\s*<header\b[^>]*data-site-header/.test(html)) {
      throw new Error(`${relative(dist, file)} 顶栏不是 body 直接子元素（sticky 可能失效）`);
    }
  }
  for (const selector of ['body', 'html']) {
    const bodyRule = ruleBodies(selector).join(' ');
    if (/overflow(?:-[xy])?:\s*(?:hidden|auto|scroll)/.test(bodyRule)) {
      throw new Error(`${selector} 存在 overflow: hidden/auto/scroll，会令顶栏 sticky 失效`);
    }
  }
});

check('顶栏吸顶不遮挡锚点：列表页年份锚点与正文标题均留出顶栏高度补偿', () => {
  const yearGroup = ruleBodies('.year-group').join(' ');
  if (!/scroll-margin-top:\s*calc\(var\(--header-height\)/.test(yearGroup)) {
    throw new Error('列表页 .year-group 缺少基于 --header-height 的 scroll-margin-top');
  }
  const h2 = cssAll.match(/\.article-content[^{}]*\bh2\b[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/scroll-margin-top:\s*calc\(var\(--header-height\)/.test(h2)) {
    throw new Error('文章 h2 缺少 sticky 顶栏锚点补偿');
  }
});

const navLinksOf = (html) => {
  const header = html.match(headerRe)?.[0] ?? '';
  return [...header.matchAll(/<a\b[^>]*class="[^"]*\bnav-link\b[^"]*"[^>]*>[\s\S]*?<\/a>/g)].map((m) => ({
    tag: m[0],
    label: stripTags(m[0]),
    href: attr(m[0], 'href'),
    current: attr(m[0], 'aria-current'),
  }));
};

check('顶栏栏目为 首页/博客/作品/关于（隐藏工具），首页链接回首页且各页选中态正确', () => {
  const expectedByFile = (file) => {
    const rel = toPosixPath(relative(dist, file));
    if (rel === 'index.html') return '首页';
    if (rel.startsWith('blog/')) return '博客';
    if (rel.startsWith('projects/')) return '作品';
    if (rel.startsWith('about/')) return '关于';
    return null;
  };
  for (const [file, html] of htmlByFile) {
    const links = navLinksOf(html);
    const labels = links.map((l) => l.label);
    if (labels.join('/') !== '首页/博客/作品/关于') {
      throw new Error(`${relative(dist, file)} 顶栏栏目应为 首页/博客/作品/关于，实际：${labels.join('/')}`);
    }
    const home = links[0];
    if (!/^\/gleanstep-site\/?$/.test(home.href)) {
      throw new Error(`${relative(dist, file)}「首页」链接应指向站点首页（带 base），实际：${home.href}`);
    }
    const expected = expectedByFile(file);
    const selected = links.filter((l) => l.current === 'page').map((l) => l.label);
    if (expected === null) {
      if (selected.length !== 0) {
        throw new Error(`${relative(dist, file)} 导航隐藏页面不应有选中项，实际：${selected.join(',')}`);
      }
    } else if (selected.length !== 1 || selected[0] !== expected) {
      throw new Error(`${relative(dist, file)} 选中项应为「${expected}」，实际：${selected.join(',') || '无'}`);
    }
  }
  if (!/<nav\b[^>]*class="site-nav"[^>]*>[\s\S]*首页[\s\S]*博客[\s\S]*作品[\s\S]*关于[\s\S]*<\/nav>/.test(homeHeader)) {
    throw new Error('首页顶栏导航顺序应为 首页/博客/作品/关于');
  }
  if (/<a\b[^>]*class="[^"]*nav-link[^"]*"[^>]*>工具<\/a>/.test(homeHeader)) {
    throw new Error('首页顶栏导航应隐藏工具栏目');
  }
});

check('移动端 4 项顶栏导航做最小响应式适配（窄屏不挤压 logo 与右侧图标）', () => {
  const mobileHeader = ruleBodies('.site-header', mobileCss).join(' ');
  if (!/padding:\s*0\s+10px/.test(mobileHeader)) {
    throw new Error('移动端顶栏横向内边距应收紧为 10px');
  }
  const mobileNav = ruleBodies('.site-nav', mobileCss).join(' ');
  if (!/gap:\s*[4-6]px/.test(mobileNav)) {
    throw new Error('移动端顶栏导航间距应收紧到 4–6px');
  }
  const mobileLink = ruleBodies('.nav-link', mobileCss).join(' ');
  if (!/font-size:\s*(?:1[0-2](?:\.\d+)?)px/.test(mobileLink)) {
    throw new Error('移动端顶栏导航字号应不超过 12.5px');
  }
  const narrowMatch = cssAll.match(/@media\s*\((?:max-width:\s*359px|width\s*<=\s*359px)\)\s*\{([\s\S]*?\})\s*\}/);
  if (!narrowMatch || !/\.site-nav[^{}]*\{[^}]*gap:\s*4px/.test(narrowMatch[1])) {
    throw new Error('缺少 <360px 窄屏导航进一步收紧规则');
  }
});

// ---------- issue #24：详情页 h2/h3 目录（桌面右侧栏 sticky + 移动端折叠 details） ----------
const publishedDetailSlugs = contentFiles
  .filter((file) => !isDraftSource(contentSources.get(file)))
  .map((file) => toPosixPath(relative(contentDir, file)).replace(/\.mdx?$/, ''));
const detailHtmlOf = (slug) => htmlByFile.get(join(dist, 'blog', slug, 'index.html')) ?? '';

check('详情页目录结构：桌面侧栏 nav 移出正文流 + 移动端 <details> 默认收起位于标题下方', () => {
  for (const slug of publishedDetailSlugs) {
    const html = detailHtmlOf(slug);
    if (!html) throw new Error(`缺少详情页 ${slug}`);
    const sidebarIdx = html.indexOf('data-article-sidebar');
    const mobileIdx = html.indexOf('data-article-toc-mobile');
    const headerIdx = html.indexOf('article-header');
    const contentIdx = html.indexOf('data-article-content');
    const articleCloseIdx = html.indexOf('</article>');
    if (sidebarIdx === -1) throw new Error(`${slug} 缺少桌面侧栏 data-article-sidebar`);
    if (mobileIdx === -1) throw new Error(`${slug} 缺少移动端折叠目录 data-article-toc-mobile`);
    if (sidebarIdx < articleCloseIdx) throw new Error(`${slug} 桌面目录应移出正文 article 流放在右侧栏`);
    if (!(mobileIdx > headerIdx && mobileIdx < contentIdx)) {
      throw new Error(`${slug} 移动端折叠目录应位于文章标题下方、正文之前`);
    }
    const detailsTag = html.match(/<details\b[^>]*data-article-toc-mobile[^>]*>/)?.[0] ?? '';
    if (!detailsTag) throw new Error(`${slug} 缺少 <details> 折叠目录`);
    if (/\sopen(?:\s|=|>)/.test(detailsTag)) throw new Error(`${slug} 移动端 <details> 应默认收起（不应带 open）`);

    const sidebarBlock = html.slice(sidebarIdx, sidebarIdx + 12000);
    const mobileBlock = html.slice(mobileIdx, mobileIdx + 12000);
    for (const [label, block] of [['桌面侧栏', sidebarBlock], ['移动端折叠目录', mobileBlock]]) {
      if (!/toc-link/.test(block)) throw new Error(`${slug} ${label}缺少目录链接`);
      if (!/aria-label="文章目录"/.test(block)) throw new Error(`${slug} ${label}缺少目录 aria-label`);
    }
    const contentBlock = html.slice(contentIdx, articleCloseIdx);
    if (contentBlock.includes('data-article-toc')) throw new Error(`${slug} 目录不应再嵌在 article-content 正文流内`);
    for (const tocHref of [...sidebarBlock.matchAll(/href="#([^"]+)"/g)].map((m) => m[1])) {
      if (!contentBlock.includes(`id="${tocHref}"`)) {
        throw new Error(`${slug} 目录锚点 #${tocHref} 在正文中找不到对应标题`);
      }
    }
  }
});

check('详情页目录桌面右侧栏 sticky + 长目录可滚动，移动端折叠不占正文宽度', () => {
  const sidebarBase = ruleBodies('.article-sidebar', baseCssAll).join(' ');
  if (!/display:\s*none/.test(sidebarBase)) throw new Error('移动端/基础样式应隐藏桌面侧栏目录');
  const mobileBase = ruleBodies('.article-toc-mobile', baseCssAll).join(' ');
  if (/display:\s*none/.test(mobileBase)) throw new Error('基础样式不应隐藏移动端折叠目录');

  const shell = [...desktopTocCss.matchAll(/\.post-shell\[[^\]]*\]\.has-toc\s*\{([^}]*)\}/g)]
    .map((m) => m[1])
    .join(' ');
  if (!/display:\s*grid/.test(shell)) throw new Error('桌面详情页应为 grid 两栏布局');
  if (!/grid-template-columns:\s*minmax\(0,\s*760px\)\s+240px/.test(shell)) {
    throw new Error('桌面两栏应为正文列 + 240px 右侧目录栏');
  }
  if (!/gap:\s*(?:3[2-9]|4[0-8])px|column-gap:\s*(?:3[2-9]|4[0-8])px/.test(shell)) {
    throw new Error('正文与右侧目录间距应在 32–48px');
  }
  const sidebarDesktop = ruleBodies('.article-sidebar', desktopTocCss).join(' ');
  if (!/display:\s*block/.test(sidebarDesktop)) throw new Error('桌面应显示右侧栏目录');
  if (!/position:\s*sticky/.test(sidebarDesktop)) throw new Error('桌面右侧栏目录缺少 position: sticky');
  if (!/top:\s*calc\(var\(--header-height\)\s*\+\s*(?:2[4-9]|[3-9]\d)px\)/.test(sidebarDesktop)) {
    throw new Error('桌面右侧栏目录 top 应基于 --header-height 留出余量（≥ +24px）');
  }
  if (!/max-height:\s*calc\(100dvh\s*-\s*var\(--header-height\)\s*-/.test(sidebarDesktop)) {
    throw new Error('桌面右侧栏目录缺少 max-height 视口约束');
  }
  if (!/overflow-y:\s*auto/.test(sidebarDesktop)) throw new Error('长目录需要 overflow-y: auto 可滚动到底部');
  if (!/align-self:\s*start/.test(sidebarDesktop)) throw new Error('sticky 侧栏需要 align-self: start');
  const mobileDesktop = ruleBodies('.article-toc-mobile', desktopTocCss).join(' ');
  if (!/display:\s*none/.test(mobileDesktop)) throw new Error('桌面端应隐藏移动端折叠目录');

  for (const selector of ['.post-shell', '.post-article']) {
    const baseRule = ruleBodies(selector, baseCssAll).join(' ');
    if (/overflow(?:-[xy])?:\s*(?:hidden|auto|scroll)/.test(baseRule)) {
      throw new Error(`${selector} 不应设置 overflow，否则会令目录 sticky 失效`);
    }
  }
  const h3 = cssAll.match(/\.article-content[^{}]*\bh3\b[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/scroll-margin-top:\s*calc\(var\(--header-height\)/.test(h3)) {
    throw new Error('文章 h3 缺少 sticky 顶栏锚点补偿');
  }
});

check('骨架留白令牌 --page-gutter: clamp(48px, 6vw, 96px)', () => {
  if (!/--page-gutter:\s*clamp\(\s*48px\s*,\s*6vw\s*,\s*96px\s*\)/.test(css)) {
    throw new Error('缺少 --page-gutter: clamp(48px, 6vw, 96px)');
  }
});

// ---------- 首页左右分栏 ----------
check('首页存在左右分栏与占位画窗', () => {
  if (!home.includes('data-home-hero')) throw new Error('缺少 data-home-hero');
  if (!home.includes('data-home-left')) throw new Error('缺少 data-home-left');
  if (!home.includes('data-home-right')) throw new Error('缺少 data-home-right');
  if (!home.includes('data-diorama-stage')) throw new Error('缺少 data-diorama-stage');
});

check('桌面左栏 30% / min 320 / max 480，右栏画窗约 1.17:1', () => {
  const rule = cssAll.match(/\.home-left\[[^{}]*\{([^}]*)\}/)?.[1] ?? cssAll.match(/\.home-left[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/width:\s*30%/.test(rule)) throw new Error('左栏缺少 width:30%');
  if (!/min-width:\s*320px/.test(rule)) throw new Error('左栏缺少 min-width:320px');
  if (!/max-width:\s*480px/.test(rule)) throw new Error('左栏缺少 max-width:480px');
  const stageRule = cssAll.match(/\.diorama-stage\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/aspect-ratio:\s*1\.17(?:\s*\/\s*1)?/.test(stageRule)) throw new Error('右栏画窗缺少 aspect-ratio: 1.17/1');
});

check('左右栏无独立底色/边框/圆角/投影', () => {
  for (const hook of ['data-home-left', 'data-home-right']) {
    const tag = home.match(new RegExp(`<[^>]*${hook}[^>]*>`))?.[0] ?? '';
    const cls = attr(tag, 'class');
    if (/\b(bg-|border|rounded|shadow)/.test(cls)) throw new Error(`${hook} 不应带底色/边框/圆角/投影类：${cls}`);
  }
  const stageRule = cssAll.match(/\.diorama-stage\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (/background|border|border-radius|box-shadow/.test(stageRule)) {
    throw new Error('diorama-stage 应为无硬边框融画占位');
  }
});

check('移动端上下堆叠：画窗先、左栏后', () => {
  if (!/order:\s*1/.test(cssAll) || !/order:\s*2/.test(cssAll)) throw new Error('缺少移动端 order 堆叠规则');
  if (!/flex-direction:\s*column/.test(cssAll)) throw new Error('缺少移动端纵向堆叠');
});

// ---------- 左栏竖排与印章 ----------
check('左栏竖排：站名在右、tagline 在左，仅主句', () => {
  const cluster = home.match(/data-vertical-cluster[\s\S]*?<\/div>\s*<\/section>/)?.[0] ?? '';
  if (!/data-site-title[^>]*>拾阶</.test(cluster)) throw new Error('缺少站名「拾阶」');
  if (!/data-tagline[^>]*>大道三千，拾阶而上</.test(cluster)) throw new Error('缺少主句「大道三千，拾阶而上」');
  if (cluster.indexOf('data-site-title') > cluster.indexOf('data-tagline')) throw new Error('DOM 顺序应为站名在前（row-reverse 后在右）');
  if (!/flex-direction:\s*row-reverse/.test(cssAll)) throw new Error('竖排簇缺少 row-reverse（自右向左）');
  if (!/writing-mode:\s*vertical-rl/.test(cssAll)) throw new Error('缺少 writing-mode: vertical-rl');
  const taglineCount = (home.match(/大道三千，拾阶而上/g) ?? []).length;
  if (taglineCount < 1) throw new Error('主句未出现');
  for (const bad of ['typewriter', 'poetry', '诗词', '轮换']) {
    if (home.includes(bad)) throw new Error(`首页出现轮换/诗词相关内容：${bad}`);
  }
});

check('站名正下方复用 SealLink 放阴刻「拾阶之印」朱砂印章', () => {
  const seal = home.match(/<a\b[^>]*data-seal[^>]*>[\s\S]*?<\/a>/)?.[0] ?? '';
  if (!seal) throw new Error('首页未复用 SealLink（缺 data-seal）');
  for (const ch of '拾阶之印') {
    if (!seal.includes(`>${ch}<`)) throw new Error(`印章缺少四字印文「${ch}」`);
  }
  const fourChars = [...seal.matchAll(/<text\b[^>]*class="seal-char seal-char-four"[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]);
  if (fourChars.join('') !== '拾阶之印') throw new Error(`2×2 印文顺序不符（自右向左竖读）：${fourChars.join('')}`);
  if (!/aria-label="[^"]+"/.test(seal)) throw new Error('印章链接缺少 aria-label');
  if (!/<svg\b[^>]*aria-hidden="true"/.test(seal)) throw new Error('印章 SVG 缺少 aria-hidden="true"');
  if (!/href="[^"]*\/about\/"/.test(seal)) throw new Error('印章链接应指向关于页');
  const titleBlock = home.match(/class="title-block"[^>]*>[\s\S]*?<\/div>\s*<\/div>/)?.[0] ?? home.slice(home.indexOf('data-site-title'), home.indexOf('data-seal') + 50);
  if (!titleBlock.includes('data-site-title') || titleBlock.indexOf('data-site-title') > titleBlock.indexOf('data-seal')) {
    throw new Error('印章应位于站名之后（正下方）');
  }
  const faceRule = ruleBodies('.seal-face').join(' ');
  if (!/fill:\s*var\(--color-seal-bg\)/.test(faceRule)) throw new Error('印章底应为朱砂实底令牌 --color-seal-bg');
  const charRule = ruleBodies('.seal-char').join(' ');
  if (!/fill:\s*var\(--color-seal-fg\)/.test(charRule)) throw new Error('印章字应为米白色令牌 --color-seal-fg');
  const innerRule = ruleBodies('.seal-inner').join(' ');
  if (!/stroke:\s*var\(--color-seal-fg\)/.test(innerRule)) throw new Error('细内框应为反白令牌 --color-seal-fg');
  for (const [token, value] of [
    ['--color-seal-bg', '#b63b2c'],
    ['--color-seal-bg-dark', '#c94d3d'],
    ['--color-seal-fg', '#f6f2ea'],
    ['--color-seal-fg-dark', '#f0e8dc'],
  ]) {
    if (!new RegExp(`${token}:\\s*${value}`, 'i').test(css)) throw new Error(`缺少印章令牌 ${token}: ${value}`);
  }
  if (!/\.dark[^{}]*\{[^}]*--color-seal-bg:\s*var\(--color-seal-bg-dark\)/.test(css)) {
    throw new Error('暗色未覆盖 --color-seal-bg');
  }
  if (!/\.dark[^{}]*\{[^}]*--color-seal-fg:\s*var\(--color-seal-fg-dark\)/.test(css)) {
    throw new Error('暗色未覆盖 --color-seal-fg');
  }
});

check('左栏字号方案 B：站名与 tagline 主次拉开（桌面/移动端）', () => {
  const title = ruleBodies('.site-title', cssAll).join(' ');
  const tagline = ruleBodies('.tagline', cssAll).join(' ');
  const cluster = ruleBodies('.vertical-cluster', cssAll).join(' ');
  const titleBlock = ruleBodies('.title-block', cssAll).join(' ');
  for (const [name, body, expected] of [
    ['h1 font-size', title, /font-size:\s*clamp\(\s*58px\s*,\s*5\.8vw\s*,\s*84px\s*\)/],
    ['h1 letter-spacing', title, /letter-spacing:\s*0?\.12em/],
    ['h1 line-height', title, /line-height:\s*1\.06/],
    ['h1 font-weight', title, /font-weight:\s*400/],
    ['tagline font-size', tagline, /font-size:\s*clamp\(\s*16px\s*,\s*1\.35vw\s*,\s*19px\s*\)/],
    ['tagline letter-spacing', tagline, /letter-spacing:\s*0?\.18em/],
    ['tagline line-height', tagline, /line-height:\s*1\.45/],
    ['tagline font-weight', tagline, /font-weight:\s*400/],
    ['tagline 微下沉 0.35em', tagline, /margin:\s*0?\.35em\s+0\s+0/],
    ['站名↔tagline 28px', cluster, /gap:\s*28px/],
    ['站名↔印章 24px', titleBlock, /gap:\s*24px/],
  ]) {
    if (!expected.test(body)) throw new Error(`${name} 不符`);
  }
  const mobileTitle = ruleBodies('.site-title', mobileCss).join(' ');
  const mobileTagline = ruleBodies('.tagline', mobileCss).join(' ');
  const mobileCluster = ruleBodies('.vertical-cluster', mobileCss).join(' ');
  if (!/font-size:\s*clamp\(\s*48px\s*,\s*12vw\s*,\s*58px\s*\)/.test(mobileTitle)) {
    throw new Error('移动端 h1 应为 clamp(48px, 12vw, 58px)');
  }
  if (!/font-size:\s*16px/.test(mobileTagline)) throw new Error('移动端 tagline 应为 16px');
  if (!/gap:\s*20px/.test(mobileCluster)) throw new Error('移动端栏间距应为 20px');
});

check('印章 S2：48×48px / 44×44px 微残白文方印（内联 SVG 与交互）', () => {
  const seal = home.match(/<a\b[^>]*data-seal[^>]*>[\s\S]*?<\/a>/)?.[0] ?? '';
  const mark = ruleBodies('.seal-mark').join(' ');
  if (!/width:\s*48px/.test(mark) || !/height:\s*48px/.test(mark)) throw new Error('桌面印章应为 48×48px');
  if (/border-radius:\s*[1-9]|box-shadow:\s*(?!none)/.test(mark)) throw new Error('印章不得有圆角或投影');
  if (!/transform:\s*rotate\(-[345]deg\)/.test(mark)) throw new Error('印章常驻微倾斜应为 -3°～-5°');
  const mobileMark = ruleBodies('.seal-mark', mobileCss).join(' ');
  if (!/width:\s*44px/.test(mobileMark) || !/height:\s*44px/.test(mobileMark)) {
    throw new Error('移动端印章应为 44×44px（触控热区达标）');
  }
  if (!/<feTurbulence\b/.test(seal) || !/<filter\b/.test(seal)) throw new Error('缺少 feTurbulence 纸纹滤镜');
  if (!/class="seal-inner"[^>]*stroke-width="1"/.test(seal)) throw new Error('缺少 1px 反白细内框');
  if (!/class="seal-flywhite"/.test(seal)) throw new Error('缺少飞白点');
  const hover = cssAll.match(/\.seal-link\[[^\]]*\]:hover\s+\.seal-mark\[[^\]]*\][^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/transform:\s*rotate\(-[345]deg\)\s*translateY\(1px\)\s*scale\(0?\.96\)/.test(hover)) {
    throw new Error('悬停应在常驻倾斜基础上做 translateY(1px) scale(0.96) 落印反馈');
  }
  if (!/\.seal-mark[^{]*\{[^}]*transition:\s*none/.test(reducedMotionCss)
      || !/\.seal-link[^{]*\{[^}]*transform:\s*rotate\(-[345]deg\)/.test(reducedMotionCss)) {
    throw new Error('减动效未关闭印章位移/过渡');
  }
});

// ---------- issue #5：右栏 diorama 集成、透明融画与淡墨 HUD ----------
check('右栏接入 diorama 画布，HUD 仅加速/暂停且无重复印章', () => {
  const stage = home.match(/<div\b[^>]*data-diorama-stage[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
  if (!stage.includes('data-diorama-canvas')) throw new Error('画窗缺少 data-diorama-canvas');
  const hud = home.match(/<div\b[^>]*data-diorama-hud[^>]*>[\s\S]*?<\/div>/)?.[0] ?? '';
  const buttons = [...hud.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((m) => stripTags(m[1]));
  if (buttons.length !== 2) throw new Error(`HUD 应仅 2 个按钮，实际 ${buttons.length}`);
  if (!buttons.includes('按住加速') || !buttons.includes('暂停攀登')) {
    throw new Error(`HUD 按钮文案不符：${buttons.join('/')}`);
  }
  if (home.includes('夜 · 月色') || home.includes('btnTheme') || home.includes('class="seal"')) {
    throw new Error('首页仍残留 diorama 自带昼夜按钮或 .seal 卡片');
  }
  if ((home.match(/data-seal/g) ?? []).length !== 1) {
    throw new Error('全页应仅有左栏一枚「阶」印章');
  }
  if (!home.includes('按住以助力人物加速行进') || !home.includes('暂停或继续攀登')) {
    throw new Error('HUD 按钮缺少无障碍标签');
  }
});

check('淡墨操作提示与 HUD：亮/暗局部半透明底 + 毛玻璃，落位右下角', () => {
  const hudRule = cssAll.match(/\.diorama-hud\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/right:\s*12px/.test(hudRule) || !/bottom:\s*12px/.test(hudRule)) {
    throw new Error('HUD 未落位右下角');
  }
  const lightBgRe = /background:\s*(?:#f7f2e794|rgb\(\s*247\s+242\s+231\s*\/\s*0?\.58\s*\))/i;
  const darkBgRe = /background:\s*(?:#1019229e|rgb\(\s*16\s+25\s+34\s*\/\s*0?\.62\s*\))/i;
  const btnRule = ruleBodies('.diorama-hud-btn').join(' ');
  if (!lightBgRe.test(btnRule)) throw new Error('HUD 按钮应恢复亮态局部半透明底 rgb(247 242 231 / 0.58)');
  if (!/backdrop-filter:\s*blur\(6px\)/.test(btnRule)) throw new Error('HUD 按钮缺少 backdrop-filter: blur(6px)');
  const darkRule = cssAll.match(/\.dark\s+\.diorama-hud-btn\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!darkBgRe.test(darkRule)) throw new Error('暗色 HUD 应恢复局部半透明深墨底 rgb(16 25 34 / 0.62)');
  if (!/color:\s*var\(--color-night-fg-soft\)/.test(darkRule)) {
    throw new Error('暗色 HUD 应为浅灰字');
  }
  if (!/border-color:\s*#d9d4c7[0-9a-f]{2}/i.test(darkRule)) {
    throw new Error('暗色 HUD 应为浅灰描边');
  }
  const hintRule = ruleBodies('.diorama-hint').join(' ');
  if (!lightBgRe.test(hintRule)) throw new Error('diorama 操作提示应恢复亮态局部半透明底');
  if (!/backdrop-filter:\s*blur\(6px\)/.test(hintRule)) throw new Error('diorama 操作提示缺少 backdrop-filter: blur(6px)');
  const darkHint = cssAll.match(/\.dark\s+\.diorama-hint\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!darkBgRe.test(darkHint)) throw new Error('diorama 操作提示应恢复暗态局部半透明深墨底');
});

check('diorama 透明透出 InkCanvas，雾色对齐全站底色且昼夜跟随 ThemeToggle', () => {
  if (!/alpha:\s*true/.test(dioramaSrc) || !/setClearColor\(0x000000,\s*0\)/.test(dioramaSrc)) {
    throw new Error('WebGL 渲染器未启用透明背景');
  }
  if (/scene\.background/.test(dioramaSrc)) {
    throw new Error('diorama 场景不应设置不透明背景');
  }
  if (!/fog:\s*C\(0xF7F2E7\)/.test(dioramaSrc) || !/fog:\s*C\(0x101922\)/.test(dioramaSrc)) {
    throw new Error('雾色未对齐宣纸/夜行山色底色令牌');
  }
  if (!/classList\.contains\('dark'\)/.test(dioramaSrc) || !/new MutationObserver/.test(dioramaSrc)) {
    throw new Error('diorama 昼夜未跟随站内 ThemeToggle');
  }
  if (!/const PETAL_COUNT = 32/.test(dioramaSrc) || !/enableRotate = true/.test(dioramaSrc)) {
    throw new Error('diorama 未保留 32 片落瓣或拖拽旋转');
  }
  if (!/controls\.enableZoom = true/.test(dioramaSrc)
      || !/MIN_ZOOM = 0\.7/.test(dioramaSrc)
      || !/addEventListener\('wheel'/.test(dioramaSrc)) {
    throw new Error('diorama 未启用缩放与边界放行（滚轮缩放下限 0.7×，上限随内容动态使全景不切边）');
  }
  if (!/applyZoomBounds\(\)/.test(dioramaSrc)) {
    throw new Error('diorama 缺少 applyZoomBounds()');
  }
  const applyCount = (dioramaSrc.match(/applyZoomBounds\(\)/g) || []).length;
  if (applyCount < 3) {
    throw new Error('applyZoomBounds() 应在 animate、requestStaticRender、onResize 中各调用一次');
  }
  const dioramaChunk = jsFiles.find((f) => /immortal-mountain\..*\.js$/.test(f));
  if (!dioramaChunk) throw new Error('构建产物中缺少按需加载的 diorama 脚本块');
  if (!jsText.includes('MutationObserver') || !jsText.includes('attributeFilter:[')) {
    throw new Error('构建的 diorama 脚本缺少主题监听');
  }
});

check('顶栏导航靠右（logo 左，栏目与 GitHub/ThemeToggle 收拢右侧）', () => {
  const navRule = ruleBodies('.site-nav').join(' ');
  if (!/justify-content:\s*flex-end/.test(navRule)) throw new Error('顶栏栏目未靠右收拢');
  const actionsRule = ruleBodies('.site-actions').join(' ');
  if (!/border-left:\s*1px solid/.test(actionsRule)) throw new Error('导航与操作区缺少极淡分隔线');
});

check('diorama 常驻淡墨操作提示与底部小字（底2，无邮箱）', () => {
  const hint = home.match(/<div\b[^>]*data-diorama-hint[^>]*>[\s\S]*?<\/div>/)?.[0] ?? '';
  if (!hint.includes('拖拽旋转 · 滚轮缩放') || !hint.includes('单指旋转 · 双指缩放')) {
    throw new Error('操作提示缺少桌面/移动文案');
  }
  const hintRule = ruleBodies('.diorama-hint').join(' ');
  if (!/\.diorama-hint\[[^\]]*\]\.is-faded\s*\{[^}]*opacity:\s*0?\.35/.test(cssAll)) {
    throw new Error('提示缺少交互后淡出至 0.35 的规则');
  }
  if (!/transition:\s*opacity\s*0?\.45s/.test(hintRule)) throw new Error('提示淡出过渡不是 0.45s');
  if (!/\.diorama-hint[^{]*\{[^}]*transition:\s*none/.test(reducedMotionCss)) {
    throw new Error('减动效未兼容提示淡出');
  }
  const note = home.match(/<div\b[^>]*data-bottom-note[^>]*>[\s\S]*?<\/div>/)?.[0] ?? '';
  if (!note.includes('© 2026 拾阶') || !note.includes('慢笔记事，不问归期')) {
    throw new Error('底部小字内容不符（底2，无邮箱）');
  }
  const noteRule = ruleBodies('.home-bottom-note').join(' ');
  if (!/font-size:\s*11\.5px/.test(noteRule)) throw new Error('底部小字字号不是 11.5px');
  if (!/border-top:\s*1px solid color-mix\(in srgb,\s*var\(--color-fg\)\s*8%/.test(noteRule)) {
    throw new Error('底部小字上方细线不是 8% 透明');
  }
  const mNote = ruleBodies('.home-bottom-note', mobileCss).join(' ');
  if (!/flex-direction:\s*column/.test(mNote) || !/text-align:\s*center/.test(mNote)) {
    throw new Error('移动端底部小字未居中叠两行');
  }
});

// ---------- issue #6：移动端堆叠、11px 胶囊 HUD、静帧与单指拖拽 ----------
check('移动端画窗约 40%–45% 屏高（42vh）且站名/tagline 竖排', () => {
  const stageRule = mobileCss.match(/\.diorama-stage\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/height:\s*clamp\(\s*280px\s*,\s*42vh\s*,\s*400px\s*\)/.test(stageRule)) {
    throw new Error('移动端画窗高度应为 clamp(280px, 42vh, 400px)');
  }
  if (!/order:\s*1/.test(mobileCss) || !/order:\s*2/.test(mobileCss)) {
    throw new Error('移动端缺少先画窗后站名的 order 规则');
  }
  if (!/writing-mode:\s*vertical-rl/.test(cssAll)) throw new Error('站名/tagline 未保持竖排');
});

check('移动端 HUD 收敛为右下 11px 极简小胶囊', () => {
  const hudRule = mobileCss.match(/\.diorama-hud\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  const btnRule = mobileCss.match(/\.diorama-hud-btn\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/right:\s*10px/.test(hudRule) || !/bottom:\s*10px/.test(hudRule)) {
    throw new Error('移动端 HUD 未收敛至右下角');
  }
  if (!/font-size:\s*11px/.test(btnRule)) throw new Error('移动端 HUD 字号不是 11px');
  if (!/border-radius:\s*999px/.test(btnRule)) throw new Error('移动端 HUD 应为胶囊圆角');
});

check('静帧与减动效取山脚草地起步 fade=1 终态，少年保持 hero.scale = 0.40', () => {
  if (!/const FADE_IN_TIME = 0\.85/.test(dioramaSrc) || !/const STATIC_TIME = FADE_IN_TIME/.test(dioramaSrc)) {
    throw new Error('缺少 fade=1 静帧时刻常量');
  }
  if (!/hero\.scale\.setScalar\(0\.40\)/.test(dioramaSrc)) throw new Error('少年比例不是 hero.scale = 0.40');
  if (!/matchMedia\('\(prefers-reduced-motion: reduce\)'\)/.test(dioramaSrc)
      || !/matchMedia\('\(max-width: 767px\)'\)/.test(dioramaSrc)) {
    throw new Error('静帧未同时覆盖 prefers-reduced-motion 与移动端');
  }
  if (!/still \? 1 :/.test(dioramaSrc)) throw new Error('静帧未去掉半透明入场过渡');
});

check('移动端允许单指拖拽旋转 diorama', () => {
  if (!/ONE:\s*THREE\.TOUCH\.ROTATE/.test(dioramaSrc)
      || !/touchAction\s*=\s*'none'/.test(dioramaSrc)) {
    throw new Error('未启用单指拖拽旋转 diorama');
  }
});

// ---------- 亮暗底色令牌 ----------
check('暗色「夜行山色」底色统一为 #101922，亮暗令牌齐全', () => {
  if (!/--color-night-bg:\s*#101922/i.test(css)) throw new Error('缺少 --color-night-bg: #101922');
  if (!/--color-bg:\s*#f7f2e7/i.test(css)) throw new Error('缺少宣纸底色令牌 #f7f2e7');
  if (!/\.dark[^{}]*\{[^}]*--color-bg:\s*var\(--color-night-bg\)/.test(css)) {
    throw new Error('缺少 .dark 下 --color-bg 覆盖');
  }
  if (!/background-color:\s*var\(--color-bg\)/.test(css)) throw new Error('body 未使用 --color-bg');
});

// ---------- 网页大背景纯色 + 局部组件底色（#29 主人更正） ----------
check('网页整体大背景为单一纯色（无径向底纹/--bg-wash），局部底色恢复并亮暗双态', () => {
  if (/--bg-wash/.test(css)) throw new Error('应移除 --bg-wash 底纹令牌');
  if (/radial-gradient/.test(css)) throw new Error('网页大背景不应再使用径向底纹');
  const bodyRule = css.match(/(?:^|[{};])body\{([^}]*)\}/)?.[1] ?? '';
  if (!/background-color:\s*var\(--color-bg\)/.test(bodyRule)) throw new Error('body 大背景应为纯色 var(--color-bg)');
  if (/background-image:/.test(bodyRule)) throw new Error('body 不应叠加 background-image');
  if (/background(?:-color)?:\s*(?:color-mix\(|rgba?\()/.test(bodyRule)) {
    throw new Error('body 大背景不应半透明或分层');
  }
  if (!/--color-bg-2:\s*#efe7d5/i.test(css) || !/--color-night-bg-2:\s*#16222e/i.test(css)) {
    throw new Error('缺少局部底色令牌 --color-bg-2 / --color-night-bg-2');
  }
  if (!/\.dark[^{}]*\{[^}]*--color-bg-2:\s*var\(--color-night-bg-2\)/.test(css)) {
    throw new Error('暗色未覆盖局部底色令牌 --color-bg-2');
  }
  if (!/\.astro-code[^{}]*\{[^}]*background-color:\s*var\(--shiki-light-bg\)/.test(css)) {
    throw new Error('代码块应恢复 Shiki 亮态底色 var(--shiki-light-bg)');
  }
  if (!/:root\.dark\s+\.astro-code\s*\{[^}]*background-color:\s*var\(--shiki-dark-bg\)/.test(css)) {
    throw new Error('代码块应恢复 Shiki 暗态底色 var(--shiki-dark-bg)');
  }
  if (!/\.article-content[^{}]*:not\(pre\)\s*>\s*code[^{}]*\{[^}]*background:\s*color-mix\(in srgb,\s*var\(--color-fg\)\s*7%,\s*transparent\)/.test(cssAll)) {
    throw new Error('行内代码应恢复局部底色 color-mix(--color-fg 7%, transparent)');
  }
  if (!/\.article-toc-mobile[^{}]*\{[^}]*background-color:\s*color-mix\(in srgb,\s*var\(--color-bg-2\)\s*40%,\s*transparent\)/.test(cssAll)) {
    throw new Error('移动端目录应恢复局部底色 color-mix(--color-bg-2 40%, transparent)');
  }
});

// ---------- 字体（Issue #29 修订：文楷 + Intel One Mono） ----------
const lxgwFontFiles = fontFiles.filter((f) => /lxgw-wenkai-/.test(f));
const intelFontFiles = fontFiles.filter((f) => /intel-one-mono/.test(f));

check('产物包含文楷分片 + Intel One Mono 自托管 woff2 子集，每个 < 100KB', () => {
  if (!fontFiles.length) throw new Error('dist 中没有 .woff2');
  for (const file of fontFiles) {
    const buf = readFileSync(file);
    if (buf.subarray(0, 4).toString('ascii') !== 'wOF2') throw new Error(`${relative(dist, file)} 不是合法 woff2`);
    if (buf.length < 5_000) throw new Error(`${relative(dist, file)} 体积异常过小`);
    if (statSync(file).size >= 100 * 1024) {
      throw new Error(`${relative(dist, file)} 体积 ${statSync(file).size} 超过 100KB 目标`);
    }
  }
  if (lxgwFontFiles.length < 2) throw new Error(`霞鹜文楷应按页面拆成多个分片，实际 ${lxgwFontFiles.length} 个`);
  if (!intelFontFiles.some((f) => /intel-one-mono\./.test(f))) throw new Error('缺少 Intel One Mono 官方 woff2');
  if (fontFiles.some((f) => /eb-garamond|fira-code/.test(f))) throw new Error('dist 不应残留 EB Garamond / Fira Code 字体');
});

check('CSS 仅接入文楷与 Intel One Mono：@font-face / 字体栈 / Shiki 代码字体与度量对齐回退', () => {
  const faces = [...cssAll.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  const familyRe = (family) => new RegExp(`font-family:\\s*["']?${family}["']?\\s*;`);
  for (const family of ['LXGW WenKai', 'Intel One Mono']) {
    const familyFaces = faces.filter((body) => familyRe(family).test(body));
    if (!familyFaces.length) throw new Error(`缺少 ${family} @font-face`);
    for (const body of familyFaces) {
      if (!/font-display:\s*swap/.test(body)) throw new Error(`${family} @font-face 缺少 font-display: swap`);
      if (!/\.woff2/.test(body)) throw new Error(`${family} @font-face 未引用 woff2`);
    }
  }
  if (/EB Garamond|Fira Code/.test(cssAll)) throw new Error('CSS 不应残留 EB Garamond / Fira Code 口径');
  const lxgwFaces = faces.filter((body) => familyRe('LXGW WenKai').test(body));
  if (lxgwFaces.some((body) => !/unicode-range:/.test(body))) {
    throw new Error('文楷分片 @font-face 缺少 unicode-range');
  }
  const intelFaces = faces.filter((body) => familyRe('Intel One Mono').test(body));
  if (!intelFaces.length || intelFaces.some((body) => !/unicode-range:/.test(body))) {
    throw new Error('Intel One Mono @font-face 缺少 unicode-range');
  }
  for (const family of ['LXGW WenKai Fallback', 'Intel One Mono Fallback']) {
    const face = faces.find((body) => body.includes(family));
    if (!face) throw new Error(`缺少度量对齐回退字体 ${family}`);
    for (const prop of ['size-adjust', 'ascent-override', 'descent-override', 'line-gap-override']) {
      if (!new RegExp(`${prop}:\\s*[\\d.]+%`).test(face)) throw new Error(`${family} 缺少 ${prop}`);
    }
  }
  const stack = css.match(/--font-sans:\s*([^;}]+)/)?.[1] ?? '';
  if (!/^["']?LXGW WenKai["']?/.test(stack)) {
    throw new Error(`--font-sans 应以 LXGW WenKai 为主字体：${stack}`);
  }
  if (/EB Garamond|sans-serif|system-ui|-apple-system|Segoe UI/i.test(stack)) {
    throw new Error(`字体栈不应含独立英文字体或系统无衬线回退：${stack}`);
  }
  const mono = css.match(/--font-mono:\s*([^;}]+)/)?.[1] ?? '';
  if (!/^["']?Intel One Mono["']?/.test(mono)) throw new Error(`--font-mono 主字体不是 Intel One Mono：${mono}`);
  if (!/font-family:\s*var\(--font-sans\)/.test(css)) throw new Error('未将 --font-sans 应用到站点');
  if (!/\.astro-code[^{]*\{[^}]*font-family:\s*var\(--font-mono\)/.test(css)) {
    throw new Error('Shiki 代码块未接入 Intel One Mono 变量');
  }
  for (const selector of ['.year-link', '.post-date', '.year-heading', '.article-date']) {
    const re = new RegExp(`\\${selector}[^{}]*\\{[^}]*font-family:\\s*var\\(--font-sans\\)`);
    if (!re.test(css)) throw new Error(`${selector} 日期/数字应使用文楷（--font-sans）而非代码字体`);
  }
});

check('全站字体加载门禁：JS 等待期隐藏留白无动效、3 秒超时、无 JS 默认可见', () => {
  for (const [file, html] of htmlByFile) {
    const rel = toPosixPath(relative(dist, file));
    const head = html.match(/<head\b[^>]*>[\s\S]*?<\/head>/)?.[0] ?? '';
    if (!/classList\.add\('fonts-pending'\)/.test(head)) throw new Error(`${relative(dist, file)} head 缺少字体门禁类添加脚本`);
    if (!/FONT_GATE_TIMEOUT_MS\s*=\s*3000/.test(head)) throw new Error(`${relative(dist, file)} 字体门禁超时不是 3000ms`);
    if (!/classList\.add\('js'\)/.test(head)) throw new Error(`${relative(dist, file)} 缺少 js 可用标记`);
    if (!/<nav\b[^>]*data-font-gate/.test(html)) throw new Error(`${relative(dist, file)} 顶栏导航未纳入字体门禁`);
    if (!/<span\b[^>]*bottom-note-left[^>]*data-font-gate/.test(html)
        || !/<span\b[^>]*bottom-note-right[^>]*data-font-gate/.test(html)) {
      throw new Error(`${relative(dist, file)} 页脚落款未纳入字体门禁`);
    }
    if (rel === 'index.html') {
      if (!/<h1\b[^>]*data-site-title[^>]*data-font-gate/.test(html)
          || !/<p\b[^>]*data-tagline[^>]*data-font-gate/.test(html)) {
        throw new Error('首页左栏站名/tagline 未纳入字体门禁');
      }
    } else if (!/<main\b[^>]*data-font-gate/.test(html)) {
      throw new Error(`${relative(dist, file)} 正文未纳入字体门禁`);
    }
  }
  const pendingRule = css.match(/html\.fonts-pending\s+\[data-font-gate\]\s*\{([^}]*)\}/)?.[1] ?? '';
  if (!/visibility:\s*hidden/.test(pendingRule)) throw new Error('等待期文本未隐藏');
  if (/animation:|transition:|opacity:/.test(pendingRule)) throw new Error('等待期文本不应有占位动效或淡入');
  if (!/html\.fonts-pending \[data-font-gate\]\{visibility:hidden\}/.test(css)) {
    throw new Error('缺少仅 JS 生效的字体门禁隐藏规则（无 JS 时默认可见）');
  }
  if (/(?<!fonts-pending\s)\[data-font-gate\][^{}]*\{[^}]*visibility:\s*hidden/.test(css)) {
    throw new Error('存在不依赖 html.fonts-pending 的文本隐藏规则，破坏无 JS 兜底');
  }
  const seal = home.match(/<a\b[^>]*data-seal[^>]*>[\s\S]*?<\/a>/)?.[0] ?? '';
  if (!seal) throw new Error('首页缺少印章');
  if (seal.includes('data-font-gate')) throw new Error('印章不应纳入字体门禁（不受影响）');
  const allScriptText = `${jsText}\n${[...htmlByFile.values()]
    .flatMap((html) => [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]))
    .join('\n')}`;
  for (const needle of ['LXGW WenKai', 'Intel One Mono', 'loadingerror', 'fonts-pending']) {
    if (!allScriptText.includes(needle)) throw new Error(`字体门禁脚本缺少 ${needle}`);
  }
  if (/EB Garamond|Fira Code/.test(allScriptText)) {
    throw new Error('字体门禁脚本不应残留 EB Garamond / Fira Code 等待样本');
  }
});

// ---------- 字体字符覆盖（有 fontTools 时执行：校验文楷/Intel 子集） ----------
check('文楷分片覆盖构建产物与文章源用到的全部字符（含英文/数字基本拉丁）', () => {
  if (!lxgwFontFiles.length) throw new Error('无文楷字体文件');
  const allHtml = htmlFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
  const text = htmlToText(allHtml);
  const required = new Set();
  const addRequiredChars = (source) => {
    for (const ch of source) {
      if (!/\s/.test(ch)) required.add(ch);
    }
  };
  addRequiredChars(text);
  // 站点固定文案/中文标点也纳入覆盖要求（避免构建差异漏检）
  addRequiredChars('拾阶大道三千，拾阶而上博客作品关于少年登山画窗后续块接入切换明暗模式全站导航首页前往页印·');
  // 文章源文件（含草稿）的字符也须被字体覆盖，避免草稿未进构建 HTML 时缺字漏检
  for (const source of contentSources.values()) addRequiredChars(source);
  // 英文/数字统一由文楷呈现：基本拉丁（可打印 ASCII 非空白）全量纳入覆盖
  for (let cp = 0x21; cp <= 0x7e; cp++) required.add(String.fromCharCode(cp));
  const reqArr = [...required].sort();
  const py = findFontToolsPython();
  if (!py) return 'skip';
  const cmap = readWoffCmap(py, lxgwFontFiles);
  const missing = reqArr.filter((ch) => !cmap.has(ch.codePointAt(0)));
  if (missing.length) throw new Error(`文楷分片缺字：${missing.join('')}`);
});

check('Intel One Mono 子集覆盖基本拉丁字符与代码符号', () => {
  if (!intelFontFiles.length) throw new Error('无 Intel One Mono 字体文件');
  const py = findFontToolsPython();
  if (!py) return 'skip';
  const cmap = readWoffCmap(py, intelFontFiles);
  const missing = [];
  for (let cp = 0x21; cp <= 0x7e; cp++) {
    if (!cmap.has(cp)) missing.push(String.fromCharCode(cp));
  }
  if (missing.length) throw new Error(`Intel One Mono 子集缺基本拉丁字符：${missing.join('')}`);
});

// ---------- Issue #29：首页 diorama 局部加载动效 ----------
check('diorama 右栏局部加载：融画留白 + 极淡墨指示，HUD/场景就绪后仅 opacity 淡入 250ms', () => {
  for (const hook of ['data-diorama-root', 'data-diorama-live', 'data-diorama-canvas', 'data-diorama-loader', 'data-diorama-hud', 'data-diorama-hint']) {
    if (!home.includes(hook)) throw new Error(`首页缺少 ${hook}`);
  }
  if (!/<div\b[^>]*data-diorama-root[^>]*data-state="loading"/.test(home)) {
    throw new Error('diorama 初始状态应为 loading');
  }
  const liveBlock = home.match(/<div\b[^>]*data-diorama-live[^>]*>([\s\S]*?)<div\b[^>]*data-diorama-loader/)?.[1] ?? '';
  for (const hook of ['data-diorama-canvas', 'data-diorama-hud', 'data-diorama-hint']) {
    if (!liveBlock.includes(hook)) throw new Error(`${hook} 应位于 diorama-live 幕层内（就绪前统一隐藏）`);
  }
  const loaderRule = ruleBodies('.diorama-loader').join(' ');
  if (!/background:\s*(?:transparent|0 0|none)/.test(loaderRule)) throw new Error('加载占位应为融画留白（透明同底）');
  if (!/border:\s*0/.test(loaderRule) || !/border-radius:\s*0/.test(loaderRule) || !/box-shadow:\s*none/.test(loaderRule)) {
    throw new Error('加载占位不得有硬边框/圆角/投影（B2）');
  }
  if (!/\.diorama-root[^}]*\[data-state=(?:loading|['"]loading['"])\][^{]*\.diorama-loader[^{]*\{[^}]*display:\s*flex/.test(css)) {
    throw new Error('loading 状态应显示加载指示');
  }
  const liveRule = ruleBodies('.diorama-live').join(' ');
  if (!/visibility:\s*hidden/.test(liveRule)) throw new Error('场景与 HUD 就绪前应对焦点/辅助技术隐藏');
  if (!/opacity:\s*0/.test(liveRule)) throw new Error('场景与 HUD 就绪前应隐藏');
  if (!/pointer-events:\s*none/.test(liveRule)) throw new Error('场景与 HUD 就绪前不应可交互');
  if (!/transition:\s*opacity\s+(?:0?\.25s|250ms)/.test(liveRule)) {
    throw new Error('场景与 HUD 就绪淡入应为 200–300ms 仅 opacity 过渡');
  }
  if (/transform|animation/.test(liveRule)) throw new Error('场景与 HUD 就绪淡入只允许 opacity');
  if (!/\.diorama-root[^}]*\[data-state=ready\][^{]*\.diorama-live[^{]*\{[^}]*opacity:\s*1/.test(css)) {
    throw new Error('ready 状态应显示场景与 HUD');
  }
  if (!/\.diorama-root[^}]*\[data-state=ready\][^{]*\.diorama-live[^{]*\{[^}]*visibility:\s*visible/.test(css)) {
    throw new Error('ready 状态应恢复可见性');
  }
  if (!/\.diorama-loader-mark[^{]*\{[^}]*animation:/.test(css)) throw new Error('缺少极淡墨加载指示动画');
});

check('diorama 失败/超时/无 JS 回落 B6 静帧终态（内联 SVG，山/阶/少年完整，无破图空白）', () => {
  const fallback = home.match(/<div\b[^>]*data-diorama-fallback[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
  if (!fallback) throw new Error('缺少 data-diorama-fallback 静帧回落');
  for (const hook of ['data-fallback-mountain', 'data-fallback-steps', 'data-fallback-hero']) {
    if (!fallback.includes(hook)) throw new Error(`静帧回落缺少 ${hook}`);
  }
  if (!/<svg\b/.test(fallback)) throw new Error('静帧回落应为内联 SVG（不依赖外部图片）');
  if (/<img\b/.test(fallback)) throw new Error('静帧回落不得使用外部图片（避免破图）');
  if (!/\.diorama-root[^}]*\[data-state=fallback\][^{]*\.diorama-fallback[^{]*\{[^}]*display:\s*block/.test(css)) {
    throw new Error('fallback 状态应显示静帧终态');
  }
  if (!/html:not\(\.js\)\s+\.diorama-root[^{]*\.diorama-loader[^{]*\{[^}]*display:\s*none/.test(css)
      || !/html:not\(\.js\)\s+\.diorama-root[^{]*\.diorama-fallback[^{]*\{[^}]*display:\s*block/.test(css)) {
    throw new Error('无 JS 时应隐藏加载指示并显示 B6 静帧终态');
  }
  if (!/DIORAMA_LOAD_TIMEOUT_MS\s*=\s*8000/.test(home)) throw new Error('缺少 diorama 加载超时兜底');
  const controller = jsFiles.find((f) => /ImmortalDiorama\.astro/.test(f));
  if (!controller) throw new Error('缺少 diorama 按需加载控制器脚本');
  const controllerText = readFileSync(controller, 'utf8');
  if (!/import\(/.test(controllerText) || !/\.catch\(/.test(controllerText) || !/fail\(\)/.test(controllerText)) {
    throw new Error('diorama 加载失败应捕获并回落静帧终态');
  }
  if (!/__gleanstepDiorama/.test(home)) {
    throw new Error('缺少 diorama 就绪/失败状态接口');
  }
});

check('diorama 首帧符合 B6（fade=1、山/阶/少年完整，无半透明入场过渡）', () => {
  if (!/travelTime = STATIC_TIME;\s*updateHero\(travelTime, 0, isStaticFrame\(\)\)/.test(dioramaSrc)) {
    throw new Error('首帧应从 STATIC_TIME（fade=1 静帧终态）开始渲染，而非 u=0 半透明入场');
  }
  if (!/renderer\.render\(scene, camera\);\s*if \(!isStaticFrame\(\)\) startLoop\(\)/.test(dioramaSrc)) {
    throw new Error('首帧应同步渲染完整画面后再启动主循环');
  }
  if (!/btnPause\.querySelector\('\[data-hud-label\]'\)/.test(dioramaSrc)) {
    throw new Error('HUD 暂停文案更新应保留字体门禁标签节点');
  }
});

check('diorama 与字体门禁并行：互不阻塞，加载中切主题不重置加载流程', () => {
  if (/html\.fonts-pending[^{]*\[data-diorama-root\]/.test(css)) {
    throw new Error('diorama 不应被字体门禁隐藏/阻塞');
  }
  const gateCss = css.match(/html\.fonts-pending \[data-font-gate\]\s*\{[^}]*\}/)?.[0] ?? '';
  if (gateCss.includes('diorama-root')) throw new Error('字体门禁不应作用于 diorama 容器');
  if (!/root\.dataset\.state !== 'loading'/.test(home)) {
    throw new Error('diorama 状态机应只从 loading 迁移一次，主题切换不重跑加载');
  }
  const themeObserver = dioramaSrc.match(/syncTheme[\s\S]{0,400}MutationObserver/);
  if (!themeObserver) throw new Error('diorama 主题联动应仅同步颜色，不重置加载状态');
  for (const token of ['var(--color-fg-faint)', 'var(--color-fg-soft)', 'var(--color-ochre)', 'var(--color-qing)']) {
    if (!css.includes(token)) throw new Error(`diorama 占位/指示/HUD/回退缺少主题令牌 ${token}`);
  }
});

check('reduced-motion 与移动端静帧保留就绪门禁、取消淡入过渡', () => {
  if (!/\.diorama-live\[[^\]]*\]\s*\{[^}]*transition:\s*none/.test(mobileCss)) {
    throw new Error('移动端静帧应取消场景/HUD 淡入过渡');
  }
  if (!/\.diorama-live\[[^\]]*\]\s*\{[^}]*transition:\s*none/.test(reducedMotionCss)) {
    throw new Error('reduced-motion 应取消场景/HUD 淡入过渡');
  }
  if (!/\.diorama-loader-mark\[[^\]]*\]\s*\{[^}]*animation:\s*none/.test(reducedMotionCss)) {
    throw new Error('reduced-motion 应关闭加载指示动画');
  }
  if (!/\.diorama-root[^}]*\[data-state=loading\][^{]*\.diorama-loader/.test(css)
      || !/\.diorama-root[^}]*\[data-state=ready\][^{]*\.diorama-live/.test(css)) {
    throw new Error('reduced-motion/移动端仍应保留就绪门禁（ready 才显示）');
  }
  const mobileHud = mobileCss.match(/\.diorama-hud-btn\[[^\]]*\]\s*\{([^}]*)\}/)?.[1] ?? '';
  if (!/border-radius:\s*999px/.test(mobileHud) || !/font-size:\s*11px/.test(mobileHud)) {
    throw new Error('移动端 HUD 应保持右下极简小胶囊（B4）');
  }
});

// ---------- Issue #32：字体门禁性能红线（首屏 core 预加载/精简、首帧绘制后再跑 diorama） ----------
check('字体门禁关键路径：head 预加载文楷 core、门禁脚本先于 diorama、core 分片 <32KB', () => {
  const preload = home.match(/<link\b[^>]*rel="preload"[^>]*>/)?.[0] ?? '';
  if (!/as="font"/.test(preload) || !/type="font\/woff2"/.test(preload)) {
    throw new Error('首页 head 缺少字体 preload（as=font / type=font/woff2）');
  }
  if (!/crossorigin/.test(preload)) throw new Error('字体 preload 缺少 crossorigin（同源字体需匿名 CORS）');
  const coreHref = preload.match(/href="([^"]*lxgw-wenkai-core\.[^"]*\.woff2)"/)?.[1];
  if (!coreHref) throw new Error(`preload 应指向文楷 core 分片：${preload}`);
  if (!css.includes(coreHref)) throw new Error('CSS @font-face 未引用与 preload 相同的 core 分片');
  const head = home.match(/<head\b[^>]*>[\s\S]*?<\/head>/)?.[0] ?? '';
  const gateIdx = home.indexOf('loadingerror');
  const dioramaModuleIdx = home.search(/<script\b[^>]*src="[^"]*ImmortalDiorama/);
  if (!head.includes('loadingerror')) throw new Error('字体门禁模块脚本应位于 head');
  if (dioramaModuleIdx !== -1 && gateIdx > dioramaModuleIdx) {
    throw new Error('字体门禁脚本应先于 diorama 控制器执行，避免多等一轮脚本请求');
  }
  const controllerForGate = jsFiles.find((f) => /ImmortalDiorama\.astro/.test(f));
  const controllerCode = controllerForGate ? readFileSync(controllerForGate, 'utf8') : '';
  if (!/requestAnimationFrame\(/.test(controllerCode) || !/setTimeout\(/.test(controllerCode)) {
    throw new Error('diorama 应在首屏绘制后再执行 three.js（requestAnimationFrame + setTimeout）');
  }
  const coreFile = fontFiles.find((f) => /lxgw-wenkai-core\.[^/]*\.woff2$/.test(f));
  if (!coreFile) throw new Error('缺少文楷 core 分片');
  const coreSize = statSync(coreFile).size;
  if (coreSize >= 32 * 1024) {
    throw new Error(`文楷 core 分片应精简到 <32KB（当前 ${coreSize} 字节）`);
  }
});

check('文楷 core 分片覆盖首页全部用字与 HUD 动态文案（移动首页只下载 core 一个字体）', () => {
  const coreFile = fontFiles.find((f) => /lxgw-wenkai-core\.[^/]*\.woff2$/.test(f));
  if (!coreFile) throw new Error('缺少文楷 core 分片');
  const homeText = htmlToText(home);
  const homeRequired = new Set([...homeText].filter((ch) => !/\s/.test(ch)));
  for (const ch of '继续攀登暂停攀登') homeRequired.add(ch);
  for (let cp = 0x21; cp <= 0x7e; cp++) homeRequired.add(String.fromCharCode(cp));
  const py = findFontToolsPython();
  if (!py) return 'skip';
  const coreCmap = readWoffCmap(py, [coreFile]);
  const missing = [...homeRequired].filter((ch) => !coreCmap.has(ch.codePointAt(0)));
  if (missing.length) throw new Error(`core 分片未覆盖首页用字（移动首页会触发额外分片）：${missing.join('')}`);
});

// ---------- Issue #36：关于页 timeline + /projects 配图作品页（并入 #34 定稿简介与两作品入口） ----------
const ABOUT_BIO =
  '资深前端研发，10 年以上开发经验，现从事 AI 全栈开发。业务涉及 AI 平台、医疗健康与汽车服务。熟悉 React / TypeScript 与前端工程化，长期交付 PC 中后台、SaaS 系统及 H5 / 小程序 / React Native 跨端应用，曾任前端小组长，负责技术选型与团队管理；在 AI 全栈、IM 长连接与音视频稳定性治理方面也有持续积累。';
const PROJECT_LINKS = [
  { name: 'tvbox_coach', url: 'https://github.com/canvay/tvbox_coach', index: '01', asset: 'src/assets/projects/tvbox_coach.webp' },
  { name: 'tvbox_hub', url: 'https://github.com/canvay/tvbox_hub', index: '02', asset: 'src/assets/projects/tvbox_hub.webp' },
];
const aboutHtml = htmlByFile.get(join(dist, 'about/index.html')) ?? '';
const projectsHtml = htmlByFile.get(join(dist, 'projects/index.html')) ?? '';
const toolsHtml = htmlByFile.get(join(dist, 'tools/index.html')) ?? '';

check('关于页逐字展示修订稿简介，无占位文案与作品链接', () => {
  const bioMatch = aboutHtml.match(/<p\b[^>]*class="[^"]*about-bio[^"]*"[^>]*>[\s\S]*?<\/p>/)?.[0] ?? '';
  if (htmlToText(bioMatch).trim() !== ABOUT_BIO) throw new Error('关于页简介正文应与修订稿逐字一致');
  const aboutText = htmlToText(aboutHtml);
  if (aboutText.includes('关于页将在后续补充完整')) throw new Error('关于页仍残留占位文案');
  for (const { name } of PROJECT_LINKS) {
    if (aboutHtml.includes(name)) throw new Error(`关于页不应出现作品名 ${name}`);
  }
});

check('关于页 timeline：轴上刻线、等宽日期、四段经历倒序 + 教育专业小字行，不新增汉字', () => {
  const timeline = [
    { org: '上海九方智能云科技有限公司', date: '2026-08 至 2026-10', role: 'AI 全栈开发工程师' },
    { org: '平安健康互联网股份有限公司', date: '2019-05 至 2026-08', role: '前端开发工程师' },
    { org: '上海享途网络科技有限公司', date: '2016-03 至 2019-04', role: '前端开发工程师' },
    { org: '上海大学', date: '2009-09 至 2013-07', major: '信息与计算科学本科' },
  ];
  const timelineBlock = aboutHtml.match(/<ol\b[^>]*class="[^"]*timeline[^"]*"[^>]*>[\s\S]*?<\/ol>/)?.[0] ?? '';
  if (!timelineBlock) throw new Error('关于页缺少 timeline 列表');
  const items = [...timelineBlock.matchAll(/<li\b[^>]*class="[^"]*timeline-item[^"]*"[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0]);
  if (items.length !== timeline.length) throw new Error(`关于页 timeline 应为 ${timeline.length} 条，实际 ${items.length} 条`);
  const textOf = (item, cls) =>
    htmlToText(item.match(new RegExp(`<span\\b[^>]*class="[^"]*${cls}[^"]*"[^>]*>([\\s\\S]*?)<\\/span>`))?.[1] ?? '').trim();
  timeline.forEach((entry, i) => {
    const item = items[i];
    if (textOf(item, 'timeline-org') !== entry.org) {
      throw new Error(`关于页 timeline 第 ${i + 1} 条公司应为 ${entry.org}`);
    }
    if (textOf(item, 'timeline-date') !== entry.date) {
      throw new Error(`关于页 timeline 第 ${i + 1} 条日期应为 ${entry.date}`);
    }
    if (entry.role && textOf(item, 'timeline-role') !== entry.role) {
      throw new Error(`关于页 timeline 第 ${i + 1} 条职位应为 ${entry.role}`);
    }
    if (entry.major && textOf(item, 'timeline-major') !== entry.major) {
      throw new Error(`关于页 timeline 第 ${i + 1} 条专业应为 ${entry.major}`);
    }
    if (!entry.major && textOf(item, 'timeline-major')) {
      throw new Error(`关于页 timeline 第 ${i + 1} 条不应出现专业小字行`);
    }
  });
  if (!/<span\b[^>]*class="[^"]*timeline-org[^"]*"[^>]*>上海大学<\/span>\s*<span\b[^>]*class="[^"]*timeline-major[^"]*"[^>]*>信息与计算科学本科<\/span>/.test(items[3])) {
    throw new Error('教育条目应让专业另起一行');
  }
  const timelineRule = ruleBodies('.timeline').join(' ');
  if (!/border-left:\s*1px solid/.test(timelineRule)) throw new Error('timeline 缺少单侧 1px 竖轴');
  if (!/margin:\s*56px 0 0/.test(timelineRule)) throw new Error('简介与 timeline 间距应为 56px（48–64px）');
  const tickRule = cssAll.match(/\.timeline-item(?:\[[^\]]*\])?:before\s*\{([^}]*)\}/)?.[1] ?? '';
  if (!/width:\s*6px/.test(tickRule) || !/height:\s*1px/.test(tickRule)) {
    throw new Error('timeline 缺少 6px×1px 短横刻度');
  }
  const dateRule = ruleBodies('.timeline-date').join(' ');
  if (!/font-family:\s*var\(--font-mono\)/.test(dateRule)) throw new Error('timeline 日期应使用 Intel One Mono（var(--font-mono)）');
  if (!/font-size:\s*12\.5px/.test(dateRule)) throw new Error('timeline 日期字号应为 12.5px');
  if (!/color:\s*var\(--color-fg-faint\)/.test(dateRule)) throw new Error('timeline 日期应为淡墨');
  const majorRule = ruleBodies('.timeline-major').join(' ');
  if (!/font-size:\s*13px/.test(majorRule) || !/color:\s*var\(--color-fg-faint\)/.test(majorRule)) {
    throw new Error('教育专业应为 13px 淡墨小字行');
  }
  const aboutMain = aboutHtml.match(/<main\b[^>]*>[\s\S]*?<\/main>/)?.[0] ?? '';
  if (!/class="[^"]*\bmax-w-2xl\b/.test(aboutMain) || !/class="[^"]*\btext-left\b/.test(aboutMain)) {
    throw new Error('关于页应统一左对齐并使用 max-w-2xl');
  }
  const allowedHanSource = [
    ABOUT_BIO,
    ...timeline.flatMap((entry) => [entry.org, entry.date, entry.role ?? '', entry.major ?? '']),
    '我回到首页',
  ].join('');
  const allowedHan = new Set([...allowedHanSource].filter((ch) => /\p{Script=Han}/u.test(ch)));
  const extraHan = [...new Set([...htmlToText(aboutMain)].filter((ch) => /\p{Script=Han}/u.test(ch) && !allowedHan.has(ch)))];
  if (extraHan.length) throw new Error(`关于页不应新增汉字文案：${extraHan.join('')}`);
});

check('作品页仅展示 tvbox_coach 与 tvbox_hub 两个外部链接入口（序号在 a 外，↗ 由 a::after 输出）', () => {
  const anchors = [...projectsHtml.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]);
  const githubLinks = anchors.filter((tag) => /href="https:\/\/github\.com\/canvay\//.test(tag));
  if (githubLinks.length !== PROJECT_LINKS.length) {
    throw new Error(`作品页应仅有 ${PROJECT_LINKS.length} 个作品入口，实际 ${githubLinks.length} 个`);
  }
  for (const { name, url, index } of PROJECT_LINKS) {
    const link = githubLinks.find((tag) => attr(tag, 'href') === url);
    if (!link) throw new Error(`作品页缺少 ${name} 入口（${url}）`);
    if (attr(link, 'target') !== '_blank' || attr(link, 'rel') !== 'noopener noreferrer') {
      throw new Error(`作品页 ${name} 入口缺少新窗口安全属性`);
    }
    if (htmlToText(link).trim() !== name) throw new Error(`作品页 ${name} 入口名称文案不符`);
    const indexRe = new RegExp(`<span\\b[^>]*class="[^"]*project-index[^"]*"[^>]*aria-hidden="true"[^>]*>${index}</span>`);
    if (!indexRe.test(projectsHtml)) throw new Error(`作品页缺少 aria-hidden 序号 ${index}`);
    if (link.includes(`>${index}<`)) throw new Error(`序号 ${index} 不应位于 <a> 内`);
  }
  if (/↗/.test(htmlToText(projectsHtml))) throw new Error('外链箭头应仅由 a::after 输出，不应出现在正文 HTML');
  if (!/\.project-link(?:\[[^\]]*\])?:after\s*\{[^}]*content:\s*['"]↗['"]/.test(cssAll)) {
    throw new Error('作品页缺少 a::after 外链箭头');
  }
});

check('作品页视觉方向 A 样式：860px 版心、序号/缩略图/题签与响应式、悬停黛青、暗态滤镜', () => {
  const pageRule = ruleBodies('.projects-page').join(' ');
  if (!/max-width:\s*860px/.test(pageRule)) throw new Error('作品页版心应为 max-width: 860px');
  const titleRule = ruleBodies('.page-title').join(' ');
  if (!/font-size:\s*clamp\(28px,\s*3vw,\s*34px\)/.test(titleRule)) throw new Error('作品页 h1 字号应为 clamp(28px, 3vw, 34px)');
  if (!/font-weight:\s*400/.test(titleRule) || !/letter-spacing:\s*\.14em/.test(titleRule)) {
    throw new Error('作品页 h1 应为 400 / letter-spacing .14em');
  }
  const headRule = ruleBodies('.page-head').join(' ');
  if (!/border-bottom:\s*1px solid color-mix\(in srgb,\s*var\(--color-fg\)\s*12%,\s*transparent\)/.test(headRule)) {
    throw new Error('作品页页头下应为 12% 淡墨横线');
  }
  const rowRule = ruleBodies('.project-row').join(' ');
  if (!/grid-template-columns:\s*56px 200px minmax\(0,\s*1fr\)/.test(rowRule)) throw new Error('作品页行应为 56px 序号 + 200px 缩略图 + 题签');
  if (!/column-gap:\s*24px/.test(rowRule)) throw new Error('作品页行 column-gap 应为 24px');
  if (!/padding:\s*28px 0/.test(rowRule)) throw new Error('作品页行 padding 应为 28px 0');
  if (!/border-bottom:\s*1px solid color-mix\(in srgb,\s*var\(--color-fg\)\s*8%,\s*transparent\)/.test(rowRule)) {
    throw new Error('作品页行底线应为 8% 淡墨');
  }
  const indexRule = ruleBodies('.project-index').join(' ');
  if (!/font-family:\s*var\(--font-mono\)/.test(indexRule) || !/font-size:\s*12\.5px/.test(indexRule)) {
    throw new Error('作品页序号应为 Intel One Mono 12.5px');
  }
  const linkRule = ruleBodies('.project-link').join(' ');
  if (!/font-family:\s*var\(--font-mono\)/.test(linkRule) || !/font-size:\s*clamp\(22px,\s*2\.4vw,\s*26px\)/.test(linkRule)) {
    throw new Error('作品页仓库名应为 var(--font-mono) clamp(22px, 2.4vw, 26px)');
  }
  if (!/\.project-link(?:\[[^\]]*\])?:hover[^{]*\{[^}]*color:\s*var\(--color-qing\)/.test(cssAll)) {
    throw new Error('作品页 hover/focus 应使用黛青 --color-qing');
  }
  const projectsStyle = projectsHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';
  if (/var\(--color-accent\)/.test(projectsStyle)) {
    throw new Error('作品页不应使用朱砂 --color-accent');
  }
  if (!/:global\(\.dark\)|\.dark\s+\.project-thumb/.test(cssAll)) throw new Error('作品页缺少暗态图片滤镜');
  if (!/filter:\s*brightness\(\.88\)\s*saturate\(\.85\)/.test(cssAll)) {
    throw new Error('作品页暗态图片滤镜应为 brightness(.88) saturate(.85)');
  }
  const mobileRow = ruleBodies('.project-row', mobileCss).join(' ');
  if (!/grid-template-columns:\s*56px minmax\(0,\s*1fr\)/.test(mobileRow)) throw new Error('移动端作品行应折叠为两列');
  const mobileThumb = ruleBodies('.project-thumb', mobileCss).join(' ');
  if (!/max-width:\s*320px/.test(mobileThumb)) throw new Error('移动端缩略图 max-width 应为 320px');
  if (!/\.project-link[^{]*\{[^}]*transition:\s*none/.test(reducedMotionCss)
      || !/\.project-link[^{]*:after[^{]*\{[^}]*transform:\s*none/.test(reducedMotionCss)) {
    throw new Error('作品页缺少 reduced-motion 归零规则');
  }
});

check('作品页两张配图为站内 WebP，带 width/height、懒加载与异步解码，单张 ≤80KB', () => {
  const projectImgs = [...projectsHtml.matchAll(/<img\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => /\bclass="[^"]*project-thumb/.test(tag));
  if (projectImgs.length !== PROJECT_LINKS.length) {
    throw new Error(`作品页应有 ${PROJECT_LINKS.length} 张配图，实际 ${projectImgs.length} 张`);
  }
  const checked = new Set();
  const inspectDistImage = (url) => {
    if (!url.startsWith('/gleanstep-site/')) throw new Error(`配图应为站内路径（带 base），实际：${url}`);
    if (!/\.webp$/.test(url)) throw new Error(`配图应为 WebP，实际：${url}`);
    if (checked.has(url)) return;
    checked.add(url);
    const file = join(dist, url.slice('/gleanstep-site/'.length));
    if (!existsSync(file)) throw new Error(`dist 中缺少配图产物：${url}`);
    const buf = readFileSync(file);
    if (buf.subarray(0, 4).toString('ascii') !== 'RIFF' || buf.subarray(8, 12).toString('ascii') !== 'WEBP') {
      throw new Error(`配图不是合法 WebP：${url}`);
    }
    if (buf.length > 80 * 1024) throw new Error(`配图 ${url} 体积 ${buf.length} 字节超过 80KB`);
  };
  for (const tag of projectImgs) {
    if (attr(tag, 'alt') !== '') throw new Error('作品配图 alt 应为空字符串');
    if (Number(attr(tag, 'width')) <= 0 || Number(attr(tag, 'height')) <= 0) throw new Error('作品配图缺少显式 width/height');
    if (attr(tag, 'loading') !== 'lazy') throw new Error('作品配图应 loading="lazy"');
    if (attr(tag, 'decoding') !== 'async') throw new Error('作品配图应 decoding="async"');
    const src = attr(tag, 'src');
    inspectDistImage(src);
    const srcset = attr(tag, 'srcset');
    for (const part of srcset.split(',')) {
      const url = part.trim().split(/\s+/)[0];
      if (url) inspectDistImage(url);
    }
  }
  if (checked.size < 2) throw new Error('作品配图应输出 1x/2x 两档 WebP');
  for (const { asset } of PROJECT_LINKS) {
    const file = join(root, asset);
    if (!existsSync(file)) throw new Error(`缺少作品配图源文件 ${asset}`);
    const buf = readFileSync(file);
    if (buf.subarray(0, 4).toString('ascii') !== 'RIFF' || buf.subarray(8, 12).toString('ascii') !== 'WEBP') {
      throw new Error(`作品配图源文件不是 WebP：${asset}`);
    }
    if (buf.length > 80 * 1024) throw new Error(`作品配图源文件 ${asset} 体积 ${buf.length} 字节超过 80KB`);
  }
});

check('两个作品链接仅出现在作品页，关于页与其他页面均不包含', () => {
  for (const { url } of PROJECT_LINKS) {
    for (const [file, html] of htmlByFile) {
      const rel = toPosixPath(relative(dist, file));
      if (rel === 'projects/index.html') continue;
      if (html.includes(url)) throw new Error(`${rel} 不应出现作品链接 ${url}`);
    }
  }
});

check('旧工具页保留占位文案、不含作品入口，且已在导航隐藏', () => {
  const toolsText = htmlToText(toolsHtml);
  if (!toolsText.includes('工具页尚在规划')) throw new Error('旧工具页应恢复占位文案');
  if (!toolsText.includes('此处属于后续迭代(M4)')) throw new Error('旧工具页应保留 M4 迭代占位说明');
  for (const { name, url } of PROJECT_LINKS) {
    if (toolsHtml.includes(name) || toolsHtml.includes(url)) throw new Error(`旧工具页不应出现作品入口 ${name}`);
  }
  const toolsHeader = toolsHtml.match(headerRe)?.[0] ?? '';
  if (/href="[^"]*\/tools\/"/.test(toolsHeader)) throw new Error('工具页不应出现在导航中');
  if (/aria-current="page"/.test(toolsHeader)) throw new Error('隐藏的工具页不应有导航选中态');
});

// ---------- 输出 ----------
for (const name of checks) console.log(`  ✓ ${name}`);
for (const name of skipped) console.log(`  - ${name}（跳过：本机 Python 缺少 fontTools/brotli）`);
if (failures.length) {
  console.error(`\n${failures.length} 项验收检查未通过：`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(`\n${checks.length} 项验收检查通过${skipped.length ? `，${skipped.length} 项跳过` : ''}。`);
