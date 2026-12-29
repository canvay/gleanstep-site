import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FONT_SAMPLE,
  FONT_GATE_TIMEOUT_MS,
  buildFontLoadRequests,
  collectCodeSample,
  collectFontSample,
} from '../src/lib/font-gate.ts';

test('字体门禁超时阈值为 3 秒（#28 口径 3）', () => {
  assert.equal(FONT_GATE_TIMEOUT_MS, 3000);
});

test('collectFontSample 去重保留英文/数字与汉字，剔除空白并保持出现顺序', () => {
  const text = '拾阶 拾阶\nGleanstep 2026 · 大道，三千';
  assert.equal(collectFontSample(text), '拾阶Gleanstp206·大道，三千');
  assert.equal(collectFontSample('pure ascii 123'), 'pureasci123');
  assert.equal(collectFontSample(''), '');
  // 代理对（扩展区汉字/emoji）按码点保留一次
  assert.equal(collectFontSample('𠮷𠮷😀'), '𠮷😀');
});

test('collectCodeSample 去重并剔除空白，保留代码符号与注释字符', () => {
  assert.equal(collectCodeSample('const a = 1;\nconst a = 2;'), 'consta=1;2');
  assert.equal(collectCodeSample('  \n\t '), '');
});

test('buildFontLoadRequests 仅等待文楷与代码页的 Intel One Mono（无独立英文字体/斜体等待）', () => {
  const plain = buildFontLoadRequests({
    text: '博客 拾阶 2026',
    hasCode: false,
  });
  assert.deepEqual(plain, [
    { font: '400 16px "LXGW WenKai"', text: '博客拾阶206' },
  ]);

  const article = buildFontLoadRequests({
    text: '正文 拾阶',
    hasCode: true,
    codeText: 'const x = 1;\n// 注释',
  });
  assert.deepEqual(article, [
    { font: '400 16px "LXGW WenKai"', text: '正文拾阶' },
    { font: '400 16px "Intel One Mono"', text: 'constx=1;/注释' },
  ]);
  assert.equal(article.some((r) => r.font.includes('EB Garamond')), false);
  assert.equal(article.some((r) => r.font.includes('italic')), false);
  assert.equal(article.some((r) => r.font.includes('Fira')), false);
});

test('buildFontLoadRequests 为等宽正文（monoText）等待 Intel One Mono', () => {
  const requests = buildFontLoadRequests({
    text: '2026-08 至 2026-10',
    hasCode: false,
    monoText: '2026-08 至 2026-10',
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[1].font, '400 16px "Intel One Mono"');
  assert.equal(requests[1].text, '206-8至1');
});

test('buildFontLoadRequests 页面无文本时回退到默认文楷样本，代码块为空时不请求 Intel One Mono', () => {
  const requests = buildFontLoadRequests({ text: ' \n\t ', hasCode: true, codeText: ' \n ' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].font, '400 16px "LXGW WenKai"');
  assert.equal(requests[0].text, DEFAULT_FONT_SAMPLE);
  assert.match(requests[0].text, /[A-Za-z0-9]/);
  assert.equal(requests.some((r) => r.font.includes('Intel One Mono')), false);
});
