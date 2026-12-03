'use strict';
/**
 * Whose post is it?
 *
 * The data source returns what an account's feed shows, and a feed holds more than the account's own posts:
 * Instagram collab posts are authored by the other account, LinkedIn shows reposts and posts by the
 * organisation's staff. Counting those as the organisation's own inflates its numbers with posts it did not write.
 *
 * isOwn() says whether a saved post was written by the organisation's own account on that platform. It answers
 * "not own" only when it can tell; when the author or the account is unknown it keeps the post.
 *
 *   X          the tweet's author handle is the organisation's handle
 *   Instagram  the post's author handle is the organisation's handle
 *   LinkedIn   the poster in the post's address (…/posts/<poster>_…) or the author's display name is the organisation
 *              (its page slug or its name); a person's own post carries the person's name and address
 */
let SEEDS = [];
try { SEEDS = require('./org-handle-seeds.json'); } catch { SEEDS = []; }

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
const words = (s) => String(s || '').toLowerCase().normalize('NFKD').split(/[^a-z0-9]+/).filter(Boolean);
const STOP = new Set(['the', 'of', 'for', 'and', 'in', 'on', 'at', 'a', 'to', 'india', 'new', 'delhi', 'official', 'org']);

/** A LinkedIn page slug from a slug or a full address: "https://www.linkedin.com/school/iitdelhi" → "iitdelhi". */
function liSlug(v) {
  const s = String(v || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  const m = /linkedin\.com\/(?:company|school|showcase|in)\/([^/]+)/i.exec(s);
  return (m ? m[1] : s.replace(/^@/, '')).toLowerCase();
}

/** The poster named in a LinkedIn post address: …/posts/centre-for-science_title-activity-… → "centre-for-science". */
function liPoster(url) {
  const m = /linkedin\.com\/posts\/([^/?#]+?)_/i.exec(String(url || ''));
  return m ? m[1].toLowerCase() : '';
}

function seedFor(org) { return SEEDS.find((s) => s.org === org) || null; }

/** What identifies the organisation on each platform: { x, ig, li: [slug…], names: [name…] }. cfg maps win over the seeds. */
function identity(org, cfg, meta) {
  const c = cfg || {};
  const seed = seedFor(org) || {};
  const last = (v) => String(v || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop().replace(/^@/, '');
  const x = last((meta && meta.handle) || (c.ORG_TW_HANDLES || {})[org] || seed.twitter);
  const ig = last((meta && meta.igHandle) || (c.ORG_IG_HANDLES || {})[org] || seed.instagram);
  const li = [(meta && meta.liSlug) || '', (c.ORG_LI_HANDLES || {})[org] || '', seed.linkedin || ''].map(liSlug).filter(Boolean);
  return { x: x.toLowerCase(), ig: ig.toLowerCase(), li: [...new Set(li)], names: [org] };
}

// "Sri Ramachandra Institute Of Higher Education and Research" → "sriher"
const SKIP = new Set(['of', 'and', 'for', 'the', 'in', 'on', 'at', 'to', 'a']);
const acronym = (s) => words(s).filter((w) => !SKIP.has(w)).map((w) => w[0]).join('');

// Same words in the same order, allowing extra words on one side ("… (CEEW)", "… , New Delhi").
function nameMatches(author, names) {
  const a = norm(author);
  if (!a) return false;
  for (const n of names) {
    const k = norm(n);
    if (!k) continue;
    if (a === k) return true;
    // a short name (CSTEP, TERI, ICCT) must be a whole word of the author's name; a long one may sit inside it
    if (k.length <= 6) { if (words(author).includes(k) || acronym(author) === k) return true; }
    else if (a.includes(k) || (a.length >= 8 && k.includes(a))) return true;
  }
  return false;
}

function slugMatches(poster, slugs) {
  const p = norm(poster);
  if (!p) return false;
  for (const s of slugs) {
    const k = norm(s);
    if (!k) continue;
    if (p === k) return true;
    if (k.length >= 4 && p.length >= 4 && (p.startsWith(k) || k.startsWith(p))) return true;
  }
  return false;
}

/**
 * @returns true (own), false (written by someone else), or null (cannot tell)
 */
function ownerOf(platform, post, id) {
  if (!post || !id) return null;
  const author = String(post.author || post.author_name || '').trim();
  if (platform === 'x') {
    if (!author || !id.x) return null;
    return norm(author) === norm(id.x);
  }
  if (platform === 'ig') {
    if (!author || !id.ig) return null;
    return norm(author) === norm(id.ig);
  }
  if (platform === 'li') {
    const poster = liPoster(post.url);
    if (!author && !poster) return null;
    if (poster && slugMatches(poster, [...id.li, ...id.names])) return true;
    if (author && nameMatches(author, id.names)) return true;
    // a name that looks like the page slug ("wri-india" ↔ "WRI India")
    if (author && id.li.some((s) => norm(s) === norm(author))) return true;
    if (!id.li.length && !id.names.length) return null;
    return false;
  }
  return null;
}

/**
 * Split posts into own and not own for one organisation on one platform.
 * @returns { own: [], notOwn: [] }
 */
function splitOwn(platform, posts, org, cfg, meta) {
  const id = identity(org, cfg, meta);
  const own = [], notOwn = [];
  for (const p of posts || []) (ownerOf(platform, p, id) === false ? notOwn : own).push(p);
  return { own, notOwn };
}

/** Is this post the organisation's own? Cannot tell → true. Used where only the saved post and the organisation are known. */
function isOwn(platform, post, org, cfg, meta) {
  return ownerOf(platform, post, identity(org, cfg, meta)) !== false;
}

/**
 * The id of a LinkedIn post in any of its addresses. The same post is returned under more than one address (…/posts/<poster>_<title>-activity-<id>-xxxx
 * and …/feed/update/urn:li:activity:<id>), so the id, not the address, says whether two records are one post. '' when the address has none.
 */
function liPostId(url) {
  const m = /activity[-:](\d{15,})/.exec(String(url || ''));
  return m ? m[1] : '';
}

/** What makes a LinkedIn post one post: its activity id, else its address, else its date and start of text. */
function liPostKey(post) {
  const p = post || {};
  const id = liPostId(p.url || p.link);
  if (id) return `li:${id}`;
  return p.url || p.link || `${p.date}:${String(p.snippet || p.text || '').slice(0, 80)}`;
}

module.exports = { splitOwn, isOwn, ownerOf, identity, liPoster, liSlug, liPostId, liPostKey, norm, nameMatches, slugMatches, STOP };
