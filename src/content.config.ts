import { defineCollection } from 'astro:content';
import { blogLoader } from './lib/blog-loader';
import { blogSchema } from './lib/blog-schema';

const blog = defineCollection({
  loader: blogLoader,
  schema: blogSchema,
});

export const collections = { blog };
