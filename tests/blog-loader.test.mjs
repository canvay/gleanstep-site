import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import {
  BLOG_CONTENT_GLOB,
  extractRawDate,
  isBlogContentFile,
  listBlogContentFiles,
  validateRawDate,
} from '../src/lib/blog-content.ts';

test('blog loader glob 同时匹配 .md 与 .mdx', () => {
  assert.equal(BLOG_CONTENT_GLOB, '**/*.{md,mdx}');
});

test('isBlogContentFile 识别 .md / .mdx 并排除其他扩展名', () => {
  for (const name of ['post.md', 'post.mdx', 'nested/入口.mdx', 'a.b.md']) {
    assert.equal(isBlogContentFile(name), true, `${name} 应识别`);
  }
  for (const name of ['post.txt', 'post.markdown', 'post.mdx.bak', 'post.md.js', 'postmdx', 'README']) {
    assert.equal(isBlogContentFile(name), false, `${name} 不应识别`);
  }
});

test('listBlogContentFiles 递归发现 .md 与 .mdx 并忽略其他文件', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gleanstep-blog-'));
  try {
    mkdirSync(join(dir, 'nested'));
    writeFileSync(join(dir, 'a.md'), '');
    writeFileSync(join(dir, 'b.mdx'), '');
    writeFileSync(join(dir, 'nested', 'c.mdx'), '');
    writeFileSync(join(dir, 'nested', 'd.md'), '');
    writeFileSync(join(dir, 'ignored.txt'), '');
    writeFileSync(join(dir, 'ignored.md.bak'), '');

    const files = await listBlogContentFiles(dir);

    assert.deepEqual(
      files.map((file) => relative(dir, file).split(sep).join('/')),
      ['a.md', 'b.mdx', 'nested/c.mdx', 'nested/d.md'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('listBlogContentFiles 目录不存在时返回空列表', async () => {
  const missing = join(tmpdir(), `gleanstep-blog-missing-${process.pid}-${Date.now()}`);
  assert.deepEqual(await listBlogContentFiles(missing), []);
});

test('原始 frontmatter date 预校验覆盖 .mdx（合法日期通过、非法日期报错）', () => {
  const validMdx = `---
title: MDX 文章
date: 2026-12-26
tags:
  - mdx
draft: false
---

import Note from '../components/Note.astro';

<Note />
`;
  assert.equal(extractRawDate(validMdx), '2026-12-26');
  assert.doesNotThrow(() => validateRawDate(validMdx, 'post.mdx'));

  const rolloverMdx = validMdx.replace('2026-12-26', '2026-02-30');
  assert.throws(
    () => validateRawDate(rolloverMdx, 'post.mdx'),
    /post\.mdx.*date 不是有效日期/,
  );

  const missingDate = `---\ntitle: 无日期\n---\n# x\n`;
  assert.equal(extractRawDate(missingDate), null);
  assert.doesNotThrow(() => validateRawDate(missingDate, 'no-date.mdx'));
});
