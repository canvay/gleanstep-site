#!/usr/bin/env node
/**
 * Issue #4 + #5 验收检查：针对 `pnpm build` 产出的 dist/ 做可重复的静态检查。
 * 用法：pnpm build && pnpm test
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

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

const walk = (dir, ext) => {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path, ext));
    else if (entry.name.endsWith(ext)) out.push(path);
  }
  return out;
};

const htmlFiles = walk(dist, '.html').sort();
const cssFiles = walk(dist, '.css').sort();
const fontFiles = walk(dist, '.woff2').sort();
const jsFiles = walk(dist, '.js').sort();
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

console.log(`检查 ${htmlFiles.length} 个 HTML、${cssFiles.length} 个 CSS、${jsFiles.length} 个 JS、${fontFiles.length} 个 woff2`);

// ---------- 基础页面存在 ----------
check('产物包含首页与 blog/tools/about 页面', () => {
  for (const p of ['index.html', 'blog/index.html', 'tools/index.html', 'about/index.html']) {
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
    for (const label of ['博客', '工具', '关于']) {
      if (!new RegExp(`<a\\b[^>]*>${label}</a>`).test(header)) {
        throw new Error(`${relative(dist, file)} 顶栏缺少栏目「${label}」`);
      }
    }
    if (!/href="[^"]*\/blog\/"/.test(header) || !/href="[^"]*\/tools\/"/.test(header) || !/href="[^"]*\/about\/"/.test(header)) {
      throw new Error(`${relative(dist, file)} 顶栏栏目链接不完整`);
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

check('站名正下方复用 SealLink 放阴刻「阶」朱砂印章', () => {
  const seal = home.match(/<a\b[^>]*data-seal[^>]*>[\s\S]*?<\/a>/)?.[0] ?? '';
  if (!seal) throw new Error('首页未复用 SealLink（缺 data-seal）');
  if (!seal.includes('>阶<')) throw new Error('印章文字不是「阶」');
  if (!/href="[^"]*\/about\/"/.test(seal)) throw new Error('印章链接应指向关于页');
  const titleBlock = home.match(/class="title-block"[^>]*>[\s\S]*?<\/div>\s*<\/div>/)?.[0] ?? home.slice(home.indexOf('data-site-title'), home.indexOf('data-seal') + 50);
  if (!titleBlock.includes('data-site-title') || titleBlock.indexOf('data-site-title') > titleBlock.indexOf('data-seal')) {
    throw new Error('印章应位于站名之后（正下方）');
  }
  const markRule = cssAll.match(/\.seal-mark\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/background:\s*var\(--color-accent\)/.test(markRule)) throw new Error('印章底应为朱砂色');
  if (!/color:\s*var\(--color-seal-fg\)/.test(markRule)) throw new Error('印章字应为米白色');
  if (!/--color-seal-fg:\s*#f6f2ea/i.test(cssAll)) throw new Error('缺少米白印章字令牌 #f6f2ea');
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

check('淡墨 HUD 落位右下角，暗色态为半透明深墨底 + 浅灰字与描边', () => {
  const hudRule = cssAll.match(/\.diorama-hud\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/right:\s*12px/.test(hudRule) || !/bottom:\s*12px/.test(hudRule)) {
    throw new Error('HUD 未落位右下角');
  }
  const darkRule = cssAll.match(/\.dark\s+\.diorama-hud-btn\[[^{}]*\{([^}]*)\}/)?.[1] ?? '';
  if (!/background:\s*#101922[0-9a-f]{2}/i.test(darkRule)) {
    throw new Error('暗色 HUD 应为半透明深墨底');
  }
  if (!/color:\s*var\(--color-night-fg-soft\)/.test(darkRule)) {
    throw new Error('暗色 HUD 应为浅灰字');
  }
  if (!/border-color:\s*#d9d4c7[0-9a-f]{2}/i.test(darkRule)) {
    throw new Error('暗色 HUD 应为浅灰描边');
  }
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
  if (!/const PETAL_COUNT = 32/.test(dioramaSrc) || !/controls\.enableZoom = false/.test(dioramaSrc)) {
    throw new Error('diorama 未保留 32 片落瓣或轻转视角');
  }
  const dioramaChunk = jsFiles.find((f) => /immortal-mountain\..*\.js$/.test(f));
  if (!dioramaChunk) throw new Error('构建产物中缺少按需加载的 diorama 脚本块');
  if (!jsText.includes('MutationObserver') || !jsText.includes('attributeFilter:[')) {
    throw new Error('构建的 diorama 脚本缺少主题监听');
  }
});

// ---------- issue #6：移动端堆叠、11px 胶囊 HUD、静帧与单指拖拽 ----------
const mobileCss = [...cssAll.matchAll(/@media\s*\((?:max-width:\s*767px|width\s*<=\s*767px)\)\s*\{/g)]
  .map((m) => {
    let depth = 1, i = m.index + m[0].length;
    for (; i < cssAll.length && depth > 0; i++) {
      if (cssAll[i] === '{') depth++;
      else if (cssAll[i] === '}') depth--;
    }
    return cssAll.slice(m.index + m[0].length, i - 1);
  })
  .join('\n');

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

// ---------- 字体 ----------
const fontFile = fontFiles[0];
check('产物包含自托管 woff2 霞鹜文楷', () => {
  if (!fontFile) throw new Error('dist 中没有 .woff2');
  const buf = readFileSync(fontFile);
  if (buf.subarray(0, 4).toString('ascii') !== 'wOF2') throw new Error(`${relative(dist, fontFile)} 不是合法 woff2`);
  if (buf.length < 10_000) throw new Error('woff2 体积异常过小');
});

check('样式以 LXGW WenKai 为主字体且引用 woff2', () => {
  if (!/@font-face\s*\{[^}]*font-family:\s*['"]?LXGW WenKai['"]?/.test(css)) {
    throw new Error('缺少 LXGW WenKai @font-face');
  }
  if (!/@font-face\s*\{[^}]*src:\s*url\([^)]*\.woff2[^)]*\)/.test(css)) {
    throw new Error('@font-face 未引用 woff2');
  }
  const stack = css.match(/--font-sans:\s*([^;}]+)/)?.[1] ?? '';
  if (!/^['"]?LXGW WenKai['"]?/.test(stack)) throw new Error(`--font-sans 主字体不是 LXGW WenKai：${stack}`);
  if (/sans-serif|system-ui|-apple-system|Segoe UI/i.test(stack)) {
    throw new Error(`字体栈含系统无衬线回退：${stack}`);
  }
  if (!/font-family:\s*var\(--font-sans\)/.test(css)) throw new Error('未将 --font-sans 应用到站点');
});

// ---------- 字体字符覆盖（有 fontTools 时执行） ----------
check('woff2 覆盖构建产物实际用到的全部字符', () => {
  if (!fontFile) throw new Error('无字体文件');
  const allHtml = htmlFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
  const text = allHtml
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ');
  const required = new Set();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp > 0x7e && !/\s/.test(ch)) required.add(ch);
  }
  // 站点固定文案/中文标点也纳入覆盖要求（避免构建差异漏检）
  for (const ch of '拾阶大道三千，拾阶而上博客工具关于少年登山画窗后续块接入切换明暗模式全站导航首页前往页印·') required.add(ch);
  const reqArr = [...required].sort();
  const py = ['python', 'python3'].find((bin) => {
    const probe = spawnSync(bin, ['-c', 'import fontTools, brotli'], { encoding: 'utf8', env: process.env });
    return !probe.error && probe.status === 0;
  });
  if (!py) return 'skip';
  const pyArgs = [
    '-c',
    'import sys,json; from fontTools.ttLib import TTFont; f=TTFont(sys.argv[1]); print(json.dumps(sorted(f.getBestCmap().keys())))',
    fontFile,
  ];
  const res = spawnSync(py, pyArgs, { encoding: 'utf8', env: process.env });
  if (res.status !== 0) throw new Error(`fontTools 读取失败：${res.stderr?.trim()}`);
  const cmap = new Set(JSON.parse(res.stdout));
  const missing = reqArr.filter((ch) => !cmap.has(ch.codePointAt(0)));
  if (missing.length) throw new Error(`woff2 缺字：${missing.join('')}`);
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
