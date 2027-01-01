import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { extractOriginalSourceUrl } from '../src/lib/blog-view.ts';
import { extractRawDate, getBlogTags, isDraftSource } from '../src/lib/blog-content.ts';
import {
  filterPostsByTag,
  getAllTags,
  groupPostsByYear,
  selectPublishedPosts,
} from '../src/lib/blog-core.ts';

const root = resolve(import.meta.dirname, '..');
const contentDir = join(root, 'src/content/blog');

const REPRINTS = [
  {
    slug: 'api-database-design',
    title: 'API 与数据库设计：从能跑的代码到可扩展的系统',
    date: '2026-12-27',
    author: 'Ritesh Roushan',
    source:
      'https://devxritesh.medium.com/api-database-design-from-code-that-works-to-systems-that-scale-675c567c23d9',
    sourcePublished: '2026-03-21',
  },
  {
    slug: 'caching-strategies-in-production',
    title: '生产环境缓存策略：我们如何让 API 快了 67 倍',
    date: '2026-12-28',
    author: 'Ritesh Roushan',
    source:
      'https://devxritesh.medium.com/caching-strategies-in-production-how-we-made-our-api-67x-faster-4e514e042e0f?sk=603645eb6dcc7d014a6a22115c17136a',
    sourcePublished: '2026-04-05',
  },
  {
    slug: 'message-queues-in-production',
    title: '生产环境消息队列：从同步地狱到异步天堂',
    date: '2026-12-31',
    author: 'Ritesh Roushan',
    source:
      'https://devxritesh.medium.com/message-queues-in-production-from-synchronous-hell-to-async-heaven-8c3bf084c907',
    sourcePublished: '2026-04-12',
  },
  {
    slug: 'load-balancing-horizontal-scaling-in-production',
    title: '生产环境负载均衡与水平扩展：从单台服务器到无限扩展',
    date: '2027-01-01',
    author: 'Ritesh Roushan',
    source:
      'https://devxritesh.medium.com/load-balancing-horizontal-scaling-in-production-from-one-server-to-unlimited-scale-2f6d211a939f?sk=a4e083b6313c4b190b0ac721f170b2ae',
    sourcePublished: '2026-04-19',
  },
];

const readPost = (slug) => readFileSync(join(contentDir, `${slug}.mdx`), 'utf8');

const frontmatterOf = (source) => /^(?:﻿)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)?.[1] ?? '';
const bodyOf = (source) => source.replace(/^(?:﻿)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
const fieldOf = (frontmatter, field) =>
  new RegExp(`^${field}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(frontmatter)?.[1]?.replace(/^"(.*)"$/, '$1') ?? null;

test('extractOriginalSourceUrl 从正文转载声明的「原文链接」提取来源 URL，非转载正文返回 null', () => {
  for (const reprint of REPRINTS) {
    const body = bodyOf(readPost(reprint.slug));
    assert.equal(extractOriginalSourceUrl(body), reprint.source);
    assert.equal(extractOriginalSourceUrl(`---\ntitle: x\n---\n${body}`), reprint.source);
  }
  assert.equal(extractOriginalSourceUrl('## 起念\n\n正文没有原文链接。'), null);
  assert.equal(extractOriginalSourceUrl('普通链接：[作者](https://example.com) 不是原文。'), null);
  assert.equal(extractOriginalSourceUrl(''), null);
});

test('第二、三篇转载文章入库：标题/日期/标签/作者/来源与原文字段齐全且非 draft', () => {
  for (const reprint of REPRINTS) {
    const file = join(contentDir, `${reprint.slug}.mdx`);
    assert.equal(existsSync(file), true, `缺少文章 ${reprint.slug}.mdx`);
    const source = readPost(reprint.slug);
    const fm = frontmatterOf(source);

    assert.equal(fieldOf(fm, 'title'), reprint.title);
    assert.equal(extractRawDate(source), reprint.date);
    assert.equal(isDraftSource(source), false);
    assert.equal(fieldOf(fm, 'author'), reprint.author);
    assert.equal(fieldOf(fm, 'source'), reprint.source);
    assert.equal(fieldOf(fm, 'sourcePublished'), reprint.sourcePublished);

    assert.ok(getBlogTags(source).includes('转载'), `${reprint.slug} 标签应含「转载」`);
    // 剪藏原文 published 仅作来源信息保留，不得替代本站发布日期
    assert.equal(/^published:/m.test(fm), false, '不得使用剪藏 published 作为本站 date');

    const body = bodyOf(source);
    assert.ok(body.includes('转载声明'), `${reprint.slug} 正文应有转载声明`);
    assert.ok(body.includes(reprint.author), `${reprint.slug} 正文应注明原作者`);
    const escapedSource = reprint.source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const markdownLinkRe = new RegExp(`\\[原文链接\\]\\(${escapedSource}\\)`, 'g');
    const htmlLinkRe = new RegExp(
      `<a\\b[^>]*href="${escapedSource}"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>原文链接</a>`,
      'g',
    );
    const linkCount = (body.match(markdownLinkRe) ?? []).length + (body.match(htmlLinkRe) ?? []).length;
    assert.ok(linkCount >= 2, `${reprint.slug} 正文开头与结尾均应有可点击原文链接`);
    assert.equal(body.includes('[['), false, `${reprint.slug} 不应残留 Obsidian wikilink`);
  }
});

test('排序/归档/标签筛选：两篇转载按发表先后成为第二、三篇，按时间倒序位于首篇之前', () => {
  const record = (slug, date, tags, draft = false) => ({
    id: slug,
    data: { title: slug, date: new Date(`${date}T00:00:00.000Z`), tags, draft },
  });
  const posts = [
    record('gleanstep-origin', '2026-12-26', ['随笔']),
    record(REPRINTS[0].slug, REPRINTS[0].date, ['转载', '系统设计', '后端']),
    record(REPRINTS[1].slug, REPRINTS[1].date, ['转载', '系统设计', '后端', '缓存']),
  ];

  assert.deepEqual(
    selectPublishedPosts(posts).map((p) => p.id),
    [REPRINTS[1].slug, REPRINTS[0].slug, 'gleanstep-origin'],
  );
  assert.deepEqual(
    filterPostsByTag(posts, '转载').map((p) => p.id),
    [REPRINTS[0].slug, REPRINTS[1].slug],
  );
  assert.ok(getAllTags(posts).includes('转载'));
  const groups = groupPostsByYear(posts);
  assert.deepEqual(
    groups.map((g) => [g.year, g.posts.map((p) => p.id)]),
    [[2026, [REPRINTS[1].slug, REPRINTS[0].slug, 'gleanstep-origin']]],
  );
});

test('第四篇转载《生产环境消息队列》标签、排序与 2026 归档', () => {
  const latest = REPRINTS[2];
  const source = readPost(latest.slug);
  const tags = getBlogTags(source);
  for (const tag of ['转载', '系统设计', '后端', '消息队列']) assert.ok(tags.includes(tag));
  assert.ok(source.includes('description: "转载 · '));

  const record = (slug, date, tags) => ({
    id: slug,
    data: { title: slug, date: new Date(`${date}T00:00:00.000Z`), tags },
  });
  const posts = [
    record('gleanstep-origin', '2026-12-26', ['随笔']),
    record('thoughts-on-language-learning', '2026-12-31', ['语言学习']),
    record(REPRINTS[0].slug, REPRINTS[0].date, ['转载', '系统设计', '后端']),
    record(REPRINTS[1].slug, REPRINTS[1].date, ['转载', '系统设计', '后端', '缓存']),
    record(latest.slug, latest.date, tags),
  ];
  assert.equal(selectPublishedPosts(posts)[0].id, latest.slug);
  assert.ok(filterPostsByTag(posts, '转载').map((p) => p.id).includes(latest.slug));
  assert.ok(filterPostsByTag(posts, '消息队列').map((p) => p.id).includes(latest.slug));
  assert.equal(groupPostsByYear(posts)[0].posts[0].id, latest.slug);
});

test('第五篇转载《生产环境负载均衡与水平扩展》标签、排序与 2027 归档', () => {
  const latest = REPRINTS[3];
  const source = readPost(latest.slug);
  const tags = getBlogTags(source);
  for (const tag of ['转载', '系统设计', '后端', '负载均衡']) assert.ok(tags.includes(tag));
  assert.ok(source.includes('description: "转载 · '));

  const record = (slug, date, tags) => ({
    id: slug,
    data: { title: slug, date: new Date(`${date}T00:00:00.000Z`), tags },
  });
  const posts = [
    record('gleanstep-origin', '2026-12-26', ['随笔']),
    record(REPRINTS[2].slug, REPRINTS[2].date, ['转载', '系统设计', '后端', '消息队列']),
    record(latest.slug, latest.date, tags),
  ];
  assert.equal(selectPublishedPosts(posts)[0].id, latest.slug);
  assert.ok(filterPostsByTag(posts, '转载').map((p) => p.id).includes(latest.slug));
  assert.ok(filterPostsByTag(posts, '负载均衡').map((p) => p.id).includes(latest.slug));
  assert.deepEqual(
    groupPostsByYear(posts).map((g) => [g.year, g.posts.map((p) => p.id)]),
    [[2027, [latest.slug]], [2026, [REPRINTS[2].slug, 'gleanstep-origin']]],
  );
});
