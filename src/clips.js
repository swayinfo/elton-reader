// Highlights made in other readers, brought into this one.
//
//   KOReader — `Book.sdr/metadata.epub.lua` next to the book (its own data file)
//              or the JSON its "Export highlights" writes;
//   Kindle   — «My Clippings.txt» from the device. KOReader can write that too.
//
// Nothing here touches Obsidian: text in, plain objects out. A Lua file is read
// as data by the small parser below and is never run.
//
// readClips(name, text) → [{ title, authors, percent, rating, status, items }]
//   item: { text, note, color, time, mark, at }   mark: the date as it is written
//   there, the same on every device; at: 0…1, how far into the book, or null

// ── Lua data ────────────────────────────────────────────────────────────────
// What KOReader writes is `return { ["key"] = value, … }`: nested tables of
// strings, numbers and true/false. A list comes back as an object with the keys
// "1", "2"… — listOf() puts it in order.
export function luaData(src) {
  let i = 0;
  const fail = (what) => { throw new Error(`lua: ${what} at ${i}`); };
  const skip = () => {
    for (;;) {
      while (i < src.length && /[\s\ufeff]/.test(src[i])) i++;
      if (!src.startsWith("--", i)) return;
      const long = /^--\[(=*)\[/.exec(src.slice(i, i + 40));
      if (long) {
        const end = src.indexOf("]" + long[1] + "]", i);
        i = end < 0 ? src.length : end + long[1].length + 2;
      } else {
        const end = src.indexOf("\n", i);
        i = end < 0 ? src.length : end + 1;
      }
    }
  };
  const PLAIN = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v" };
  const quoted = () => {
    const q = src[i++];
    let out = "", bytes = [];
    // \195\169 is one letter written as its UTF-8 bytes.
    const flush = () => {
      if (!bytes.length) return;
      out += new TextDecoder().decode(new Uint8Array(bytes));
      bytes = [];
    };
    for (;;) {
      if (i >= src.length) fail("unfinished string");
      const c = src[i++];
      if (c === q) { flush(); return out; }
      if (c !== "\\") { flush(); out += c; continue; }
      const e = src[i++];
      const num = /^\d{1,3}/.exec(src.slice(i - 1, i + 2));
      if (num) {
        i += num[0].length - 1;
        const n = Number(num[0]);
        if (n > 127) bytes.push(n);
        else { flush(); out += String.fromCharCode(n); }
        continue;
      }
      if (e === "x") {
        const n = parseInt(src.slice(i, i + 2), 16);
        i += 2;
        if (n > 127) bytes.push(n);
        else { flush(); out += String.fromCharCode(n || 0); }
        continue;
      }
      flush();
      if (e === "z") { while (/\s/.test(src[i] || "")) i++; continue; }
      if (e === "\r" && src[i] === "\n") i++;
      out += e === "\r" || e === "\n" ? "\n" : PLAIN[e] || e;
    }
  };
  const long = () => {
    const open = /^\[(=*)\[/.exec(src.slice(i, i + 40));
    if (!open) return null;
    const from = i + open[0].length, end = src.indexOf("]" + open[1] + "]", from);
    if (end < 0) fail("unfinished string");
    i = end + open[1].length + 2;
    return src.slice(from, end).replace(/^\r?\n/, "");
  };
  const value = (deep) => {
    skip();
    const c = src[i];
    if (c === "{") return table(deep + 1);
    if (c === '"' || c === "'") return quoted();
    if (c === "[") { const s = long(); if (s != null) return s; }
    const word = /^(?:-?0[xX][\da-fA-F]+|-?\d+\.?\d*(?:[eE][-+]?\d+)?|-?\.\d+|-?math\.huge|-?inf|nan|true|false|nil)/.exec(src.slice(i, i + 40));
    if (!word) {
      // Something that is no data at all («function: 0x41b7e8»): passed over.
      const odd = /^[A-Za-z_][^,\n}]*/.exec(src.slice(i, i + 200));
      if (!odd) fail("no value");
      i += odd[0].length;
      return null;
    }
    i += word[0].length;
    const w = word[0];
    if (w === "true") return true;
    if (w === "false") return false;
    if (w === "nil" || w === "nan") return null;
    if (/huge|inf/.test(w)) return w[0] === "-" ? -Infinity : Infinity;
    return Number(w);
  };
  const table = (deep) => {
    if (deep > 60) fail("too deep");
    i++;
    const out = Object.create(null);
    let n = 0;
    for (;;) {
      skip();
      if (i >= src.length) fail("unfinished table");
      if (src[i] === "}") { i++; return out; }
      let key = null;
      const name = /^([A-Za-z_]\w*)\s*=(?!=)/.exec(src.slice(i, i + 200));
      if (name) { key = name[1]; i += name[0].length; }
      else if (src[i] === "[" && !/^\[=*\[/.test(src.slice(i, i + 40))) {
        i++;
        key = value(deep);
        skip();
        if (src[i++] !== "]") fail("no ]");
        skip();
        if (src[i++] !== "=") fail("no =");
      }
      const v = value(deep);
      if (key == null) key = ++n;
      if (v != null) out[String(key)] = v;
      skip();
      if (src[i] === "," || src[i] === ";") i++;
    }
  };
  skip();
  if (/^return\b/.test(src.slice(i, i + 7))) i += 6;
  skip();
  if (src[i] !== "{") fail("no table");
  return table(0);
}
const listOf = (t) => t && typeof t === "object"
  ? Object.keys(t).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).map((k) => t[k]).filter((x) => x && typeof x === "object")
  : [];
const str = (x) => typeof x === "string" ? x.trim() : "";
// The middle of page n.
const share = (n, of) => typeof n === "number" && typeof of === "number" && of > 0 && n >= 0 ? Math.max(0, Math.min(1, (n - 0.5) / of)) : null;

// "2025-05-12 10:11:12" is the reader's own clock, so it is read as local time.
export function clipTime(s) {
  if (typeof s === "number" && s > 0) return s < 1e11 ? s * 1e3 : s;
  const m = /(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?/.exec(String(s || ""));
  if (!m) return 0;
  const t = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  return Number.isFinite(t) ? t : 0;
}

// ── KOReader ────────────────────────────────────────────────────────────────
const KO_COLORS = { red: "pink", orange: "orange", yellow: "yellow", green: "green", olive: "green", cyan: "blue", blue: "blue", purple: "purple" };
export function koreaderMeta(t) {
  const props = t.doc_props || {}, stats = t.stats || {}, sum = t.summary || {}, pages = t.doc_pages || stats.pages;
  const items = [];
  const add = (x, note) => {
    const text = str(x.text);
    if (!text) return;
    items.push({ text, note: note || "", color: KO_COLORS[x.color] || "", time: clipTime(x.datetime), mark: str(x.datetime), at: share(x.pageno != null ? x.pageno : x.page, pages) });
  };
  if (t.annotations) {
    // 2024.07 and later: one list; an entry without a "drawer" is a page bookmark.
    for (const a of listOf(t.annotations)) if (a.drawer) add(a, str(a.note));
  } else {
    // Before that: the highlights by page, the reader's own note in the bookmark
    // made with them. KOReader fills that text in by itself («Page 12 … @ date»)
    // until something is written there.
    const notes = new Map();
    for (const b of listOf(t.bookmarks)) {
      if (!b.highlighted) continue;
      const auto = /^\D*\[?\d*\]?\d+\s+([\s\S]*?)\s*@ \d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.exec(str(b.text));
      const said = auto ? auto[1].trim() : str(b.text);
      if (said && said !== str(b.notes)) notes.set(b.datetime, said);
    }
    for (const page of Object.keys(t.highlight || {}).sort((a, b) => a - b)) {
      for (const h of listOf(t.highlight[page])) add({ ...h, pageno: Number(page) }, notes.get(h.datetime));
    }
  }
  return {
    title: str(props.display_title) || str(props.title) || str(stats.title),
    authors: str(props.authors) || str(stats.authors),
    percent: typeof t.percent_finished === "number" ? Math.max(0, Math.min(1, t.percent_finished)) : null,
    rating: typeof sum.rating === "number" && sum.rating > 0 ? Math.min(5, Math.round(sum.rating)) : 0,
    status: { complete: "done", abandoned: "dropped", reading: "reading" }[sum.status] || "",
    items,
  };
}
export function koreaderJson(o) {
  const docs = Array.isArray(o) ? o : Array.isArray(o.documents) ? o.documents : [o];
  return docs.filter((d) => d && typeof d === "object" && Array.isArray(d.entries)).map((d) => ({
    title: str(d.title), authors: str(d.author), percent: null, rating: 0, status: "",
    items: d.entries.filter((e) => e && (e.sort == null || e.sort === "highlight") && str(e.text)).map((e) => ({
      text: str(e.text), note: str(e.note), color: KO_COLORS[e.color] || "", time: clipTime(e.time), mark: e.time ? String(e.time) : "", at: share(e.page, d.number_of_pages),
    })),
  }));
}

// ── Kindle ──────────────────────────────────────────────────────────────────
// The device writes it in its own language, so the kinds are told by a few
// words, and where in the book by the numbers.
const K_NOTE = /\bnote\b|заметк|笔记|筆記|\bnota\b|\bnotiz\b|メモ|notatk|\bnot\b|\bnotunuz|\bnotitie|\banm(?:ä|a)rkning/i;
const K_MARK = /bookmark|закладк|书签|書籤|lesezeichen|signet|segnalibro|marcador|ブックマーク|zak[łl]adk|yer işareti|bladwijzer/i;
const K_WORDS = /highlight|выделен|标注|標注|標註|markierung|surlign|evidenziazion|subrayad|destaque|ハイライト|zaznaczen|vurgu/i;
// How the months begin in the languages a Kindle speaks (accents taken off).
const K_MONTHS = ["январ|jan|ene|gen|sty|oca", "феврал|feb|fev|lut|sub", "март|mar|maa|mrt", "апрел|apr|avr|abr|kwi|nis", "ма|may|mai|mag|maj|mei", "июн|jun|juin|giu|cze|haz",
  "июл|jul|juil|lug|lip|tem", "август|aug|aou|ago|agu|sie", "сентябр|sep|set|wrz|eyl", "октябр|oct|okt|ott|out|paz|eki", "ноябр|nov|lis|kas", "декабр|dec|dez|dic|gru|ara"].map((x) => new RegExp(`^(?:${x})`));
function kindleTime(s) {
  // "2024年5月12日星期日 下午10:11:12"
  let m = /(\d{4})年(\d{1,2})月(\d{1,2})日\D*?(上午|下午|午前|午後)?\s*(\d{1,2}):(\d\d)(?::(\d\d))?/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], (+m[5] % 12) + (/下午|午後/.test(m[4] || "") ? 12 : m[4] ? 0 : +m[5] >= 12 ? 12 : 0), +m[6], +(m[7] || 0)).getTime();
  // "воскресенье, 12 мая 2024 г. в 10:11:12", "Sonntag, 12. Mai 2024 22:11:12", "domingo, 12 de mayo de 2024 22:11:12"
  m = /(\d{1,2})(?:\.|er)?\s+(?:de\s+)?(\p{L}+)\.?\s+(?:de\s+)?(\d{4})\D*?(\d{1,2}):(\d\d)(?::(\d\d))?(?:\s*([ap])\.?\s?m\b)?/iu.exec(s);
  if (m) {
    const name = m[2].toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""), k = K_MONTHS.findIndex((x) => x.test(name));
    if (k >= 0) return new Date(+m[3], k, +m[1], m[7] ? (+m[4] % 12) + (/p/i.test(m[7]) ? 12 : 0) : +m[4], +m[5], +(m[6] || 0)).getTime();
  }
  // "Added on Sunday, May 12, 2024 10:11:12 PM", "Added on Sunday, 12 May 2024 22:11:12"
  const t = Date.parse(s.replace(/^.*?(?:added on|добавлено:?)\s*/i, "").replace(/^[A-Za-z]+,\s*/, ""));
  return Number.isFinite(t) ? t : 0;
}
export function kindleClips(text) {
  const books = new Map();
  for (const raw of text.replace(/\r\n?/g, "\n").split(/^={8,}[ \t]*$/m)) {
    const lines = raw.replace(/[\ufeff\u200e\u200f]/g, "").replace(/^\n+/, "").split("\n");
    if (lines.length < 2) continue;
    const head = lines[0].trim(), meta = lines[1].trim();
    if (!head || !/^[-–—]/.test(meta)) continue;
    const m = /^(.*?)\s*[(（]([^()（）]*(?:\([^()]*\)[^()]*)*)[)）]$/.exec(head);
    const key = head.toLowerCase();
    if (!books.has(key)) books.set(key, { title: m && m[1] ? m[1] : head, authors: m && m[1] ? m[2] : "", percent: null, rating: 0, status: "", items: [], notes: [], end: 0 });
    const b = books.get(key);
    const parts = meta.split("|"), place = parts.slice(0, parts.length > 1 ? -1 : 1).join("|");
    // The location, when it is given, is finer than the page: the last of the two.
    const range = [...place.matchAll(/(\d+)(?:\s*[-–—]\s*(\d+))?/g)].pop();
    const from = range ? +range[1] : null;
    let to = range ? +(range[2] || range[1]) : null;
    // "1170-72" stands for 1170-1172.
    if (from != null && to < from) to = Number(String(from).slice(0, -String(to).length) + to);
    const body = lines.slice(2).join("\n").trim(), mark = parts.length > 1 ? parts[parts.length - 1].trim() : "", time = kindleTime(parts[parts.length - 1]);
    if (to) b.end = Math.max(b.end, to);
    const isMark = K_MARK.test(place), isNote = !K_WORDS.test(place) && K_NOTE.test(place);
    if (isMark || !body) continue;
    if (isNote) b.notes.push({ text: body, from, to });
    else b.items.push({ text: body, note: "", color: "", time, mark, at: null, from, to });
  }
  for (const b of books.values()) {
    // A passage made longer or shorter on the device leaves its earlier version
    // in the file: of two that overlap and hold one another, the later one stays.
    const flat = (s) => s.replace(/\s+/g, " ").toLowerCase();
    b.items = b.items.filter((x, i) => !b.items.some((y, j) => j > i && x.from != null && y.from != null && x.from <= y.to && y.from <= x.to
      && (flat(y.text).includes(flat(x.text)) || flat(x.text).includes(flat(y.text)))));
    // A note belongs to the passage it was written at.
    for (const n of b.notes) {
      const home = b.items.filter((x) => n.from != null && x.from != null && n.from >= x.from && n.from <= x.to).sort((x, y) => (x.to - x.from) - (y.to - y.from))[0];
      if (home) home.note = home.note ? home.note + "\n" + n.text : n.text;
    }
    // How far into the book: the end of it is not known, only how far the
    // clippings go. Good enough to tell two places with the same words apart.
    for (const x of b.items) { x.at = null; x.order = x.from; delete x.from; delete x.to; }
    delete b.notes;
    delete b.end;
  }
  return [...books.values()].filter((b) => b.items.length);
}

// Any of the three, told by what is inside and not by the name.
export function readClips(text) {
  const t = String(text || "").replace(/^\ufeff/, "");
  const first = t.trimStart()[0];
  if (/^={8,}[ \t]*\r?$/m.test(t)) return kindleClips(t);
  if (first === "{" || first === "[") {
    let o = null;
    try { o = JSON.parse(t); } catch { /* not JSON: maybe Lua */ }
    if (o && typeof o === "object") return koreaderJson(o).filter((b) => b.items.length);
  }
  if (/^\s*(?:--[^\n]*\n\s*)*return\s*\{/.test(t)) {
    const b = koreaderMeta(luaData(t));
    return b.items.length || b.percent != null ? [b] : [];
  }
  return [];
}

// ── Finding a passage in the book ───────────────────────────────────────────
// Compared by letters and digits alone: another reader's text differs in quotes,
// dashes, spaces, soft hyphens and line breaks, never in the letters.
const LETTER = /[\p{L}\p{N}]/u;
export function letters(s) {
  let out = "";
  const map = [];
  for (let i = 0; i < s.length;) {
    const cp = s.codePointAt(i), ch = String.fromCodePoint(cp);
    if (LETTER.test(ch)) {
      const low = ch.toLowerCase().normalize("NFKC");
      for (let k = 0; k < low.length; k++) { out += low[k]; map.push(i); }
    }
    i += ch.length;
  }
  return { out, map };
}
// blocks: the texts of the book's paragraphs, in order.
export function clipIndex(blocks) {
  const s = [], block = [], off = [];
  blocks.forEach((t, j) => {
    const m = letters(t);
    s.push(m.out);
    for (const o of m.map) { block.push(j); off.push(o); }
  });
  return { s: s.join(""), block, off, blocks };
}
// Letters of languages written without spaces: any piece of theirs is a word.
const SOLID = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
// Whether a cut in front of letter k goes through a word. A footnote number at
// its end does not belong to it.
function insideWord(ix, k) {
  if (k <= 0 || k >= ix.s.length || ix.block[k] !== ix.block[k - 1]) return false;
  const a = ix.s[k - 1], b = ix.s[k];
  if (SOLID.test(a) || SOLID.test(b) || /\p{N}/u.test(a) !== /\p{N}/u.test(b)) return false;
  return /^[\u00ad\u200b-\u200d\u2060\ufeff\p{M}]*$/u.test(ix.blocks[ix.block[k]].slice(ix.off[k - 1], ix.off[k]).replace(/^[^]/u, ""));
}
// The ways to look for a passage, the strictest first: [what, start → end or -1].
function waysTo(ix, need) {
  const n = need.length, ways = [];
  // One or two letters are found everywhere and mean nothing.
  if (!n || n < 3 && !SOLID.test(need)) return ways;
  ways.push([need, (k) => (insideWord(ix, k) || insideWord(ix, k + n) ? -1 : k + n)]);
  // Cut in the middle of a word there: long enough to be told all the same.
  if (n >= 12) ways.push([need, (k) => k + n]);
  // A footnote number or a caption caught inside: by the beginning and the end.
  if (n >= 60) ways.push([need.slice(0, 28), (k) => {
    const e = ix.s.indexOf(need.slice(-28), k + 28) + 28;
    return e >= 28 && Math.abs(e - k - n) <= n * 0.15 + 12 ? e : -1;
  }]);
  return ways;
}
// The next place from letter k on, or the last one before it: [start, end].
function seek(ix, [what, end], k, back) {
  while (k >= 0 && k <= ix.s.length) {
    k = back ? ix.s.lastIndexOf(what, k) : ix.s.indexOf(what, k);
    if (k < 0) break;
    const e = end(k);
    if (e >= 0) return [k, e];
    k += back ? -1 : 1;
  }
  return null;
}
// About two pages: how far off a place may be that is told by a page number.
const NEAR = 2500;
// Where in the book each passage stands. Those whose words stand in one place
// only are sure; the rest are looked for between them, by how far into the book
// the other reader had them: `at` (0…1) or `order`, a number that only grows.
// → for each: [{ block, text, from, to }], one per paragraph it runs over; or
// "many" when the words are met again and again and nothing tells the place; or null.
export function placeClips(ix, items) {
  const size = ix.s.length, shares = items.some((x) => x.at != null);
  const all = items.map((x) => {
    const c = { text: x.text, at: x.at != null ? x.at : shares ? null : x.order, spot: null, way: null };
    for (const w of size ? waysTo(ix, letters(x.text).out) : []) {
      const a = seek(ix, w, 0);
      if (!a) continue;
      c.way = w;
      c.first = a;
      if (!seek(ix, w, a[0] + 1)) c.spot = a;
      break;
    }
    return c;
  });
  const sure = all.filter((c) => c.spot && c.at != null).map((c) => [c.at, c.spot[0]]);
  const marks = [...(shares ? [[0, 0], [1, size]] : []), ...sure].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const low = marks[0], top = marks[marks.length - 1];
  // Before the first of them and after the last: at the pace of all.
  const pace = !low ? 0 : top[0] > low[0] ? (top[1] - low[1]) / (top[0] - low[0]) : top[1] / (top[0] || 1);
  const guess = (at) => {
    if (at == null || !low) return null;
    if (at <= low[0]) return Math.max(0, low[1] - pace * (low[0] - at));
    if (at >= top[0]) return Math.min(size, top[1] + pace * (at - top[0]));
    let i = marks.length - 1;
    while (marks[i][0] > at) i--;
    const a = marks[i], b = marks[i + 1];
    return a[1] + (b[1] - a[1]) * (at - a[0]) / (b[0] - a[0]);
  };
  let after = 0;
  for (const c of all.slice().sort((a, b) => (a.at || 0) - (b.at || 0))) {
    if (!c.spot && c.way) {
      const e = guess(c.at);
      if (e == null) {
        // A whole sentence met twice is the same sentence; a word is not.
        if (c.way[0].length >= 25) c.spot = seek(ix, c.way, after) || c.first;
      } else {
        const next = seek(ix, c.way, Math.round(e)), last = seek(ix, c.way, Math.round(e) - 1, true);
        const far = (x) => (x ? Math.abs(x[0] - e) : Infinity), one = far(next) <= far(last) ? next : last, other = one === next ? last : next;
        const beyond = seek(ix, c.way, one[0] + (one === next ? 1 : -1), one === last);
        if (c.way[0].length >= 25 || far(one) <= NEAR || far(one) <= NEAR * 4 && Math.min(far(other), far(beyond)) >= far(one) * 4) c.spot = one;
      }
    }
    if (c.spot) after = c.spot[1];
  }
  return all.map((c) => (c.spot ? cutOut(ix, c.text, c.spot[0], c.spot[1]) : c.way ? "many" : null));
}
// Letters from … to of the book as pieces of its paragraphs.
function cutOut(ix, text, from, to) {
  const parts = [];
  for (let k = from; k < to;) {
    const j = ix.block[k];
    let e = k;
    while (e + 1 < to && ix.block[e + 1] === j) e++;
    // Over several paragraphs: to the very end of one, from the very start of
    // the next, quotes and full stops included.
    const t = ix.blocks[j], a = k > from ? t.length - t.trimStart().length : ix.off[k];
    // The closing quote or full stop belongs to it when the other reader had it.
    let b = ix.off[e] + String.fromCodePoint(t.codePointAt(ix.off[e])).length;
    if (e + 1 < to) b = t.trimEnd().length;
    else {
      const rest = /[\p{L}\p{N}]([^\p{L}\p{N}]*)$/u.exec(text);
      const more = rest ? rest[1].replace(/\s+/g, "").length : 0;
      for (let n = 0; n < more && b < t.length && !LETTER.test(t[b]) && !/\s/.test(t[b]); n++) b++;
    }
    parts.push({ block: j, from: a, to: b, text: t.slice(a, b) });
    k = e + 1;
  }
  // The opening quote, by the same rule.
  const lead = /^\s*([^\p{L}\p{N}\s]+)/u.exec(text);
  if (lead) {
    const p = parts[0], t = ix.blocks[p.block];
    let n = lead[1].length;
    while (n-- > 0 && p.from > 0 && !LETTER.test(t[p.from - 1]) && !/\s/.test(t[p.from - 1])) p.from--;
    p.text = t.slice(p.from, p.to);
  }
  return parts;
}
