// A quote as a picture: the words on a page, marked line by line the way they
// stand marked in the book, and the book's name under them.
export const CARD_SHAPES = { square: [1080, 1080], tall: [1080, 1350], story: [1080, 1920] };
const EDGE = 100, BIG = 88, SMALL = 30, STEP = 1.45;
const WIDE = /[\u2e80-\u2fdf\u3040-\u30ff\u3100-\u312f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
// Never at the start of a line.
const CLOSE = /[\u3001\u3002\u2026\u2019\u201d\u3009\u300b\u300d\u300f\uff01\uff09\uff0c\uff1a\uff1b\uff1f]/;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

// Words of a line of text; Chinese and Japanese break after any character.
export function cardWords(text) {
  const out = [];
  let gap = false, solid = false;
  for (const ch of String(text || "").trim()) {
    if (/\s/.test(ch)) { gap = true; continue; }
    const wide = WIDE.test(ch), last = out[out.length - 1];
    if (last && !gap && (CLOSE.test(ch) || !wide && !solid)) last.t += ch;
    else out.push({ t: ch, gap: gap && out.length > 0 });
    solid = wide || CLOSE.test(ch);
    gap = false;
  }
  return out;
}

function wrap(ctx, text, width) {
  const lines = [];
  let line = "";
  const put = (t, gap) => {
    const next = line ? line + (gap ? " " : "") + t : t;
    if (ctx.measureText(next).width <= width) { line = next; return; }
    if (line) { lines.push(line); line = ""; }
    if (ctx.measureText(t).width <= width) { line = t; return; }
    // One word longer than the line: broken where it has to be.
    for (const ch of t) {
      if (line && ctx.measureText(line + ch).width > width) { lines.push(line); line = ""; }
      line += ch;
    }
  };
  for (const w of cardWords(text)) put(w.t, w.gap);
  if (line) lines.push(line);
  return lines;
}

// The largest letters the text fits with. `cut`: it does not even with the smallest.
export function fitCard(ctx, paras, width, height, font) {
  const at = (size) => {
    ctx.font = font(size);
    const lines = [];
    let y = 0;
    paras.forEach((p, i) => {
      if (i) y += size * 0.6;
      for (const t of wrap(ctx, p, width)) { lines.push({ t, y }); y += size * STEP; }
    });
    return { size, lines, height: y - size * (STEP - 1.2) };
  };
  let lo = SMALL, hi = BIG, best = at(SMALL), cut = false;
  if (best.height <= height) {
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1, r = at(mid);
      if (r.height <= height) { best = r; lo = mid; } else hi = mid;
    }
    const r = at(hi);
    if (r.height <= height) best = r;
  } else {
    cut = true;
    const keep = best.lines.filter((l) => l.y + SMALL * 1.2 <= height), last = keep[keep.length - 1];
    let t = last.t;
    while (t.length > 1 && ctx.measureText(t + "…").width > width) t = t.slice(0, -1);
    last.t = t.replace(/[\s,;:–—-]+$/, "") + "…";
    best = { size: SMALL, lines: keep, height: last.y + SMALL * 1.2 };
  }
  ctx.font = font(best.size);
  return { ...best, cut };
}

// Drawn tiny and stretched: soft without a filter, which Safari has not got.
function softCover(ctx, img, w, h) {
  const c = ctx.canvas.ownerDocument.createElement("canvas"), n = 18;
  c.width = n;
  c.height = Math.round(n * h / w);
  const x = c.getContext("2d"), iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const k = Math.max(c.width / iw, c.height / ih);
  x.imageSmoothingQuality = "high";
  x.drawImage(img, (c.width - iw * k) / 2, (c.height - ih * k) / 2, iw * k, ih * k);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // The outermost points fade out when stretched: they stay past the edge.
  const ex = w / (n - 2), ey = h / (c.height - 2);
  ctx.drawImage(c, -ex, -ey, w + 2 * ex, h + 2 * ey);
}

// o: { text, caption, family, shape, bg, fg, mark, cover }
//   mark: the colour of the highlighter, or nothing; cover: a picture for the background.
// → { cut }: the text did not fit whole.
export function drawCard(canvas, o) {
  const [w, h] = CARD_SHAPES[o.shape] || CARD_SHAPES.square;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d"), family = o.family || "serif";
  ctx.fillStyle = o.bg;
  ctx.fillRect(0, 0, w, h);
  if (o.cover) {
    softCover(ctx, o.cover, w, h);
    ctx.fillStyle = "rgba(12,14,18,.62)";
    ctx.fillRect(0, 0, w, h);
  }
  const paras = String(o.text || "").split(/\n\s*\n/).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  const rtl = RTL.test(paras[0] || ""), width = w - 2 * EDGE;
  ctx.textBaseline = "alphabetic";
  ctx.direction = rtl ? "rtl" : "ltr";
  ctx.textAlign = rtl ? "right" : "left";
  const x = rtl ? w - EDGE : EDGE;
  // The name first: the text gets the room that is left.
  const small = (size) => `600 ${size}px ${family}`;
  ctx.font = small(34);
  let name = wrap(ctx, o.caption || "", width);
  if (name.length > 2) { name = name.slice(0, 2); name[1] = name[1].replace(/.{2}$/, "") + "…"; }
  // Stories lay their own buttons over the top and the bottom.
  const edgeY = o.shape === "story" ? 250 : EDGE, foot = name.length ? name.length * 46 + 54 : 0;
  const room = h - 2 * edgeY - foot, r = fitCard(ctx, paras, width, room, (size) => `${size}px ${family}`);
  const top = edgeY + Math.max(0, (room - r.height) / 2);
  if (o.mark) {
    ctx.fillStyle = o.mark;
    const pad = r.size * 0.22;
    for (const l of r.lines) {
      const len = ctx.measureText(l.t).width;
      ctx.fillRect((rtl ? x - len : x) - pad, top + l.y, len + 2 * pad, r.size * 1.27);
    }
  }
  ctx.fillStyle = o.fg;
  for (const l of r.lines) ctx.fillText(l.t, x, top + l.y + r.size * 0.95);
  ctx.font = small(34);
  ctx.globalAlpha = 0.72;
  name.forEach((t, i) => ctx.fillText(t, x, h - edgeY - (name.length - 1 - i) * 46 - 6));
  ctx.globalAlpha = 1;
  return { cut: r.cut };
}
