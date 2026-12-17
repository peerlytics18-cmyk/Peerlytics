// Citations, footnotes and equations in a document (PEER-49).
//
// In the text they are ordinary links to a place inside the document: "#cite-<id>" (or
// "#cite-<id>+<id>"), "#fn-<id>" and "#eq-<id>". The link mark has always existed, so a tab still
// running an older version keeps them. What they point at is kept on the file, shared by the
// group: files/{f}.sources.{id} (the list of sources) and files/{f}.notes.{id} (footnotes).
// Nothing stored is trusted: read it through normalizeRefs(). Used by the browser and the server.

const ID = '[a-z0-9]{6,20}';
const INSIDE = new RegExp(`^#(?:(cite)-(${ID}(?:\\+${ID}){0,9})|(fn|eq)-(${ID}))$`);
export const MAX_SOURCES = 200;
export const MAX_NOTES = 500;
export const MAX_NOTE = 600;
export const MAX_LATEX = 500;
export const NOTE_MARK = '*'; // what a footnote is in the text; its number comes at the end

export const newRefId = () => {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10));
  return [...bytes].map((b) => (b % 36).toString(36)).join('');
};
export const citeHref = (ids) => `#cite-${ids.join('+')}`;

/** { kind: 'cite' | 'fn' | 'eq', ids } of a link inside the document, or null for any other link. */
export function insideLink(href) {
  const m = INSIDE.exec(String(href ?? ''));
  return m ? { kind: m[1] || m[3], ids: (m[2] || m[4]).split('+') } : null;
}

const FIELD = {
  authors: { label: 'Authors', max: 1000, many: true, hint: 'One per line. A person: family name, then given names (Dorji, Karma). A single name or an organisation: as it is.' },
  year: { label: 'Year', max: 30, hint: 'For example 2023, or 2023, May 4 for a web page. Leave empty when there is no date.' },
  title: { label: 'Title', max: 300, needed: true },
  journal: { label: 'Journal', max: 200 },
  volume: { label: 'Volume', max: 20 },
  issue: { label: 'Issue', max: 20 },
  pages: { label: 'Pages', max: 30 },
  editors: { label: 'Editors of the book', max: 500, many: true, hint: 'One per line, like authors.' },
  book: { label: 'Title of the book', max: 300 },
  edition: { label: 'Edition', max: 30, hint: 'For example 2nd ed.' },
  publisher: { label: 'Publisher', max: 200 },
  site: { label: 'Website', max: 200 },
  url: { label: 'Web address or DOI', max: 500 },
};
export const SOURCE_FIELDS = FIELD;
export const SOURCE_TYPES = {
  article: { label: 'Journal article', fields: ['authors', 'year', 'title', 'journal', 'volume', 'issue', 'pages', 'url'] },
  book: { label: 'Book', fields: ['authors', 'year', 'title', 'edition', 'publisher', 'url'] },
  chapter: { label: 'Chapter in a book', fields: ['authors', 'year', 'title', 'editors', 'book', 'pages', 'publisher', 'url'] },
  web: { label: 'Web page', fields: ['authors', 'year', 'title', 'site', 'url'] },
  report: { label: 'Report or thesis', fields: ['authors', 'year', 'title', 'publisher', 'url'] },
};

const plain = (value, max, many = false) => {
  const text = [...String(typeof value === 'string' ? value : '')].map((c) => (c.codePointAt(0) < 32 && !(many && c === '\n') ? ' ' : c)).join('');
  return text.replace(/ +/g, ' ').trim().slice(0, max);
};

/** A source with only the fields of its type, or null without a title. */
export function normalizeSource(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = Object.hasOwn(SOURCE_TYPES, raw.type) ? raw.type : 'web';
  const out = { type };
  for (const name of SOURCE_TYPES[type].fields) {
    const value = plain(raw[name], FIELD[name].max, FIELD[name].many);
    if (value) out[name] = value;
  }
  return out.title ? out : null;
}

const ONE_ID = new RegExp(`^${ID}$`);
const entriesOf = (map) => Object.entries(map && typeof map === 'object' ? map : {}).filter(([id]) => ONE_ID.test(id));

/** { sources, notes } of a file document, cleaned. */
export function normalizeRefs(file) {
  const sources = {};
  for (const [id, raw] of entriesOf(file?.sources).slice(0, MAX_SOURCES)) {
    const source = normalizeSource(raw);
    if (source) sources[id] = source;
  }
  const notes = {};
  for (const [id, raw] of entriesOf(file?.notes).slice(0, MAX_NOTES)) {
    const text = plain(raw, MAX_NOTE);
    if (text) notes[id] = text;
  }
  return { sources, notes };
}

/**
 * The sources and footnotes some HTML really uses, for the frozen copy made at hand-in. At most
 * `maxChars` of them, so the report stays under Firestore's limit and handing in can't fail.
 */
export function usedRefs(html, refs, maxChars = 120_000) {
  const out = { sources: {}, notes: {} };
  let size = 0;
  const take = (to, from, id) => {
    if (!Object.hasOwn(from, id) || Object.hasOwn(to, id)) return;
    size += JSON.stringify(from[id]).length + id.length;
    if (size <= maxChars) to[id] = from[id];
  };
  for (const m of String(html || '').matchAll(/href="(#(?:cite|fn)-[a-z0-9+]+)"/g)) {
    const link = insideLink(m[1]);
    for (const id of link?.ids || []) take(link.kind === 'cite' ? out.sources : out.notes, link.kind === 'cite' ? refs.sources : refs.notes, id);
  }
  return out;
}

// ---------------------------------------------------------------- APA 7

const people = (text) => String(text || '').split('\n').map((s) => s.trim()).filter(Boolean);
const initials = (given) =>
  given.split(/\s+/).filter(Boolean).map((word) => word.split('-').filter(Boolean).map((p) => `${[...p][0].toUpperCase()}.`).join('-')).join(' ');

function personParts(person) {
  const at = person.indexOf(',');
  if (at < 1) return { family: person, given: '' };
  return { family: person.slice(0, at).trim(), given: initials(person.slice(at + 1).trim()) };
}
const inverted = (p) => {
  const { family, given } = personParts(p);
  return given ? `${family}, ${given}` : family;
};

function authorList(names) {
  if (names.length < 2) return names.join('');
  if (names.length > 20) return `${names.slice(0, 19).join(', ')}, . . . ${names.at(-1)}`;
  return `${names.slice(0, -1).join(', ')}, & ${names.at(-1)}`;
}

const dot = (text) => (/[.?!]$/.test(text) ? text : `${text}.`);
const ranges = (text) => text.replace(/(\d)\s*-\s*(\d)/g, '$1–$2');

function addressOf(url) {
  const v = String(url || '').trim();
  const doi = /^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i.exec(v);
  if (doi) return `https://doi.org/${doi[1]}`;
  if (/^https?:\/\/\S+$/i.test(v)) return v;
  return /^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v) ? `https://${v}` : null;
}

/** One entry of the reference list: [{ text, italic?, href? }]. */
export function referenceParts(source) {
  const s = source;
  const parts = [];
  const add = (text, more) => text && parts.push({ text, ...more });
  const authors = authorList(people(s.authors).map(inverted));
  const date = `(${s.year || 'n.d.'}).`;
  const ownWork = s.type !== 'article' && s.type !== 'chapter'; // its own title is in italics
  const edition = s.type === 'book' && s.edition ? ` (${s.edition})` : '';
  const title = () => {
    if (!edition) add(dot(s.title), { italic: ownWork });
    else {
      add(s.title, { italic: true });
      add(`${edition}.`);
    }
  };
  if (authors) {
    add(`${dot(authors)} ${date} `);
    title();
  } else {
    title();
    add(` ${date}`);
  }
  if (s.type === 'article' && s.journal) {
    add(' ');
    add(s.volume ? `${s.journal}, ${s.volume}` : s.journal, { italic: true });
    add(`${s.issue ? `(${s.issue})` : ''}${s.pages ? `, ${ranges(s.pages)}` : ''}.`);
  }
  if (s.type === 'chapter' && s.book) {
    const editors = people(s.editors).map((p) => {
      const { family, given } = personParts(p);
      return given ? `${given} ${family}` : family;
    });
    const named = editors.length > 2 ? `${editors.slice(0, -1).join(', ')}, & ${editors.at(-1)}` : editors.join(' & ');
    add(` In ${named ? `${named} (${editors.length > 1 ? 'Eds.' : 'Ed.'}), ` : ''}`);
    add(s.book, { italic: true });
    add(s.pages ? ` (pp. ${ranges(s.pages)}).` : '.');
  }
  // APA leaves the site or publisher out when it is also the author.
  const from = s.type === 'web' ? s.site : s.publisher;
  if (from && from !== s.authors) add(` ${dot(from)}`);
  const href = addressOf(s.url);
  if (href) {
    add(' ');
    add(href, { href });
  }
  return parts;
}
export const referenceText = (source) => referenceParts(source).map((p) => p.text).join('');

/** { who, year } as written in the text. `narrative`: "Dorji and Lhamo", not "Dorji & Lhamo". */
export function citeParts(source, narrative = false) {
  const names = people(source.authors).map((p) => personParts(p).family);
  const words = source.title.split(/\s+/);
  const short = words.slice(0, 5).join(' ').replace(/[.,:;]+$/, '');
  const who = names.length > 2 ? `${names[0]} et al.` : names.length ? names.join(narrative ? ' and ' : ' & ') : `“${short}”`;
  const year = source.year ? /^\d{4}[a-z]?/.exec(source.year)?.[0] || source.year : 'n.d.';
  return { who, year };
}

/** "(Dorji, 2023, p. 4; Lhamo & Wangmo, 2021)" or, narrative, "Dorji (2023, p. 4)". */
export function citeText(sources, { narrative = false, page = '' } = {}) {
  const where = plain(page, 30).replace(/^pp?\.\s*/i, '');
  const at = where && sources.length === 1 ? `, ${/[-–,]/.test(where) ? 'pp.' : 'p.'} ${ranges(where)}` : '';
  const parts = sources.map((s) => citeParts(s, narrative)).sort((a, b) => a.who.localeCompare(b.who) || a.year.localeCompare(b.year));
  if (!narrative) return `(${parts.map((p) => `${p.who}, ${p.year}${at}`).join('; ')})`;
  const list = parts.map((p) => `${p.who} (${p.year}${at})`);
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

/** The citation's text after its source was corrected; a page number and the writer's words stay. */
export function updateCiteText(text, before, after) {
  for (const narrative of [false, true]) {
    const old = citeParts(before, narrative);
    const now = citeParts(after, narrative);
    const at = text.indexOf(old.who);
    const year = at < 0 ? -1 : text.indexOf(old.year, at + old.who.length);
    if (year >= 0) return text.slice(0, at) + now.who + text.slice(at + old.who.length, year) + now.year + text.slice(year + old.year.length);
  }
  return text;
}

/** [[id, source]] in the order of the reference list. */
export const sortedSources = (sources) =>
  Object.entries(sources).sort(([, a], [, b]) => referenceText(a).localeCompare(referenceText(b), 'en', { sensitivity: 'base' }));
