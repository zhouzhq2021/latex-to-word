// Glyph tables for flattening simple inline math into text.
//
// texmath turns every math span into a Word equation object set in Cambria
// Math, which looks foreign next to Times New Roman body text and pushes
// attached scripts (Na⁺, mAh g⁻¹) off the baseline. Spans made of these
// tokens are rendered as ordinary runs instead: italic variables, upright
// digits and units, real sub/superscripts. Anything containing a token
// outside the tables is left to texmath.

export const GREEK_LOWER = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ",
  vartheta: "ϑ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", omicron: "ο", pi: "π", varpi: "ϖ",
  rho: "ρ", varrho: "ϱ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "ϕ", varphi: "φ", chi: "χ",
  psi: "ψ", omega: "ω", ell: "ℓ",
};

export const GREEK_UPPER = {
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};

// Upright symbols that are not operators.
export const UPRIGHT = {
  ...GREEK_UPPER,
  infty: "∞", partial: "∂", nabla: "∇", emptyset: "∅", varnothing: "∅", hbar: "ℏ", Re: "ℜ", Im: "ℑ", wp: "℘",
  circ: "°", degree: "°", prime: "′", dag: "†", ddag: "‡", dagger: "†", ddagger: "‡", S: "§", P: "¶", copyright: "©", AA: "Å",
  "%": "%", ldots: "…", dots: "…", cdots: "⋯", blacksquare: "■", square: "□", blacktriangle: "▲", triangle: "△",
  imath: "ı", jmath: "ȷ", neg: "¬", flat: "♭", natural: "♮", sharp: "♯", checkmark: "✓", star: "⋆",
};

// Binary and relation operators; they get spaces on both sides when binary.
export const OPERATORS = {
  pm: "±", mp: "∓", times: "×", div: "÷", cdot: "·", ast: "∗", star: "⋆", circ: "∘", bullet: "•", oplus: "⊕",
  ominus: "⊖", otimes: "⊗", oslash: "⊘", cup: "∪", cap: "∩", setminus: "∖", wedge: "∧", vee: "∨", sqcup: "⊔",
  sqcap: "⊓", uplus: "⊎", wr: "≀", amalg: "⨿", diamond: "⋄", bigtriangleup: "△", bigtriangledown: "▽",
  triangleleft: "⊲", triangleright: "⊳", lhd: "⊲", rhd: "⊳", dotplus: "∔", smallsetminus: "∖",
  approx: "≈", sim: "∼", simeq: "≃", cong: "≅", equiv: "≡", propto: "∝", le: "≤", leq: "≤", leqslant: "≤", ge: "≥",
  geq: "≥", geqslant: "≥", neq: "≠", ne: "≠", ll: "≪", gg: "≫", in: "∈", ni: "∋", notin: "∉", subset: "⊂",
  subseteq: "⊆", supset: "⊃", supseteq: "⊇", subsetneq: "⊊", supsetneq: "⊋", to: "→", rightarrow: "→",
  leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", mapsto: "↦",
  longmapsto: "⟼", hookrightarrow: "↪", hookleftarrow: "↩", uparrow: "↑", downarrow: "↓", perp: "⊥", parallel: "∥",
  mid: "|", nmid: "∤", nparallel: "∦", models: "⊨", vdash: "⊢", dashv: "⊣", doteq: "≐", triangleq: "≜", asymp: "≍",
  bowtie: "⋈", join: "⋈", sqsubset: "⊏", sqsupset: "⊐", prec: "≺", succ: "≻", preceq: "⪯", succeq: "⪰",
  lessdot: "⋖", gtrdot: "⋗", lexd: "⋚", gtrless: "≷", precnsim: "⋨", succnsim: "⋩", dots: "…", cdots: "⋯",
  nless: "≮", ngtr: "≯", nleq: "≰", ngeq: "≱", nsubseteq: "⊈", nsupseteq: "⊉", colon: ":",
  implies: "⟹", impliedby: "⟸", iff: "⟺", rightleftharpoons: "⇌", leftrightarrows: "⇆",
};

// Function names, set upright with no space before an opening parenthesis.
export const FUNCTION_NAMES = new Set([
  "log", "ln", "lg", "lb", "exp", "min", "max", "sup", "inf", "lim", "liminf", "limsup", "arg", "det", "dim", "ker",
  "deg", "gcd", "lcm", "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
  "coth", "arsinh", "arcosh", "artanh", "Pr", "mod", "bmod", "tr", "sgn", "hom", "argmax", "argmin", "softmax", "clip",
]);

const BLACKBOARD = { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" };
export function blackboard(letter, mode = "letter") {
  return mode === "unicode" ? BLACKBOARD[letter] ?? letter : letter;
}

export const ACCENTS = {
  bar: "\u0304", overline: "\u0304", hat: "\u0302", dot: "\u0307", ddot: "\u0308", tilde: "\u0303", vec: "\u20d7",
  check: "\u030c", breve: "\u0306", acute: "\u0301", grave: "\u0300",
};

// Size prefixes and spacing commands that carry no glyphs of their own.
export const DROPPED = new Set([
  "big", "Big", "bigg", "Bigg", "bigl", "Bigl", "biggl", "Biggl", "bigr", "Bigr", "biggr", "Biggr", "bigm", "Bigm",
  "biggm", "Biggm", "left", "right", "mleft", "mright", "displaystyle", "textstyle", "scriptstyle", "nolimits", "limits",
  "!", "quad", "qquad", "thinspace", "medspace", "thickspace", "notag", "nonumber", "label", "tag",
]);

// Spacing commands: all become a single space.
export const SPACES = ["\\,", "\\ ", "\\;", "\\:", "\\quad", "\\qquad", "\\thinspace", "\\enspace"];

export const FRACTIONS = { "1/2": "½", "1/4": "¼", "3/4": "¾", "1/3": "⅓", "2/3": "⅔", "1/5": "⅕", "2/5": "⅖", "3/5": "⅗", "4/5": "⅘", "1/6": "⅙", "5/6": "⅚", "1/8": "⅛", "3/8": "⅜", "5/8": "⅝", "7/8": "⅞" };

export const ESCAPES = { "{": "{", "}": "}", "$": "$", "&": "&", "#": "#", "_": "_", "%": "%", "|": "‖" };
