import test from 'node:test';
import assert from 'node:assert/strict';
import { blogSchema } from '../src/lib/blog-schema.ts';

const validFrontmatter = () => ({
  title: 'Gleanstep 缘起',
  date: '2026-12-26',
  tags: ['随笔', '站记'],
});

test('blog schema 接受完整字段并归一化日期', () => {
  const parsed = blogSchema.parse({
    ...validFrontmatter(),
    draft: true,
    description: '关于拾阶的第一篇札记',
  });

  assert.equal(parsed.title, 'Gleanstep 缘起');
  assert.ok(parsed.date instanceof Date);
  assert.equal(parsed.date.toISOString(), '2026-12-26T00:00:00.000Z');
  assert.deepEqual(parsed.tags, ['随笔', '站记']);
  assert.equal(parsed.draft, true);
  assert.equal(parsed.description, '关于拾阶的第一篇札记');
});

test('blog schema 的 draft 缺省为 false，description 可省略', () => {
  const parsed = blogSchema.parse(validFrontmatter());

  assert.equal(parsed.draft, false);
  assert.equal(parsed.description, undefined);
});

test('blog schema 接受 Date 实例作为 date', () => {
  const parsed = blogSchema.parse({
    ...validFrontmatter(),
    date: new Date('2026-01-02T03:04:05.000Z'),
  });

  assert.equal(parsed.date.toISOString(), '2026-01-02T03:04:05.000Z');
});

test('blog schema 缺必填字段时校验失败', () => {
  for (const field of ['title', 'date', 'tags']) {
    const input = validFrontmatter();
    delete input[field];
    assert.equal(blogSchema.safeParse(input).success, false, `缺少 ${field} 应失败`);
  }
});

test('blog schema 拒绝类型错误的字段', () => {
  const badInputs = [
    ['title 非字符串', { ...validFrontmatter(), title: 123 }],
    ['title 为空字符串', { ...validFrontmatter(), title: '' }],
    ['tags 不是数组', { ...validFrontmatter(), tags: '随笔' }],
    ['tags 数组含非字符串', { ...validFrontmatter(), tags: ['随笔', 42] }],
    ['draft 非布尔值', { ...validFrontmatter(), draft: 'true' }],
    ['description 非字符串', { ...validFrontmatter(), description: 7 }],
  ];

  for (const [label, input] of badInputs) {
    assert.equal(blogSchema.safeParse(input).success, false, `${label} 应失败`);
  }
});

test('blog schema 拒绝无效或非日期类型的 date', () => {
  const badDates = [undefined, null, '', 'not-a-date', true, 12345, {}, new Date('not-a-date')];

  for (const date of badDates) {
    const input = { ...validFrontmatter(), date };
    assert.equal(blogSchema.safeParse(input).success, false, `date=${String(date)} 应失败`);
  }
});
