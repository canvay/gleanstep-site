import { z } from 'astro/zod';

/**
 * 博客 frontmatter 校验口径（Content Collections `blog`）：
 * - title：必填非空 string
 * - date：必填有效日期（YAML 日期字符串或 Date 实例），拒绝数字/布尔/null/无效字符串
 * - tags：必填 string[]
 * - draft：boolean，缺省 false（不写即为已发布）
 * - description：可选 string
 */
export const blogSchema = z.object({
  title: z.string().min(1),
  date: z
    .union([z.date(), z.string().min(1)])
    .transform((value) => (value instanceof Date ? value : new Date(value)))
    .refine((date) => !Number.isNaN(date.getTime()), { message: 'date 必须是有效日期' }),
  tags: z.array(z.string()),
  draft: z.boolean().default(false),
  description: z.string().optional(),
});

export type BlogFrontmatter = z.infer<typeof blogSchema>;
