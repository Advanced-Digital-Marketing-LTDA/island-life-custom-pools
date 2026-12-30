import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

// Checks the built site (run `npm run build` in site/ first). Expectations come from the page documents in
// content/pages, so it holds whatever an editor does with the sections: every page exists with its title, every
// visible section is on it in order, ids and links resolve, and the quote form matches what /api/quote accepts.
const site = new URL('../site/', import.meta.url);
const read = (path) => readFileSync(new URL(path, site), 'utf8');
const json = (path) => JSON.parse(read(path));
const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const { blockNames, defaultAnchors, overlayBlocks, quoteBlocks } = await import(new URL('src/lib/blocks.ts', site));
const { isUpdateDay, longDate, readingMinutes, textParts } = await import(new URL('src/lib/article.ts', site));
const { redirects } = await import(new URL('src/lib/redirects.mjs', site));
const settings = json('content/settings.json');
const { quote: { interests } } = settings;

// The editor (Tina's block list) and the renderer must offer exactly the same section types.
const lock = json('tina/tina-lock.json');
const pagesCollection = lock.schema.collections.find((collection) => collection.name === 'pages');
const templates = pagesCollection.fields.find((field) => field.name === 'blocks').templates.map((template) => template.name);
assert.deepEqual([...templates].sort(), [...blockNames].sort(), 'Tina section types and the renderer differ (rebuild tina-lock.json: npx tinacms build --local --skip-cloud-checks)');

const pages = readdirSync(new URL('content/pages/', site), { recursive: true }).filter((f) => f.endsWith('.json')).map((f) => {
  const slug = f.slice(0, -5);
  return { slug, path: slug === 'home' ? '' : slug, ...json(`content/pages/${f}`) };
});
assert.ok(pages.some((page) => page.slug === 'home'), 'content/pages/home.json (the front page) is missing');
const folder = (path) => path.replace(/^\/+|\/+$/g, '');
const pageHtml = (path) => read(`dist/client/${folder(path) ? `${folder(path)}/` : ''}index.html`);
const outputExists = (path) => existsSync(new URL(`dist/client/${folder(path) ? `${folder(path)}/` : ''}index.html`, site));

for (const page of pages) {
  const html = pageHtml(page.path);
  const where = `/${page.path}`;
  const visible = (page.blocks ?? []).filter((block) => !block.hidden);
  const title = page.seoTitle || settings.name;
  assert.ok(html.includes(`<title>${escapeHtml(title)}</title>`) || html.includes(`<title>${title}</title>`), `Wrong title on ${where}`);
  assert.match(html, /<meta name="description" content="[^"]{10,}"/, `Missing description on ${where}`);
  assert.match(html, /<link rel="canonical"/, `Missing canonical on ${where}`);
  assert.match(html, /<div id="root">/, `Missing #root on ${where}`);
  assert.match(html, /class="skip-link" href="#top"/, `Missing skip link on ${where}`);
  assert.match(html, /<main id="top">/, `Missing main#top on ${where}`);
  for (const credit of settings.footer.credits) {
    assert.ok(html.includes(`<li><a href="${credit.href}" target="_blank" rel="dofollow noopener">${escapeHtml(credit.label)}</a></li>`), `Missing footer credit "${credit.label}" on ${where}`);
  }
  assert.ok(!html.includes('footer__wordmark'), `The big footer wordmark should be gone from ${where}`);

  // One h1 for each section that carries the page title.
  const expectedH1 = visible.filter((block) => ['hero', 'pageHero', 'splitHero', 'heading'].includes(block._template)).length;
  assert.equal([...html.matchAll(/<h1\b/g)].length, expectedH1, `${where} should have ${expectedH1} h1`);
  // The header floats over the page only when the first section is a hero.
  const overlay = visible.length > 0 && overlayBlocks.includes(visible[0]._template);
  assert.equal(/class="site-header site-header--solid"/.test(html), !overlay, `Wrong header style on ${where}`);
  // The quote form is on the page exactly when the page has a quote section.
  assert.equal(/<section class="(?:estimate|calc-quote) section"/.test(html), visible.some((block) => quoteBlocks.includes(block._template)), `Quote form presence is wrong on ${where}`);

  // Every section with a link name is on the page, in the order it was given.
  let last = -1;
  for (const block of visible) {
    const anchor = block.anchor || defaultAnchors[block._template];
    if (!anchor) continue;
    const at = html.indexOf(`id="${anchor}"`);
    assert.ok(at > -1, `Section "${anchor}" is missing from ${where}`);
    assert.ok(at > last, `Sections are out of order on ${where} at "${anchor}"`);
    last = at;
  }

  // Ids are unique and in-page links resolve; nothing renders as "undefined" or "[object Object]".
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], `Duplicate ids on ${where}`);
  for (const [, href] of html.matchAll(/<a\b[^>]*href="(#[^"]+)"/g)) assert.ok(ids.includes(href.slice(1)), `Dead in-page link ${href} on ${where}`);
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '');
  assert.doesNotMatch(text, /undefined|\[object Object\]|NaN/, `Broken value rendered on ${where}`);
  // Every external link opens in a new tab and keeps rel="noopener".
  for (const [tag] of html.matchAll(/<a\b[^>]*href="https?:\/\/[^"]+"[^>]*>/g)) assert.ok(/target="_blank"/.test(tag) && /rel="[^"]*noopener/.test(tag), `External link without target="_blank" rel="noopener" on ${where}: ${tag.slice(0, 120)}`);
  // Canonical addresses end in a slash, like the old site's. Only a page marked noindex says so.
  assert.match(html, new RegExp(`<link rel="canonical" href="[^"]+${page.path ? `/${page.path}/` : '/'}"`), `Canonical on ${where} should end in a slash`);
  assert.equal(/<meta name="robots" content="noindex"/.test(html), !!page.noindex, `noindex is wrong on ${where}`);
  // The phone number sits in the header, and a page with its own quote form keeps its buttons on that form.
  assert.ok(html.includes(`<address class="footer__address">`) && html.includes(escapeHtml(settings.address.street)), `The footer address is missing on ${where}`);
  // The service areas band lists every area once on the pages that carry it; the footer never repeats the list.
  const hasAreas = visible.some((block) => block._template === 'areas');
  assert.equal(/<section class="areas section"/.test(html), hasAreas, `The areas band is wrong on ${where}`);
  assert.ok(!html.includes('class="footer__contact"'), `The footer should not list the service areas (${where})`);
  // The footer shows the social links as logos with a readable name, and no review link; that link lives near the reviews.
  const footerHtml = html.slice(html.indexOf('<footer class="footer"'), html.lastIndexOf('</footer>'));
  for (const link of settings.social.filter((item) => !/review/i.test(item.label))) assert.ok(footerHtml.includes(`href="${escapeHtml(link.href)}"`) && footerHtml.includes(escapeHtml(link.label)), `The footer should link to ${link.label} on ${where}`);
  assert.ok(!/Leave a Google review/.test(footerHtml), `The review link should not be in the footer on ${where}`);
  if (visible.some((block) => block._template === 'reviews')) assert.ok(html.includes('Leave a Google review'), `The review link is missing beside the reviews on ${where}`);
  // A collapsible FAQ keeps every question and answer in the page.
  for (const block of visible.filter((b) => b._template === 'faq' && b.collapsible)) assert.equal([...html.matchAll(/<details class="faq__item/g)].length, (block.questions ?? []).length, `Collapsible FAQ items are missing on ${where}`);
  // Nobody is named, and the calculator shows only the payment.
  assert.doesNotMatch(html, /Justin/, `A person's name is on ${where}`);
  assert.doesNotMatch(html, /data-total|data-interest|Total of payments|Estimated interest/, `The calculator shows more than the payment on ${where}`);
  // The calculator starts at the agreed example and sits beside every financing partner; "Explore" is not in its heading.
  for (const block of visible.filter((b) => b._template === 'estimator' || b._template === 'calculatorQuote')) {
    assert.ok(html.includes(`name="amount" type="number"`) && html.includes(`value="${block.amount}"`) && html.includes(`value="${block.rate}"`) && html.includes(`value="${block.years}"`), `The calculator defaults are missing on ${where}`);
    for (const lender of block.lenders ?? []) assert.ok(html.includes(`>${escapeHtml(lender.name)}</h4>`), `Financing partner missing beside the calculator on ${where}: ${lender.name}`);
    for (const lender of (block.lenders ?? []).filter((item) => item.href)) assert.ok(html.includes(`href="${escapeHtml(lender.href)}"`), `Financing partner link missing on ${where}: ${lender.name}`);
    assert.doesNotMatch(html.match(/<h2 id="[^"]*">[\s\S]*?<\/h2>/)?.[0] ?? '', /Explore/, `The calculator heading still says Explore on ${where}`);
  }
  assert.ok(html.includes(`class="site-header__phone" href="${settings.phoneHref}"`), `Header phone link missing on ${where}`);
  if (visible.some((block) => quoteBlocks.includes(block._template))) assert.ok(/class="button button--light site-header__cta" href="#quote"/.test(html), `The header quote button should stay on the page's own form on ${where}`);
  // Internal links: use the slash form and point at a page that was built.
  for (const [, href] of html.matchAll(/<a\b[^>]*href="(\/[^"]*)"/g)) {
    const path = href.split(/[?#]/)[0];
    if (path === '/' || path.startsWith('//')) continue;
    if (/\.[a-z0-9]+$/i.test(path)) continue;
    assert.ok(path.endsWith('/'), `Internal link ${href} on ${where} should end in a slash`);
    assert.ok(outputExists(path), `Internal link ${href} on ${where} points at a page that was not built`);
  }
  // Gallery photos carry their own alt text.
  for (const block of visible.filter((b) => b._template === 'collection')) for (const photo of block.photos ?? []) assert.ok(html.includes(`alt="${escapeHtml(photo.alt || photo.description || photo.title)}"`), `Photo alt text missing on ${where}: ${photo.title}`);
  // Linked cards are real links, one per photo, to pages that were built, and never open the lightbox.
  const linkedSections = [...html.matchAll(/<section class="[^"]*gallery-collection--linked[\s\S]*?<\/section>/g)].map(([section]) => section);
  const linkedBlocks = visible.filter((block) => block._template === 'collection' && block.linkCards);
  if (page.slug === 'portfolio') assert.ok(linkedBlocks.some((block) => block.photos?.length), 'The portfolio page should have cards that open the project pages');
  assert.equal(linkedSections.length, linkedBlocks.length, `Wrong number of linked photo collections on ${where}`);
  for (const [i, block] of linkedBlocks.entries()) {
    const cards = [...linkedSections[i].matchAll(/<a class="gallery-item__link" href="([^"]+)"/g)].map(([, href]) => href);
    assert.deepEqual(cards, (block.photos ?? []).map((photo) => photo.href), `Every linked card on ${where} should link to its page`);
    for (const href of cards) assert.ok(outputExists(href), `A card on ${where} links to ${href}, which was not built`);
    assert.doesNotMatch(linkedSections[i], /gallery-item__open/, `Linked cards on ${where} should not open the lightbox`);
  }
  // A page with an FAQ section shows every question and describes the same questions in its structured data.
  const faqBlocks = visible.filter((block) => block._template === 'faq');
  if (faqBlocks.length) {
    const questions = faqBlocks.flatMap((block) => block.questions ?? []);
    for (const item of questions) assert.ok(html.includes(escapeHtml(item.question)), `FAQ question missing from ${where}: ${item.question}`);
    assert.equal((html.match(/"@type":"Question"/g) ?? []).length, questions.length, `FAQ structured data and visible questions differ on ${where}`);
  }
  // A forced line break with no space beside it makes screen readers join the two words.
  for (const [heading] of html.matchAll(/<h[1-3]\b[\s\S]*?<\/h[1-3]>/g)) assert.doesNotMatch(heading, /\S<br>/, `Heading runs words together: ${heading.slice(0, 80)}`);
}

// Sitemaps keep the addresses of the old site: /sitemap_index.xml (also /sitemap.xml) lists /page-sitemap.xml and /post-sitemap.xml.
for (const index of ['sitemap_index.xml', 'sitemap.xml']) {
  const html = read(`dist/client/${index}`);
  assert.ok(html.includes('/page-sitemap.xml</loc>') && html.includes('/post-sitemap.xml</loc>'), `${index} should list the page and post sitemaps`);
}
const pageSitemap = read('dist/client/page-sitemap.xml');
for (const page of pages) {
  const loc = `/${page.path ? `${page.path}/` : ''}</loc>`;
  assert.equal(pageSitemap.includes(loc), !page.noindex, `page-sitemap.xml should ${page.noindex ? 'leave out' : 'list'} /${page.path}`);
}
const postSitemap = read('dist/client/post-sitemap.xml');
for (const f of readdirSync(new URL('content/posts/', site)).filter((name) => name.endsWith('.json'))) assert.ok(postSitemap.includes(`/blog/${f.slice(0, -5)}/</loc>`), `post-sitemap.xml is missing the post ${f}`);
assert.match(read('dist/client/robots.txt'), /^Sitemap: https?:\/\/.+\/sitemap_index\.xml$/m, 'robots.txt should point to the sitemap');

// /llms.txt lists exactly the pages and posts the sitemaps list, each with a description, and every link opens a built page.
const llms = read('dist/client/llms.txt');
const sitemapUrls = [...`${pageSitemap}${postSitemap}`.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) => loc).sort((a, b) => a.localeCompare(b));
const llmsEntries = [...llms.matchAll(/^- \[[^\]]+\]\((https?:\/\/[^)]+)\)(?:: (.*))?$/gm)];
assert.deepEqual(llmsEntries.map(([, href]) => href).sort((a, b) => a.localeCompare(b)), sitemapUrls, 'llms.txt and the sitemaps should list the same addresses');
for (const [, href, description] of llmsEntries) {
  assert.ok(description?.trim(), `llms.txt has no description for ${href}`);
  const { pathname } = new URL(href);
  assert.ok(existsSync(new URL(`dist/client${pathname}index.html`, site)), `llms.txt links to ${pathname}, which was not built`);
}

// Links and reading time in article text, over generated text.
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const words = (count) => Array.from({ length: count }, () => pick(['pool', 'spa', '(deck)', 'a [b] c', '58,000', 'x*y'])).join(' ');
for (let run = 0; run < 500; run += 1) {
  const label = pick(['our gallery', 'the CDC', '58,000']);
  const inside = pick(['/gallery/', '#quote', '/custom-pools/#process']);
  const outside = pick(['https://example.com/a?b=c', 'http://example.org/']);
  const unsafe = pick(['javascript:alert(1)', '//example.com', '/\\example.com', 'data:text/html,x', 'gallery']);
  const [before, after] = [words(1 + run % 7), words(1 + run % 5)];
  for (const [href, external] of [[inside, false], [outside, true]]) {
    const text = `${before} [${label}](${href}) ${after}`;
    const parts = textParts(text);
    assert.deepEqual(parts.filter((part) => part.href), [{ text: label, href, external }], `Wrong link in: ${text}`);
    assert.equal(parts.map((part) => part.text).join(''), `${before} ${label} ${after}`, `Text lost around the link in: ${text}`);
  }
  const plain = `${before} [${label}](${unsafe}) ${after}`;
  assert.deepEqual(textParts(plain), [{ text: plain }], `This should stay as text: ${plain}`);
  // Extra spaces do not count as words, and the words add up over several texts. Lengths sit where one word more or less changes the answer.
  const seen = Array.from({ length: 200 * (1 + run % 9) + pick([-1, 0, 1]) }, () => pick(['pool', `[pool](${inside})`, `[pool](${outside})`]));
  const cut = Math.floor(Math.random() * seen.length);
  const count = seen.length;
  const minutes = readingMinutes([seen.slice(0, cut), seen.slice(cut)].map((list) => ` ${list.join(pick([' ', '  ', '\n']))} `));
  assert.ok(minutes >= 1 && minutes * 200 >= count && (minutes - 1) * 200 < count, `${count} words should not take ${minutes} minutes`);
}

// Dates, over generated days: a post cannot be updated before it was published, whichever form the dates are saved in.
for (let run = 0; run < 500; run += 1) {
  const published = new Date(Date.UTC(2000 + Math.floor(Math.random() * 60), Math.floor(Math.random() * 12), 1 + Math.floor(Math.random() * 28)));
  const shift = (days) => new Date(published.getTime() + days * 86_400_000).toISOString();
  const form = (iso) => pick([iso, iso.slice(0, 10)]);
  const gap = 1 + Math.floor(Math.random() * 900);
  for (const days of [0, gap]) assert.ok(isUpdateDay(form(shift(days)), form(shift(0))), `An update ${days} days after ${shift(0)} should be accepted`);
  assert.ok(!isUpdateDay(form(shift(-gap)), form(shift(0))), `An update ${gap} days before ${shift(0)} should be refused`);
  for (const bad of [undefined, '', words(2), `${2000 + run}-13-01`, `${2000 + run}-02-30`]) assert.ok(!isUpdateDay(bad, ''), `This is not a day: ${bad}`);
  const [, month, day, year] = longDate(form(shift(0))).match(/^(\w+) (\d+), (\d+)$/) ?? [];
  assert.equal(new Date(`${month} ${day}, ${year} UTC`).getTime(), published.getTime(), `${shift(0)} is written as the wrong day`);
}

// Posts, and the 404 page.
for (const f of readdirSync(new URL('content/posts/', site)).filter((name) => name.endsWith('.json'))) {
  const slug = f.slice(0, -5);
  const post = json(`content/posts/${f}`);
  const html = pageHtml(`blog/${slug}`);
  assert.ok(html.includes(`<title>${escapeHtml(post.seoTitle)}</title>`), `Wrong title on /blog/${slug}`);
  assert.equal([...html.matchAll(/<h1\b/g)].length, 1, `/blog/${slug} needs exactly one h1`);
  // Everything an editor writes for the article is on its page, and the date it last changed is shown, described and in the sitemap.
  // Titles, the summary, takeaways and questions are plain text; paragraphs, bullets and answers can hold links.
  const written = (text) => escapeHtml(text).replaceAll("'", '&#39;');
  const linked = (text) => textParts(text).map((part) => (!part.href ? written(part.text)
    : `<a href="${escapeHtml(part.href)}"${part.external ? ' target="_blank" rel="noopener"' : ''}>${written(part.text)}${part.external ? '<span class="sr-only"> (opens in a new tab)</span>' : ''}</a>`)).join('');
  const [sections, questions] = [post.sections, post.questions ?? []];
  const plainTexts = [post.excerpt, ...(post.takeaways ?? []), ...sections.map((section) => section.title), ...questions.map((item) => item.question)];
  const linkTexts = [...questions.map((item) => item.answer), ...sections.flatMap((section) => [...(section.paragraphs ?? []).map((paragraph) => paragraph.text), ...(section.bullets ?? [])])];
  for (const text of plainTexts) assert.equal(textParts(text).some((part) => part.href), false, `/blog/${slug} has a link where links do not work: ${text}`);
  for (const text of [...plainTexts.map(written), ...linkTexts.map(linked)]) assert.ok(html.includes(`>${text}<`), `/blog/${slug} does not show: ${text}`);
  const day = post.updated.slice(0, 10);
  assert.ok(html.includes(`<time datetime="${day}">${longDate(day)}</time>`) && html.includes(`"dateModified":"${post.updated}"`), `/blog/${slug} should show and describe the day it was last updated`);
  assert.ok(postSitemap.includes(`/blog/${slug}/</loc><lastmod>${post.updated}</lastmod>`), `The sitemap should give the day /blog/${slug} was last updated`);
}
assert.match(read('dist/client/404.html'), /Page not found/);

// Every post is listed on the blog page by itself: adding a file to content/posts is all it takes.
const postSlugs = readdirSync(new URL('content/posts/', site)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
const blogIndex = pageHtml('blog');
for (const slug of postSlugs) assert.ok(blogIndex.includes(`href="/blog/${slug}/"`), `The blog page does not list the post ${slug}`);
assert.equal([...blogIndex.matchAll(/class="blog-card"/g)].length, postSlugs.length, 'The blog page should show one card per post');

// Old addresses go to pages that exist.
for (const [from, to] of Object.entries(redirects)) assert.ok(outputExists(to), `${from} redirects to ${to}, which is not built`);
// The Central Houston page moved to the inside-the-Loop page.
assert.equal(redirects['/custom-pool-builders-central-houston'], '/service-areas/custom-pool-builders-inside-the-loop/', 'The old Central Houston address should redirect to the inside-the-Loop page');

// Both menus only link to pages that exist, and the current page marks itself.
const navTargets = [...settings.nav, ...settings.footer.nav].map((item) => item.href).filter((href) => href.startsWith('/') && !href.startsWith('/#'));
for (const target of new Set(navTargets)) assert.ok(outputExists(target), `The menu links to ${target}, which is not built`);
const headerTargets = settings.nav.map((item) => item.href);
for (const page of pages.filter((p) => p.path && headerTargets.includes(`/${p.path}/`))) {
  assert.ok(pageHtml(page.path).includes(`<a href="/${page.path}/" aria-current="page">`), `/${page.path}/ should mark itself current in the menu`);
}
// Every service area in the footer links to its own page.
// An area added without a page of its own is plain text; one with a page must point at a built page.
for (const area of settings.footer.areas.filter((item) => item.href)) assert.ok(outputExists(area.href), `The ${area.name} service area has no built page`);

// The business and each service describe themselves in structured data.
const frontHtml = pageHtml('');
assert.ok(!frontHtml.includes('"employee"'), 'The business schema should not name a person');
// The home page links to the page of every served city, in its own text.
for (const area of settings.footer.areas) assert.ok(frontHtml.includes(`>${escapeHtml(area.name)}</`), `The home page should list ${area.name}`);
for (const area of settings.footer.areas.filter((item) => item.href)) assert.ok(frontHtml.includes(`>${escapeHtml(area.name)}</a>`), `The home page should link to its ${area.name} page`);
for (const slug of ['custom-pools', 'custom-patios', 'outdoor-kitchens']) assert.ok(pageHtml(slug).includes('"@type":"Service"'), `/${slug}/ should describe its Service`);
for (const area of settings.footer.areas.filter((item) => item.href)) assert.ok(pageHtml(area.href).includes(`"@type":"Service","name":"Custom pool builder in ${area.name}"`), `${area.href} should describe its Service`);
// An area inside a city is a Place within that city; every other area is a City, on its own page and in the business schema.
for (const area of settings.footer.areas) {
  const place = area.city
    ? `{"@type":"Place","name":"${area.name}, ${area.city}, TX","containedInPlace":{"@type":"City","name":"${area.city}, TX"}}`
    : `{"@type":"City","name":"${area.name}, TX"}`;
  assert.ok(frontHtml.includes(place), `The business schema should describe ${area.name} as ${area.city ? `part of ${area.city}` : 'a city'}`);
  if (area.href) assert.ok(pageHtml(area.href).includes(`"areaServed":${place}`), `${area.href} should serve ${area.name} as ${area.city ? `part of ${area.city}` : 'a city'}`);
}
assert.ok(frontHtml.includes('"@type":"WebSite"'), 'The home page should describe the WebSite');

// A Steps section with layout "tiles" renders every step as a tile; one without a layout stays a list.
const poolsHtml = pageHtml('custom-pools');
const poolsSteps = JSON.parse(read('content/pages/custom-pools.json')).blocks.find((block) => block._template === 'process').steps;
assert.ok(poolsHtml.includes('<section class="process section process--tiles"'), '/custom-pools/ should show its build stages as tiles');
assert.equal(poolsHtml.split('class="process-step"').length - 1, poolsSteps.length, '/custom-pools/ should render every build stage');
assert.ok(pageHtml('about-us').includes('<section class="process section"'), '/about-us/ should keep its steps as a list');
for (const link of settings.social.filter((item) => !/review/i.test(item.label))) assert.ok(frontHtml.includes(`"${link.href}"`), `The business schema should list ${link.label}`);
assert.ok(frontHtml.includes(`"streetAddress":"${settings.address.street}"`), 'The business schema should carry the address');
for (const slug of postSlugs) {
  const html = pageHtml(`blog/${slug}`);
  assert.ok(html.includes('"@type":"BlogPosting"') && html.includes('"@type":"BreadcrumbList"'), `/blog/${slug}/ should describe its BlogPosting and breadcrumbs`);
}

// The form and the endpoint must agree on field names and choices.
const formPage = pages.find((page) => (page.blocks ?? []).some((block) => quoteBlocks.includes(block._template) && !block.hidden));
const home = pageHtml(formPage.path);
const form = home.match(/<form class="estimate-form"[\s\S]*?<\/form>/)[0];
const formFields = new Set([...form.matchAll(/\bname="([^"]+)"/g)].map((m) => m[1]));
const endpoint = read('src/pages/api/quote.ts');
// The reCAPTCHA token is added by the form's script, not by a field in the markup.
const endpointFields = new Set([...endpoint.matchAll(/\b(?:v|form\.get)\('([^']+)'\)/g)].map((m) => m[1]).filter((name) => name !== 'g-recaptcha-response'));
assert.deepEqual([...formFields].sort(), [...endpointFields].sort(), 'Form fields and /api/quote fields differ');
assert.deepEqual([...form.matchAll(/<option value="([^"]+)">/g)].map((m) => m[1]), [...interests], 'Interest options differ');
// A sent request goes to the thank-you page.
assert.match(form, /data-thanks="([^"]+)"/, 'The quote form should name its thank-you page');
assert.ok(outputExists(form.match(/data-thanks="([^"]+)"/)[1]), 'The thank-you page of the quote form is not built');
assert.ok(!/preferredContact/.test(form), 'The quote form should not ask how to be reached');
assert.ok(home.includes(escapeHtml(settings.footer.tagline)), 'settings.json footer text missing from the page');

// The home page's scripts take over from markup that must render in its resting state.
const front = pageHtml('');
assert.match(front, /class="hero__image"[^>]*style="transform: translate3d\(0px, 0%, 0px\) scale\(1\.04\);"/);
assert.match(front, /<div class="testimonial__slides" style="opacity: 1; transform: translate3d\(0px, 0px, 0px\);">/);
assert.equal([...front.matchAll(/class="testimonial-slide"/g)].length, 3);
// The trust bar under the hero shows every credential given in the content.
const heroTrust = (pages.find((page) => page.slug === 'home').blocks.find((block) => block._template === 'hero').trust ?? []);
for (const item of heroTrust) assert.ok(front.includes(escapeHtml(item.text)), `The hero trust bar is missing: ${item.text}`);
assert.match(front, /id="mobile-menu"[^>]*aria-hidden="true"[^>]*inert/);

// The list of cities is on the home page and the service areas page only.
for (const page of pages.filter((item) => !['home', 'service-areas'].includes(item.slug))) assert.ok(!(page.blocks ?? []).some((block) => block._template === 'areas'), `/${page.path} should not carry the service areas band`);

// The home page puts the calculator and the quote form side by side under the hero, then the warranties, and ends with the
// service areas. The gallery, 3D design and FAQ sections live on their own pages; the home page only links to portfolio projects.
const homeBlocks = pages.find((page) => page.slug === 'home').blocks.filter((block) => !block.hidden);
assert.equal(homeBlocks[1]?._template, 'calculatorQuote', 'The calculator and quote form belong directly under the hero');
assert.equal(homeBlocks[2]?._template, 'warranties', 'The warranty bar belongs directly under the calculator and quote form');
assert.equal(homeBlocks.at(-1)?._template, 'areas', 'The service areas belong at the very bottom of the home page');
for (const gone of ['faq', 'showcase']) assert.ok(!homeBlocks.some((block) => block._template === gone), `The home page should not carry a ${gone} section`);
assert.ok(homeBlocks.filter((block) => block._template === 'collection').every((block) => block.linkCards && block.photos.every((photo) => /^\/portfolio-[a-z0-9-]+\/$/.test(photo.href))), 'Photo cards on the home page should open project pages; the photo gallery lives on its own page');
assert.equal([...front.matchAll(/<form class="estimate-form"/g)].length, 1, 'The home page should have exactly one quote form');
for (const item of homeBlocks.find((block) => block._template === 'warranties').items ?? []) assert.ok(front.includes(`<span>${escapeHtml(item)}</span>`), `Warranty missing from the home page: ${item}`);
assert.ok(outputExists('faq') && pageHtml('faq').includes('"@type":"FAQPage"'), 'The FAQ page should be built with its questions described for search');
assert.ok(pageHtml('gallery').includes('id="3d-design"'), 'The 3D design video should be on the Gallery page');
assert.ok(settings.nav.some((item) => item.href === '/faq/'), 'The FAQ should have its own navigation tab');

// The gallery's closing section offers the phone number and reaches the home page quote form.
const gallery = pages.find((page) => page.slug === 'gallery');
if (gallery) {
  const html = pageHtml('gallery');
  assert.ok(html.includes(`href="${settings.phoneHref}"`), 'Gallery call to action should offer the phone number');
  assert.match(html, /href="\/#quote"/, 'Gallery call to action should reach the home page quote form');
}

// The city pages moved from the root to /service-areas/. On the running server each old address, with and without the final slash,
// answers with one permanent redirect straight to a page that opens.
const cityMoves = [
  ...['baytown', 'bellville', 'conroe', 'cypress', 'dayton', 'houston', 'inside-the-loop', 'jersey-village', 'katy', 'magnolia', 'spring', 'tomball', 'woodlands'].map((city) => [city, city]),
  ['central-houston', 'inside-the-loop'],
];
const port = 4399;
const server = spawn(process.execPath, ['server.mjs'], { cwd: site, env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
try {
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(([code]) => { throw new Error(`The site server stopped with code ${code}`); })]);
  for (const [from, to] of cityMoves) for (const slash of ['', '/']) {
    const old = `/custom-pool-builders-${from}${slash}`;
    const target = `/service-areas/custom-pool-builders-${to}/`;
    const moved = await fetch(`http://127.0.0.1:${port}${old}`, { redirect: 'manual' });
    assert.equal(moved.status, 301, `${old} should redirect permanently`);
    assert.equal(moved.headers.get('location'), target, `${old} should redirect to ${target}`);
    assert.equal((await fetch(`http://127.0.0.1:${port}${target}`, { redirect: 'manual' })).status, 200, `${target} should open`);
  }
} finally {
  server.kill();
}

console.log('site checks passed');
