/**
 * RSS 2.0 全文订阅（构建产物 dist/rss.xml → 公开路径 /gleanstep-site/rss.xml）。
 * 条目只来自 getPublishedPosts()（默认排除 draft: true）；
 * 正文用 Astro Container 渲染 .md 与 .mdx（含 MDX 组件）为完整 HTML，写入 content:encoded。
 */
import { render } from 'astro:content';
import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import mdxRenderer from '@astrojs/mdx/server.js';
import { BASE } from '../lib/base';
import { getPublishedPosts } from '../lib/blog';
import { buildExcerpt } from '../lib/blog-view';

export async function GET(context: APIContext) {
  const posts = await getPublishedPosts();
  const site = context.site ?? new URL('https://canvay.github.io');
  const feedSite = new URL(BASE, site);
  const container = await AstroContainer.create();
  container.addServerRenderer({ renderer: mdxRenderer });

  const items = [];
  for (const post of posts) {
    const { Content } = await render(post);
    const content = await container.renderToString(Content);
    const description =
      post.data.description?.trim() ||
      buildExcerpt({ body: post.body }, 160) ||
      post.data.title;

    items.push({
      title: post.data.title,
      link: new URL(`${BASE}blog/${post.id}/`, site).href,
      pubDate: post.data.date,
      description,
      content,
      categories: post.data.tags,
    });
  }

  return rss({
    title: '拾阶 Gleanstep',
    description: '拾阶的随笔与札记：慢笔记事，不问归期。',
    site: feedSite.href,
    items,
  });
}
