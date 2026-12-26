import { z } from 'astro/zod';

const ISO_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** 只接受 Date 实例或有效 ISO 日期/时间戳，拒绝 2026-02-30 这类会被 JS 自动进位的日期 */
export function parseBlogDate(value: Date | string): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
  }
  const match = ISO_DATE_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day
  ) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * 博客 frontmatter 校验口径（Content Collections `blog`）：
 * - title：必填非空 string（去除首尾空白后非空）
 * - date：必填有效 ISO 日期/时间戳（YAML 字符串或 Date 实例）
 * - tags：必填 string[]
 * - draft：boolean，缺省 false（不写即为已发布）
 * - description：可选 string
 */
export const blogSchema = z.object({
  title: z.string().trim().min(1),
  date: z
    .union([z.date(), z.string()])
    .transform((value) => parseBlogDate(value))
    .pipe(z.date()),
  tags: z.array(z.string()),
  draft: z.boolean().default(false),
  description: z.string().optional(),
});

export type BlogFrontmatter = z.infer<typeof blogSchema>;
