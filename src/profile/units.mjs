// Length, font-size and spacing values as they appear in profiles.
//
// Profiles are written for people: "1.25in", "10pt", "0.5 line". OOXML wants
// twips (1/20 pt) for lengths, half-points for font sizes, and a
// w:line/w:lineRule pair for line spacing. Bare numbers mean twips for
// lengths and points for font sizes, matching the unit the XML uses.

const UNITS_PER_INCH = { in: 1, inch: 1, inches: 1, '"': 1, ft: 12, cm: 1 / 2.54, mm: 1 / 25.4, pt: 1 / 72, pc: 1 / 6, px: 1 / 96, tw: 1 / 1440, twips: 1 / 1440 };

/** Convert a length to twips. Accepts "1.25in", "2cm", "1800", 1800, "72pt". */
export function toTwips(value, what = "length") {
  if (value == null) return null;
  if (typeof value === "number") return Math.round(value);
  const m = /^\s*(-?\d*\.?\d+)\s*([a-z"%]+)?\s*$/i.exec(String(value));
  if (!m) throw new Error(`cannot parse ${what} "${value}"`);
  const amount = Number(m[1]);
  const unit = (m[2] ?? "tw").toLowerCase();
  if (unit === "line" || unit === "lines" || unit === "%") {
    throw new Error(`"${value}" is a line-relative value; use it only where lines are allowed (${what})`);
  }
  if (!(unit in UNITS_PER_INCH)) throw new Error(`unknown unit "${unit}" in ${what} "${value}"`);
  return Math.round(amount * UNITS_PER_INCH[unit] * 1440);
}

/** Convert a font size to half-points. Accepts "11pt", 11, "22hp". */
export function toHalfPoints(value, what = "font size") {
  if (value == null) return null;
  if (typeof value === "number") return Math.round(value * 2);
  const m = /^\s*(\d*\.?\d+)\s*(pt|hp)?\s*$/i.exec(String(value));
  if (!m) throw new Error(`cannot parse ${what} "${value}"`);
  return Math.round(Number(m[1]) * (m[2]?.toLowerCase() === "hp" ? 1 : 2));
}

/**
 * Line spacing: 2.0 → { line: 480, lineRule: "auto" } (240 = single),
 * "exact 12pt" / "atLeast 12pt" → twips with an exact/atLeast rule.
 */
export function toLineSpacing(value) {
  if (value == null) return null;
  if (typeof value === "number") return { line: Math.round(value * 240), lineRule: "auto" };
  const m = /^\s*(exact|atleast|at least)?\s*(.*)$/i.exec(String(value));
  const rule = m[1] ? m[1].toLowerCase().replace(/\s/g, "") : "auto";
  if (rule === "auto") return { line: Math.round(Number(m[2]) * 240), lineRule: "auto" };
  return { line: toTwips(m[2], "line spacing"), lineRule: rule === "atleast" ? "atLeast" : "exact" };
}

/**
 * Space before/after a paragraph. "6pt" → twips; "0.5 line" / "12%" →
 * hundredths of a line (w:beforeLines), which Word scales with the font.
 * { line: 0.5, length: "6pt" } writes both, the twips acting as the
 * fallback for readers that ignore the line-based value.
 */
export function toSpace(value) {
  if (value == null) return null;
  if (typeof value === "object") {
    const lines = value.line == null ? null : Math.round(Number(value.line) * 100);
    const twips = value.length == null ? null : toTwips(value.length, "spacing");
    if (lines == null && twips == null) throw new Error(`spacing needs a line or length part: ${JSON.stringify(value)}`);
    return { twips, lines };
  }
  if (typeof value === "number") return { twips: Math.round(value), lines: null };
  const m = /^\s*(-?\d*\.?\d+)\s*(lines?|%|in|inch|cm|mm|pt|pc|px|tw|twips)?\s*$/i.exec(String(value));
  if (!m) throw new Error(`cannot parse spacing "${value}"`);
  const amount = Number(m[1]);
  const unit = (m[2] ?? "tw").toLowerCase();
  if (unit === "line" || unit === "lines") return { twips: null, lines: Math.round(amount * 100) };
  if (unit === "%") return { twips: null, lines: Math.round(amount) };
  return { twips: toTwips(`${amount}${unit}`, "spacing"), lines: null };
}

/** Text width in twips for a resolved page. */
export function textWidthTwips(page) {
  return page.w - page.margins.left - page.margins.right;
}

const PAGE_SIZES = {
  letter: [12240, 15840],
  legal: [12240, 20160],
  executive: [10440, 15120],
  tabloid: [15840, 24480],
  statement: [8640, 12240],
  folio: [12240, 18720],
  quarto: [11530, 14580],
  "10x14": [14400, 20160],
  a3: [16838, 23814],
  a4: [11906, 16838],
  a5: [8391, 11906],
  b4: [14173, 20012],
  b5: [9978, 14173],
};

/** Resolve page size and margins into twips. */
export function resolvePage(page) {
  let w;
  let h;
  if (typeof page.size === "string" && PAGE_SIZES[page.size.toLowerCase()]) {
    [w, h] = PAGE_SIZES[page.size.toLowerCase()];
  } else {
    const m = /^\s*(\d*\.?\d+)\s*(in|inch|cm|mm|pt|px)\s*[x×]\s*(\d*\.?\d+)\s*(in|inch|cm|mm|pt|px)\s*$/i.exec(String(page.size));
    if (!m) throw new Error(`unknown page size "${page.size}" (use letter, a4, b5, legal, … or "8.5in x 11in")`);
    w = toTwips(`${m[1]}${m[2]}`, "page width");
    h = toTwips(`${m[3]}${m[4]}`, "page height");
  }
  if (page.orientation === "landscape" && w < h) [w, h] = [h, w];
  if (page.orientation === "portrait" && w > h) [w, h] = [h, w];
  const margins = {};
  for (const side of ["top", "bottom", "left", "right"]) margins[side] = toTwips(page.margins?.[side] ?? 1440, `${side} margin`);
  return {
    w,
    h,
    margins,
    header: toTwips(page.header ?? 720, "header distance"),
    footer: toTwips(page.footer ?? 720, "footer distance"),
    gutter: toTwips(page.gutter ?? 0, "gutter"),
  };
}

export { PAGE_SIZES };
