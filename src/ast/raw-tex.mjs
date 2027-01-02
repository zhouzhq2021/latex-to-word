// Raw TeX in Markdown: \textbf{…}, \ce{…}, \qty{…}, \ref{…}, accents.
//
// In pandoc's Markdown, a backslash command outside math is a RawInline in
// the tex format, which the docx writer drops silently — the single most
// common way content disappears in a naive pandoc export. This expands the
// prose-level macros papers use into real inlines and reports the rest.

import { Code, Emph, Link, Math as MathNode, Note, Para, SmallCaps, Space, Str, Strong, Subscript, Superscript, Underline, refLink } from "./nodes.mjs";
import { foldUnicodeScripts } from "./unicode-scripts.mjs";
import { ceToTex, ceToTextTokens, ChemError, puTokens } from "./math/mhchem.mjs";
import { expandSiunitx, tokensToInlines } from "./math/siunitx.mjs";
import { balanced } from "./math/flatten.mjs";

const SYMBOLS = {
  AA: "Å", aa: "å", AE: "Æ", ae: "æ", O: "Ø", o: "ø", ss: "ß", oe: "œ", OE: "Œ", L: "Ł", l: "ł", i: "ı", j: "ȷ",
  dag: "†", ddag: "‡", dagger: "†", ddagger: "‡", S: "§", P: "¶", copyright: "©", textendash: "–", textemdash: "—",
  textquotesingle: "'", textquotedblleft: "“", textquotedblright: "”", textquoteleft: "‘", textquoteright: "’",
  textdegree: "°", textperiodcentered: "·", textbullet: "•", textellipsis: "…", ldots: "…", dots: "…", cdots: "⋯",
  pm: "±", times: "×", div: "÷", deg: "°", micro: "µ", mu: "μ", Delta: "Δ", delta: "δ", Omega: "Ω", omega: "ω",
  alpha: "α", beta: "β", gamma: "γ", epsilon: "ε", theta: "θ", lambda: "λ", pi: "π", sigma: "σ", tau: "τ", phi: "φ",
  LaTeX: "LaTeX", TeX: "TeX", LaTeXe: "LaTeX2ε", LaTeXeps: "LaTeX", Bang: "¡", questiondown: "¿", euro: "€", pounds: "£",
  textbackslash: "\\", textasciitilde: "~", textasciicircum: "^", textless: "<", textgreater: ">", textbar: "|", textunderscore: "_",
};
const ACCENTS = { "'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303", "=": "\u0304", ".": "\u0307", u: "\u0306", v: "\u030c", H: "\u030b", c: "\u0327", k: "\u0328", b: "\u0331", d: "\u0323", r: "\u030a", U: "\u0340" };
const STYLES = { textbf: "Strong", textit: "Emph", emph: "Emph", texttt: "Code", textsc: "SmallCaps", underline: "Underline", textsuperscript: "Superscript", textsubscript: "Subscript", textsl: "Emph", textmd: null, textrm: null, textup: null, textnormal: null, textsf: null, text: null, mathrm: null, operatorname: null, textit: "Emph", textbfit: "Strong" };
const SPACING = { ",": "\u2009", ";": "\u2005", ":": "\u2005", " ": " ", "!": "", "-": "", "@": "", quad: "\u2003", qquad: "\u2003\u2003", enspace: "\u2002", thinspace: "\u2009" };

/**
 * Expand raw TeX into inlines.
 * @param {string} text
 * @param {{ units?: Record<string,string>, chemistry?: "text"|"math", report?: (issue) => void }} options
 */
export function expandRawTex(text, options = {}) {
  const out = [];
  const report = options.report ?? (() => {});
  let buffer = "";
  const flush = () => {
    if (!buffer) return;
    out.push(...foldUnicodeScripts(buffer));
    buffer = "";
  };
  const readGroup = (at) => {
    if (text[at] !== "{") return null;
    const end = balanced(text, at);
    return end < 0 ? null : [text.slice(at + 1, end - 1), end];
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch !== "{") {
      if (ch === "}") {
        i += 1;
        continue;
      }
      if (ch !== "\\") {
        buffer += ch;
        i += 1;
        continue;
      }
    } else {
      // A brace group in prose groups its content; braces themselves vanish.
      const end = balanced(text, i);
      if (end < 0) {
        buffer += ch;
        i += 1;
        continue;
      }
      flush();
      out.push(...expandRawTex(text.slice(i + 1, end - 1), options));
      i = end;
      continue;
    }
    // Macro or escaped character.
    const m = /^\\([a-zA-Z]+\*?|[^\sA-Za-z]|\s)/s.exec(text.slice(i));
    if (!m) {
      buffer += "\\";
      i += 1;
      continue;
    }
    let name = m[1];
    i += m[0].length;
    const starred = name.endsWith("*");
    if (starred) name = name.slice(0, -1);

    if (name === "ce" || name === "pu") {
      const g = readGroup(i);
      if (!g) {
        report({ code: "tex-group", message: `\\${name} without braces`, detail: text.slice(0, 60) });
        continue;
      }
      i = g[1];
      flush();
      try {
        if (name === "pu") out.push(...tokensToInlines(puTokens(g[0]), { Space, Str, Superscript, Subscript }));
        else if (options.chemistry === "math") out.push(MathNode("InlineMath", ceToTex(g[0])));
        else out.push(...chemInlines(g[0]));
      } catch (error) {
        if (error instanceof ChemError) report({ code: "ce", message: error.message, detail: g[0].slice(0, 60) });
        else throw error;
      }
      continue;
    }
    const si = expandSiunitx(text, i - m[0].length, options.units);
    if (si) {
      i = si.end;
      flush();
      out.push(...tokensToInlines(si.tokens, { Space, Str, Superscript, Subscript }));
      continue;
    }
    if (name in STYLES) {
      const g = readGroup(i);
      if (!g) continue;
      i = g[1];
      flush();
      const inner = expandRawTex(g[0], options);
      if (STYLES[name]) out.push({ t: STYLES[name], c: inner });
      else out.push(...inner);
      continue;
    }
    if (name in REF_COMMANDS) {
      const g = readGroup(i);
      if (!g) continue;
      i = g[1];
      flush();
      for (const label of g[0].split(",").map((s) => s.trim()).filter(Boolean)) out.push(refLink(label, REF_COMMANDS[name], "?"));
      continue;
    }
    if (name === "label" || name === "nocite" || name === "vspace" || name === "hspace" || name === "phantom" || name === "hphantom" || name === "vphantom" || name === "noindent" || name === "newline" || name === "clearpage" || name === "newpage" || name === "linebreak" || name === "nolinebreak" || name === "pagebreak" || name === "nopagebreak") {
      const g = readGroup(i);
      if (g) i = g[1];
      continue;
    }
    if (name === "cite" || name === "citep" || name === "citet" || name === "parencite" || name === "textcite" || name === "autocite" || name === "citeauthor" || name === "citeyear") {
      // Optional [prefix][suffix] then {keys}; the citations pass resolves them.
      while (text[i] === "[") {
        const end = text.indexOf("]", i);
        if (end < 0) break;
        i = end + 1;
      }
      const g = readGroup(i);
      if (!g) continue;
      i = g[1];
      flush();
      const citations = g[0].split(",").map((s) => s.trim()).filter(Boolean).map((id) => ({ citationId: id, citationPrefix: [], citationSuffix: [], citationMode: { t: name === "textcite" || name === "citet" ? "AuthorInText" : "NormalCitation" }, citationNoteNum: 0, citationHash: 0 }));
      out.push({ t: "Cite", c: [citations, [Str(g[0].split(",").map((k) => `@${k.trim()}`).join(", "))]] });
      continue;
    }
    if (name === "url" || name === "href") {
      let target;
      if (name === "href") {
        const u = readGroup(i);
        if (!u) continue;
        target = u[0];
        const g = readGroup(u[1]);
        i = g ? g[1] : u[1];
        flush();
        out.push(Link(["", [], []], g ? expandRawTex(g[0], options) : [Str(target)], [target, ""]));
      } else {
        const u = readGroup(i);
        if (!u) continue;
        target = u[0];
        i = u[1];
        flush();
        out.push(Link(["", [], []], [Str(target)], [target, ""]));
      }
      continue;
    }
    if (name === "footnote" || name === "footnotemark") {
      const g = readGroup(i);
      if (!g) continue;
      i = g[1];
      flush();
      if (name === "footnote") out.push(Note([Para(expandRawTex(g[0], options))]));
      else out.push(...expandRawTex("\\textsuperscript{" + g[0] + "}", options));
      continue;
    }
    if (name in ACCENTS) {
      const g = readGroup(i);
      let letter;
      if (g) {
        letter = g[0];
        i = g[1];
      } else if (i < text.length) {
        letter = text[i];
        i += 1;
      }
      flush();
      if (letter) {
        const composed = (letter + ACCENTS[name]).normalize("NFC");
        out.push(...foldUnicodeScripts(composed));
      }
      continue;
    }
    if (name in SPACING) {
      flush();
      const space = SPACING[name];
      if (space) out.push(Str(options.thinSpace === "space" ? " " : space));
      continue;
    }
    if (name in SYMBOLS) {
      flush();
      out.push(...foldUnicodeScripts(SYMBOLS[name]));
      continue;
    }
    // Escaped punctuation: \% \& \$ \# \_ \{ \}
    if (/^[%&$#_{}]$/.test(name)) {
      buffer += name;
      continue;
    }
    // Unknown macro: keep its argument text so nothing is lost, and report.
    const g = readGroup(i);
    if (g) {
      i = g[1];
      flush();
      out.push(...expandRawTex(g[0], options));
    }
    report({ code: "tex-macro", message: `unsupported TeX macro \\${name}`, detail: text.slice(Math.max(0, i - m[0].length - 20), i + 30) });
  }
  flush();
  return out;
}

const REF_COMMANDS = { ref: "ref", eqref: "eqref", pageref: "pageref", autoref: "ref+label", cref: "cref", Cref: "cref", vref: "ref+label", labelcref: "cref" };

/** mhchem tokens as text inlines (prose). */
export function chemInlines(body) {
  const out = [];
  for (const tok of ceToTextTokens(body)) {
    const [kind, value] = tok;
    if (kind === "t") out.push(...foldUnicodeScripts(value));
    else if (kind === "sub") out.push(Subscript([Str(value)]));
    else if (kind === "sup") out.push(Superscript([Str(value)]));
    else if (kind === "sp") out.push(Space());
    else if (kind === "arrow") out.push(Str(value));
  }
  return out;
}

export { SYMBOLS, ACCENTS };
