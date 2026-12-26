// The old WordPress blog posts lived at the root of the site. Posts now live under /blog/, so the old addresses go there.
// Shared by astro.config.mjs and the page loader, which refuses a page at any of these paths.
const oldPosts = [
  'maintaining-pool-water-chemistry',
  'the-step-by-step-process-of-building-an-in-ground-swimming-pool',
  'dive-in-prepared-5-essential-considerations-before-installing-a-pool',
  'making-a-splash-in-real-estate-how-a-pool-can-increase-your-property-value',
];
// The city pages lived at the root of the site before they moved under /service-areas/.
const cityPages = ['baytown', 'bellville', 'conroe', 'cypress', 'dayton', 'houston', 'inside-the-loop', 'jersey-village', 'katy', 'magnolia', 'spring', 'tomball', 'woodlands']
  .map((city) => `custom-pool-builders-${city}`);
export const redirects = {
  ...Object.fromEntries(oldPosts.map((slug) => [`/${slug}`, `/blog/${slug}/`])),
  ...Object.fromEntries(cityPages.map((slug) => [`/${slug}`, `/service-areas/${slug}/`])),
  '/category/blog': '/blog/',
  // The Central Houston page became the inside-the-Loop page.
  '/custom-pool-builders-central-houston': '/service-areas/custom-pool-builders-inside-the-loop/',
  // The old WordPress author page (a Hostinger preview name) is not worth a page of its own: the posts are in the blog.
  '/author/lightslategray-oryx-550081-hostingersite-com': '/blog/',
};
