import type { APIRoute } from 'astro';
import { pages, posts, settings } from '../lib/content';

// /llms.txt (llmstxt.org): a plain Markdown map of the site for AI assistants, built from each page's own SEO title and
// description so it lists only real pages, says only what the pages say, and stays in step as editors add or remove them.
// Pages marked "noindex" (the thank-you page) stay out, as in the sitemap.
export const GET: APIRoute = ({ site }) => {
  const origin = site!.href.replace(/\/$/, '');
  const name = (seoTitle: string) => seoTitle.split(' | ')[0].trim();
  const entry = (title: string, path: string, description: string) => {
    const link = `- [${title}](${origin}${path})`;
    return description ? `${link}: ${description}` : link;
  };
  const listed = pages.filter((page) => !page.noindex);
  const home = pages.find((page) => page.slug === '');
  if (!home?.seoDescription) throw new Error('content/pages/home.json needs an SEO description: llms.txt uses it as the site summary.');
  const isArea = (slug: string) => slug.startsWith('service-areas/');
  const isOptional = (slug: string) => ['gdpr-privacy-policy', 'terms-of-service'].includes(slug);
  const pageEntry = (page: (typeof pages)[number]) => entry(page.slug ? name(page.seoTitle) || page.slug : 'Home', page.slug ? `/${page.slug}/` : '/', page.seoDescription);
  const { street, city, region, postalCode } = settings.address;
  const sections = [
    ['Main pages', listed.filter((page) => !isArea(page.slug) && !isOptional(page.slug)).sort((a, b) => Number(!!a.slug) - Number(!!b.slug)).map(pageEntry)],
    ['Service areas', listed.filter((page) => isArea(page.slug)).map(pageEntry)],
    ['Blog', posts.map((post) => entry(post.title, `/blog/${post.slug}/`, post.seoDescription))],
    ['Optional', listed.filter((page) => isOptional(page.slug)).map(pageEntry)],
  ].filter(([, lines]) => lines.length);
  const body = [
    `# ${settings.name}`,
    '',
    `> ${home.seoDescription}`,
    '',
    `Phone: ${settings.phone}. Address: ${street}, ${city}, ${region} ${postalCode}.`,
    ...sections.flatMap(([title, lines]) => ['', `## ${title}`, '', ...(lines as string[])]),
  ].join('\n');
  return new Response(`${body}\n`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
