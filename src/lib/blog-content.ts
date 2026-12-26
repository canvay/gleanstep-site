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

/** 提取 frontmatter 中 date 的原始文本（YAML 解析器会把 2026-02-30 静默进位为 Date，需在解析前校验） */
export function extractRawDate(source: string): string | null {
  const frontmatter = /^(?:﻿)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  if (!frontmatter) return null;
  const match = /^date:[ \t]*(.*?)[ \t]*$/m.exec(frontmatter[1]);
  if (!match) return null;
  const raw = match[1].trim();
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    return raw.slice(1, -1);
  }
  return raw;
}

/** 校验原始 frontmatter date；缺 date 留给 schema 报必填错误，非法日期在此提前拦截 */
export function validateRawDate(source: string, fileLabel: string): void {
  const rawDate = extractRawDate(source);
  if (rawDate !== null && !parseBlogDate(rawDate)) {
    throw new Error(`博客 frontmatter 校验失败：${fileLabel} 的 date 不是有效日期（${rawDate || '空值'}）`);
  }
}
