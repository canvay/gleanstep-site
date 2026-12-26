import { glob, type Loader, type LoaderContext } from 'astro/loaders';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBlogDate } from './blog-schema';

const CONTENT_DIR = 'src/content/blog';
const baseGlob = glob({ pattern: '**/*.md', base: `./${CONTENT_DIR}` });

async function listMarkdownFiles(dir: string): Promise<string[]> {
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
    if (entry.isDirectory()) files.push(...(await listMarkdownFiles(full)));
    else if (entry.isFile() && entry.name.endsWith('.md')) files.push(full);
  }
  return files;
}

/** 提取 frontmatter 中 date 的原始文本（YAML 解析器会把 2026-02-30 静默进位为 Date，需在解析前校验） */
function extractRawDate(source: string): string | null {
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

/**
 * 博客内容 loader：先校验原始 date 文本，再交给 Astro glob loader。
 * 这样未加引号的 2026-02-30 / 2026-13-01 也会在构建时报错，而不是被 YAML 进位成合法日期。
 */
export const blogLoader: Loader = {
  name: 'blog-loader',
  async load(context: LoaderContext) {
    const baseDir = fileURLToPath(new URL(`${CONTENT_DIR}/`, context.config.root));
    for (const file of await listMarkdownFiles(baseDir)) {
      const source = await readFile(file, 'utf8');
      const rawDate = extractRawDate(source);
      if (rawDate !== null && !parseBlogDate(rawDate)) {
        throw new Error(`博客 frontmatter 校验失败：${file} 的 date 不是有效日期（${rawDate || '空值'}）`);
      }
    }
    await baseGlob.load(context);
  },
};
