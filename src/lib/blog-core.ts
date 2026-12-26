/**
 * 博客数据层的纯逻辑（不依赖 astro:content，可直接被 Node 测试）。
 * 列表、归档、RSS、sitemap 与 getStaticPaths 统一通过 `getPublishedPosts` 取数，
 * 确保 draft: true 永远不会泄漏到任何产物。
 */

export interface BlogPostData {
  title: string;
  date: Date;
  tags: string[];
  draft?: boolean;
  description?: string;
}

export interface BlogPostRecord {
  id: string;
  data: BlogPostData;
}

type DatedPost = { id: string; data: { date: Date } };
type DraftablePost = { data: { draft?: boolean } };
type TaggedPost = { data: { tags: string[]; draft?: boolean } };

/** 仅 draft: true 视为草稿；缺省/未写视为已发布 */
export function isPublished(post: DraftablePost): boolean {
  return post.data.draft !== true;
}

/** 按 date 倒序（返回新数组，不改动入参）；同日按 id 升序保证稳定 */
export function sortPostsByDateDesc<T extends DatedPost>(posts: readonly T[]): T[] {
  return [...posts].sort((a, b) => {
    const diff = b.data.date.getTime() - a.data.date.getTime();
    if (diff !== 0) return diff;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** 已发布文章，按 date 倒序；首版不分页，直接返回全集 */
export function selectPublishedPosts<T extends DatedPost & DraftablePost>(posts: readonly T[]): T[] {
  return sortPostsByDateDesc(posts.filter(isPublished));
}

export interface BlogRepository<Post extends BlogPostRecord = BlogPostRecord> {
  getPublishedPosts(): Promise<Post[]>;
  getPostBySlug(slug: string): Promise<Post | undefined>;
}

export function createBlogRepository<Post extends BlogPostRecord>(
  loadPosts: () => Promise<readonly Post[]>,
): BlogRepository<Post> {
  return {
    async getPublishedPosts() {
      return selectPublishedPosts(await loadPosts());
    },
    async getPostBySlug(slug: string) {
      const posts = await loadPosts();
      return posts.find((post) => post.id === slug && isPublished(post));
    },
  };
}

/** 归档用：按 UTC 年份倒序分组，组内 date 倒序；默认排除草稿 */
export function groupPostsByYear<T extends DatedPost & DraftablePost>(
  posts: readonly T[],
): Array<{ year: number; posts: T[] }> {
  const groups = new Map<number, T[]>();
  for (const post of posts.filter(isPublished)) {
    const year = post.data.date.getUTCFullYear();
    const group = groups.get(year) ?? [];
    group.push(post);
    groups.set(year, group);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => b - a)
    .map(([year, group]) => ({ year, posts: sortPostsByDateDesc(group) }));
}

/** 标签筛选用：去重后的全部标签（码点升序，保证构建确定性）；默认排除草稿 */
export function getAllTags(posts: readonly TaggedPost[]): string[] {
  const tags = new Set<string>();
  for (const post of posts.filter(isPublished)) {
    for (const tag of post.data.tags) tags.add(tag);
  }
  return [...tags].sort();
}

/** 按标签筛选（保持入参顺序）；默认排除草稿 */
export function filterPostsByTag<T extends TaggedPost>(posts: readonly T[], tag: string): T[] {
  return posts.filter((post) => isPublished(post) && post.data.tags.includes(tag));
}
