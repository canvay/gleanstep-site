import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseBlogDate } from './blog-schema.ts';

/** 同时匹配 .md 与 .mdx；.mdx 的渲染需 #17 接入 @astrojs/mdx 集成 */
export const BLOG_CONTENT_GLOB = '**/*.{md,mdx}';

export function isBlogContentFile(fileName: string): boolean {
  return /\.mdx?$/.test(fileName);
}

/** 递归列出文章目录下的 .md / .mdx 文件（按路径排序，保证确定性） */
export async function listBlogContentFiles(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return [];
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listBlogContentFiles(full)));
    else if (entry.isFile() && isBlogContentFile(entry.name)) files.push(full);
  }
  return files.sort();
}

/** 提取 frontmatter 块（不含分隔线），兼容 BOM 与 CRLF */
function extractFrontmatter(source: string): string | null {
  const frontmatter = /^(?:﻿)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  return frontmatter ? frontmatter[1] : null;
}

/** 去掉 YAML 标量两侧成对引号（仓库 frontmatter 仅用单/双引号，不做转义展开） */
function stripYamlQuotes(value: string): string {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

/** 提取 frontmatter 中某个单行标量字段的原始文本，并去掉 YAML 成对引号 */
function extractRawField(frontmatter: string, field: string): string | null {
  const match = new RegExp(`^${field}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(frontmatter);
  if (!match) return null;
  return stripYamlQuotes(match[1].trim());
}

/** 提取 frontmatter 中 date 的原始文本（YAML 解析器会把 2026-02-30 静默进位为 Date，需在解析前校验） */
export function extractRawDate(source: string): string | null {
  const frontmatter = extractFrontmatter(source);
  if (frontmatter === null) return null;
  return extractRawField(frontmatter, 'date');
}

/** 与 blogSchema 口径一致：仅 frontmatter 的 draft: true 为草稿，缺省/false 为已发布 */
export function isDraftSource(source: string): boolean {
  const frontmatter = extractFrontmatter(source);
  if (frontmatter === null) return false;
  const draft = extractRawField(frontmatter, 'draft');
  return draft !== null && draft.toLowerCase() === 'true';
}

/** 按 schema 口径读取 frontmatter 的 tags（块列表或行内数组），缺省返回空数组 */
export function getBlogTags(source: string): string[] {
  const frontmatter = extractFrontmatter(source);
  if (frontmatter === null) return [];
  const lines = frontmatter.split(/\r?\n/);
  const index = lines.findIndex((line) => /^tags:[ \t]*(.*?)[ \t]*$/.test(line));
  if (index === -1) return [];
  const inline = /^tags:[ \t]*(.*?)[ \t]*$/.exec(lines[index])?.[1].trim() ?? '';
  if (inline !== '') {
    const body = inline.startsWith('[') && inline.endsWith(']') ? inline.slice(1, -1) : inline;
    return body
      .split(',')
      .map((tag) => stripYamlQuotes(tag.trim()))
      .filter(Boolean);
  }
  const tags: string[] = [];
  for (let i = index + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^[ \t]*$/.test(line) || /^[ \t]*#/.test(line)) continue;
    const item = /^[ \t]*-[ \t]+(.+?)[ \t]*$/.exec(line);
    if (item) {
      tags.push(stripYamlQuotes(item[1]));
      continue;
    }
    if (/^[ \t]+/.test(line)) continue;
    break;
  }
  return tags.filter(Boolean);
}

export interface DraftLeakMarkers {
  slug: string;
  title: string | null;
  description: string | null;
  tags: string[];
}

/** 草稿泄漏检查用：draft: true 时返回不应出现在任何产物中的 slug / title / description / tags */
export function getDraftLeakMarkers(source: string, slug: string): DraftLeakMarkers | null {
  if (!isDraftSource(source)) return null;
  const frontmatter = extractFrontmatter(source);
  const title = frontmatter === null ? null : extractRawField(frontmatter, 'title');
  const description = frontmatter === null ? null : extractRawField(frontmatter, 'description');
  return {
    slug,
    title: title ? title : null,
    description: description ? description : null,
    tags: getBlogTags(source),
  };
}

/** 校验原始 frontmatter date；缺 date 留给 schema 报必填错误，非法日期在此提前拦截 */
export function validateRawDate(source: string, fileLabel: string): void {
  const rawDate = extractRawDate(source);
  if (rawDate !== null && !parseBlogDate(rawDate)) {
    throw new Error(`博客 frontmatter 校验失败：${fileLabel} 的 date 不是有效日期（${rawDate || '空值'}）`);
  }
}
