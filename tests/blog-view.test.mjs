import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXCERPT_MAX_LENGTH,
  buildExcerpt,
  buildToc,
  extractFirstParagraph,
  formatPostDate,
  formatPostMonthDay,
  getAdjacentPosts,
  stripMarkdown,
} from '../src/lib/blog-view.ts';

const post = (id, date, { draft = false } = {}) => ({
  id,
  data: { title: `文章 ${id}`, date: new Date(date), tags: [], draft },
});

test('stripMarkdown 去除常见 Markdown 标记并保留可读文本', () => {
  const source = [
    '# 标题',
    '',
    '**粗体** 与 *斜体*、~~删除~~、[链接](https://example.com) 和 ![示意图](cover.png)',
    '> 引用 `行内代码` 与 <span>HTML</span>',
    '- 列表项一',
    '1. 列表项二',
    '&amp; &lt;tag&gt; &quot;引号&quot;',
  ].join('\n');

  assert.equal(
    stripMarkdown(source),
    '标题 粗体 与 斜体、删除、链接 和 示意图 引用 行内代码 与 HTML 列表项一 列表项二 & <tag> "引号"',
  );
});

test('stripMarkdown 移除 frontmatter、围栏代码块与 MDX 导入导出', () => {
  const source = [
    '---',
    'title: 不应出现在导语',
    'tags: [随笔]',
    '---',
    '',
    'import Note from "../components/Note.astro";',
    'export const year = 2026;',
    '',
    '正文第一段。',
    '',
    '```ts',
    'const hidden = true;',
    '```',
    '',
    '正文第二段。',
  ].join('\n');

  assert.equal(stripMarkdown(source), '正文第一段。 正文第二段。');
});

test('extractFirstParagraph 优先取正文首段并跳过标题、导入、组件与代码块', () => {
  const source = [
    '---',
    'title: 测试',
    '---',
    '',
    'import Callout from "../components/Callout.astro";',
    'import { something } from "./x";',
    '',
    '## 节标题',
    '',
    '<Callout title="提示" />',
    '',
    '这是 **第一段** 正文，包含 [链接](https://example.com) 与 `行内代码`。',
    '',
    '这是第二段，不应被取到。',
    '',
    '```js',
    'console.log("code");',
    '```',
  ].join('\n');

  assert.equal(
    extractFirstParagraph(source),
    '这是 第一段 正文，包含 链接 与 行内代码。',
  );
});

test('extractFirstParagraph 跳过 MDX 花括号表达式与多行 JSX 块', () => {
  const source = [
    'export const meta = { a: 1 };',
    '',
    '{/* MDX 注释 */}',
    '',
    '<div className="fixture">',
    '  <span>组件内的文本</span>',
    '</div>',
    '',
    '真正的首段在这里。',
  ].join('\n');

  assert.equal(extractFirstParagraph(source), '真正的首段在这里。');
});

test('extractFirstParagraph 无正文段落时返回空字符串', () => {
  assert.equal(extractFirstParagraph(''), '');
  assert.equal(extractFirstParagraph('# 只有标题\n\n```\ncode\n```'), '');
});

test('buildExcerpt 优先取 description，并压成单行、超长截断加省略号', () => {
  assert.equal(
    buildExcerpt({ description: '  一段\n  多行  描述  ', body: '正文不应被取用。' }),
    '一段 多行 描述',
  );

  const long = '字'.repeat(EXCERPT_MAX_LENGTH + 5);
  const excerpt = buildExcerpt({ description: long });
  assert.equal(excerpt, '字'.repeat(EXCERPT_MAX_LENGTH) + '…');
  assert.equal(Array.from(excerpt).length, EXCERPT_MAX_LENGTH + 1);

  const exact = '字'.repeat(EXCERPT_MAX_LENGTH);
  assert.equal(buildExcerpt({ description: exact }), exact);
});

test('buildExcerpt 无 description 时取正文首段纯文本；无来源时返回空字符串', () => {
  assert.equal(
    buildExcerpt({
      description: '   ',
      body: '# 标题\n\n这是**首段**正文。\n\n第二段。',
    }),
    '这是首段正文。',
  );
  assert.equal(buildExcerpt({ body: '' }), '');
  assert.equal(buildExcerpt({}), '');
});

test('buildExcerpt 按码点截断，不切断代理对', () => {
  const long = '甲'.repeat(10) + '😀'.repeat(80);
  const excerpt = buildExcerpt({ description: long }, 12);
  assert.equal(excerpt, '甲'.repeat(10) + '😀' + '😀' + '…');
});

test('formatPostDate / formatPostMonthDay 以 UTC 输出稳定日期', () => {
  const date = new Date('2026-12-26T00:00:00.000Z');
  assert.equal(formatPostDate(date), '2026-12-26');
  assert.equal(formatPostMonthDay(date), '12-26');
  assert.equal(formatPostDate(new Date('2025-12-31T23:30:00.000Z')), '2025-12-31');
});

test('buildToc 仅保留 h2/h3 并按 h3 归属最近 h2 形成层级', () => {
  const headings = [
    { depth: 1, slug: 'title', text: '标题' },
    { depth: 2, slug: 'one', text: ' 第一节 ' },
    { depth: 3, slug: 'one-a', text: '小节 A' },
    { depth: 2, slug: 'two', text: '第二节' },
    { depth: 4, slug: 'deep', text: '太深' },
    { depth: 3, slug: 'two-a', text: '小节 B' },
    { depth: 2, slug: 'empty', text: '   ' },
  ];

  assert.deepEqual(buildToc(headings), [
    {
      depth: 2,
      slug: 'one',
      text: '第一节',
      children: [{ depth: 3, slug: 'one-a', text: '小节 A', children: [] }],
    },
    {
      depth: 2,
      slug: 'two',
      text: '第二节',
      children: [{ depth: 3, slug: 'two-a', text: '小节 B', children: [] }],
    },
  ]);
});

test('buildToc 在首个 h2 之前出现的 h3 作为顶层条目保留', () => {
  const toc = buildToc([
    { depth: 3, slug: 'lead', text: '引子' },
    { depth: 2, slug: 'body', text: '正文' },
  ]);

  assert.deepEqual(
    toc.map((item) => [item.depth, item.slug, item.children.map((c) => c.slug)]),
    [
      [3, 'lead', []],
      [2, 'body', []],
    ],
  );
});

test('buildToc 无 h2/h3 时返回空数组', () => {
  assert.deepEqual(buildToc([]), []);
  assert.deepEqual(buildToc([{ depth: 1, slug: 'x', text: 'x' }]), []);
});

test('getAdjacentPosts 按 date 倒序给出变更前后文章并排除草稿', () => {
  const posts = [
    post('newest', '2026-12-20T00:00:00.000Z'),
    post('secret-draft', '2026-11-01T00:00:00.000Z', { draft: true }),
    post('middle', '2025-08-21T00:00:00.000Z'),
    post('oldest', '2024-03-09T00:00:00.000Z'),
  ];

  const middle = getAdjacentPosts(posts, 'middle');
  assert.equal(middle.newer?.id, 'newest');
  assert.equal(middle.older?.id, 'oldest');

  const newest = getAdjacentPosts(posts, 'newest');
  assert.equal(newest.newer, null);
  assert.equal(newest.older?.id, 'middle');

  const oldest = getAdjacentPosts(posts, 'oldest');
  assert.equal(oldest.newer?.id, 'middle');
  assert.equal(oldest.older, null);
});

test('getAdjacentPosts 对草稿与不存在的 id 不返回导航', () => {
  const posts = [
    post('newest', '2026-12-20T00:00:00.000Z'),
    post('secret-draft', '2026-11-01T00:00:00.000Z', { draft: true }),
    post('oldest', '2024-03-09T00:00:00.000Z'),
  ];

  assert.deepEqual(getAdjacentPosts(posts, 'secret-draft'), { newer: null, older: null });
  assert.deepEqual(getAdjacentPosts(posts, 'missing'), { newer: null, older: null });
});

test('getAdjacentPosts 输入乱序时仍按 date 倒序计算', () => {
  const posts = [
    post('oldest', '2024-03-09T00:00:00.000Z'),
    post('newest', '2026-12-20T00:00:00.000Z'),
    post('middle', '2025-08-21T00:00:00.000Z'),
  ];

  const middle = getAdjacentPosts(posts, 'middle');
  assert.equal(middle.newer?.id, 'newest');
  assert.equal(middle.older?.id, 'oldest');
});
