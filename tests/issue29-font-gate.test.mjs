import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CJK_FONT_SAMPLE,
  FONT_GATE_TIMEOUT_MS,
  LATIN_FONT_SAMPLE,
  buildFontLoadRequests,
  collectCjkSample,
  collectCodeSample,
} from '../src/lib/font-gate.ts';

test('字体门禁超时阈值为 3 秒（#28 口径 3）', () => {
  assert.equal(FONT_GATE_TIMEOUT_MS, 3000);
});

test('collectCjkSample 只保留去重后的非 ASCII 非空白字符，并保持出现顺序', () => {
  const text = '拾阶 拾阶\nGleanstep 2026 · 大道，三千';
  assert.equal(collectCjkSample(text), '拾阶·大道，三千');
  assert.equal(collectCjkSample('pure ascii 123'), '');
  assert.equal(collectCjkSample(''), '');
  // 代理对（扩展区汉字/emoji）按码点保留一次
  assert.equal(collectCjkSample('𠮷𠮷😀'), '𠮷😀');
});

test('collectCodeSample 去重并剔除空白，保留代码符号与注释字符', () => {
  assert.equal(collectCodeSample('const a = 1;\nconst a = 2;'), 'consta=1;2');
  assert.equal(collectCodeSample('  \n\t '), '');
});

test('buildFontLoadRequests 覆盖三字体：文楷按页面汉字、EB Garamond 拉丁/数字、Fira Code 仅代码页', () => {
  const plain = buildFontLoadRequests({
    text: '博客 拾阶 2026',
    hasCode: false,
    hasItalic: false,
  });
  assert.deepEqual(plain, [
    { font: '400 16px "LXGW WenKai"', text: '博客拾阶' },
    { font: '400 16px "EB Garamond"', text: LATIN_FONT_SAMPLE },
  ]);

  const article = buildFontLoadRequests({
    text: '正文 拾阶',
    hasCode: true,
    codeText: 'const x = 1;\n// 注释',
    hasItalic: true,
  });
  assert.deepEqual(article, [
    { font: '400 16px "LXGW WenKai"', text: '正文拾阶' },
    { font: '400 16px "EB Garamond"', text: LATIN_FONT_SAMPLE },
    { font: 'italic 400 16px "EB Garamond"', text: LATIN_FONT_SAMPLE },
    { font: '400 16px "Fira Code"', text: 'constx=1;/注释' },
  ]);
});

test('buildFontLoadRequests 页面无汉字时回退到默认文楷样本，代码块为空时不请求 Fira Code', () => {
  const requests = buildFontLoadRequests({ text: 'only ascii', hasCode: true, codeText: ' \n ' });
  assert.equal(requests[0].text, CJK_FONT_SAMPLE);
  assert.equal(requests.some((r) => r.font.includes('Fira Code')), false);
  assert.equal(requests.some((r) => r.font.includes('italic')), false);
});
