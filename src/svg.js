// Drawings an EPUB keeps as SVG inside its chapters, turned into pictures.
//
// The reader rebuilds a chapter from a fixed set of tags, and <svg> is not one of
// them: of a diagram only its labels were left, glued into one word
// ("KnowledgeTimeExperience"), and a drawing without labels vanished without a
// trace. A drawing becomes a data: picture. The browser draws it; nothing inside
// can run or load anything, and it passes the same check as any other picture.
const SVGNS = "http://www.w3.org/2000/svg";
const XLINK = "http://www.w3.org/1999/xlink";
const DRAWN = "path,rect,circle,ellipse,line,polyline,polygon,text,use,foreignObject";
// Parts that are only drawn when something refers to them.
const STORE = "defs,symbol,clipPath,mask,pattern,marker,linearGradient,radialGradient,filter";
// The style rules worth carrying into the picture.
const PROPS = /^(fill|stroke|font|text|letter|word|opacity|stop|marker|color|display|visibility|dominant|alignment|baseline|paint|shape|clip|mask|mix|transform|flood|lighting|vector)/;

function shown(svg, sel) {
  return Array.from(svg.querySelectorAll(sel)).some((e) => {
    const s = e.closest && e.closest(STORE);
    return !s || !svg.contains(s) || s === svg;
  });
}
// More to see than one photograph.
export function svgIsDrawing(svg) {
  return shown(svg, DRAWN) || Array.from(svg.querySelectorAll("image")).length > 1;
}
// A sheet of symbols other drawings borrow from: never seen by itself.
export function svgIsHidden(svg) {
  const css = (svg.getAttribute("style") || "").replace(/\s+/g, "");
  if (/display:none|visibility:hidden/i.test(css) || svg.hasAttribute("hidden")) return true;
  if (/^0(px)?$/.test((svg.getAttribute("width") || "").trim()) || /^0(px)?$/.test((svg.getAttribute("height") || "").trim())) return true;
  return !shown(svg, DRAWN + ",image");
}
// The rules of a style sheet, in the order they apply. A document of its own
// parses them, so nothing touches the page.
export function svgCssRules(text) {
  const out = [];
  const src = String(text || "").replace(/<\//g, "<\\/");
  if (!src.trim()) return out;
  try {
    const d = new DOMParser().parseFromString(`<!DOCTYPE html><html><head><style>${src}</style></head><body></body></html>`, "text/html");
    const st = d.querySelector("style");
    const take = (rules) => {
      for (const r of Array.from(rules || [])) {
        if (r.selectorText && r.style) {
          const props = Array.from(r.style).filter((p) => PROPS.test(p) || /^(width|height|max-width|vertical-align)$/.test(p));
          if (props.length) out.push({ sel: r.selectorText, props: props.map((p) => [p, r.style.getPropertyValue(p)]), w: weight(r.selectorText), n: out.length });
        } else if (r.cssRules && (!r.media || /^$|all|screen/i.test(r.media.mediaText))) take(r.cssRules);
      }
    };
    if (st && st.sheet) take(st.sheet.cssRules);
  } catch { /* a style sheet that cannot be read: the drawing keeps its own look */ }
  return out.sort((a, b) => a.w - b.w || a.n - b.n);
}
// How strong a selector is, near enough: ids, then classes, then tags.
function weight(sel) {
  const s = String(sel).split(",")[0];
  return (s.match(/#[\w-]/g) || []).length * 10000 + (s.match(/[.[:][\w-]/g) || []).length * 100 + (s.match(/(^|[\s>+~])[a-z]/gi) || []).length;
}
// The book's rules, written onto the copy. Selectors are tried on the original,
// where the drawing still stands among its neighbours (".figure svg text").
function dress(svg, pic, rules) {
  const from = [svg, ...Array.from(svg.querySelectorAll("*"))];
  const to = [pic, ...Array.from(pic.querySelectorAll("*"))];
  const at = new Map(from.map((e, i) => [e, to[i]]));
  const root = {};
  for (const r of rules) {
    let hit = [];
    try {
      hit = Array.from(svg.querySelectorAll(r.sel));
      if (svg.matches(r.sel)) hit.push(svg);
    } catch { continue; }
    for (const e of hit) {
      const el = at.get(e);
      if (!el || !el.style) continue;
      for (const [p, v] of r.props) {
        if (e.style && e.style.getPropertyValue(p)) continue;
        if (/url\(/i.test(v) && !/url\(\s*["']?#/i.test(v)) continue;
        if (e === svg && /^(width|height|max-width|vertical-align)$/.test(p)) { root[p] = v; continue; }
        if (PROPS.test(p)) el.style.setProperty(p, v);
      }
    }
  }
  return root;
}
const refsOf = (root) => {
  const ids = new Set();
  for (const e of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const a of Array.from(e.attributes || [])) {
      const v = a.value || "";
      if (/href$/i.test(a.name)) { if (v.startsWith("#")) ids.add(v.slice(1)); continue; }
      for (const m of v.matchAll(/url\(\s*["']?#([^"')]+)/g)) ids.add(m[1]);
    }
  }
  return ids;
};
const byId = (root, id) => {
  try { return root.querySelector(`[id="${String(id).replace(/["\\]/g, "\\$&")}"]`); } catch { return null; }
};
// What the drawing borrows from other drawings of the chapter (a symbol sheet).
function borrow(pic, doc) {
  const have = new Set(Array.from(pic.querySelectorAll("[id]")).map((e) => e.getAttribute("id")));
  if (pic.getAttribute("id")) have.add(pic.getAttribute("id"));
  let defs = null;
  for (let round = 0; round < 6; round++) {
    const need = Array.from(refsOf(pic)).filter((id) => !have.has(id));
    if (!need.length) break;
    for (const id of need) {
      have.add(id);
      const el = byId(doc, id);
      if (!el || el.namespaceURI !== SVGNS) continue;
      if (!defs) { defs = pic.ownerDocument.createElementNS(SVGNS, "defs"); pic.insertBefore(defs, pic.firstChild); }
      defs.appendChild(pic.ownerDocument.importNode(el, true));
    }
  }
}
// "12px" → { n: 12, u: "px" }; null when it is not a plain length.
const len = (v) => {
  const m = /^\s*(\d*\.?\d+)\s*(px|pt|pc|in|cm|mm|em|ex|rem|%)?\s*$/i.exec(String(v == null ? "" : v));
  return m && Number(m[1]) > 0 ? { n: Number(m[1]), u: (m[2] || "px").toLowerCase() } : null;
};
const PX = { px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, em: 16, rem: 16, ex: 8 };
const inPx = (l) => (l && PX[l.u] ? l.n * PX[l.u] : null);
const b64 = (s) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
// Black, white, greys and nothing else: such a drawing can be turned light on a
// dark page. A single colour in it, and it gets a white sheet instead.
export function svgIsMono(text) {
  const s = String(text || "");
  if (/<image\b/i.test(s)) return false;
  const vals = [];
  for (const m of s.matchAll(/\b(?:fill|stroke|stop-color|flood-color|color)\s*(?:=\s*["']|:)\s*([^;"'}]+)/gi)) vals.push(m[1].trim().toLowerCase());
  return vals.every((v) => {
    if (/^(none|black|white|currentcolor|inherit|initial|transparent|gr[ae]y|silver|url\(#|context-)/.test(v) || /^(dark|dim|light)gr[ae]y|^gainsboro|^whitesmoke/.test(v)) return true;
    let m = /^#([0-9a-f]{3,8})$/.exec(v);
    if (m) {
      const h = m[1];
      const c = h.length <= 4 ? [h[0] + h[0], h[1] + h[1], h[2] + h[2]] : [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)];
      const n = c.map((x) => parseInt(x, 16));
      return Math.max(...n) - Math.min(...n) <= 12;
    }
    m = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)/.exec(v);
    if (m) { const n = m.slice(1, 4).map((x) => (x.endsWith("%") ? parseFloat(x) * 2.55 : parseFloat(x))); return Math.max(...n) - Math.min(...n) <= 12; }
    return !/^[a-z(#]/.test(v);
  });
}
// The labels of a drawing in words, for screen readers.
const labels = (svg) => Array.from(svg.querySelectorAll("text")).filter((t) => !t.closest(STORE))
  .map((t) => (t.textContent || "").replace(/\s+/g, " ").trim()).filter(Boolean).join(", ").slice(0, 300);

/**
 * One drawing as a picture.
 *   doc     – the chapter's root, for symbols kept in another drawing
 *   rules   – svgCssRules() of the book's style sheets
 *   toData  – (href) => Promise<data: URL or "">, for photographs inside
 * Resolves to { src, css, alt }: the picture, its style in the text, its labels.
 */
export async function svgToPicture(svg, doc, rules, toData) {
  const pic = svg.cloneNode(true);
  const root = dress(svg, pic, rules || []);
  borrow(pic, doc);
  for (const el of Array.from(pic.querySelectorAll("script,title,desc,metadata,iframe,object,embed,audio,video,animate,animateTransform,animateMotion,set"))) el.remove();
  for (const el of [pic, ...Array.from(pic.querySelectorAll("*"))]) {
    for (const a of Array.from(el.attributes || [])) if (/^on/i.test(a.name)) el.removeAttribute(a.name);
  }
  // A picture loads nothing from outside, so photographs go in whole.
  for (const im of Array.from(pic.querySelectorAll("image"))) {
    const href = im.getAttributeNS(XLINK, "href") || im.getAttribute("xlink:href") || im.getAttribute("href") || "";
    im.removeAttributeNS(XLINK, "href");
    im.removeAttribute("xlink:href");
    const data = await toData(href);
    if (data) im.setAttribute("href", data); else im.remove();
  }
  const style = (p) => (svg.style && svg.style.getPropertyValue(p)) || root[p] || "";
  const box = (pic.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
  const vb = box.length === 4 && box[2] > 0 && box[3] > 0 ? box : null;
  let w = len(style("width")) || len(svg.getAttribute("width"));
  const h = len(style("height")) || len(svg.getAttribute("height"));
  // The picture's own size, in points of its coordinates.
  let pw = inPx(w), ph = inPx(h);
  if (vb) {
    if (!pw && ph) pw = ph * vb[2] / vb[3];
    if (!pw) pw = vb[2];
    if (!ph || (w && w.u === "%")) ph = pw * vb[3] / vb[2];
  } else {
    pw = pw || 300;
    ph = ph || 150;
    pic.setAttribute("viewBox", `0 0 ${pw} ${ph}`);
  }
  pic.setAttribute("width", String(Math.round(pw * 100) / 100));
  pic.setAttribute("height", String(Math.round(ph * 100) / 100));
  for (const p of ["width", "height", "max-width", "max-height", "margin", "position", "float", "vertical-align"]) if (pic.style) pic.style.removeProperty(p);
  if (!style("font-family") && !svg.getAttribute("font-family") && pic.querySelector("text")) pic.setAttribute("font-family", "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif");
  // Without a width of its own a drawing takes the whole line, as on a web page.
  if (!w && !h) w = { n: 100, u: "%" };
  // Inside a line of text: a formula, a symbol. Anything taller stands apart.
  const line = svg.closest ? svg.closest("p,li,dt,dd,td,th,h1,h2,h3,h4,h5,h6,blockquote,figcaption,div") : null;
  const around = line ? (line.textContent || "").trim().length - (svg.textContent || "").trim().length : 0;
  const inline = around > 0 && ph <= 48 && !(w && w.u === "%");
  const size = w ? `width:${w.n}${w.u};` : h && inline ? `height:${h.n}${h.u};` : w || !h || h.u === "%" ? "" : `width:${Math.round(pw)}px;`;
  const max = len(style("max-width"));
  const limit = max && max.u !== "%" ? `min(100%, ${max.n}${max.u})` : "100%";
  const va = style("vertical-align");
  const css = inline
    ? `max-width:100%;height:auto;${size}display:inline-block;margin:0 .1em;vertical-align:${/^-?[\d.]+(px|em|ex|%)$|^(baseline|middle|sub|super|top|bottom|text-top|text-bottom)$/.test(va) ? va : "middle"}`
    : `max-width:${limit};height:auto;${size}display:block;margin:8px auto`;
  const text = new XMLSerializer().serializeToString(pic);
  return { src: "data:image/svg+xml;base64," + b64(text), css, alt: labels(svg) };
}
