'use strict';
// Builds the Mind & Soul Quotes website into the "dist" folder.
// Netlify runs this automatically on every change in GitHub (see netlify.toml).
// No packages needed.

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'dist');
const SITE = (process.env.URL || 'https://mind-and-soul-quotes.netlify.app').replace(/\/+$/, '');
const FACEBOOK = 'https://www.facebook.com/share/1BtfY99Ai9/';
const NAME = 'Mind & Soul Quotes';

// ---------- helpers ----------
const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const pad = (n, w) => String(n).padStart(w, '0');
const safeUrl = (u) => (/^(https?:\/\/|\/|#|mailto:)/i.test(u) ? u : null);

function write(file, content) {
  const full = path.join(OUT, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

// ---------- markdown (small, safe converter) ----------
function inline(s) {
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, u) =>
    safeUrl(u) ? '<img src="' + u + '" alt="' + alt + '" loading="lazy">' : '');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) =>
    '<a href="' + (safeUrl(u) || '#') + '">' + t + '</a>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
  return s;
}

function mdToHtml(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let para = [], list = null, quote = [];
  const flushPara = () => { if (para.length) { out.push('<p>' + inline(esc(para.join(' '))) + '</p>'); para = []; } };
  const flushList = () => {
    if (list) {
      out.push('<' + list.type + '>' + list.items.map((i) => '<li>' + inline(esc(i)) + '</li>').join('') + '</' + list.type + '>');
      list = null;
    }
  };
  const flushQuote = () => { if (quote.length) { out.push('<blockquote><p>' + inline(esc(quote.join(' '))) + '</p></blockquote>'); quote = []; } };
  const flushAll = () => { flushPara(); flushList(); flushQuote(); };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    let m;
    if (!line.trim()) { flushAll(); continue; }
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
      flushAll();
      const lvl = Math.min(m[1].length + 1, 6);
      out.push('<h' + lvl + '>' + inline(esc(m[2])) + '</h' + lvl + '>');
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flushAll(); out.push('<hr>'); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flushPara(); flushList(); quote.push(m[1]); continue; }
    if ((m = line.match(/^\s*[-*+]\s+(.*)$/))) {
      flushPara(); flushQuote();
      if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; }
      list.items.push(m[1]); continue;
    }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      flushPara(); flushQuote();
      if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; }
      list.items.push(m[1]); continue;
    }
    flushList(); flushQuote();
    para.push(line.trim());
  }
  flushAll();
  return out.join('\n');
}

// ---------- article files (front matter + body) ----------
function unquote(v) {
  v = v.trim();
  if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  if (v.length >= 2 && v[0] === "'" && v[v.length - 1] === "'") return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

function parseMd(src) {
  src = src.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = src.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: src };
  const data = {};
  const lines = m[1].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2];
    const cont = [];
    while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) { cont.push(lines[i + 1].trim()); i++; }
    if (/^[>|][+-]?$/.test(v)) v = cont.join(v[0] === '|' ? '\n' : ' ');
    else v = [v].concat(cont).join(' ').trim();
    data[kv[1]] = unquote(v);
  }
  return { data, body: m[2] };
}

function formatDate(d) {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function loadArticles() {
  const dir = path.join(ROOT, 'articles');
  const list = [];
  if (!fs.existsSync(dir)) return list;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.md')) continue;
    const slug = f.slice(0, -3);
    if (!/^[A-Za-z0-9._-]+$/.test(slug)) { console.warn('Skipping article with unusual file name: ' + f); continue; }
    const { data, body } = parseMd(fs.readFileSync(path.join(dir, f), 'utf8'));
    const d = data.date ? new Date(data.date) : null;
    const date = d && !isNaN(d) ? d : null;
    const words = body.replace(/[#>*_`\[\]()!-]/g, ' ').split(/\s+/).filter(Boolean).length;
    const plain = body.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/[#>*_`]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
    list.push({
      slug,
      title: data.title || slug,
      excerpt: data.excerpt || '',
      date,
      dateText: date ? formatDate(date) : '',
      readTime: Math.max(1, Math.round(words / 200)),
      html: mdToHtml(body),
      description: data.excerpt || plain.slice(0, 155),
    });
  }
  list.sort((a, b) => (b.date ? b.date.getTime() : 0) - (a.date ? a.date.getTime() : 0));
  return list;
}

// ---------- page pieces ----------
function head(title, description, urlPath, type) {
  const url = SITE + urlPath;
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n' +
    '<meta charset="UTF-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">\n' +
    '<title>' + esc(title) + '</title>\n' +
    '<meta name="description" content="' + esc(description) + '">\n' +
    '<link rel="canonical" href="' + esc(url) + '">\n' +
    '<meta property="og:title" content="' + esc(title) + '">\n' +
    '<meta property="og:description" content="' + esc(description) + '">\n' +
    '<meta property="og:type" content="' + type + '">\n' +
    '<meta property="og:url" content="' + esc(url) + '">\n' +
    '<meta property="og:site_name" content="' + esc(NAME) + '">\n' +
    '<link rel="preconnect" href="https://fonts.googleapis.com">\n' +
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
    '<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,450;0,9..144,600;1,9..144,400;1,9..144,500&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;1,6..72,400&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">\n' +
    '<link rel="stylesheet" href="/style.css">\n' +
    '</head>\n<body>\n';
}

const header = () =>
  '<header>\n<nav class="wrap">\n' +
  '<a href="/" class="logo"><span class="mark">&amp;</span>Mind &amp; Soul Quotes</a>\n' +
  '<div class="navlinks">\n' +
  '<a href="/#quotes">Quotes</a>\n<a href="/#articles">Articles</a>\n<a href="/#about">About</a>\n' +
  '<a href="' + FACEBOOK + '" class="fb-btn" target="_blank" rel="noopener">Facebook</a>\n' +
  '</div>\n</nav>\n</header>\n';

const footer = () =>
  '<footer class="wrap">\n<span class="fmark">Mind &amp; Soul Quotes</span>\n<div class="flinks">\n' +
  '<a href="/#quotes">Quotes</a>\n<a href="/#articles">Articles</a>\n' +
  '<a href="' + FACEBOOK + '" target="_blank" rel="noopener">Facebook</a>\n' +
  '</div>\n</footer>\n</body>\n</html>\n';

// ---------- build ----------
function build() {
  const quotesFile = path.join(ROOT, 'quotes.json');
  if (!fs.existsSync(quotesFile)) throw new Error('quotes.json is missing from the repository.');
  let quotes;
  try { quotes = JSON.parse(fs.readFileSync(quotesFile, 'utf8')); }
  catch (e) { throw new Error('quotes.json is not valid JSON: ' + e.message); }
  const featured = quotes.featured || {};
  const items = Array.isArray(quotes.items) ? quotes.items : [];
  const articles = loadArticles();

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  // featured quote
  const featuredHtml =
    '<div class="spread">\n<div class="spread-main">\n<span class="eyebrow">Quote of the Week</span>\n' +
    '<p class="spread-quote">\u201C' + esc(featured.text) + '\u201D</p>\n' +
    '<svg class="underline-svg" viewBox="0 0 340 14" preserveAspectRatio="none" aria-hidden="true"><path d="M2,8 C60,2 120,12 180,6 C240,1 300,10 338,5"/></svg>\n' +
    '<div class="spread-author">\u2014 ' + esc(featured.author) + (featured.source ? ', <em>' + esc(featured.source) + '</em>' : '') + '</div>\n' +
    (featured.note ? '<div class="spread-note"><span class="tag">Reader\u2019s note</span>' + esc(featured.note) + '</div>\n' : '') +
    '</div>\n<div class="spread-margin"><div class="seal">M&amp;S</div><span class="pageno">No. 001</span></div>\n</div>\n';

  // quote cards
  const cards = items.map((q, i) =>
    '<div class="qcard">\n<div><span class="num">' + pad(i + 2, 3) + '</span>\n' +
    '<blockquote>\u201C' + esc(q.text) + '\u201D</blockquote></div>\n' +
    '<div><div class="author">' + esc(q.author) + (q.source ? '<span class="src">' + esc(q.source) + '</span>' : '') + '</div>\n' +
    (q.reflection ? '<details><summary>Read reflection</summary><p>' + esc(q.reflection) + '</p></details>\n' : '') +
    '</div>\n</div>\n').join('');

  // article rows
  const rows = articles.length
    ? articles.map((a, i) =>
      '<a class="article-row" href="/articles/' + a.slug + '/">\n<span class="entry-no">' + pad(articles.length - i, 2) + '</span>\n' +
      '<div><h3>' + esc(a.title) + '</h3>' + (a.excerpt ? '<p class="excerpt">' + esc(a.excerpt) + '</p>' : '') + '</div>\n' +
      '<span class="meta">' + a.readTime + ' min read' + (a.dateText ? '<br>' + esc(a.dateText) : '') + '</span>\n</a>\n').join('')
    : '<div class="article-row empty"><p>The first essays are on their way. Follow the Facebook page to hear when they are published.</p></div>\n';

  const homeDesc = 'Quotes from classic writers and thinkers, each with a short reflection, plus literary essays on reading, writing and the examined life.';
  const home =
    head('Mind & Soul Quotes: quotes explained, with literary essays', homeDesc, '/', 'website') +
    header() +
    '<main>\n<div class="hero wrap">\n' +
    '<h1>Wisdom worth copying down, and understanding fully.</h1>\n' +
    '<p class="lede">Mind &amp; Soul Quotes is a commonplace book for the internet age: quotes gathered, explained, and paired with short literary essays on the ideas behind them.</p>\n' +
    '<div class="hero-cta"><a href="#quotes" class="btn-primary">Read the quotes</a><a href="#articles" class="btn-ghost">Browse articles</a></div>\n' +
    featuredHtml + '</div>\n' +
    '<section id="quotes"><div class="wrap">\n<div class="section-head"><h2>Quotes, explained</h2><p>Each quote comes with a short reflection on where it came from and why it still holds up.</p></div>\n' +
    '<div class="quotes-grid">\n' + cards + '</div>\n</div></section>\n' +
    '<section id="articles"><div class="wrap">\n<div class="section-head"><h2>Literary articles</h2><p>Longer essays on reading, writing, and the habits of a well-kept mind.</p></div>\n' +
    '<div class="article-list">\n' + rows + '</div>\n</div></section>\n' +
    '<section id="about"><div class="wrap about">\n<div>\n<span class="eyebrow">About the page</span>\n<h2>A quiet corner for people who still read closely.</h2>\n' +
    '<p>Mind &amp; Soul Quotes started as a Facebook page for sharing the lines worth holding onto, from philosophers, poets and novelists whose sentences have outlasted their centuries.</p>\n' +
    '<p>This site gives those quotes room to breathe: a line of context, a short reflection, and longer essays on the books and ideas behind them.</p>\n</div>\n' +
    '<div class="credo">\u201CA quote without context is a decoration. A quote with context is a companion.\u201D</div>\n</div></section>\n' +
    '<section><div class="wrap"><div class="follow">\n<h2>New quotes every day on Facebook.</h2>\n<p>The page shares fresh quotes daily. Follow it to see them as they are posted.</p>\n' +
    '<a href="' + FACEBOOK + '" class="btn-light" target="_blank" rel="noopener">Follow on Facebook</a>\n</div></div></section>\n' +
    '</main>\n' + footer();
  write('index.html', home);

  // article pages
  for (const a of articles) {
    const page =
      head(a.title + ' | ' + NAME, a.description, '/articles/' + a.slug + '/', 'article') +
      header() +
      '<main class="wrap article-page">\n<a class="back" href="/#articles">Back to all articles</a>\n' +
      '<article>\n<div class="eyebrow">' + esc(a.dateText ? a.dateText + ', ' : '') + a.readTime + ' min read</div>\n' +
      '<h1>' + esc(a.title) + '</h1>\n<div class="prose">\n' + a.html + '\n</div>\n</article>\n' +
      '<p class="page-note">Enjoyed this? <a href="' + FACEBOOK + '" target="_blank" rel="noopener">Follow Mind &amp; Soul Quotes on Facebook</a> for a new quote every day.</p>\n' +
      '</main>\n' + footer();
    write('articles/' + a.slug + '/index.html', page);
  }

  // 404 page
  write('404.html',
    head('Page not found | ' + NAME, 'This page could not be found.', '/404.html', 'website').replace('<meta property="og:type"', '<meta name="robots" content="noindex">\n<meta property="og:type"') +
    header() +
    '<main class="wrap article-page"><h1>Page not found</h1><p class="prose"><a class="back" href="/">Go to the home page</a></p></main>\n' + footer());

  // CMS admin page + settings
  write('admin/index.html',
    '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    '<meta name="robots" content="noindex"><title>Content Manager</title></head><body>\n' +
    '<script src="https://unpkg.com/decap-cms@^3.0.0/dist/decap-cms.js"></script>\n</body></html>\n');
  fs.copyFileSync(path.join(ROOT, 'config.yml'), path.join(OUT, 'admin', 'config.yml'));

  // sitemap + robots
  const stamp = (d) => d.toISOString().slice(0, 10);
  const dated = articles.filter((a) => a.date);
  const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    '  <url><loc>' + esc(SITE + '/') + '</loc>' + (dated.length ? '<lastmod>' + stamp(dated[0].date) + '</lastmod>' : '') + '<changefreq>weekly</changefreq><priority>1.0</priority></url>\n' +
    articles.map((a) => '  <url><loc>' + esc(SITE + '/articles/' + a.slug + '/') + '</loc>' + (a.date ? '<lastmod>' + stamp(a.date) + '</lastmod>' : '') + '<priority>0.8</priority></url>\n').join('') +
    '</urlset>\n';
  write('sitemap.xml', sitemap);
  write('robots.txt', 'User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ' + SITE + '/sitemap.xml\n');

  // static files
  fs.copyFileSync(path.join(ROOT, 'style.css'), path.join(OUT, 'style.css'));
  for (const f of fs.readdirSync(ROOT)) {
    if (/^google[0-9a-z]+\.html$/i.test(f)) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
  }
  const uploads = path.join(ROOT, 'uploads');
  if (fs.existsSync(uploads)) fs.cpSync(uploads, path.join(OUT, 'uploads'), { recursive: true });

  console.log('Built ' + items.length + ' quotes and ' + articles.length + ' articles into dist/.');
}

build();
