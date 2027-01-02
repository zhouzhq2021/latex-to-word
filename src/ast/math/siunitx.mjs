// siunitx → plain TeX or text tokens.
//
// \qty{10}{\milli\volt\per\second}, \SI, \unit, \num and friends are
// everywhere in experimental LaTeX and texmath does not know them. The
// unit language is small: prefixes, unit macros, \per, \squared, \cubed,
// \tothe{n}, literal symbols and \cancel. Units declared in the preamble
// with \DeclareSIUnit are passed in as `units`.
//
// Output is a token list so the same expansion can become text runs in
// prose or TeX inside a math span:
//   ["t", "mV"]  ["sp", thin]  ["sup", "-1"]  ["sub", …]

const PREFIX = {
  yocto: "y", zepto: "z", atto: "a", femto: "f", pico: "p", nano: "n", micro: "µ", milli: "m", centi: "c", deci: "d",
  deca: "da", hecto: "h", kilo: "k", mega: "M", giga: "G", tera: "T", peta: "P", exa: "E", zetta: "Z", yotta: "Y",
};

const UNITS = {
  ampere: "A", candela: "cd", kelvin: "K", kilogram: "kg", kilogramme: "kg", gram: "g", gramme: "g", metre: "m", meter: "m",
  mole: "mol", second: "s", hertz: "Hz", newton: "N", pascal: "Pa", joule: "J", watt: "W", coulomb: "C", volt: "V",
  farad: "F", ohm: "Ω", siemens: "S", weber: "Wb", tesla: "T", henry: "H", celsius: "°C", degreeCelsius: "°C", litre: "L",
  liter: "L", electronvolt: "eV", atomicmassunit: "u", percent: "%", perthousand: "‰", decibel: "dB", angstrom: "Å",
  hour: "h", minute: "min", day: "d", week: "wk", month: "mo", year: "yr", bar: "bar", mbar: "mbar", calorie: "cal",
  atmosphere: "atm", tonne: "t", hectare: "ha", astronomicalunit: "au", parsec: "pc", lightyear: "ly", dalton: "Da",
  psi: "psi", mmHg: "mmHg", torr: "Torr", gauss: "G", molar: "M", normal: "N", rpm: "rpm", atom: "atom",
  molecule: "molecule", particle: "particle", cell: "cells", cycle: "cycles", revolution: "rev", degree: "°",
  arcdegree: "°", arcminute: "′", arcsecond: "″", mach: "Mach", ppm: "ppm", ppb: "ppb", ppt: "ppt", kWh: "kWh",
  Ah: "Ah", mAh: "mAh", Wh: "Wh", Crate: "C", frames: "frames", pixel: "pixels", bit: "bit", byte: "B",
  samples: "samples", person: "persons", dBm: "dBm", molal: "m",
};

/** Skip a `[...]` options block at `text[i]`; returns the index after it, or `i`. */
function skipOptions(text, i) {
  if (text[i] !== "[") return i;
  let depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === "[") depth++;
    else if (text[i] === "]" && --depth === 0) return i + 1;
  }
  return i;
}

export function readGroup(text, i) {
  // i points at "{"; returns [content, indexAfter]
  if (text[i] !== "{") return [text[i] ?? "", i + 1];
  let depth = 0;
  const start = i;
  for (; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return [text.slice(start + 1, i), i + 1];
  }
  return [text.slice(start + 1), text.length];
}

/**
 * Render a unit specification into tokens.
 * @param {string} spec e.g. "\\milli\\volt\\per\\second"
 * @param {Record<string,string>} [units] extra units from \DeclareSIUnit
 */
export function unitTokens(spec, units = {}) {
  const out = [];
  let inverse = false;
  let power = "";
  let pendingPrefix = "";
  let literal = "";
  const flushLiteral = () => {
    if (!literal) return;
    if (lastWasUnit) out.push(["sp", "thin"]);
    out.push(["t", literal]);
    lastWasUnit = true;
    literal = "";
  };
  let lastWasUnit = false;
  // A power before its unit (\squared\metre) or after it (\per\second\squared → s⁻²).
  const applyPower = (p) => {
    if (!lastWasUnit) {
      power = p;
      return;
    }
    const lastSup = out.length && out[out.length - 1][0] === "sup" ? out.pop() : null;
    const exponent = (lastSup ? Number(lastSup[1]) : 1) * Number(p);
    if (exponent !== 1) out.push(["sup", String(exponent)]);
  };
  const emit = (symbol) => {
    flushLiteral();
    // Units in a product are separated by a thin space: mV s⁻¹.
    if (lastWasUnit && !(symbol === "%" || symbol === "°" || symbol === "‰")) out.push(["sp", "thin"]);
    lastWasUnit = true;
    if (inverse) {
      out.push(["t", symbol]);
      out.push(["sup", power ? `-${power}` : "-1"]);
    } else if (power) {
      out.push(["t", symbol]);
      out.push(["sup", power]);
    } else out.push(["t", symbol]);
    inverse = false;
    power = "";
  };
  let i = 0;
  while (i < spec.length) {
    const ch = spec[i];
    if (ch === "\\") {
      const m = /^\\([a-zA-Z]+)/.exec(spec.slice(i));
      if (!m) {
        // literal escaped symbol such as \%
        literal += spec[i + 1] ?? "";
        i += 2;
        continue;
      }
      const name = m[1];
      i += m[0].length;
      if (name === "per") {
        inverse = true;
        continue;
      }
      if (name === "squared" || name === "square") {
        applyPower("2");
        continue;
      }
      if (name === "cubed" || name === "cubic") {
        applyPower("3");
        continue;
      }
      if (name === "tothe" || name === "power") {
        const given = /^\{(-?\d+)\}/.exec(spec.slice(i));
        if (given) {
          applyPower(given[1]);
          i += given[0].length;
        } else applyPower("2");
        continue;
      }
      if (name === "cancel") {
        const g = readGroup(spec, i);
        i = g[1];
        continue;
      }
      if (name === "of") {
        const g = readGroup(spec, i);
        i = g[1];
        out.push(["t", "of "], ...unitTokens(g[0], units));
        continue;
      }
      if (name in PREFIX) {
        pendingPrefix += PREFIX[name];
        continue;
      }
      if (name in units || name in UNITS) {
        emit((pendingPrefix + (units[name] ?? UNITS[name])).replace(/^µ/, "µ"));
        pendingPrefix = "";
        continue;
      }
      // Unknown unit macro: keep its name so nothing silently disappears.
      emit(pendingPrefix + name);
      pendingPrefix = "";
      continue;
    }
    if (ch === " " || ch === "\t") {
      // A space separates units unless we are between a prefix and its unit.
      if (pendingPrefix) continue;
      flushLiteral();
      if (lastWasUnit) out.push(["sp", "thin"]);
      lastWasUnit = false;
      i++;
      continue;
    }
    if (ch === "^") {
      const g = readGroup(spec, i + 1);
      power = g[0].replace(/[{}]/g, "");
      i = g[1];
      continue;
    }
    if (ch === "." || ch === "·") {
      flushLiteral();
      out.push(["t", "·"]);
      i++;
      continue;
    }
    if (ch === "/") {
      flushLiteral();
      inverse = true;
      i++;
      continue;
    }
    literal += ch;
    i++;
  }
  flushLiteral();
  // Drop empty text and doubled separators.
  return out.filter((tok, index) => tok[1] !== "" && !(tok[0] === "sp" && (out[index - 1]?.[0] === "sp" || index === 0)));
}

/** Format a number the way siunitx prints it: 1.5e-3 → 1.5 × 10⁻³. */
export function formatNumber(text) {
  const raw = text.trim();
  const m = /^([+-]?)(\d*\.?\d+)(?:[eE]([+-]?\d+))?$/.exec(raw.replace(/,/g, ""));
  if (!m) return [["t", raw]];
  const sign = m[1] === "+" ? "" : m[1];
  const mantissa = raw.replace(/,/g, "").replace(/[eE][+-]?\d+$/, "").replace(/^[+-]/, "");
  if (m[3] == null) return [["t", `${sign}${mantissa}`]];
  const exp = Number(m[3]);
  return [
    ["t", `${sign}${mantissa === "" ? "1" : mantissa} × 10`],
    ["sup", String(exp)],
  ];
}

/**
 * Expand \qty, \qtyrange, \num, \numrange, \unit, \si and \SI.
 * @returns {{ tokens: Array, end: number } | null} tokens replace the macro, `end` is the index after it
 */
export function expandSiunitx(text, index, units = {}) {
  const m = /^\\(qty|qtyrange|num|numrange|SI|SIrange|unit|si|ang)\b/.exec(text.slice(index));
  if (!m) return null;
  const name = m[1];
  let i = index + m[0].length;
  const tight = (n) => n === "percent" || n === "degree" || n === "arcdegree" || n === "perthousand" || n === "degreeCelsius" || n === "celsius";
  const groups = [];
  const readUpTo = (count) => {
    for (let k = 0; k < count; k++) {
      i = skipOptions(text, i);
      if (text[i] !== "{") break;
      const g = readGroup(text, i);
      groups.push(g[0]);
      i = g[1];
    }
  };
  readUpTo(3);
  let tokens = [];
  if (name === "qty" || name === "SI") {
    if (groups.length < 2) return null;
    tokens = [...formatNumber(groups[0])];
    const unitName = groups[1].trim();
    if (!tight(unitName.replace(/^\\/, ""))) tokens.push(["sp", "thin"]);
    tokens.push(...unitTokens(groups[1], units));
  } else if (name === "qtyrange" || name === "SIrange") {
    if (groups.length < 3) return null;
    tokens = [...formatNumber(groups[0]), ["t", "–"], ...formatNumber(groups[1])];
    if (!tight(groups[2].trim().replace(/^\\/, ""))) tokens.push(["sp", "thin"]);
    tokens.push(...unitTokens(groups[2], units));
  } else if (name === "num" || name === "ang") {
    tokens = formatNumber(groups[0] ?? "");
  } else if (name === "numrange") {
    tokens = [...formatNumber(groups[0]), ["t", "–"], ...formatNumber(groups[1] ?? "")];
  } else if (name === "unit" || name === "si") {
    tokens = unitTokens(groups[0] ?? "", units);
  }
  return { tokens, end: i };
}

/** Turn tokens into Pandoc inlines (text mode, for prose). */
export function tokensToInlines(tokens, { Space: SpaceNode, Str: StrNode, Superscript: Sup, Subscript: Sub }) {
  return tokens.map(([kind, value]) => {
    if (kind === "sp") return value === "thin" ? StrNode("\u2009") : SpaceNode();
    if (kind === "sup") return Sup([StrNode(value)]);
    if (kind === "sub") return Sub([StrNode(value)]);
    return StrNode(value);
  });
}

/** Turn tokens into TeX for a math span. Set `{ upright: true }` so unit letters stay roman inside `$...$`. */
export function tokensToTex(tokens, { upright = false } = {}) {
  let out = "";
  for (const [kind, value] of tokens) {
    if (kind === "sp") out += "\\,";
    else if (kind === "sup") out += `^{${value.replaceAll("%", "\\%")}}`;
    else if (kind === "sub") out += `_{${value}}`;
    else if (upright) {
      const escaped = value
        .replaceAll("%", "\\%")
        .replaceAll("°", "^{\\circ}")
        .replace(/(\\[a-zA-Z]+\*?)|([A-Za-zµΩÅ]+)/g, (m, cmd, word) => (cmd ? cmd : `\\mathrm{${word}}`));
      out += escaped;
    } else out += value.replaceAll("%", "\\%");
  }
  return out;
}

export const SIUnitMacros = UNITS;
export const SIPrefixes = PREFIX;
