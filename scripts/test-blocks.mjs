import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Stress test for the page builder: builds the site with extra temporary pages that every editor mistake we can
// think of could produce (each section type with no content at all, every page with its sections reversed, every
// page with each section hidden in turn, empty and fully hidden pages) and checks that the build still passes and
// the HTML stays sound. It also writes generated blog posts and checks that each article shows what was generated. Temporary files are removed afterwards. Set KEEP=1 to keep the build in site/dist-test.
const site = new URL('../site/', import.meta.url);
const pagesDir = new URL('content/pages/', site);
const postsDir = new URL('content/posts/', site);
const outDir = 'dist-test';
const { blockNames } = await import(new URL('src/lib/blocks.ts', site));
// Runs the site's own copy of Astro with this copy of Node.
const astro = fileURLToPath(new URL('node_modules/astro/bin/astro.mjs', site));
const build = (out) => spawnSync(process.execPath, [astro, 'build', '--outDir', out], { cwd: site, encoding: 'utf8', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } });
const temp = [];
const legalPages = new Set();
const write = (name, doc) => {
  if (doc.legal) legalPages.add(name);
  writeFileSync(new URL(`${name}.json`, pagesDir), JSON.stringify(doc, null, 2));
  temp.push(name);
};

// Generated posts. Each piece of text is made together with the HTML it should become, so the check does not lean on the site's own code.
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const number = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let serial = 0;
const plain = () => {
  const words = Array.from({ length: number(1, 90) }, () => pick([['pool', 'pool'], ['R&D', 'R&amp;D'], ['<b>', '&lt;b&gt;'], ['it\'s', 'it&#39;s'], ['[x]', '[x]'], ['58,000', '58,000']]));
  serial += 1;
  return { text: `t${serial} ${words.map(([text]) => text).join(' ')}`, html: `t${serial} ${words.map(([, html]) => html).join(' ')}`, words: words.length + 1 };
};
const rich = () => {
  const [before, label, after] = [plain(), plain(), plain()];
  // Square brackets cannot stand inside a link's words.
  const [text, html] = [label.text.replaceAll('[x]', 'x'), label.html.replaceAll('[x]', 'x')];
  const [address, attributes, note] = pick([
    ['/gallery/', '', ''], ['#quote', '', ''],
    ['https://example.com/a?b=c&d=e', ' target="_blank" rel="noopener"', '<span class="sr-only"> (opens in a new tab)</span>'],
  ]);
  return {
    text: `${before.text} [${text}](${address}) ${after.text}`,
    html: `${before.html} <a href="${address.replaceAll('&', '&amp;')}"${attributes}>${html}${note}</a> ${after.html}`,
    words: before.words + label.words + after.words,
  };
};
const list = (make, min, max) => Array.from({ length: number(min, max) }, make);
const makePost = () => {
  const [year, month, day] = [number(2001, 2090), number(1, 12), number(1, 28)];
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const updated = pick([iso, `${iso}T${pick(['00:00:00.000Z', '23:30:00.000Z'])}`]);
  const [excerpt, takeaways] = [plain(), list(plain, 0, 4)];
  const sections = list(() => ({ title: plain(), paragraphs: list(rich, 0, 3), bullets: list(rich, 0, 3) }), 1, 5);
  const questions = list(() => ({ question: plain(), answer: rich() }), 0, 4);
  const pieces = [excerpt, ...takeaways, ...sections.flatMap((section) => [section.title, ...section.paragraphs, ...section.bullets]), ...questions.flatMap((item) => [item.question, item.answer])];
  return {
    updated, pieces, minutes: Math.ceil(pieces.reduce((sum, piece) => sum + piece.words, 0) / 200),
    time: `<time datetime="${iso}">${months[month - 1]} ${day}, ${year}</time>`,
    sectionCount: sections.length + (questions.length ? 1 : 0),
    doc: {
      date: `${year - number(0, 1)}-01-01`, updated, category: 'Test', title: 'Generated post', seoTitle: 'Generated post', seoDescription: 'Generated post',
      image: '/images/gallery-lawn-cabana-pool.webp', imageAlt: 'Pool', excerpt: excerpt.text, takeaways: takeaways.map((item) => item.text),
      sections: sections.map((section, i) => ({ id: `part-${i}`, title: section.title.text, paragraphs: section.paragraphs.map(({ text }) => ({ text })), bullets: section.bullets.map(({ text }) => text) })),
      questions: questions.map((item) => ({ question: item.question.text, answer: item.answer.text })),
    },
  };
};
const tempPosts = new Map();
const writePost = (slug, post) => {
  writeFileSync(new URL(`${slug}.json`, postsDir), JSON.stringify(post.doc, null, 2));
  tempPosts.set(slug, post);
};

try {
  const real = readdirSync(pagesDir, { recursive: true }).filter((f) => f.endsWith('.json')).map((f) => ({ slug: f.slice(0, -5), ...JSON.parse(readFileSync(new URL(f, pagesDir), 'utf8')) }));
  // A page holds one quote form, so the calculator + form section gets its own link name here.
  write('zz-test-bare', { seoTitle: 'Bare', seoDescription: 'Every section with no content', blocks: blockNames.map((_template) => (_template === 'calculatorQuote' ? { _template, anchor: 'calculator-quote' } : { _template })) });
  write('zz-test-empty', { seoTitle: 'Empty', blocks: [] });
  write('zz-test-nothing', {});
  write('zz-test-hidden', { seoTitle: 'Hidden', legal: true, blocks: real[0].blocks.map((block) => ({ ...block, hidden: true })) });
  for (const page of real) {
    const { slug: path, ...doc } = page;
    const slug = path.replaceAll('/', '-');
    write(`zz-test-${slug}-rev`, { ...doc, blocks: [...doc.blocks].reverse() });
    doc.blocks.forEach((_, i) => write(`zz-test-${slug}-hide-${i}`, { ...doc, blocks: doc.blocks.map((block, j) => (j === i ? { ...block, hidden: true } : block)) }));
  }

  for (let i = 0; i < 25; i += 1) writePost(`zz-test-post-${i}`, makePost());

  const built = build(outDir);
  assert.equal(built.status, 0, `Build failed:\n${(built.stdout + built.stderr).slice(-2500)}`);

  for (const name of temp) {
    const html = readFileSync(new URL(`${outDir}/client/${name}/index.html`, site), 'utf8');
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], `Duplicate ids on /${name}`);
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '');
    assert.doesNotMatch(text, /undefined|\[object Object\]|NaN/, `Broken value rendered on /${name}`);
    if (name.endsWith('-rev')) {
      for (const [, href] of html.matchAll(/<a\b[^>]*href="(#[^"]+)"/g)) assert.ok(ids.includes(href.slice(1)), `Dead in-page link ${href} on /${name}`);
    }
  }

  // Pages marked legal, and no others, are listed under Optional in llms.txt.
  const optional = readFileSync(new URL(`${outDir}/client/llms.txt`, site), 'utf8').split('## Optional')[1];
  for (const name of temp) assert.equal(optional.includes(`/${name}/)`), legalPages.has(name), `/${name} should be under Optional in llms.txt only if it is a legal page`);

  const postSitemap = readFileSync(new URL(`${outDir}/client/post-sitemap.xml`, site), 'utf8');
  for (const [slug, post] of tempPosts) {
    const html = readFileSync(new URL(`${outDir}/client/blog/${slug}/index.html`, site), 'utf8');
    for (const piece of post.pieces) assert.ok(html.includes(`>${piece.html}<`), `/blog/${slug} should turn this text:\n${piece.text}\ninto this HTML:\n${piece.html}`);
    assert.ok(html.includes(post.time), `/blog/${slug} should show the day it was last updated: ${post.time}`);
    assert.ok(html.includes(`"dateModified":"${post.updated}"`), `/blog/${slug} should describe the day it was last updated`);
    assert.ok(postSitemap.includes(`/blog/${slug}/</loc><lastmod>${post.updated}</lastmod>`), `The sitemap should give the day /blog/${slug} was last updated`);
    assert.ok(html.includes(` ${post.minutes} min read`), `/blog/${slug} should take ${post.minutes} minutes to read`);
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], `Duplicate ids on /blog/${slug}`);
    const contents = [...(html.match(/<nav class="article-toc"[\s\S]*?<\/nav>/)?.[0] ?? '').matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    assert.ok(contents.length === post.sectionCount && contents.every((id) => ids.includes(id)), `The contents list on /blog/${slug} should lead to each part of the article`);
  }

  // Mistakes that must stop the build: a post updated before it was published, and two sections with the same link name.
  const late = makePost();
  writePost('zz-test-post-late', { ...late, doc: { ...late.doc, date: '2099-01-01' } });
  const early = build(`${outDir}-fail`);
  assert.notEqual(early.status, 0, 'A post updated before it was published should stop the build');
  assert.match(early.stdout + early.stderr, /zz-test-post-late\.json/);
  rmSync(new URL('zz-test-post-late.json', postsDir));

  write('zz-test-dupe', { seoTitle: 'Dupe', blocks: [{ _template: 'overview', anchor: 'same' }, { _template: 'feature', anchor: 'same' }] });
  const dupe = build(`${outDir}-fail`);
  assert.notEqual(dupe.status, 0, 'A duplicate link name should stop the build');
  assert.match(dupe.stdout + dupe.stderr, /link name "same" is used by more than one section/);

  console.log(`block stress test passed (${temp.length - 1} temporary pages, ${tempPosts.size - 1} generated posts)`);
} finally {
  for (const name of temp) rmSync(new URL(`${name}.json`, pagesDir), { force: true });
  for (const slug of tempPosts.keys()) rmSync(new URL(`${slug}.json`, postsDir), { force: true });
  rmSync(new URL(`${outDir}-fail`, site), { recursive: true, force: true });
  if (!process.env.KEEP) rmSync(new URL(outDir, site), { recursive: true, force: true });
}
