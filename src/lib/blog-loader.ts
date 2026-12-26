import { glob, type Loader, type LoaderContext } from 'astro/loaders';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { BLOG_CONTENT_GLOB, listBlogContentFiles, validateRawDate } from './blog-content';

const CONTENT_DIR = 'src/content/blog';
const baseGlob = glob({ pattern: BLOG_CONTENT_GLOB, base: `./${CONTENT_DIR}` });

/**
 * 博客内容 loader：先校验原始 date 文本，再交给 Astro glob loader。
 * 同时覆盖 .md / .mdx；未加引号的 2026-02-30 / 2026-13-01 也会在构建时报错，而不是被 YAML 进位成合法日期。
 */
export const blogLoader: Loader = {
  name: 'blog-loader',
  async load(context: LoaderContext) {
    const baseDir = fileURLToPath(new URL(`${CONTENT_DIR}/`, context.config.root));
    for (const file of await listBlogContentFiles(baseDir)) {
      validateRawDate(await readFile(file, 'utf8'), file);
    }
    await baseGlob.load(context);
  },
};
