import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readAux, readAuxFile, readGroup, mergeAux } from "../../src/ast/latex-aux.mjs";

test("readGroup balances nested and escaped braces", () => {
  assert.deepEqual(readGroup("{a{b{c}}d}", 0), ["a{b{c}}d", 10]);
  assert.deepEqual(readGroup(String.raw`{a\{b\}}`, 0), [String.raw`a\{b\}`, 8]);
  assert.equal(readGroup("{open", 0), null);
  assert.equal(readGroup("x", 0), null);
});

test("readAux keeps labels whose titles nest braces and skips cleveref copies", () => {
  const aux = [
    String.raw`\newlabel{fig:x}{{S1}{9}{Total loss with $\lambda _{\mathrm {phys}} = 0$}{figure.caption.1}{}}`,
    String.raw`\newlabel{eq:y@cref}{{[equation][1][]1}{2}{}{}{}}`,
    String.raw`\newlabel{eq:y}{{1}{2}{}{equation.1}{}}`,
    String.raw`\newlabel{sub}{{2a}{3}{\textit {Retained}}{table.caption.1}{}}`,
    String.raw`\bibcite{key}{7}`,
    String.raw`\bibcite{nat}{{4}{2020}{{Park}}{{}}}}`,
    String.raw`\abx@aux@number{3}{other}`,
    String.raw`\abx@aux@cite{0}{later}`,
  ].join("\n");
  const r = readAux(aux);
  assert.deepEqual(r.labels, { "fig:x": "S1", "eq:y": "1", sub: "2a" });
  assert.deepEqual(r.cites, { key: 7, nat: 4, other: 3 });
  assert.deepEqual(r.citeOrder, ["later"]);
});

test("readAuxFile follows \\@input like \\include does", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-aux-"));
  fs.mkdirSync(path.join(dir, "ch"));
  fs.writeFileSync(path.join(dir, "main.aux"), "\\newlabel{a}{{1}{1}{}{}{}}\n\\@input{ch/part.aux}\n\\@input{missing.aux}\n");
  fs.writeFileSync(path.join(dir, "ch", "part.aux"), "\\newlabel{b}{{2}{3}{}{}{}}\n\\@input{../main.aux}\n");
  assert.deepEqual(readAuxFile(path.join(dir, "main.aux")).labels, { a: "1", b: "2" });
});

test("mergeAux prefixes external labels, keeps citation keys unprefixed, and ignores missing parts", () => {
  const merged = mergeAux([
    ["", { labels: { a: "1" }, cites: { k: 1 }, citeOrder: ["k"] }],
    ["SI-", { labels: { a: "S1" }, cites: { k: 9, m: 2 }, citeOrder: ["m", "k"] }],
    ["", null],
  ]);
  assert.deepEqual(merged.labels, { a: "1", "SI-a": "S1" });
  assert.deepEqual(merged.cites, { k: 1, m: 2 });
  assert.deepEqual(merged.citeOrder, ["k", "m"]);
});
