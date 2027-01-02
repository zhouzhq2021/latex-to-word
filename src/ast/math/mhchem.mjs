// mhchem's \ce{…} → text tokens or TeX.
//
// Pandoc's LaTeX reader drops \ce entirely and texmath does not know the
// formula language, so chemistry has to be expanded before either sees
// it. This covers the mhchem 4 syntax papers actually use: formulas with
// subscripts (H2O), charges (Na+, SO4^2-, Fe^3+), isotopes (^22Na),
// bracketed complexes ([Cu(NH3)4]^2+), states ((s), (l), (g), (aq)),
// hydrates (CuSO4.5H2O), reaction arrows with optional labels (->,
// <=>, ->[\Delta]), gas and precipitate marks (^, v), electrons (e-),
// stoichiometric coefficients, and \pu{…} for physical units. The body is
// parsed into tokens so the same result can become text runs in prose or
// TeX inside a math span.
//
// Token shapes: ["t", text] ["sub", "2"] ["sup", "2+"] ["sp"] ["arrow", "→"]
//               ["arrowTex", "\\overset{…}{\\rightarrow}"]

import { formatNumber } from "./siunitx.mjs";

export class ChemError extends Error {}

const ELEMENT = /^[A-Z][a-z]?/;
const ARROWS = {
  "<->>": "⇄", "<<->": "⇆", "<=>>": "⇋", "<<=>": "⇋", "<...>": "⋯", "<->": "↔", "<>": "↔", "<=>": "⇌", "<^>": "⇌",
  "->": "→", "<-": "←", "=>": "⇒", "<=": "⇐", "...": "⋯", "..*": "⋯", "->>": "↠", "<<-": "↞",
};
const ARROW_RE = /^(<->>|<<->|<=>>|<<=>|<\.\.\.>|<->|<>|<=>|<\^>|->>|->|<<-|<-|=>|<=|\.\.\.|\.\.\*)/;
const ARROW_TEX = { "→": "\\rightarrow", "←": "\\leftarrow", "↔": "\\leftrightarrow", "⇌": "\\rightleftharpoons", "⇒": "\\Rightarrow", "⇐": "\\Leftarrow", "⇄": "\\rightleftarrows", "⇆": "\\leftrightarrows", "⇋": "\\rightleftharpoons", "↠": "\\twoheadrightarrow", "↞": "\\twoheadleftarrow", "⋯": "\\cdots" };
const STATES = /^\((aq|s|l|g|cr|vit|ads|mon|polycr|amorph|gl|sln|flow|conc|dil|aq)\)/;

function readBraced(text, i) {
  if (text[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    if (text[j] === "{") depth++;
    else if (text[j] === "}" && --depth === 0) return [text.slice(i + 1, j), j + 1];
  }
  throw new ChemError(`unbalanced { in \\ce{${text}}`);
}

/** Parse an mhchem formula body into tokens. */
export function ceTokens(body) {
  const out = [];
  const push = (...toks) => out.push(...toks);
  const space = () => {
    if (out.length && out[out.length - 1][0] !== "sp") out.push(["sp"]);
  };
  const last = () => out[out.length - 1];
  let i = 0;

  while (i < body.length) {
    const ch = body[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Macro inside \ce.
    if (ch === "\\") {
      const m = /^\\([a-zA-Z]+|.)/s.exec(body.slice(i));
      const name = m[1];
      i += m[0].length;
      if (["mathrm", "text", "mathit", "mathbf", "ce"].includes(name)) {
        const g = readBraced(body, i);
        if (!g) throw new ChemError(`expected { after \\${name}`);
        i = g[1];
        out.push(...ceTokens(g[0]));
      } else if (name === "frac" || name === "tfrac" || name === "dfrac") {
        const a = readBraced(body, i);
        const b = a && readBraced(body, a[1]);
        if (!a || !b) throw new ChemError(`expected two groups after \\${name}`);
        i = b[1];
        push(["t", `${a[0]}/${b[0]}`]);
        space();
      } else if (name === "uparrow" || name === "up" || name === "downarrow" || name === "down") {
        push(["t", name.startsWith("up") ? "↑" : "↓"]);
      } else if (name === "cdot" || name === "bullet" || name === ",") {
        push(["t", name === "," ? ", " : "·"]);
      } else if (name === " ") {
        space();
      } else if (name === "Delta") {
        push(["t", "Δ"]);
      } else if (name === "mu") {
        push(["t", "μ"]);
      } else {
        push(["t", name]);
      }
      continue;
    }

    // Reaction arrow, with optional [above] / [below] labels.
    const arrow = ARROW_RE.exec(body.slice(i));
    if (arrow) {
      const mark = arrow[0];
      i += mark.length;
      const labels = [];
      while (body[i] === "[" && labels.length < 2) {
        const end = body.indexOf("]", i);
        if (end < 0) break;
        labels.push(body.slice(i + 1, end));
        i = end + 1;
      }
      const glyph = ARROWS[mark] ?? "→";
      if (labels.length) {
        const tex = ARROW_TEX[glyph] ?? "\\rightarrow";
        const over = labels[0] ? `\\overset{\\text{${labels[0]}}}{${tex}}` : tex;
        const both = labels[1] ? `\\underset{\\text{${labels[1]}}}{${over}}` : over;
        space();
        push(["arrowTex", both, glyph, labels]);
        space();
      } else {
        space();
        push(["arrow", glyph]);
        space();
      }
      continue;
    }

    // "+" between species; a charge sign never reaches here (read below).
    if (ch === "+") {
      space();
      push(["t", "+"]);
      space();
      i += 1;
      continue;
    }

    // Leading number: stoichiometric coefficient (2H2O, 1/2H2O) or hydrate count.
    if (/\d/.test(ch)) {
      let j = i;
      while (j < body.length && /[\d.]/.test(body[j])) j += 1;
      if (body[j] === "/" && /\d/.test(body[j + 1] ?? "")) {
        let k = j + 1;
        while (k < body.length && /\d/.test(body[k])) k += 1;
        j = k;
      }
      push(["t", body.slice(i, j)]);
      i = j;
      const hydrate = last && out[out.length - 2]?.[1] === "·";
      if (!hydrate) space();
      continue;
    }

    // State of matter.
    const state = STATES.exec(body.slice(i));
    if (state) {
      push(["t", state[0]]);
      i += state[0].length;
      continue;
    }

    // Bracketed group with its own charge or subscript.
    if (ch === "(" || ch === "[") {
      const close = ch === "(" ? ")" : "]";
      let depth = 0;
      let j = i;
      for (; j < body.length; j++) {
        if (body[j] === ch) depth += 1;
        else if (body[j] === close && --depth === 0) break;
      }
      if (j >= body.length) throw new ChemError(`unbalanced ${ch} in \\ce{${body}}`);
      out.push(["t", ch], ...ceTokens(body.slice(i + 1, j)), ["t", close]);
      i = j + 1;
      const tail = readChargeOrSub(body, i);
      if (tail) {
        i = tail.end;
        push(tail.tok);
      }
      continue;
    }

    // Element symbol, then its subscript / charge.
    const el = ELEMENT.exec(body.slice(i));
    if (el) {
      i += el[0].length;
      push(["t", el[0]]);
      const tail = readChargeOrSub(body, i);
      if (tail) {
        i = tail.end;
        push(tail.tok);
      }
      continue;
    }

    // "^" still carrying a number is a charge or isotope mass the element
    // loop could not reach; otherwise ^ (gas) and v (precipitate) are marks.
    if (ch === "^" || ch === "v") {
      const tail = ch === "^" ? readChargeOrSub(body, i) : null;
      if (tail) {
        i = tail.end;
        push(tail.tok);
        continue;
      }
      push(["t", ch === "^" ? "↑" : "↓"]);
      i += 1;
      continue;
    }

    // Electron e-.
    if (ch === "e" && body[i + 1] === "-") {
      push(["t", "e"], ["sup", "-"]);
      i += 2;
      continue;
    }

    // Hydrate dot.
    if (ch === "." || ch === "*") {
      push(["t", "·"]);
      i += 1;
      continue;
    }

    // TeX-style scripts: ^{...} _{...}
    if (ch === "^" || ch === "_") {
      const g = readBraced(body, i + 1);
      if (!g) throw new ChemError(`expected { after ${ch}`);
      i = g[1];
      push([ch === "^" ? "sup" : "sub", g[0]]);
      continue;
    }

    // Lowercase words (n-type, cis, trans) and anything else: kept literally.
    let j = i;
    if (/[a-z]/.test(ch)) while (j < body.length && /[a-z]/.test(body[j])) j += 1;
    else j += 1;
    push(["t", body.slice(i, j)]);
    i = j;
  }

  while (out.length && out[0][0] === "sp") out.shift();
  while (out.length && out[out.length - 1][0] === "sp") out.pop();
  return out.filter((tok, index) => !(tok[0] === "sp" && out[index - 1]?.[0] === "sp"));
}

/**
 * Charge or subscript written right after an element or group:
 * H2, SO4^2-, Fe3+, Na+, [Cu(NH3)4]^2+.
 */
function readChargeOrSub(text, i) {
  let j = i;
  let superscript = false;
  if (text[j] === "^") {
    superscript = true;
    j += 1;
  }
  if (text[j] === "{") {
    const g = readBraced(text, j);
    return { tok: ["sup", g[0]], end: g[1] };
  }
  const charge = /^(\d*)([+\-])/.exec(text.slice(j));
  if (charge) {
    // A bare "+" right before another species is the reaction plus: "A + B".
    const reactionPlus = !superscript && charge[1] === "" && charge[2] === "+" && /^\+\s*[A-Z\d]/.test(text.slice(j));
    if (!reactionPlus) return { tok: ["sup", `${charge[1]}${charge[2]}`], end: j + charge[0].length };
  }
  if (superscript) return null;
  const sub = /^\d+(?:\/\d+)?/.exec(text.slice(j));
  if (sub) return { tok: ["sub", sub[0]], end: j + sub[0].length };
  return null;
}

/** \pu{…}: mhchem's unit command, e.g. \pu{123 kJ mol-1} or \pu{5 ms}. */
export function puTokens(body) {
  const m = /^([+-]?[\d.,]+(?:[eE][+-]?\d+)?)?\s*(.*)$/.exec(body.trim());
  const out = m[1] ? formatNumber(m[1]) : [];
  const unit = m[2].trim();
  if (!unit) return out.length ? out : [["t", body]];
  if (out.length) out.push(["sp", "thin"]);
  const parts = unit.split(/\s+/);
  parts.forEach((part, index) => {
    const emit = (segment, k) => {
      if (k > 0) out.push(["t", "/"]);
      const seg = /^(.*?)(?:([+\-])(\d+)?|(\d+))?$/.exec(segment);
      out.push(["t", seg[1]]);
      if (seg[2]) out.push(["sup", `${seg[2]}${seg[3] ?? ""}`]);
      else if (seg[4]) out.push(["sup", seg[4]]);
    };
    if (part.includes("/")) part.split("/").forEach(emit);
    else emit(part, 0);
    if (index < parts.length - 1) out.push(["sp", "thin"]);
  });
  return out;
}

/** Tokens for prose: arrows become text; labelled arrows carry their label in parentheses. */
export function ceToTextTokens(body) {
  const out = [];
  for (const tok of ceTokens(body)) {
    if (tok[0] === "arrowTex") {
      const labels = tok[3].filter(Boolean);
      out.push(["arrow", tok[2] ?? "→"]);
      if (labels.length) out.push(["t", `(${labels.join(", ")})`]);
    } else out.push(tok);
  }
  return out;
}

/** TeX for a math span. Set `{ upright: true }` so element/state letters stay roman inside `$...$`. */
export function ceToTex(body, { upright = false } = {}) {
  let out = "";
  let pending = false;
  for (const tok of ceTokens(body)) {
    const [kind, value] = tok;
    if (kind === "sp") {
      pending = true;
      continue;
    }
    if (pending && out) out += "\\ ";
    pending = false;
    if (kind === "t") out += upright && /[A-Za-z]/.test(value) ? `\\mathrm{${value}}` : value;
    else if (kind === "sub") out += `_{${value}}`;
    else if (kind === "sup") out += `^{${value}}`;
    else if (kind === "arrow") out += ARROW_TEX[value] ?? "\\rightarrow";
    else if (kind === "arrowTex") out += value;
    if (kind === "arrow" || kind === "arrowTex" || value === "+") pending = true;
  }
  return out;
}
