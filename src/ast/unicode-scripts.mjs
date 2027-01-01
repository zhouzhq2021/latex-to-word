// Unicode super/subscript characters → real Subscript/Superscript inlines.
//
// Pipelines that turn LaTeX into Markdown often write Na₂CO₃ or ⁻¹ with
// Unicode script characters. Times New Roman has them, but they are tiny
// and fixed; Word's own vertAlign scripts scale with the text and survive
// copy/paste. Only characters with a plain ASCII equivalent are folded;
// everything else stays as typed.

import { Str, Subscript, Superscript } from "./nodes.mjs";

const SUPER = {
  "\u2070": "0", "\u00b9": "1", "\u00b2": "2", "\u00b3": "3", "\u2074": "4", "\u2075": "5", "\u2076": "6", "\u2077": "7",
  "\u2078": "8", "\u2079": "9", "\u207a": "+", "\u207b": "-", "\u207c": "=", "\u207d": "(", "\u207e": ")",
  "\u207f": "n", "\u2071": "i", "\u1d2c": "A", "\u1d2e": "B", "\u1d30": "D", "\u1d31": "E", "\u1d33": "G", "\u1d34": "H", "\u1d35": "I",
  "\u1d36": "J", "\u1d37": "K", "\u1d38": "L", "\u1d39": "M", "\u1d3a": "N", "\u1d3c": "O", "\u1d3e": "P", "\u1d3f": "R",
  "\u1d40": "T", "\u1d41": "U", "\u1d42": "V", "\u1d43": "a", "\u1d47": "b", "\u1d9c": "c", "\u1d48": "d", "\u1d49": "e",
  "\u1da0": "f", "\u1d4d": "g", "\u02b0": "h", "\u2071": "i", "\u02b2": "j", "\u1d4f": "k", "\u02e1": "l", "\u1d50": "m",
  "\u207f": "n", "\u1d52": "o", "\u1d56": "p", "\u02b3": "r", "\u02e2": "s", "\u1d57": "t", "\u1d58": "u", "\u1d5b": "v",
  "\u02b7": "w", "\u02e3": "x", "\u02b8": "y", "\u1dbb": "z", "\u1da6": "\u03b2", "\u1d61": "\u03b3", "\u1d66": "\u03c1",
  "\u1d67": "\u03c6", "\u1d5d": "\u03c7",
};

const SUB = {
  "\u2080": "0", "\u2081": "1", "\u2082": "2", "\u2083": "3", "\u2084": "4", "\u2085": "5", "\u2086": "6", "\u2087": "7",
  "\u2088": "8", "\u2089": "9", "\u208a": "+", "\u208b": "-", "\u208c": "=", "\u208d": "(", "\u208e": ")", "\u2090": "a",
  "\u2091": "e", "\u2092": "o", "\u2093": "x", "\u2094": "\u0259", "\u2095": "h", "\u2096": "k", "\u2097": "l", "\u2098": "m",
  "\u2099": "n", "\u209a": "p", "\u209b": "s", "\u209c": "t", "\u1d62": "i", "\u1d63": "r", "\u1d64": "u", "\u1d65": "v",
  "\u1d69": "\u03b1", "\u1d6a": "\u03b3", "\u1d6b": "\u03c7", "\u1d6c": "\u03b4", "\u1d6d": "\u03b5", "\u1d6e": "\u03b8",
  "\u1d6f": "\u03ba", "\u1d70": "\u03bb", "\u1d71": "\u03bc", "\u1d72": "\u03bd", "\u1d73": "\u03c0", "\u1d74": "\u03c1",
  "\u1d75": "\u03c3", "\u1d76": "\u03c4", "\u1d77": "\u03c6",
};

/** Characters either table knows about. */
const ANY = new RegExp(`[${[...Object.keys(SUPER), ...Object.keys(SUB)].join("")}]`, "u");

/**
 * Split a string that contains Unicode scripts into Str / Subscript /
 * Superscript inlines. A slash between subscript digits (NaAl₁/₃Fe…) stays
 * inside the subscript.
 */
export function foldUnicodeScripts(text) {
  if (!ANY.test(text)) return [Str(text)];
  const out = [];
  let plain = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const kind = SUB[ch] != null ? "sub" : SUPER[ch] != null ? "sup" : null;
    if (!kind) {
      plain += ch;
      i += 1;
      continue;
    }
    if (plain) {
      out.push(Str(plain));
      plain = "";
    }
    const table = kind === "sub" ? SUB : SUPER;
    let run = "";
    while (i < text.length) {
      const c = text[i];
      if (table[c] != null) {
        run += table[c];
        i += 1;
      } else if (c === "/" && kind === "sub" && SUB[text[i + 1]] != null) {
        run += "/";
        i += 1;
      } else {
        break;
      }
    }
    out.push(kind === "sub" ? Subscript([Str(run)]) : Superscript([Str(run)]));
  }
  if (plain) out.push(Str(plain));
  return out;
}

export { SUPER, SUB };
