/**
 * 博客展示层的纯逻辑（不依赖 astro:content，可直接被 Node 测试）：
 * 列表导语（description 优先，回退正文首段去 Markdown）、日期格式、目录过滤与上下篇。
 */
import { selectPublishedPosts } from './blog-core.ts';

export const EXCERPT_MAX_LENGTH = 64;

export interface ExcerptSource {
  description?: string;
  body?: string;
}

export interface TocHeadingInput {
  depth: number;
  slug: string;
  text: string;
}

export interface TocHeading {
  depth: 2 | 3;
  slug: string;
  text: string;
  children: TocHeading[];
}

type NavigablePost = { id: string; data: { date: Date; draft?: boolean } };

const FRONTMATTER_RE = /^(?:﻿)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
const FENCE_OPEN_RE = /^[ \t]*(```|~~~)/;
const MDX_MODULE_RE = /^\s*(?:import|export)\b/;
const HEADING_RE = /^\s{0,3}#{1,6}\s+/;
const THEMATIC_BREAK_RE = /^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
};

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (match, name: string) => {
      const key = name.toLowerCase();
      return key === 'amp' ? match : (NAMED_ENTITIES[key] ?? match);
    })
    .replace(/&amp;/gi, '&');
}

function stripInlineMarkdown(line: string): string {
  return line
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<((?:https?|mailto):[^>\s]+)>/gi, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/(\*\*\*|\*\*|\*|~~|___|__|_)/g, '');
}

function stripLineDecorations(line: string): string {
  return line
    .replace(/^\s*(?:>\s?)+/, '')
    .replace(HEADING_RE, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');
}

/** 将 Markdown/MDX 正文转为单行纯文本（去 frontmatter、代码块、MDX 模块语句与常见标记） */
export function stripMarkdown(markdown: string): string {
  const source = markdown.replace(/^﻿/, '').replace(FRONTMATTER_RE, '');
  const lines = source.split(/\r?\n/);
  const parts: string[] = [];
  let inFence = false;

  for (const rawLine of lines) {
    if (FENCE_OPEN_RE.test(rawLine)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (MDX_MODULE_RE.test(rawLine)) continue;
    if (THEMATIC_BREAK_RE.test(rawLine)) continue;

    const text = stripInlineMarkdown(stripLineDecorations(rawLine)).replace(/\s+/g, ' ').trim();
    if (text) parts.push(text);
  }

  return decodeEntities(parts.join(' ')).replace(/\s+/g, ' ').trim();
}

/**
 * 提取正文首段纯文本：跳过 frontmatter、import/export、标题、代码块、
 * 独立成行的 JSX/MDX 组件块与花括号表达式；遇到空行结束首段。
 */
export function extractFirstParagraph(markdown: string): string {
  const source = markdown.replace(/^﻿/, '').replace(FRONTMATTER_RE, '');
  const lines = source.split(/\r?\n/);
  let inFence = false;
  let inJsx = false;
  let paragraph: string[] = [];

  const flush = (): string | null => {
    if (paragraph.length === 0) return null;
    const text = stripMarkdown(paragraph.join('\n'));
    paragraph = [];
    return text || null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (FENCE_OPEN_RE.test(rawLine)) {
      if (paragraph.length > 0) {
        const text = flush();
        if (text) return text;
      }
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    if (trimmed === '') {
      const text = flush();
      if (text) return text;
      continue;
    }

    if (inJsx) {
      if (/<\/[A-Za-z][\w.-]*>\s*$/.test(trimmed) || /\/>\s*$/.test(trimmed)) inJsx = false;
      continue;
    }

    if (MDX_MODULE_RE.test(rawLine) || HEADING_RE.test(rawLine) || THEMATIC_BREAK_RE.test(rawLine)) {
      const text = flush();
      if (text) return text;
      continue;
    }

    if (trimmed.startsWith('{')) {
      const text = flush();
      if (text) return text;
      continue;
    }

    if (trimmed.startsWith('<')) {
      const text = flush();
      if (text) return text;
      const selfContained = /\/>\s*$/.test(trimmed) || /<\/[A-Za-z][\w.-]*>\s*$/.test(trimmed);
      if (!selfContained) inJsx = true;
      continue;
    }

    paragraph.push(rawLine);
  }

  return flush() ?? '';
}

function truncateCodePoints(text: string, maxLength: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  return chars.slice(0, maxLength).join('') + '…';
}

function normalizeInline(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** 列表导语：description 优先，否则取正文首段纯文本；压成单行并按码点截断 */
export function buildExcerpt(
  { description, body }: ExcerptSource,
  maxLength: number = EXCERPT_MAX_LENGTH,
): string {
  const desc = normalizeInline(description ?? '');
  const text = desc || normalizeInline(extractFirstParagraph(body ?? ''));
  if (!text) return '';
  return truncateCodePoints(text, Math.max(1, maxLength));
}

const MARKDOWN_SOURCE_LINK_RE = /\[[^\]]*原文(?:链接|来源)[^\]]*\]\((https?:\/\/[^\s)]+)\)/;
const HTML_SOURCE_LINK_RE =
  /<a\b[^>]*\bhref="(https?:\/\/[^\s"]+)"[^>]*>[^<]*原文(?:链接|来源)[^<]*<\/a>/;

/**
 * 转载文章列表展示用：从正文转载声明里的「[原文链接](url)」或
 * `<a href="url">原文链接</a>` 提取原文来源 URL（优先正文开头声明）；无则返回 null。
 */
export function extractOriginalSourceUrl(markdown: string): string | null {
  const source = markdown.replace(/^﻿/, '').replace(FRONTMATTER_RE, '');
  const markdownMatch = MARKDOWN_SOURCE_LINK_RE.exec(source);
  if (markdownMatch) return markdownMatch[1];
  const htmlMatch = HTML_SOURCE_LINK_RE.exec(source);
  return htmlMatch ? htmlMatch[1] : null;
}

/** 以 UTC 输出 YYYY-MM-DD（与按年分组的 UTC 口径一致） */
export function formatPostDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** 列表内展示的 MM-DD */
export function formatPostMonthDay(date: Date): string {
  return formatPostDate(date).slice(5);
}

/** 目录只保留正文 h2/h3，过滤空标题；h3 归属最近的 h2，孤立 h3 作为顶层保留 */
export function buildToc(headings: readonly TocHeadingInput[]): TocHeading[] {
  const toc: TocHeading[] = [];
  for (const heading of headings) {
    if (heading.depth !== 2 && heading.depth !== 3) continue;
    const text = heading.text.trim();
    if (!text || !heading.slug) continue;

    const node: TocHeading = {
      depth: heading.depth,
      slug: heading.slug,
      text,
      children: [],
    };

    if (heading.depth === 3) {
      const lastH2 = [...toc].reverse().find((item) => item.depth === 2);
      if (lastH2) {
        lastH2.children.push(node);
        continue;
      }
    }
    toc.push(node);
  }
  return toc;
}

/**
 * 上一篇/下一篇：按 date 倒序的已发布文章序列中，
 * 更早发布（序列靠后）为 «上一篇»（older），更晚发布（序列靠前）为 «下一篇»（newer）。
 * 草稿与不存在的 id 不返回任何导航；边界篇对应方向为 null。
 */
export function getAdjacentPosts<T extends NavigablePost>(
  posts: readonly T[],
  currentId: string,
): { newer: T | null; older: T | null } {
  const sorted = selectPublishedPosts(posts);
  const index = sorted.findIndex((post) => post.id === currentId);
  if (index === -1) return { newer: null, older: null };
  return {
    newer: index > 0 ? sorted[index - 1] : null,
    older: index < sorted.length - 1 ? sorted[index + 1] : null,
  };
}
