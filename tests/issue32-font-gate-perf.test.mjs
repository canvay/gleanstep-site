import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const subsetScript = readFileSync(join(root, 'scripts/subset-fonts.py'), 'utf8');
const baseLayout = readFileSync(join(root, 'src/layouts/BaseLayout.astro'), 'utf8');
const diorama = readFileSync(join(root, 'src/components/ImmortalDiorama.astro'), 'utf8');

test('字体子集脚本只保留实际需要的 OpenType 特性，避免 * 造成 core 分片膨胀', () => {
  assert.doesNotMatch(subsetScript, /--layout-features=\*/, '不应再使用 --layout-features=*');
  assert.match(subsetScript, /LAYOUT_FEATURES\s*=\s*["'][^"']*vert[^"']*["']/, '应保留竖排所需特性');
  assert.doesNotMatch(subsetScript, /LAYOUT_FEATURES\s*=\s*["'][^"']*fwid/, '未启用的排版特性不应纳入子集');
});

test('字体子集脚本将首页用字与 HUD 动态文案纳入 core，非文章内页单独分片', () => {
  assert.match(subsetScript, /DYNAMIC_COPY\s*=\s*[^\n]*继续/, 'HUD 暂停/继续切换文案应纳入 core，避免运行期触发额外分片');
  assert.match(subsetScript, /rel\s*==\s*["']index\.html["']/, '应单独识别首页');
  assert.match(subsetScript, /core_chars\s*\|=\s*cjk_chars\(text\)/, '首页用字应直接并入 core');
  assert.match(subsetScript, /pages_chars/, '非文章内页应拆分为独立分片，不全部挤进 core');
  assert.match(subsetScript, /len\(core_chars\)\s*>\s*MAX_GLYPHS_PER_CHUNK/, 'core 超出单分片上限应显式报错（保持可预加载的单个 core）');
});

test('BaseLayout 在 head 预加载文楷 core 分片（crossorigin + font/woff2）', () => {
  assert.match(baseLayout, /import\s+\w+\s+from\s+['"][^'"]*lxgw-wenkai-core\.woff2\?url['"]/, '应以 ?url 导入 core woff2');
  assert.match(
    baseLayout,
    /<link\s+[^>]*rel="preload"[^>]*as="font"[^>]*type="font\/woff2"[^>]*crossorigin[^>]*>/,
    'head 应包含带 crossorigin 的字体 preload',
  );
});

test('BaseLayout 字体门禁模块脚本位于 head（先于 body 内 diorama 控制器执行）', () => {
  const headEnd = baseLayout.indexOf('</head>');
  const gateScript = baseLayout.indexOf('buildFontLoadRequests');
  assert.ok(headEnd > 0 && gateScript > 0 && gateScript < headEnd, '字体门禁脚本应放在 head，模块延迟执行时无需等 diorama 控制器请求');
});

test('diorama 在首屏首次绘制后再执行 three.js，避免阻塞字体门禁解除后的文本绘制', () => {
  assert.match(diorama, /requestAnimationFrame\(\(\)\s*=>\s*window\.setTimeout\(loadDiorama,\s*0\)\)/, '应在首帧绘制后再启动 diorama 加载');
  assert.match(diorama, /import\(['"]\.\.\/scripts\/immortal-mountain\.js['"]\)/, '仍按需加载 diorama 脚本');
});
