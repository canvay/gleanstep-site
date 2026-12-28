import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const fontsDir = join(root, 'src/assets/fonts');
const fontFacesCss = readFileSync(join(root, 'src/styles/font-faces.css'), 'utf8');
const globalCss = readFileSync(join(root, 'src/styles/global.css'), 'utf8');
const allCss = `${fontFacesCss}\n${globalCss}`;

const subsets = readdirSync(fontsDir).filter((name) => name.endsWith('.woff2')).sort();

test('两字体子集均为合法 woff2，且每个子集体积 < 100KB', () => {
  assert.ok(subsets.length >= 3, `应至少包含文楷分片 + Intel One Mono，实际 ${subsets.join(', ')}`);
  for (const name of subsets) {
    const file = join(fontsDir, name);
    const buf = readFileSync(file);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'wOF2', `${name} 不是合法 woff2`);
    assert.ok(statSync(file).size < 100 * 1024, `${name} 体积 ${statSync(file).size} 超过 100KB 目标`);
  }
});

test('包含霞鹜文楷页面分片与 Intel One Mono 代码子集，已移除 EB Garamond / Fira Code', () => {
  assert.ok(subsets.filter((n) => n.startsWith('lxgw-wenkai-')).length >= 2, '文楷应按页面拆成多个 <100KB 分片');
  assert.ok(subsets.includes('intel-one-mono.woff2'), '缺少 Intel One Mono 官方 woff2');
  assert.equal(subsets.some((n) => /eb-garamond|fira-code/.test(n)), false, '不应残留 EB Garamond / Fira Code 子集');
  assert.equal(existsSync(join(fontsDir, 'lxgw-wenkai-subset.woff2')), false, '旧的单体文楷子集应被分片替换');
});

test('OFL 许可记录覆盖文楷与 Intel One Mono', () => {
  for (const name of ['OFL.txt', 'OFL-IntelOneMono.txt']) {
    const file = join(fontsDir, name);
    assert.equal(existsSync(file), true, `缺少许可文件 ${name}`);
    const text = readFileSync(file, 'utf8');
    assert.match(text, /SIL Open Font License/i, `${name} 不是 OFL 许可文本`);
  }
  assert.match(readFileSync(join(fontsDir, 'OFL-IntelOneMono.txt'), 'utf8'), /Intel One Mono/i);
  assert.equal(existsSync(join(fontsDir, 'OFL-EBGaramond.txt')), false, '应移除 EB Garamond 许可文件');
  assert.equal(existsSync(join(fontsDir, 'OFL-FiraCode.txt')), false, '应移除 Fira Code 许可文件');
});

test('@font-face 仅接入文楷与 Intel One Mono，Shiki 代码字体使用 Intel One Mono 变量', () => {
  for (const family of ['LXGW WenKai', 'Intel One Mono']) {
    const faces = [...fontFacesCss.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
    const familyFaces = faces.filter((body) => body.includes(`font-family: '${family}'`) || body.includes(`font-family: "${family}"`));
    assert.ok(familyFaces.length > 0, `缺少 ${family} @font-face`);
    for (const body of familyFaces) {
      assert.match(body, /font-display:\s*swap/, `${family} @font-face 缺少 font-display: swap`);
      assert.match(body, /\.woff2/, `${family} @font-face 未引用 woff2`);
    }
  }
  const lxgwFaces = [...fontFacesCss.matchAll(/@font-face\s*\{[^}]*font-family:\s*'LXGW WenKai'[^}]*\}/g)];
  assert.ok(lxgwFaces.length >= 2, '文楷应按字符分片声明多个 unicode-range @font-face');
  assert.ok(lxgwFaces.every((m) => /unicode-range:/.test(m[0])), '文楷分片缺少 unicode-range');
  assert.doesNotMatch(allCss, /EB Garamond|Fira Code/, 'CSS 不应残留 EB Garamond / Fira Code 口径');

  const sans = globalCss.match(/--font-sans:\s*([^;}]+)/)?.[1] ?? '';
  assert.match(sans, /^'LXGW WenKai'/, '--font-sans 应以 LXGW WenKai 开头（中英文/数字统一）');
  assert.doesNotMatch(sans, /EB Garamond|sans-serif|system-ui|-apple-system|Segoe UI/i, '字体栈不应含 EB Garamond 或系统无衬线');
  const mono = globalCss.match(/--font-mono:\s*([^;}]+)/)?.[1] ?? '';
  assert.match(mono, /^'Intel One Mono'/, '--font-mono 应以 Intel One Mono 开头');
  assert.match(allCss, /\.astro-code[^{]*\{[^}]*font-family:\s*var\(--font-mono\)/, 'Shiki 代码块未接入 Intel One Mono 变量');
});

test('回退字体使用 size-adjust / ascent-override / descent-override 对齐度量控制 CLS', () => {
  for (const family of ['LXGW WenKai Fallback', 'Intel One Mono Fallback']) {
    const face = [...allCss.matchAll(/@font-face\s*\{([^}]*)\}/g)]
      .map((m) => m[1])
      .find((body) => body.includes(`font-family: '${family}'`));
    assert.ok(face, `缺少度量对齐回退字体 ${family}`);
    assert.match(face, /size-adjust:\s*[\d.]+%/, `${family} 缺少 size-adjust`);
    assert.match(face, /ascent-override:\s*[\d.]+%/, `${family} 缺少 ascent-override`);
    assert.match(face, /descent-override:\s*[\d.]+%/, `${family} 缺少 descent-override`);
    assert.match(face, /font-display:\s*swap/, `${family} 缺少 font-display: swap`);
  }
});
