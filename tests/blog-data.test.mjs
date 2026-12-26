import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBlogRepository,
  filterPostsByTag,
  getAllTags,
  groupPostsByYear,
  isPublished,
  selectPublishedPosts,
  sortPostsByDateDesc,
} from '../src/lib/blog-core.ts';

const post = (id, date, { draft = false, tags = [] } = {}) => ({
  id,
  data: {
    title: `文章 ${id}`,
    date: new Date(date),
    tags,
    draft,
  },
});

const samplePosts = () => [
  post('middle', '2025-06-01T00:00:00.000Z', { tags: ['随笔'] }),
  post('oldest', '2024-01-15T00:00:00.000Z', { tags: ['随笔', '旧事'] }),
  post('secret-draft', '2026-12-31T00:00:00.000Z', { draft: true, tags: ['草稿'] }),
  post('newest', '2026-12-26T00:00:00.000Z', { tags: ['随笔', '站记'] }),
  post('older-same-year', '2025-02-03T00:00:00.000Z', { tags: ['旧事'] }),
];

test('isPublished 仅排除 draft: true，缺省 draft 视为已发布', () => {
  assert.equal(isPublished({ data: { draft: true } }), false);
  assert.equal(isPublished({ data: { draft: false } }), true);
  assert.equal(isPublished({ data: {} }), true);
  assert.equal(isPublished({ data: { draft: undefined } }), true);
});

test('selectPublishedPosts 排除草稿并按 date 倒序，不改动输入数组', () => {
  const input = samplePosts();
  const snapshot = input.map((p) => p.id);

  const result = selectPublishedPosts(input);

  assert.deepEqual(result.map((p) => p.id), [
    'newest',
    'middle',
    'older-same-year',
    'oldest',
  ]);
  assert.deepEqual(input.map((p) => p.id), snapshot);
  assert.equal(result.some((p) => p.data.draft), false);
});

test('sortPostsByDateDesc 同日文章按 id 稳定排序', () => {
  const sameDay = [
    post('b', '2026-12-26T00:00:00.000Z'),
    post('a', '2026-12-26T00:00:00.000Z'),
    post('c', '2026-12-26T00:00:00.000Z'),
  ];

  assert.deepEqual(sortPostsByDateDesc(sameDay).map((p) => p.id), ['a', 'b', 'c']);
});

test('createBlogRepository 默认只返回已发布文章并保持倒序', async () => {
  const repository = createBlogRepository(async () => samplePosts());

  const posts = await repository.getPublishedPosts();

  assert.deepEqual(posts.map((p) => p.id), [
    'newest',
    'middle',
    'older-same-year',
    'oldest',
  ]);
  assert.equal(posts.some((p) => p.id === 'secret-draft'), false);
});

test('createBlogRepository.getPostBySlug 仅返回已发布文章，草稿按不存在处理', async () => {
  const repository = createBlogRepository(async () => samplePosts());

  assert.equal((await repository.getPostBySlug('newest'))?.id, 'newest');
  assert.equal(await repository.getPostBySlug('secret-draft'), undefined);
  assert.equal(await repository.getPostBySlug('missing'), undefined);
});

test('groupPostsByYear 按年倒序分组、组内按 date 倒序，并默认排除草稿', () => {
  const groups = groupPostsByYear(samplePosts());

  assert.deepEqual(
    groups.map((g) => [g.year, g.posts.map((p) => p.id)]),
    [
      [2026, ['newest']],
      [2025, ['middle', 'older-same-year']],
      [2024, ['oldest']],
    ],
  );
});

test('groupPostsByYear 使用 UTC 年份，避免时区把跨年日期分错组', () => {
  const crossYear = [post('utc-new-year-eve', '2025-12-31T23:30:00.000Z')];

  const groups = groupPostsByYear(crossYear);

  assert.equal(groups.length, 1);
  assert.equal(groups[0].year, 2025);
});

test('getAllTags 汇总去重标签，filterPostsByTag 按标签筛选，均默认排除草稿且不改动输入', () => {
  const input = samplePosts();

  assert.deepEqual(getAllTags(input), ['旧事', '站记', '随笔']);
  assert.deepEqual(
    filterPostsByTag(input, '旧事').map((p) => p.id),
    ['oldest', 'older-same-year'],
  );
  assert.deepEqual(
    filterPostsByTag(selectPublishedPosts(input), '旧事').map((p) => p.id),
    ['older-same-year', 'oldest'],
  );
  assert.deepEqual(filterPostsByTag(input, '草稿'), []);
  assert.deepEqual(filterPostsByTag(input, '不存在'), []);
  assert.equal(input.length, 5);
});
