import { getCollection, type CollectionEntry } from 'astro:content';
import { createBlogRepository, type BlogRepository } from './blog-core';

export type BlogPost = CollectionEntry<'blog'>;

export {
  filterPostsByTag,
  getAllTags,
  groupPostsByYear,
  isPublished,
  selectPublishedPosts,
  sortPostsByDateDesc,
} from './blog-core';
export type { BlogPostData, BlogPostRecord, BlogRepository } from './blog-core';

const repository: BlogRepository<BlogPost> = createBlogRepository<BlogPost>(() => getCollection('blog'));

/**
 * 全部已发布文章，按 date 倒序（首版不分页）。
 * draft: true 在数据层默认排除；列表、归档、RSS、sitemap 与 getStaticPaths 必须从这里取数。
 */
export function getPublishedPosts(): Promise<BlogPost[]> {
  return repository.getPublishedPosts();
}

/** 按 id/slug 取已发布文章；草稿与不存在一律返回 undefined */
export function getPostBySlug(slug: string): Promise<BlogPost | undefined> {
  return repository.getPostBySlug(slug);
}
