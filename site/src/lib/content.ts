import rawSettings from '../../content/settings.json';
import rawBlog from '../../content/blog.json';
import { homePrefix } from './nav';
import { blockNames, defaultAnchors, type Block } from './blocks';
import { isUpdateDay } from './article';
import { withAssetUrls } from './assets';
import { redirects } from './redirects.mjs';

// Tina leaves out a field or list an editor empties, so fill in what the templates loop over: an empty list must never
// stop the build.
export const settings = withAssetUrls({
  ...rawSettings,
  nav: rawSettings.nav ?? [],
  social: rawSettings.social ?? [],
  awards: (rawSettings.awards ?? []) as string[],
  foundingDate: rawSettings.foundingDate ?? '',
  ogImage: rawSettings.ogImage || '/images/og-share.jpg',
  footer: { ...rawSettings.footer, credits: (rawSettings.footer?.credits ?? []) as { label: string; href?: string }[], nav: rawSettings.footer?.nav ?? [], areas: (rawSettings.footer?.areas ?? []) as { name: string; city?: string; href?: string }[], areasNote: rawSettings.footer?.areasNote ?? '', hours: rawSettings.footer?.hours ?? [] },
  quote: { ...rawSettings.quote, interests: rawSettings.quote?.interests ?? [], errorText: rawSettings.quote?.errorText ?? '' },
});
export const blog = { ...rawBlog, author: rawBlog.author ?? ({} as Partial<typeof rawBlog.author>) };

// Every page is a document in content/pages: its file name is its URL ("home" is the front page; a file in a folder
// is a page under the page of that name, such as service-areas/custom-pool-builders-katy) and its
// blocks are the sections, in order. Anything an editor could get wrong fails the build with a clear message
// instead of publishing a broken page.
export interface Page { slug: string; seoTitle: string; seoDescription: string; noindex: boolean; legal: boolean; blocks: Block[] }
const reserved = new Set(['404', 'api', 'healthz', 'build.json', ...Object.keys(redirects).map((path) => path.slice(1))]);
const pageFiles = import.meta.glob<{ seoTitle?: string; seoDescription?: string; noindex?: boolean; legal?: boolean; blocks?: Block[] }>('../../content/pages/**/*.json', { eager: true, import: 'default' });
const loaded: Page[] = Object.entries(pageFiles).map(([file, doc]) => {
  const name = file.replace('../../content/pages/', '').replace(/\.json$/, '');
  const where = `content/pages/${name}.json`;
  if (!name.split('/').every((part) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(part))) throw new Error(`${where}: page file names use lowercase letters, numbers and single dashes.`);
  if (reserved.has(name)) throw new Error(`${where}: "${name}" is reserved for the site (an API route, an old URL redirect or the 404 page).`);
  const blocks = doc.blocks ?? [];
  const anchors = new Set<string>(['top']);
  blocks.forEach((block, index) => {
    if (!blockNames.includes(block._template)) throw new Error(`${where}: section ${index + 1} has an unknown type "${block._template}".`);
    if (block._template === 'collection' && block.linkCards && !block.hidden) {
      const unlinked = ((block.photos ?? []) as { title?: string; href?: string }[]).find((photo) => !photo.href);
      if (unlinked) throw new Error(`${where}: section ${index + 1} has "Cards open their page" on, but the photo "${unlinked.title ?? ''}" has no page link.`);
    }
    const anchor = block.hidden ? '' : block.anchor || defaultAnchors[block._template];
    if (!anchor) return;
    if (anchors.has(anchor)) throw new Error(`${where}: the link name "${anchor}" is used by more than one section (section ${index + 1}). Link names must be unique on a page.`);
    anchors.add(anchor);
  });
  return { slug: name === 'home' ? '' : name, seoTitle: doc.seoTitle ?? '', seoDescription: doc.seoDescription ?? '', noindex: !!doc.noindex, legal: !!doc.legal, blocks: withAssetUrls(blocks) };
});
// Tina lets an editor delete any page, so make sure the front page cannot quietly disappear from a published build.
if (!loaded.some((page) => page.slug === '')) {
  throw new Error('content/pages/home.json is missing: the page named "home" is the front page, and the site cannot be built without it. Restore it (in Tina, or from Git history) and build again.');
}
// A page in a folder sits under the page of that name, which its breadcrumbs link to.
export const parentSlug = (slug: string) => slug.split('/').slice(0, -1).join('/');
for (const { slug } of loaded) {
  const parent = parentSlug(slug);
  if (parent && !loaded.some((page) => page.slug === parent)) throw new Error(`content/pages/${parent}.json is missing: content/pages/${slug}.json is a page under it.`);
}
export const pages: Page[] = loaded;

export interface BlogSection { id: string; title: string; paragraphs: { text: string }[]; bullets?: string[] | null }
export interface Post {
  slug: string;
  date: string;
  updated: string;
  category: string;
  title: string;
  excerpt: string;
  image: string;
  imageAlt: string;
  seoTitle: string;
  seoDescription: string;
  takeaways: string[];
  sections: BlogSection[];
  questions: { question: string; answer: string }[];
}

// One JSON file per post in content/posts; the file name is the URL slug. Newest first.
const files = import.meta.glob<Omit<Post, 'slug'>>('../../content/posts/*.json', { eager: true, import: 'default' });
export const posts: Post[] = withAssetUrls(Object.entries(files)
  .map(([path, post]) => {
    const slug = path.split('/').pop()!.replace(/\.json$/, '');
    if (!isUpdateDay(post.updated, post.date)) throw new Error(`content/posts/${slug}.json: set the date, and set "Last updated" to the day the article last changed, on or after it.`);
    return {
      ...post,
      date: post.date ?? '',
      slug,
      takeaways: post.takeaways ?? [],
      sections: (post.sections ?? []).map((section) => ({ ...section, paragraphs: section.paragraphs ?? [] })),
      questions: post.questions ?? [],
    };
  })
  .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug)));

// "#section" links point at the home page, so other pages need the "/" in front; "/page" links stay as written.
export const linkTo = (url: URL, target: string) => (target.startsWith('#') ? `${homePrefix(url)}${target}` : target);

export const interests: string[] = settings.quote.interests;

// The Google review link lives in the social list (its label contains "review"). The footer's icon row leaves it out;
// the review slider, the Google Guaranteed band and the hero trust bar link to it instead.
const isReviewLink = (link: { label: string }) => /review/i.test(link.label);
export const reviewUrl: string = settings.social.find(isReviewLink)?.href ?? '';
export const socialLinks = settings.social.filter((link) => !isReviewLink(link));

// A Google Maps link for the business address, for the footer and the business schema.
const place = settings.address;
export const mapUrl = place ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.street}, ${place.city}, ${place.region} ${place.postalCode}`)}` : '';

export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// An area inside a city (such as "Inside the Loop" in Houston) is a place within that city, not a city of its own.
export const placeOf = (area: { name: string; city?: string }) => area.city
  ? { '@type': 'Place', name: `${area.name}, ${area.city}, TX`, containedInPlace: { '@type': 'City', name: `${area.city}, TX` } }
  : { '@type': 'City', name: `${area.name}, TX` };
