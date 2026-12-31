/* Books that are not EPUB, FB2 or PDF: plain text, Word documents, Kindle books
 * without copy protection and comic archives.
 *
 * Everything here works on bytes and returns either ready pages of the reader
 * (text, Word) or chapters as DOM bodies that go through the same path as the
 * chapters of an EPUB (Kindle). Nothing from Obsidian is used, so each parser
 * can be tried on its own.
 *
 * Разбор форматов: текст, Word, Kindle без защиты, комиксы.
 */

// A failure with a reason the reader can be told about.
export class FormatError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const bytesOf = (buf) => (buf instanceof Uint8Array ? buf : new Uint8Array(buf));
const decode = (enc, b) => new TextDecoder(enc).decode(b);
const count = (s, re) => (s.match(re) || []).length;

/* ── Plain text ──────────────────────────────────────────────────────────── */

// Text files say nothing about their encoding. UTF-8 is recognised by itself;
// for the rest each candidate is tried on the beginning of the file, and the one
// that gives ordinary words of its language wins.
export function decodeText(buf) {
  const b = bytesOf(buf);
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return decode("utf-8", b.subarray(3));
  if (b[0] === 0xff && b[1] === 0xfe) return decode("utf-16le", b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return decode("utf-16be", b.subarray(2));
  const head = b.subarray(0, 120000);
  // Two bytes to a letter, and no mark that says so: every other byte is a small
  // number (0 for Latin letters, 4 for Russian). As UTF-8 that is not even wrong.
  const low = [0, 0];
  for (let i = 0; i < head.length; i++) if (head[i] < 32 && head[i] !== 9 && head[i] !== 10 && head[i] !== 13) low[i & 1]++;
  if (low[0] + low[1] > head.length * 0.2) return decode(low[1] > low[0] ? "utf-16le" : "utf-16be", b);
  const loose = decode("utf-8", head);
  if (count(loose, /\ufffd/g) <= loose.length * 0.002) return decode("utf-8", b);
  let hi = 0, latin = 0;
  for (let i = 0; i < head.length; i++) { const c = head[i]; if (c > 127) hi++; else if ((c > 64 && c < 91) || (c > 96 && c < 123)) latin++; }
  // A few accented letters among many plain ones: a Western European text.
  if (hi < latin * 0.25) return decode("windows-1252", b);
  let best = "windows-1251", top = -9;
  for (const enc of ["windows-1251", "koi8-r", "ibm866", "gb18030", "big5", "shift_jis", "euc-kr"]) {
    let s;
    try { s = decode(enc, head); } catch { continue; }
    const all = count(s, /[\u0080-\uffff]/g) || 1, bad = count(s, /[\ufffd\u0080-\u009f\u2500-\u25ff\ue000-\uf8ffЂЃѓЉЊЌЋЏђљњќћџЎўЈҐ]/g);
    const score = /^(windows|koi|ibm)/.test(enc)
      ? (count(s, /[а-яё]/g) + count(s, /[А-ЯЁ]/g) * 0.2 + count(s, /[оеаинтсрвл]/g) - bad * 3) / all
      : (count(s, /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3\u3000-\u3011\uff00-\uff5e]/g) * 0.6 + Math.min(0.06, count(s, /[的一是不了人我在有他这這中大来來上国國のにはをたがで이다는을에]/g) / all) * all * 12 - bad * 3) / all;
    if (score > top) { top = score; best = enc; }
  }
  return decode(best, b);
}

const CHAPTER = /^(глава|часть|книга|том|раздел|пролог|эпилог|введение|вступление|предисловие|послесловие|заключение|от автора|chapter|part|book|volume|prologue|epilogue|introduction|preface|foreword|afterword|conclusion)(?=$|[\s.:,—–-])/i;
const PART = /^(часть|книга|том|part|book|volume)(?=[\s.:])/i;
const CJK_CHAPTER = /^第\s*[一二三四五六七八九十百千零〇两0-9０-９]+\s*[章回卷节節部篇集話话]|^(序章|序言|楔子|前言|后记|後記|尾声|尾聲|引子)(?=$|[\s：:])/;
const CJK_PART = /^第\s*[一二三四五六七八九十百千零〇两0-9０-９]+\s*[卷部篇集]/;
// Whether a line is the title of a chapter: "part", "chapter" or "".
const titleLine = (t) => {
  if (t.length > 110 || /[,;]$/.test(t)) return "";
  if (CJK_CHAPTER.test(t) && t.length < 45) return CJK_PART.test(t) ? "part" : "chapter";
  const m = t.match(CHAPTER);
  if (!m) return "";
  // «Часть людей ушла.» is a sentence, «Часть первая» is a title.
  const rest = t.slice(m[0].length).replace(/^[\s.:,—–-]+/, "");
  if (rest && /[.!?…]$/.test(t) && t.split(/\s+/).length > 7) return "";
  if (rest && !/^([\dIVXLC]|[А-ЯЁA-Z«"“]|перв|втор|трет|четв|пят|шест|седьм|восьм|девят|десят|one|two|three|four|five|six|seven|eight|nine|ten|the)/.test(rest)) return "";
  return PART.test(t) ? "part" : "chapter";
};
const isCjk = (c) => /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/.test(c || "");
const gap = (a, b) => (isCjk(a[a.length - 1]) && isCjk(b[0]) || /[A-Za-zА-Яа-яЁё]-$/.test(a) && /^[a-zа-яё]/.test(b) ? "" : " ");
const glued = (lines) => lines.reduce((s, l, i) => s + (i ? gap(lines[i - 1], l) : "") + l, "");
const CLOSED = /[.!?…。．！？」』”"»]$/, CAPITAL = /^[^\p{L}]*\p{Lu}/u;

// The paragraphs of a text file. In some a line is a paragraph; in others the
// lines were broken by hand at a fixed width and paragraphs are told apart by an
// empty line or by an indent.
export function textBlocks(text) {
  let lines = String(text).split("\u0000").join("").replace(/\ufeff/g, "").replace(/\r\n?|[\u2028\u2029\v\u0085]/g, "\n").replace(/\f/g, "\n\n").split("\n").map((l) => l.replace(/\t/g, "    ").replace(/\s+$/, ""));
  // A margin of spaces in front of every line is not an indent.
  const margin = lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length).sort((a, b) => a - b);
  const edge = margin.length ? margin[Math.floor(margin.length * 0.1)] : 0;
  if (edge) lines = lines.map((l) => (/^ *$/.test(l.slice(0, edge)) ? l.slice(edge) : l.trim()));
  const full = lines.filter((l) => l.trim());
  if (!full.length) return [];
  // Double spacing: an empty line after every line, two between paragraphs. Told
  // from paragraphs set apart by empty lines by how the lines end: in the middle
  // of a sentence.
  let pairs = 0, open = 0, tight = 0;
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].trim()) continue;
    if (lines[i + 1].trim()) tight++;
    else if (i + 2 < lines.length && lines[i + 2].trim()) { pairs++; if (!CLOSED.test(lines[i])) open++; }
  }
  const spaced = tight < full.length * 0.1 && pairs > full.length * 0.5 && open > pairs * 0.5;
  if (spaced) lines = lines.filter((l, i) => l.trim() || !(i && lines[i - 1].trim() && lines[i + 1] && lines[i + 1].trim()));
  // A Chinese character is as wide as two letters.
  const wide = (l) => l.length + count(l, /[\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/g);
  const lens = full.map(wide).sort((a, b) => a - b);
  const at = (q) => lens[Math.min(lens.length - 1, Math.floor(lens.length * q))];
  const starts = (l) => /^( {2,}|\u3000+)\S/.test(l), indented = full.filter(starts).length;
  // Conversation is mostly one-line paragraphs: then the few lines without an
  // indent are the rest of the full line before them.
  const width = at(0.9);
  let tails = 0, firm = 0;
  for (let i = 1; i < lines.length; i++) if (lines[i].trim() && lines[i - 1].trim() && !starts(lines[i])) { tails++; if (wide(lines[i - 1]) > width * 0.75) firm++; }
  const byIndent = indented > full.length * 0.04 && (indented < full.length * 0.6 || tails > 4 && firm > tails * 0.9);
  // Lines that go on in the next one. Broken at a fixed width they rarely end
  // with a full stop; where nearly all do, a line is a paragraph. And where
  // nearly every next one opens with a capital letter, these are verses.
  let followed = 0, on = 0, closed = 0, capital = 0;
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i].trim(), b = lines[i + 1].trim();
    if (!a || !b) continue;
    followed++;
    if (byIndent && starts(lines[i + 1])) continue;
    on++;
    if (CLOSED.test(a)) closed++;
    if (CAPITAL.test(b)) capital++;
  }
  const wrapped = full.length > 8 && at(0.98) <= 130 && at(0.75) >= 40 && (followed > full.length * 0.4 && indented < full.length * 0.7 || byIndent && indented >= full.length * 0.6) && closed < on * 0.6;
  const gaps = lines.length - full.length, byGap = gaps > full.length * 0.03, poem = capital > on * 0.8;
  if (!wrapped) return full.map((l) => [l.trim()]);
  // A whole poem without one empty line: its lines, close to each other.
  if (poem && !byGap) return lines.flatMap((l, i) => (l.trim() ? [Object.assign([l.trim()], { verse: i && !lines[i - 1].trim() ? "er-verse er-verse-new" : "er-verse" })] : []));
  const out = [];
  let run = [];
  const flush = () => { if (run.length) out.push(run); run = []; };
  for (const l of lines) {
    if (!l.trim()) { flush(); continue; }
    // Without an indent, but after a short last line: a heading, not its end.
    // In a double-spaced file one empty line may stand between two replies as
    // well: a line that stops short of the edge ends its paragraph, and the title
    // of a chapter is not the end of one.
    if (run.length && spaced && (wide(run[run.length - 1]) < width * 0.8 || wide(l) < width * 0.6 && titleLine(l.trim()))) flush();
    else if (run.length && byIndent && (starts(l) || wide(run[run.length - 1]) < width * 0.6 && CLOSED.test(run[run.length - 1]))) flush();
    else if (run.length && !byGap && !byIndent && wide(run[run.length - 1]) < width * 0.75 && /[.!?…»"”:。！？」』：]$/.test(run[run.length - 1])) flush();
    run.push(l);
  }
  flush();
  return out.map((r) => {
    // Short lines standing together are verse or an address: they stay lines.
    const own = r.map((l) => l.trim());
    const verse = own.length > 1 && (own.every((l) => wide(l) < width * 0.72 && wide(l) < 60) || poem && own.slice(1).filter((l) => CAPITAL.test(l)).length >= (own.length - 1) * 0.6);
    return verse ? own : [glued(own)];
  });
}

export function textToHtml(text) {
  const blocks = textBlocks(text);
  if (!blocks.length) throw new FormatError("empty");
  const plain = blocks.map((b) => b.join(" "));
  const kind = plain.map(titleLine);
  // Chapters marked by a bare number: only when they go up one by one and stand
  // well apart — otherwise these are the page numbers of a scanned book.
  if (kind.filter((k) => k === "chapter").length < 2) {
    const roman = (s) => { let n = 0, p = 0; for (const c of s.split("").reverse()) { const v = { I: 1, V: 5, X: 10, L: 50, C: 100 }[c]; n += v < p ? -v : v; p = Math.max(p, v); } return n; };
    let want = 1;
    const found = [];
    plain.forEach((t, i) => {
      const m = t.match(/^(?:([IVXLC]{1,7})|(\d{1,3}))\.?$/);
      if (m && (m[1] ? roman(m[1]) : Number(m[2])) === want) { found.push(i); want++; }
    });
    const far = found.slice(1).map((x, k) => plain.slice(found[k], x).reduce((n, t) => n + t.length, 0)).sort((a, b) => a - b);
    if (found.length >= 3 && far[Math.floor(far.length / 2)] > 3500) for (const i of found) kind[i] = "chapter";
  }
  const parts = kind.includes("part") && kind.includes("chapter");
  const out = [];
  let sec = [];
  const flush = () => { if (sec.length) out.push(`<div class="er-section">${sec.join("\n")}</div>`); sec = []; };
  for (let i = 0; i < blocks.length; i++) {
    if (kind[i]) {
      flush();
      const h = parts && kind[i] === "chapter" ? 3 : 2;
      sec.push(`<h${h}>${esc(plain[i])}</h${h}>`);
    } else sec.push(`<p${blocks[i].verse ? ` class="${blocks[i].verse}"` : ""}>${blocks[i].map(esc).join("<br>")}</p>`);
  }
  flush();
  return out.join("\n");
}

/* ── Word (.docx) ────────────────────────────────────────────────────────── */

const kids = (el, name) => Array.from(el ? el.childNodes : []).filter((n) => n.nodeType === 1 && (!name || n.localName === name));
const first = (el, ...path) => path.reduce((e, n) => (e ? kids(e, n)[0] || null : null), el);
const attr = (el, name) => {
  if (!el) return null;
  for (const a of Array.from(el.attributes || [])) if (a.localName === name || a.name === name) return a.value;
  return null;
};
const on = (el) => !!el && !/^(0|false|off|none)$/i.test(attr(el, "val") || "1");
// Rows and cells, also those that a form or a change by somebody else wraps up.
const deep = (el, name) => kids(el).flatMap((n) => (n.localName === name ? [n] : /^(sdt|sdtContent|customXml|ins|moveTo)$/.test(n.localName) ? deep(n, name) : []));
// A number of the file within its bounds: a damaged one must not count to a billion.
const within = (v, max, or) => { const n = Math.floor(Number(v)); return v != null && n >= 0 && n <= max ? n : or; };

// `zip`: the opened archive (JSZip); `img(dataUrl)`: the reader's own picture
// markup. Headings come from the styles, whatever language Word was in.
export async function docxToHtml(zip, img) {
  const xml = async (name) => {
    const f = zip.file(name);
    if (!f) return null;
    const d = new DOMParser().parseFromString(await f.async("string"), "application/xml");
    return d.getElementsByTagName("parsererror").length ? null : d.documentElement;
  };
  const root = await xml("_rels/.rels");
  const mainRel = kids(root).find((r) => /\/officeDocument$/.test(attr(r, "Type") || ""));
  const mainName = (mainRel ? attr(mainRel, "Target") : "word/document.xml").replace(/^\//, "");
  const doc = await xml(mainName);
  const body = first(doc, "body");
  if (!body) throw new FormatError("docx");
  const dir = mainName.replace(/[^/]*$/, "");
  const relsOf = async (name) => {
    const out = {};
    for (const r of kids(await xml(`${dir}_rels/${name}.rels`))) out[attr(r, "Id")] = { to: attr(r, "Target") || "", out: attr(r, "TargetMode") === "External" };
    return out;
  };
  const styles = {};
  for (const s of kids(await xml(dir + "styles.xml"), "style")) {
    const lvl = attr(first(s, "pPr", "outlineLvl"), "val");
    styles[attr(s, "styleId")] = { name: String(attr(first(s, "name"), "val") || "").toLowerCase(), base: attr(first(s, "basedOn"), "val"), lvl: lvl == null ? null : Number(lvl), b: first(s, "rPr", "b"), i: first(s, "rPr", "i"), num: first(s, "pPr", "numPr") };
  }
  const inherit = (id, key) => { for (let s = styles[id], n = 0; s && n < 12; s = styles[s.base], n++) if (s[key] != null) return s[key]; return null; };
  const nameOf = (id) => { const s = styles[id]; return s ? s.name : String(id || "").toLowerCase(); };
  // Lists: how each level is numbered, and where the count stands. Lists that
  // share one pattern go on counting together unless a new start is set.
  const patterns = {}, nums = {}, counts = {};
  for (const n of kids(await xml(dir + "numbering.xml"))) {
    if (n.localName === "abstractNum") patterns[attr(n, "abstractNumId")] = Object.fromEntries(kids(n, "lvl").map((l) => [attr(l, "ilvl"), { fmt: attr(first(l, "numFmt"), "val") || "decimal", text: attr(first(l, "lvlText"), "val"), from: attr(first(l, "start"), "val") }]));
    if (n.localName === "num") {
      const id = attr(n, "numId"), base = attr(first(n, "abstractNumId"), "val"), own = kids(n, "lvlOverride").map((o) => [attr(o, "ilvl"), attr(first(o, "startOverride"), "val")]).filter((o) => o[1] != null);
      nums[id] = { levels: patterns[base] || {}, key: own.length ? "n" + id : "a" + base, from: Object.fromEntries(own) };
    }
  }
  const marker = (num) => {
    const list = nums[attr(first(num, "numId"), "val")], lvl = within(attr(first(num, "ilvl"), "val"), 8, 0);
    if (!list) return null;
    const at = counts[list.key] || (counts[list.key] = []), how = list.levels[lvl] || { fmt: "bullet" };
    const start = (k) => within(list.from[k] != null ? list.from[k] : (list.levels[k] || {}).from, 32767, 1);
    at.length = Math.min(at.length, lvl + 1);
    for (let k = at.length; k < lvl; k++) at[k] = start(k);
    at[lvl] = at[lvl] == null ? start(lvl) : at[lvl] + 1;
    if (how.fmt === "none") return { lvl, text: "" };
    if (how.fmt === "bullet") return { lvl, text: "•" };
    const text = String(how.text == null ? `%${lvl + 1}.` : how.text).replace(/%(\d)/g, (m, d) => listMark(at[d - 1] == null ? start(d - 1) : at[d - 1], (list.levels[d - 1] || how).fmt));
    return { lvl, text: text.trim(), number: true };
  };
  const media = new Map();
  const picture = async (rels, id) => {
    const r = rels[id];
    if (!r || r.out) return "";
    const name = r.to.startsWith("/") ? r.to.slice(1) : (dir + r.to).replace(/[^/]+\/\.\.\//g, "");
    if (!media.has(name)) {
      const f = zip.file(name), type = imageType(f ? await f.async("uint8array") : new Uint8Array(0));
      media.set(name, f && type ? img(`data:${type};base64,${await f.async("base64")}`) : "");
    }
    return media.get(name);
  };
  const notes = [];
  // One run of text with its look.
  const run = async (r, rels, st) => {
    const pr = first(r, "rPr"), own = (k) => { const e = first(pr, k); return e ? on(e) : null; };
    const rs = attr(first(pr, "rStyle"), "val");
    const look = (k) => { const v = own(k); if (v != null) return v; return rs && inherit(rs, k) ? on(inherit(rs, k)) : false; };
    if (own("vanish")) return "";
    let out = "";
    for (const n of kids(r)) {
      const t = n.localName;
      if (t === "t") out += esc(n.textContent);
      else if (t === "tab") out += " ";
      else if (t === "br" || t === "cr") out += /^(page|column)$/.test(attr(n, "type") || "") ? "" : "<br>";
      else if (t === "noBreakHyphen") out += "\u2011";
      else if (t === "drawing" || t === "pict" || t === "object") out += await pictures(n, rels, st);
      else if (t === "AlternateContent") {
        // The same thing twice, for new versions of Word and for old: the second
        // only when the first gave neither a picture nor a frame of text.
        const had = st.after.length, pic = await pictures(first(n, "Choice"), rels, st);
        out += pic || (st.after.length > had ? "" : await pictures(first(n, "Fallback"), rels, st));
      }
      // Characters with their reading above them: the characters.
      else if (t === "ruby") out += await inline(first(n, "rubyBase"), rels, st);
      else if (t === "footnoteReference" || t === "endnoteReference") {
        const key = (t === "footnoteReference" ? "f" : "e") + attr(n, "id");
        let k = notes.indexOf(key);
        if (k < 0) k = notes.push(key) - 1;
        out += `<sup><a class="er-fb2-ref er-link" data-er-ref="docx:note:${esc(key)}">${k + 1}</a></sup>`;
      }
    }
    if (!out) return "";
    if (/<img/.test(out)) return out;
    if (!st.title && look("b")) out = `<strong>${out}</strong>`;
    if (look("i")) out = `<em>${out}</em>`;
    const up = attr(first(pr, "vertAlign"), "val");
    if (up === "superscript" && !/data-er-ref/.test(out)) out = `<sup>${out}</sup>`;
    if (up === "subscript") out = `<sub>${out}</sub>`;
    return out;
  };
  const pictures = async (el, rels, st) => {
    let out = "";
    if (!el) return out;
    for (const n of Array.from(el.getElementsByTagName("*"))) {
      // What stands in a frame of text comes with that text (`el` itself may be
      // in one: that is the text being made).
      const frame = n.parentNode.closest && n.parentNode.closest("txbxContent");
      if (frame && el.contains(frame)) continue;
      if (n.localName === "blip") out += await picture(rels, attr(n, "embed") || attr(n, "link"));
      else if (n.localName === "imagedata") out += await picture(rels, attr(n, "id"));
      else if (n.localName === "txbxContent") { const boxed = await blocks(n, rels); if (boxed) st.after.push(boxed); }
    }
    return out;
  };
  const inline = async (el, rels, st) => {
    let out = "";
    for (const n of kids(el)) {
      const t = n.localName;
      if (t === "r") {
        // A field: its instruction is not text, its result is.
        const f = first(n, "fldChar"), k = f && attr(f, "fldCharType");
        if (k === "begin") st.field.push("code");
        else if (k === "separate" && st.field.length) st.field[st.field.length - 1] = "text";
        else if (k === "end") st.field.pop();
        else if (!st.field.includes("code")) out += await run(n, rels, st);
      } else if (t === "hyperlink") {
        const inner = await inline(n, rels, st), to = attr(n, "anchor");
        out += to && inner && !attr(n, "id") ? `<a class="er-fb2-ref er-link" data-er-ref="docx:mark:${esc(to)}">${inner}</a>` : inner;
      } else if (t === "bookmarkStart") {
        const name = attr(n, "name");
        if (name && !/^_GoBack$/.test(name)) out += `<span data-er-id="docx:mark:${esc(name)}"></span>`;
      } else if (/^(ins|smartTag|sdt|sdtContent|fldSimple|moveTo|customXml|dir|bdo)$/.test(t)) out += await inline(n, rels, st);
      else if (t === "oMath" || t === "oMathPara") out += esc(n.textContent);
      else if (t === "AlternateContent") out += await inline(first(n, "Choice") || first(n, "Fallback"), rels, st);
    }
    return out;
  };
  const heading = (pr, id) => {
    const own = attr(first(pr, "outlineLvl"), "val"), name = nameOf(id);
    if (/^(title|название)$/.test(name)) return 1;
    const m = name.match(/^(?:heading|заголовок|标题)\s*(\d)/);
    const lvl = m ? Number(m[1]) - 1 : own != null ? Number(own) : inherit(id, "lvl");
    return lvl != null && lvl < 9 ? Math.min(6, lvl + 1) : 0;
  };
  const para = async (p, rels) => {
    const pr = first(p, "pPr"), id = attr(first(pr, "pStyle"), "val"), name = nameOf(id);
    // The table of contents typed into the document: the reader has its own.
    if (/^(toc|оглавление)\s*\d/.test(name) || /^toc \d/.test(name)) return "";
    const h = heading(pr, id), st = { title: h > 0, field: [], after: [] };
    let inner = (await inline(p, rels, st)).replace(/<\/(strong|em)><\1>/g, "");
    const bare = inner.replace(/<span data-er-id="[^"]*"><\/span>/g, "");
    const hasText = bare.replace(/<[^>]+>/g, "").trim(), hasPic = /<img/.test(bare);
    const after = st.after.length ? "\n" + st.after.join("\n") : "";
    if (!hasText && !hasPic) return (bare === inner ? "" : inner) + after;
    const num = first(pr, "numPr") || inherit(id, "num"), li = num && hasText ? marker(num) : null;
    if (h && hasText) return `<h${h}>${li && li.number ? esc(li.text) + " " : ""}${inner.replace(/<br>/g, " ")}</h${h}>${after}`;
    if (li) return `<p class="er-li er-li-${Math.min(3, li.lvl)}">${li.text ? `<span class="er-li-mark">${esc(li.text)}</span> ` : ""}${inner}</p>${after}`;
    // The style itself may be bold or slanted: a quote, a subtitle.
    if (hasText && /^(subtitle|подзаголовок)$/.test(name)) return `<p class="er-role-subtitle">${inner}</p>${after}`;
    if (hasText && /quote|цитата|epigraph|эпиграф/.test(name)) return `<p class="er-role-cite">${inner}</p>${after}`;
    if (hasText && inherit(id, "b") && on(inherit(id, "b")) && !/<strong>/.test(inner)) inner = `<strong>${inner}</strong>`;
    if (hasText && inherit(id, "i") && on(inherit(id, "i")) && !/<em>/.test(inner)) inner = `<em>${inner}</em>`;
    return `<p>${inner}</p>${after}`;
  };
  const table = async (t, rels) => {
    const rows = [];
    for (const tr of deep(t, "tr")) {
      const cells = [];
      for (const tc of deep(tr, "tc")) {
        const merge = first(tc, "tcPr", "vMerge");
        if (merge && attr(merge, "val") !== "restart") continue;
        const span = Number(attr(first(tc, "tcPr", "gridSpan"), "val") || 1);
        const inner = (await blocks(tc, rels)).replace(/<\/(p|h[1-6])>\s*<(p|h[1-6])[^>]*>/g, "<br>").replace(/<\/?(p|h[1-6])[^>]*>/g, "");
        cells.push(`<td${span > 1 ? ` colspan="${span}"` : ""}>${inner}</td>`);
      }
      if (cells.length) rows.push(`<tr>${cells.join("")}</tr>`);
    }
    // A frame around the text, not a table: one cell holding paragraphs.
    const lone = deep(t, "tr").flatMap((tr) => deep(tr, "tc"));
    if (rows.length === 1 && lone.length === 1) return blocks(lone[0], rels);
    return rows.length ? `<table class="er-table">${rows.join("")}</table>` : "";
  };
  const blocks = async (el, rels) => {
    const out = [];
    for (const n of kids(el)) {
      const t = n.localName;
      if (t === "p") out.push(await para(n, rels));
      else if (t === "tbl") out.push(await table(n, rels));
      else if (/^(sdt|sdtContent|ins|moveTo|customXml)$/.test(t)) out.push(await blocks(n, rels));
      else if (t === "bookmarkStart" && attr(n, "name")) out.push(`<span data-er-id="docx:mark:${esc(attr(n, "name"))}"></span>`);
      else if (t === "AlternateContent") out.push(await blocks(first(n, "Choice") || first(n, "Fallback"), rels));
    }
    return out.filter(Boolean).join("\n");
  };
  const rels = await relsOf(mainName.split("/").pop());
  const sections = [];
  let sec = [];
  const flush = () => { if (sec.length) sections.push(`<div class="er-section">${sec.join("\n")}</div>`); sec = []; };
  for (const n of kids(body)) {
    const html = n.localName === "p" ? await para(n, rels) : n.localName === "tbl" ? await table(n, rels) : /^(sdt|ins|moveTo|customXml)$/.test(n.localName) ? await blocks(n, rels) : "";
    if (!html) continue;
    if (/^<h[12]/.test(html)) flush();
    sec.push(html);
  }
  flush();
  if (!sections.length) throw new FormatError("empty");
  // Footnotes and endnotes, in the order they are met.
  if (notes.length) {
    const texts = {};
    for (const [k, part] of [["f", "footnotes"], ["e", "endnotes"]]) {
      if (!notes.some((x) => x[0] === k)) continue;
      const nr = await relsOf(part + ".xml");
      for (const n of kids(await xml(dir + part + ".xml"))) texts[k + attr(n, "id")] = await blocks(n, nr);
    }
    const done = notes.map((k, i) => {
      const t = texts[k] || "<p></p>";
      return `<div class="er-section" data-er-id="docx:note:${esc(k)}">${/^<p[ >]/.test(t) ? t.replace(/^<p([^>]*)>/, `<p$1>${i + 1}. `) : `<p>${i + 1}.</p>\n${t}`}</div>`;
    });
    sections.push(...done);
  }
  return sections.join("\n");
}
function listMark(n, fmt) {
  const letters = (abc) => { let s = "", k = n; while (k > 0) { k--; s = abc[k % abc.length] + s; k = Math.floor(k / abc.length); } return s; };
  const roman = () => { let s = "", k = n; for (const [v, r] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]]) while (k >= v) { s += r; k -= v; } return s; };
  switch (fmt) {
    case "lowerLetter": return letters("abcdefghijklmnopqrstuvwxyz");
    case "upperLetter": return letters("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    case "russianLower": return letters("абвгдежзиклмнопрстуфхцчшщэюя");
    case "russianUpper": return letters("АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ");
    case "lowerRoman": return roman();
    case "upperRoman": return roman().toUpperCase();
    case "decimalZero": return String(n).padStart(2, "0");
    default: return String(n);
  }
}

/* ── Pictures ────────────────────────────────────────────────────────────── */

// The kind of a picture by its first bytes; what the browser cannot show (EMF,
// WMF, TIFF) gives "".
export function imageType(b) {
  if (!b || b.length < 12) return "";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49) return "image/gif";
  if (b[0] === 0x42 && b[1] === 0x4d) return "image/bmp";
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  return "";
}
// Its width and height, read from the header alone.
export function imageSize(b) {
  const u16 = (o) => (b[o] << 8) | b[o + 1], l16 = (o) => b[o] | (b[o + 1] << 8);
  const type = imageType(b);
  if (type === "image/png") return [(u16(16) << 16) | u16(18), (u16(20) << 16) | u16(22)];
  if (type === "image/gif") return [l16(6), l16(8)];
  if (type === "image/bmp") return [l16(18), Math.abs(l16(22) | (l16(24) << 16))];
  if (type === "image/webp") {
    const k = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (k === "VP8X") return [1 + (b[24] | (b[25] << 8) | (b[26] << 16)), 1 + (b[27] | (b[28] << 8) | (b[29] << 16))];
    if (k === "VP8L") return [1 + (b[21] | ((b[22] & 63) << 8)), 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 15) << 10))];
    return [l16(26) & 0x3fff, l16(28) & 0x3fff];
  }
  if (type === "image/jpeg") {
    for (let o = 2; o + 9 < b.length;) {
      if (b[o] !== 0xff) { o++; continue; }
      const m = b[o + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [u16(o + 7), u16(o + 5)];
      if (m === 0xff) { o++; continue; }
      o += m === 1 || (m >= 0xd0 && m <= 0xd9) ? 2 : 2 + u16(o + 2);
    }
  }
  return [0, 0];
}

/* ── Comics (.cbz) ───────────────────────────────────────────────────────── */

// The pages in reading order: "page 2" before "page 10", folders kept together.
export function comicPages(zip) {
  const files = Object.values(zip.files).filter((f) => !f.dir && /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name) && !/(^|\/)(__MACOSX|\.)/.test(f.name));
  // A folder before what only begins with its name («1» and «1.5»), a page before
  // its second half («p1» and «p1-2»).
  const key = (s) => s.toLowerCase().replace(/\.[a-z]+$/, "").replace(/\d+/g, (d) => d.padStart(8, "0")).split("/").join("\u0001");
  return files.map((f) => ({ f, k: key(f.name) })).sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.f.name < b.f.name ? -1 : 1)).map((x) => x.f);
}

/* ── Kindle (.mobi, .azw, .azw3, .prc) ───────────────────────────────────── */

const u16 = (b, o) => (b[o] << 8) | b[o + 1];
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const word = (b, o, n) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i]); return s; };
const NONE = 0xffffffff;

// A number of a few 7-bit bytes, read forwards: [value, bytes taken].
function varLen(b, o) {
  if (!(o < b.length)) throw new FormatError("mobi");
  let v = 0, n = 0;
  while (n < 4 && o + n < b.length) { const x = b[o + n++]; v = (v << 7) | (x & 127); if (x & 128) break; }
  return [v, n];
}
function unPalm(b) {
  const out = [];
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === 0) out.push(0);
    else if (c <= 8) { for (let k = 0; k < c && i + 1 < b.length; k++) out.push(b[++i]); }
    else if (c <= 127) out.push(c);
    else if (c <= 191) {
      const w = (c << 8) | b[++i], back = (w >>> 3) & 0x7ff, len = (w & 7) + 3;
      for (let k = 0; k < len; k++) out.push(out[out.length - back]);
    } else out.push(32, c ^ 128);
  }
  return Uint8Array.from(out);
}
// Huffman codes with a dictionary of phrases, used by the Kindle shop.
function huffReader(rec, at, n) {
  const h = rec(at);
  if (!h || word(h, 0, 4) !== "HUFF") throw new FormatError("mobi");
  const o1 = u32(h, 8), o2 = u32(h, 12), quick = [], long = [[0, 0]], dict = [];
  for (let i = 0; i < 256; i++) { const x = u32(h, o1 + i * 4); quick.push([x & 128, x & 31, x >>> 8]); }
  for (let i = 0; i < 32; i++) long.push([u32(h, o2 + i * 8), u32(h, o2 + i * 8 + 4)]);
  for (let i = 1; i < n; i++) {
    const c = rec(at + i);
    if (!c || word(c, 0, 4) !== "CDIC") throw new FormatError("mobi");
    const total = u32(c, 8), many = Math.min(2 ** u32(c, 12), total - dict.length);
    for (let k = 0; k < many; k++) { const o = 16 + u16(c, 16 + k * 2), x = u16(c, o); dict.push([c.subarray(o + 2, o + 2 + (x & 0x7fff)), !!(x & 0x8000)]); }
  }
  const bits = (b, i) => { const o = i >> 3, s = i & 7; let v = 0; for (let k = 0; k < 5; k++) v = v * 256 + (b[o + k] || 0); return Math.floor(v / 2 ** (8 - s)) % 2 ** 32; };
  const read = (b, depth) => {
    const out = [], end = b.length * 8;
    for (let i = 0; i < end;) {
      const w = bits(b, i);
      let [done, len, val] = quick[w >>> 24];
      if (!done) { while (len < 32 && (w >>> (32 - len)) < long[len][0]) len++; val = long[len][1]; }
      i += len;
      if (i > end || !len) break;
      const d = dict[val - (w >>> (32 - len))];
      if (!d) break;
      if (!d[1]) { d[0] = depth > 30 ? new Uint8Array(0) : read(d[0], depth + 1); d[1] = true; }
      for (const x of d[0]) out.push(x);
    }
    return Uint8Array.from(out);
  };
  return (b) => read(b, 0);
}
function mobiHeader(r) {
  if (!r || r.length < 16) throw new FormatError("mobi");
  const h = { pack: u16(r, 0), texts: u16(r, 8), lock: u16(r, 12), page: 1252, version: 1, extra: 0, ncx: NONE, exth: {}, pics: NONE, title: "" };
  if (word(r, 16, 4) !== "MOBI") return h;
  const len = u32(r, 20);
  h.page = u32(r, 28);
  h.version = u32(r, 36);
  h.pics = u32(r, 108);
  h.huff = u32(r, 112);
  h.huffs = u32(r, 116);
  if (len >= 228) h.extra = u32(r, 240);
  if (len >= 232) h.ncx = u32(r, 244);
  h.fdst = u32(r, 192);
  h.frag = len >= 236 ? u32(r, 248) : NONE;
  h.skel = len >= 240 ? u32(r, 252) : NONE;
  h.title = [u32(r, 84), u32(r, 88)];
  const x = 16 + len;
  if (u32(r, 128) & 0x40 && word(r, x, 4) === "EXTH") {
    let o = x + 12;
    for (let i = u32(r, x + 8); i > 0 && o + 8 <= r.length; i--) {
      const t = u32(r, o), n = u32(r, o + 4);
      if (n < 8) break;
      if (!(t in h.exth)) h.exth[t] = r.subarray(o + 8, o + n);
      o += n;
    }
  }
  return h;
}
// One of the book's index tables: names, and for each name numbers by tag.
function mobiIndex(rec, at, text) {
  const head = (r) => { if (!r || word(r, 0, 4) !== "INDX") throw new FormatError("mobi"); return { len: u32(r, 4), idxt: u32(r, 20), n: u32(r, 24), labels: u32(r, 52) }; };
  const r0 = rec(at), h = head(r0), tagx = r0.subarray(h.len);
  if (word(tagx, 0, 4) !== "TAGX") throw new FormatError("mobi");
  const tags = [], ctl = u32(tagx, 8);
  for (let o = 12; o + 4 <= Math.min(u32(tagx, 4), tagx.length); o += 4) tags.push([tagx[o], tagx[o + 1], tagx[o + 2], tagx[o + 3]]);
  const labels = {};
  for (let i = 0; i < h.labels; i++) {
    const r = rec(at + h.n + i + 1);
    if (!r) break;
    for (let o = 0; o < r.length;) { const [n, k] = varLen(r, o); if (!n && !k) break; labels[i * 0x10000 + o] = text(r.subarray(o + k, o + k + n)); o += k + n; }
  }
  const rows = [], bitsIn = (x) => { let n = 0; for (; x; x >>= 1) n += x & 1; return n; };
  for (let i = 0; i < h.n; i++) {
    const r = rec(at + 1 + i), x = head(r);
    if (x.idxt + 4 + 2 * x.n > r.length) throw new FormatError("mobi");
    for (let j = 0; j < x.n; j++) {
      const o = u16(r, x.idxt + 4 + 2 * j), n = r[o], row = { name: word(r, o + 1, n), tag: {} }, start = o + 1 + n;
      let pos = start + ctl, c = 0;
      const want = [];
      for (const [tag, per, mask, end] of tags) {
        if (end & 1) { c++; continue; }
        const v = r[start + c] & mask;
        if (!v) continue;
        if (v === mask && bitsIn(mask) > 1) { const [len, k] = varLen(r, pos); pos += k; want.push([tag, per, 0, len]); }
        else { let m = mask, s = v; while (!(m & 1)) { m >>= 1; s >>= 1; } want.push([tag, per, s, 0]); }
      }
      for (const [tag, per, times, len] of want) {
        const vals = [];
        if (len) for (const stop = pos + len; pos < stop;) { const [v, k] = varLen(r, pos); vals.push(v); pos += k; }
        else for (let k = 0; k < times * per; k++) { const [v, m] = varLen(r, pos); vals.push(v); pos += m; }
        row.tag[tag] = vals;
      }
      rows.push(row);
    }
  }
  return { rows, labels };
}
// The book opened: its text still packed, its pictures by number.
export function mobiOpen(buf) {
  const b = bytesOf(buf);
  if (b.length < 100 || !/^(BOOKMOBI|TEXtREAd)$/.test(word(b, 60, 8))) throw new FormatError("mobi");
  const n = u16(b, 76), at = [];
  for (let i = 0; i < n; i++) at.push(u32(b, 78 + i * 8));
  // Not all of it is here: a file still on its way must not pass for a whole book.
  if (!n || at[n - 1] > b.length) throw new FormatError("mobi");
  at.push(b.length);
  const raw = (i) => (i >= 0 && i < n ? b.subarray(at[i], at[i + 1]) : null);
  let h = mobiHeader(raw(0)), start = 0;
  const pics = h.pics, cover = h.exth;
  if (h.lock) throw new FormatError("drm");
  // Two books in one file, for old Kindles and for new: the newer is better made.
  if (h.version < 8 && h.exth[121]) {
    const k = u32(h.exth[121], 0);
    if (k < n) { try { const h8 = mobiHeader(raw(k)); if (h8.version >= 8) { h = h8; start = k; } } catch { /* the old one will do */ } }
  }
  const rec = (i) => raw(start + i);
  const text = (x) => decode(h.page === 65001 ? "utf-8" : h.page === 1251 ? "windows-1251" : "windows-1252", x);
  const picture = (i) => { const r = pics === NONE ? null : raw(pics + i); return r && imageType(r) ? r : null; };
  const num = (k) => (cover[k] && cover[k].length >= 4 ? u32(cover[k], 0) : NONE);
  const coverPic = () => (num(201) !== NONE && picture(num(201))) || (num(202) !== NONE && picture(num(202))) || null;
  return { h, rec, text, picture, coverPic };
}
function mobiText({ h, rec }) {
  const unpack = h.pack === 1 ? (x) => x : h.pack === 2 ? unPalm : h.pack === 17480 ? huffReader(rec, h.huff, h.huffs) : null;
  if (!unpack) throw new FormatError("mobi");
  const parts = [];
  let size = 0;
  for (let i = 1; i <= h.texts; i++) {
    let r = rec(i);
    if (!r) break;
    // What is tacked on to the end of a record does not belong to the text.
    for (let f = h.extra >>> 1; f; f >>>= 1) {
      if (!(f & 1)) continue;
      let v = 0;
      for (const x of r.subarray(Math.max(0, r.length - 4))) { if (x & 128) v = 0; v = (v << 7) | (x & 127); }
      r = r.subarray(0, Math.max(0, r.length - v));
    }
    if (h.extra & 1 && r.length) r = r.subarray(0, Math.max(0, r.length - (r[r.length - 1] & 3) - 1));
    const t = unpack(r);
    parts.push(t);
    size += t.length;
  }
  const all = new Uint8Array(size);
  let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return all;
}
// One byte, one character: positions in the text are counted in bytes.
const asBytes = (b) => decode("windows-1252", b);
// The text with an empty mark at each of the given places; a place inside a tag
// is moved in front of the tag.
function withMarks(bytes, places, text) {
  const bin = asBytes(bytes);
  const cuts = [...places].filter(([p]) => p >= 0 && p <= bytes.length).map(([p, id]) => {
    const open = p ? bin.lastIndexOf("<", p - 1) : -1;
    return [open >= 0 && bin.lastIndexOf(">", p - 1) < open ? open : p, id];
  }).sort((a, b) => a[0] - b[0]);
  let out = "", from = 0;
  for (const [p, id] of cuts) { out += text(bytes.subarray(from, p)) + `<a data-er-mark="${id}"></a>`; from = p; }
  return out + text(bytes.subarray(from));
}
// Marks the reader puts on the page for itself: a book that brings its own would
// have them taken for ours.
const OURS = ["data-er-pic", "data-er-pic-css", "data-er-svg", "data-er-anchor", "data-er-link", "data-er-level"];
export function dropOurMarks(body) {
  if (body.querySelectorAll) for (const e of Array.from(body.querySelectorAll(OURS.map((a) => `[${a}]`).join()))) for (const a of OURS) e.removeAttribute(a);
}
function parseBody(html) {
  const open = html.replace(/<(title|script|style|a|span|div|p|i|b|em|strong|td|th|li)\b([^<>]*)\/>/gi, "<$1$2></$1>");
  return new DOMParser().parseFromString(open, "text/html").body;
}
// The chapters as DOM bodies, prepared like the chapters of an EPUB: link targets
// in data-er-anchor, links in data-er-link, pictures as data: addresses.
export function mobiChapters(book, toBase64) {
  const { h, rec, text, picture } = book, all = mobiText(book), out = { chapters: [], nav: [] };
  const dataUrl = (i) => { const p = picture(i); return p ? `data:${imageType(p)};base64,${toBase64(p)}` : ""; };
  const ready = (body, link) => {
    for (const e of Array.from(body.querySelectorAll("script,style,title,link,meta"))) e.remove();
    dropOurMarks(body);
    for (const e of Array.from(body.querySelectorAll("[data-er-mark]"))) e.setAttribute("data-er-anchor", "mobi:" + e.getAttribute("data-er-mark"));
    for (const a of Array.from(body.querySelectorAll("a"))) { const to = link(a); if (to != null) a.setAttribute("data-er-link", "mobi:" + to); }
    // A cover drawn through SVG: the photograph alone is what is needed.
    for (const im of Array.from(body.querySelectorAll("svg image"))) {
      const pic = body.ownerDocument.createElement("img");
      pic.setAttribute("src", im.getAttribute("xlink:href") || im.getAttribute("href") || "");
      const svg = im.closest("svg");
      if (svg.parentNode) svg.parentNode.insertBefore(pic, svg);
    }
    for (const svg of Array.from(body.querySelectorAll("svg"))) svg.remove();
    for (const im of Array.from(body.querySelectorAll("img"))) {
      const k = im.getAttribute("recindex"), m = /kindle:embed:([0-9a-v]+)/i.exec(im.getAttribute("src") || "");
      const src = k ? dataUrl(parseInt(k, 10) - 1) : m ? dataUrl(parseInt(m[1], 32) - 1) : "";
      if (src) im.setAttribute("src", src); else im.remove();
    }
    return body;
  };
  const navFrom = (rows, labels, place) => {
    const seen = [];
    for (const r of rows) {
      const label = String(labels[(r.tag[3] || [])[0]] || "").replace(/\s+/g, " ").trim(), id = place(r);
      if (label && id != null) seen.push({ label, anchor: "mobi:" + id, level: Math.min(3, (r.tag[4] || [0])[0] || 0), at: String(id).split("-").map(Number) });
    }
    // Listed level by level in the file; read, they go by their place in the book.
    seen.sort((a, b) => a.at[0] - b.at[0] || (a.at[1] || 0) - (b.at[1] || 0) || a.level - b.level);
    return seen.map(({ label, anchor, level }) => ({ label, anchor, level }));
  };
  let table = null;
  if (h.ncx !== NONE) { try { table = mobiIndex(rec, h.ncx, text); } catch { /* the headings will do */ } }
  if (h.version >= 8 && h.skel !== NONE && h.frag !== NONE) {
    // The newer kind: files cut into a frame and pieces that go into it.
    const skel = mobiIndex(rec, h.skel, text).rows.map((r) => ({ n: r.tag[1][0], at: r.tag[6][0], len: r.tag[6][1] }));
    const frag = mobiIndex(rec, h.frag, text).rows.map((r) => ({ to: parseInt(r.name, 10), len: r.tag[6][1] }));
    const bin = asBytes(all), want = new Map();
    const ask = (fid, off) => { const id = fid + "-" + off; if (frag[fid]) { if (!want.has(fid)) want.set(fid, new Map()); want.get(fid).set(id, off); } return id; };
    for (const m of bin.matchAll(/kindle:pos:fid:([0-9a-v]+):off:([0-9a-v]+)/gi)) ask(parseInt(m[1], 32), parseInt(m[2], 32));
    if (table) out.nav = navFrom(table.rows, table.labels, (r) => (r.tag[6] ? ask(r.tag[6][0], r.tag[6][1] || 0) : null));
    let k = 0;
    for (const s of skel) {
      let page = all.subarray(s.at, s.at + s.len), base = s.at + s.len;
      const marks = [];
      frag.slice(k, k + s.n).forEach((f, i) => {
        const to = Math.max(0, Math.min(page.length, f.to - s.at)), piece = all.subarray(base, base + f.len), next = new Uint8Array(page.length + piece.length);
        next.set(page.subarray(0, to));
        next.set(piece, to);
        next.set(page.subarray(to), to + piece.length);
        page = next;
        base += f.len;
        for (const m of marks) if (m[0] >= to) m[0] += piece.length;
        for (const [id, off] of want.get(k + i) || []) marks.push([to + Math.min(off, piece.length), id]);
      });
      k += s.n;
      const body = ready(parseBody(withMarks(page, marks, text)), (a) => { const m = /kindle:pos:fid:([0-9a-v]+):off:([0-9a-v]+)/i.exec(a.getAttribute("href") || ""); return m ? parseInt(m[1], 32) + "-" + parseInt(m[2], 32) : null; });
      out.chapters.push(body);
    }
    return out;
  }
  // The older kind: one long page of HTML, places counted in bytes.
  const bin = asBytes(all), places = new Map();
  for (const m of bin.matchAll(/\bfilepos\s*=\s*["']?(\d+)/gi)) places.set(Number(m[1]), Number(m[1]));
  if (table) out.nav = navFrom(table.rows, table.labels, (r) => { const p = (r.tag[1] || [])[0]; if (p == null) return null; places.set(p, p); return p; });
  // A place right at a page break means the page after it.
  const html = withMarks(all, places, text).replace(/((?:<a data-er-mark="[^"]*"><\/a>\s*)+)(<mbp:pagebreak\b[^>]*>(?:<\/mbp:pagebreak>)?)/gi, "$2$1");
  for (const piece of html.split(/<mbp:pagebreak\b[^>]*>(?:<\/mbp:pagebreak>)?/i)) {
    if (!piece.replace(/<(?!img\b)[^>]*>/gi, "").trim() && !/data-er-mark|<img\b/i.test(piece)) continue;
    out.chapters.push(ready(parseBody(piece), (a) => { const p = a.getAttribute("filepos"); return p ? Number(p) : null; }));
  }
  return out;
}
