import test from 'node:test';
import assert from 'node:assert/strict';
import { getBlogTags, getDraftLeakMarkers, isDraftSource } from '../src/lib/blog-content.ts';

const mdx = ({ draft = 'true', title = '"Gleanstep 缘起"', description = '"给这座小站起名的那天。"' } = {}) => `---
title: ${title}
date: 2026-12-26
tags:
  - 缘起
draft: ${draft}
description: ${description}
---

## 起念

正文里出现 draft: true 不算 frontmatter。
`;

test('getDraftLeakMarkers 仅对 draft: true 返回泄漏标记，并去掉标题/导语两侧引号', () => {
  assert.deepEqual(getDraftLeakMarkers(mdx(), 'gleanstep-origin'), {
    slug: 'gleanstep-origin',
    title: 'Gleanstep 缘起',
    description: '给这座小站起名的那天。',
    tags: ['缘起'],
  });
});

test('getDraftLeakMarkers 对非草稿或缺 frontmatter 返回 null', () => {
  assert.equal(getDraftLeakMarkers(mdx({ draft: 'false' }), 'published'), null);
  assert.equal(getDraftLeakMarkers(mdx().replace(/^draft:.*\r?\n/m, ''), 'published'), null);
  assert.equal(getDraftLeakMarkers('# 没有 frontmatter 的正文\n\ndraft: true\n', 'plain'), null);
});

test('getDraftLeakMarkers 保留无引号标题/导语，缺失描述时为 null', () => {
  assert.deepEqual(
    getDraftLeakMarkers(mdx({ title: '无引号标题', description: '无引导语' }), 'raw'),
    { slug: 'raw', title: '无引号标题', description: '无引导语', tags: ['缘起'] },
  );
  assert.deepEqual(
    getDraftLeakMarkers(mdx().replace(/^description:.*\r?\n/m, ''), 'no-desc'),
    { slug: 'no-desc', title: 'Gleanstep 缘起', description: null, tags: ['缘起'] },
  );
});

test('getDraftLeakMarkers 兼容 BOM 与 CRLF frontmatter', () => {
  const source = `﻿${mdx().replace(/\n/g, '\r\n')}`;
  assert.deepEqual(getDraftLeakMarkers(source, 'crlf'), {
    slug: 'crlf',
    title: 'Gleanstep 缘起',
    description: '给这座小站起名的那天。',
    tags: ['缘起'],
  });
});

test('isDraftSource 仅把 frontmatter 的 draft: true 视为草稿', () => {
  assert.equal(isDraftSource(mdx()), true);
  assert.equal(isDraftSource(mdx({ draft: 'True' })), true);
  assert.equal(isDraftSource(mdx({ draft: 'false' })), false);
  assert.equal(isDraftSource(mdx().replace(/^draft:.*\r?\n/m, '')), false);
  assert.equal(isDraftSource('正文里的 draft: true 不算数'), false);
});

test('getBlogTags 支持块列表、行内数组与引号标签，缺省返回空数组', () => {
  assert.deepEqual(getBlogTags(mdx()), ['缘起']);
  assert.deepEqual(
    getBlogTags(mdx().replace(/tags:\r?\n  - 缘起/, "tags: ['随笔', \"站记\"]")),
    ['随笔', '站记'],
  );
  assert.deepEqual(getBlogTags(mdx().replace(/^tags:[\s\S]*?^draft:/m, 'draft:')), []);
  assert.deepEqual(getBlogTags('# 无 frontmatter'), []);
});
