import { test } from "node:test";
import assert from "node:assert/strict";
import { flattenInlineMath } from "../../src/ast/math/flatten.mjs";
import { ceToTex, puTokens } from "../../src/ast/math/mhchem.mjs";
import { expandSiunitx, tokensToTex } from "../../src/ast/math/siunitx.mjs";
import { formatCitationNumbers } from "../../src/ast/citations.mjs";
import { foldUnicodeScripts } from "../../src/ast/unicode-scripts.mjs";
import { plainText } from "../../src/ast/nodes.mjs";

const shape = (inlines) => JSON.stringify(inlines);
const tex = (source, units = {}) => {
  const r = expandSiunitx(source, 0, units);
  return r ? tokensToTex(r.tokens) : null;
};

test("simple inline math becomes text with real super/subscripts", () => {
  assert.equal(shape(flattenInlineMath("10^{-3}", {})), shape([{ t: "Str", c: "10" }, { t: "Superscript", c: [{ t: "Str", c: "-3" }] }]));
  assert.equal(plainText(flattenInlineMath(String.raw`R_{\mathrm{wp}}`, {})), "Rwp");
  assert.equal(shape(flattenInlineMath(String.raw`\mathrm{eV\,atom^{-1}}`, {})), shape([{ t: "Str", c: "eV" }, { t: "Space" }, { t: "Str", c: "atom" }, { t: "Superscript", c: [{ t: "Str", c: "-1" }] }]));
  assert.equal(plainText(flattenInlineMath(String.raw`25^{\circ}C`, {})), "25°C");
  assert.equal(shape(flattenInlineMath(String.raw`\dag`, {})), shape([{ t: "Str", c: "†" }]));
  assert.equal(shape(flattenInlineMath(String.raw`\ddag`, {})), shape([{ t: "Str", c: "‡" }]));
  assert.equal(shape(flattenInlineMath(String.raw`^{\#}`, {})), shape([{ t: "Superscript", c: [{ t: "Str", c: "#" }] }]));
  assert.equal(shape(flattenInlineMath(String.raw`^{1,2,\dag}`, {})), shape([{ t: "Superscript", c: [{ t: "Str", c: "1,2,†" }] }]));
});

test("math that cannot be flattened losslessly stays an equation", () => {
  for (const source of [String.raw`\frac{a}{b}`, String.raw`\sum_{i} x_i`, String.raw`\begin{cases} a \\ b \end{cases}`]) {
    assert.equal(flattenInlineMath(source, {}), null, source);
  }
});

test("mhchem reactions and \\pu expand to TeX", () => {
  assert.equal(ceToTex("Na+"), "Na^{+}");
  assert.equal(ceToTex("Fe^3+"), "Fe^{3+}");
  assert.equal(ceToTex("CO2(g)"), "CO_{2}(g)");
  assert.match(ceToTex("2H2 + O2 -> 2H2O"), /2\\ H_\{2\}O/);
  assert.deepEqual(puTokens("mol%"), [["t", "mol%"]]);
});

test("siunitx quantities expand, with custom units and escaped %", () => {
  assert.equal(tex(String.raw`\qty{3}{\mol\%}`), String.raw`3\,mol\,\%`);
  assert.equal(tex(String.raw`\qty{0.1}{\electronvolt\per\atom}`, { atom: "atom" }), String.raw`0.1\,eV\,atom^{-1}`);
  assert.equal(tex(String.raw`\qty{25}{\celsius}`), "25°C");
  assert.equal(tex(String.raw`\qty{1}{\meter\squared}`), String.raw`1\,m^{2}`);
  assert.equal(tex(String.raw`\SI{5}{\nano\meter}`), String.raw`5\,nm`);
  assert.equal(tex(String.raw`\num{1.5e-3}`), "1.5 × 10^{-3}");
  assert.equal(tex(String.raw`\qty{2}{\rpm}`, { rpm: "rpm" }), String.raw`2\,rpm`);
  assert.equal(tex(String.raw`\text{x}`), null);
});

test("citation numbers are sorted, deduplicated and folded into ranges", () => {
  assert.deepEqual(formatCitationNumbers([1, 2, 3, 5]), ["1–3", "5"]);
  assert.deepEqual(formatCitationNumbers([3, 1, 1]), ["1", "3"]);
  assert.deepEqual(formatCitationNumbers([4, 5, 6], "-"), ["4-6"]);
});

test("Unicode super/subscript characters fold into real scripts", () => {
  const folded = foldUnicodeScripts("cm⁻¹ and H₂O");
  assert.ok(folded.some((node) => node.t === "Superscript"), JSON.stringify(folded));
  assert.ok(folded.some((node) => node.t === "Subscript"), JSON.stringify(folded));
  assert.equal(plainText(folded), "cm-1 and H2O");
});

test("upright chemistry and siunitx flatten without italic Emph runs", () => {
  const celsius = flattenInlineMath(tokensToTex(expandSiunitx(String.raw`\qty{25}{\celsius}`, 0).tokens, { upright: true }), {});
  assert.equal(plainText(celsius), "25°C");
  assert.ok(!celsius.some((n) => n.t === "Emph"), JSON.stringify(celsius));
  const co2 = flattenInlineMath(ceToTex("CO2(g)", { upright: true }), {});
  assert.equal(plainText(co2), "CO2(g)");
  assert.ok(!co2.some((n) => n.t === "Emph"), JSON.stringify(co2));
  assert.ok(co2.some((n) => n.t === "Subscript"), JSON.stringify(co2));
  const approx = tokensToTex(expandSiunitx(String.raw`\qty{\approx 2.0}{\molar}`, 0).tokens, { upright: true });
  assert.equal(approx, String.raw`\approx 2.0\,\mathrm{M}`);
  assert.equal(plainText(flattenInlineMath(approx, {})), "≈ 2.0 M");
});
