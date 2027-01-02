// Flatten simple inline math into text inlines.
//
// texmath turns every math span into a Word equation object set in Cambria
// Math, which looks foreign next to Times New Roman body text and pushes
// attached scripts (Na⁺, mAh g⁻¹) off the baseline. Spans made of the
// tokens in symbols.mjs are rendered as ordinary runs instead: italic
// variables, upright digits and units, real sub/superscripts. Any span
// with a token outside that vocabulary stays a native equation.
//
// This is a port of the tokenizer behind the EMA exporter, extended (more
// Greek, relations, arrows, function names, accents; \left/\right and size
// prefixes dropped instead of rejected; unknown macros still make the span
// fall back). Output is Pandoc inlines, never markdown text.

import { Emph, Space, Str, Strong, Subscript, Superscript } from "../nodes.mjs";
import { ACCENTS, DROPPED, ESCAPES, FRACTIONS, FUNCTION_NAMES, GREEK_LOWER, OPERATORS, SPACES, UPRIGHT, blackboard } from "./symbols.mjs";

const MACRO = /^\\([a-zA-Z]+|.)/s;
const SCRIPT = /^([_^])(?:\{((?:[^{}]|\{[^{}]*\})*)\}|([A-Za-z0-9*+\-][+\-]?)|(\\[a-zA-Z]+|.))/;
const NUMBER = /^\p{Nd}+(?:\.\p{Nd}+)?/u;
const LETTER = /^\p{L}/u;
const WRAPPER = /^\\(mathrm|text|operatorname|mathbf|mathit|mathcal|mathscr|mathfrak|mathbb|boldsymbol|bm)\{/;
const ACCENT = new RegExp(`^\\\\(${Object.keys(ACCENTS).join("|")})\\s*\\{([A-Za-z0-9])\\}`);
const OPENING = "([{";
const SCRIPT_SYMBOLS = { ast: "*", star: "⋆", prime: "′", dag: "†", ddag: "‡", dagger: "†", ddagger: "‡", circ: "°", pm: "±", mp: "∓", times: "×", cdot: "·", infty: "∞", in: "∈", to: "→", le: "≤", ge: "≥", neq: "≠", approx: "≈", sim: "∼", AA: "Å", "%": "%", "|": "‖" };

export function balanced(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Tokenize a math body into [kind, text] pairs, or null when something is
 * outside the flattened vocabulary.
 *   it  variable (italic)     up  upright text      b  bold upright
 *   op  operator              sup / sub  scripts    sp  space        tight  punctuation
 * `mode.italic` is false inside \mathrm/\text, where letters stand upright.
 */
export function tokenizeMath(body, options = {}, mode = { italic: true, bold: false }) {
  const toks = [];
  let i = 0;
  const push = (kind, text) => toks.push([mode.bold && (kind === "up" || kind === "it") ? "b" : kind, text]);
  while (i < body.length) {
    const rest = body.slice(i);
    let m = rest.match(SCRIPT);
    if (m) {
      const content = m[2] ?? m[3] ?? m[4];
      const txt = scriptText(content, options);
      if (txt == null || txt === "") return null;
      toks.push([m[1] === "^" ? "sup" : "sub", txt]);
      i += m[0].length;
      continue;
    }
    m = rest.match(WRAPPER);
    if (m) {
      const end = balanced(body, i + m[0].length - 1);
      if (end < 0) return null;
      const inner = body.slice(i + m[0].length, end - 1);
      const name = m[1];
      if (name === "mathcal" || name === "mathscr" || name === "mathfrak" || name === "boldsymbol" || name === "bm") return null;
      if (name === "mathbb") {
        if (!/^[A-Za-z]$/.test(inner)) return null;
        push("up", blackboard(inner, options.blackboard));
      } else {
        const nested = tokenizeMath(inner, options, {
          italic: name === "mathit",
          bold: name === "mathbf",
        });
        if (!nested) return null;
        toks.push(...nested);
      }
      i = end;
      continue;
    }
    m = rest.match(/^\\[td]?frac\{(\d+)\}\{(\d+)\}/);
    if (m) {
      const glyph = FRACTIONS[`${m[1]}/${m[2]}`];
      if (!glyph) return null;
      push("up", glyph);
      i += m[0].length;
      continue;
    }
    if (/^\\[td]?frac\b/.test(rest)) return null;
    m = rest.match(/^\\sqrt\{(\d+)\}$/);
    if (m) {
      const root = Math.sqrt(Number(m[1]));
      if (!Number.isInteger(root)) return null;
      push("up", `√${m[1]}`);
      i += m[0].length;
      continue;
    }
    if (rest.startsWith("\\sqrt")) return null;
    if (rest.startsWith("\\|")) {
      push("tight", "‖");
      i += 2;
      continue;
    }
    m = rest.match(ACCENT);
    if (m) {
      push(/\p{Nd}/u.test(m[2]) ? "up" : "it", m[2] + ACCENTS[m[1]]);
      i += m[0].length;
      continue;
    }
    const space = [...SPACES].find((sp) => body.startsWith(sp, i));
    if (space) {
      toks.push(["sp", " "]);
      i += space.length;
      continue;
    }
    m = rest.match(/^\\([{}$&#_%|])/);
    if (m) {
      push(m[1] === "|" ? "tight" : "up", ESCAPES[m[1]]);
      i += 2;
      continue;
    }
    if (body.startsWith("---", i)) {
      push("up", "—");
      i += 3;
      continue;
    }
    if (body.startsWith("--", i)) {
      push("up", "–");
      i += 2;
      continue;
    }
    m = rest.match(MACRO);
    if (m) {
      const name = m[1];
      i += m[0].length;
      if (name in GREEK_LOWER) {
        push(mode.italic ? "it" : "up", GREEK_LOWER[name]);
      } else if (name in OPERATORS) {
        toks.push(["op", OPERATORS[name]]);
      } else if (name in UPRIGHT) {
        push("up", UPRIGHT[name]);
        // `\Delta E` is ΔE: no space after an upright capital.
        if (/\p{Lu}/u.test(UPRIGHT[name])) while (body[i] === " ") i += 1;
      } else if (FUNCTION_NAMES.has(name)) {
        push("up", name);
      } else if (DROPPED.has(name)) {
        // `\left(` / `\right)`: keep the delimiter, drop the size hint.
        if ((name === "left" || name === "right") && "()[]|.".includes(body[i])) {
          push("tight", body[i]);
          i += 1;
        }
      } else {
        return null;
      }
      continue;
    }
    const ch = body[i];
    if (LETTER.test(ch)) {
      push(mode.italic ? "it" : "up", ch);
      i += ch.length;
      continue;
    }
    m = rest.match(NUMBER);
    if (m) {
      push("up", m[0]);
      i += m[0].length;
      continue;
    }
    if ("=<>".includes(ch)) {
      toks.push(["op", ch]);
      i += 1;
      continue;
    }
    if (ch === "+" || ch === "-") {
      toks.push(["op", ch === "+" ? "+" : "\u2212"]);
      i += 1;
      continue;
    }
    if ("(),;/[]'|:".includes(ch)) {
      push("tight", ch);
      i += 1;
      continue;
    }
    if (ch === " ") {
      toks.push(["sp", " "]);
      i += 1;
      continue;
    }
    if (ch === "×") {
      toks.push(["op", "×"]);
      i += 1;
      continue;
    }
    if ("°‰%·–—".includes(ch)) {
      push("up", ch);
      i += 1;
      continue;
    }
    return null;
  }
  return toks;
}

/** Text of a sub/superscript body; null when it is not plain text. */
export function scriptText(raw, options = {}) {
  let s = raw;
  s = s.replaceAll("\\text{-}", "-").replaceAll("\\mathrm{-}", "-");
  for (const open of ["\\mathbb{", "\\mathrm{", "\\operatorname{", "\\text{", "\\mathit{", "\\mathbf{"]) s = s.replaceAll(open, "");
  s = s.replaceAll("}", "");
  for (const [name, glyph] of Object.entries({ ...GREEK_LOWER, ...UPRIGHT, ...SCRIPT_SYMBOLS })) s = s.replaceAll("\\" + name, glyph);
  s = s.replaceAll("\\,", "").replaceAll("\\ ", "").replaceAll("\\;", "").replaceAll("\\:", "");
  s = s.replace(/\\([#&$%_])/g, "$1");
  s = s.replaceAll("---", "—").replaceAll("--", "–");
  if (/[\\_^{}]/.test(s)) return null;
  // TeX minus is U+2212, but a leading sign on a numeric exponent is a
  // hyphen (10⁻⁴); charges (O²⁻) and expressions (e⁻ˣ) keep the true minus.
  s = s.replaceAll("-", "\u2212");
  if (options.shortMinusInScripts !== false && /^[\u2212]\d/.test(s)) s = s.replace("\u2212", "-");
  return s;
}

/** Assemble tokens into inlines with TeX-like spacing around operators. */
export function assembleInlines(toks) {
  if (!toks) return null;
  const out = [];
  const addText = (text) => {
    const last = out[out.length - 1];
    if (last && last.t === "Str") last.c += text;
    else out.push(Str(text));
  };
  const addSpace = () => {
    if (out.length && out[out.length - 1].t !== "Space") out.push(Space());
  };
  const neighbors = (idx) => {
    let prev = null;
    for (let j = idx - 1; j >= 0; j--) {
      if (toks[j][0] !== "sp") {
        prev = toks[j];
        break;
      }
    }
    return [prev, toks.slice(idx + 1).find((t) => t[0] !== "sp") ?? null];
  };
  for (let idx = 0; idx < toks.length; idx++) {
    const [kind, txt] = toks[idx];
    if (kind === "sp") {
      addSpace();
      continue;
    }
    const [prev, nxt] = neighbors(idx);
    if (kind === "op") {
      const sign = txt === "+" || txt === "\u2212";
      const afterOperator = prev != null && (prev[0] === "op" || (prev[0] === "tight" && OPENING.includes(prev[1])) || (prev[0] === "tight" && ",;".includes(prev[1])));
      const unary = sign && (prev == null || afterOperator) && nxt != null;
      if (!unary && prev != null && nxt != null) {
        addSpace();
        out.push(Str(txt));
        addSpace();
      } else {
        out.push(Str(txt));
      }
      continue;
    }
    if (kind === "it") {
      let run = txt;
      while (idx + 1 < toks.length && toks[idx + 1][0] === "it") run += toks[++idx][1];
      out.push(Emph([Str(run)]));
    } else if (kind === "b") {
      let run = txt;
      while (idx + 1 < toks.length && toks[idx + 1][0] === "b") run += toks[++idx][1];
      out.push(Strong([Str(run)]));
    } else if (kind === "sup") out.push(Superscript([Str(txt)]));
    else if (kind === "sub") out.push(Subscript([Str(txt)]));
    else addText(txt);
  }
  while (out.length && out[0].t === "Space") out.shift();
  while (out.length && out[out.length - 1].t === "Space") out.pop();
  return out.length ? out : null;
}

/**
 * Flatten an inline math span. Returns inlines, or null to keep the span as
 * a native equation.
 */
export function flattenInlineMath(tex, options = {}) {
  const body = tex.trim();
  if (!body) return null;
  if (/\\(ce|qty|SI|unit|num|si|pu)\b/.test(body)) return null;
  if (/\\begin\{/.test(body)) return null;
  const inlines = assembleInlines(tokenizeMath(body, options));
  if (!inlines) return null;
  // ^{\circ}: the degree sign is already raised; keep it on the baseline.
  return inlines.flatMap((node) => {
    if (node.t === "Superscript" && node.c.length === 1 && node.c[0].t === "Str" && node.c[0].c === "°") return [Str("°")];
    if (node.t === "Subscript" && node.c.length === 1 && node.c[0].t === "Str" && node.c[0].c === "°") return [Str("°")];
    return [node];
  });
}
