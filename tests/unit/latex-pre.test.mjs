import { test } from "node:test";
import assert from "node:assert/strict";
import { stripComments, labelEquations, scanPreamble, extractTitleBlock } from "../../src/ast/latex-pre.mjs";

test("stripComments removes % comments but keeps \\%, verbatim and the comment environment", () => {
  assert.equal(stripComments("a% c\nb\\%d\n"), "a\nb\\%d\n");
  assert.equal(stripComments("x\\begin{comment}gone\\end{comment}y"), "xy");
  assert.equal(stripComments("\\begin{verbatim}50% raw\\end{verbatim}"), "\\begin{verbatim}50% raw\\end{verbatim}");
});

test("labelEquations numbers unstarred equation environments only", () => {
  const out = labelEquations(String.raw`\begin{equation}x\end{equation}\begin{align*}y\end{align*}\begin{gather}z\label{eq:z}\end{gather}`);
  assert.match(out, /\\begin\{equation\}\\label\{eq:auto-1\}x/);
  assert.doesNotMatch(out, /align\*\\label/);
  assert.match(out, /\\begin\{gather\}z\\label\{eq:z\}/);
  assert.equal((out.match(/eq:auto-/g) ?? []).length, 1);
});

test("scanPreamble finds graphics paths, units, bibliography, external documents", () => {
  const info = scanPreamble([
    String.raw`\documentclass{article}`,
    String.raw`\graphicspath{{figs/}{img/}}`,
    String.raw`\DeclareSIUnit\rpm{rpm}`,
    String.raw`\addbibresource{refs.bib}`,
    String.raw`\externaldocument[SI-]{build/si}`,
    String.raw`\renewcommand{\figurename}{Fig.}`,
  ].join("\n"));
  assert.deepEqual(info.graphicspath, ["figs/", "img/"]);
  assert.deepEqual(info.units, { rpm: "rpm" });
  assert.deepEqual(info.bibliography, ["refs.bib"]);
  assert.equal(info.biblatex, true);
  assert.deepEqual(info.externaldocuments, [["SI-", "build/si"]]);
  assert.equal(info.figurename, "Fig.");
});

test("extractTitleBlock collects title matter and removes \\maketitle and \\tableofcontents", () => {
  const source = [
    "pre ",
    String.raw`\title{T $x$}`,
    String.raw`\author[1,2,$\dag$]{A B}`,
    String.raw`\author{C \and D}`,
    String.raw`\affil[1]{Univ}`,
    String.raw`\begin{document}\maketitle\tableofcontents`,
    String.raw`\begin{abstract}Abs\end{abstract}`,
    " body",
  ].join("");
  const { text, titleBlock, toc } = extractTitleBlock(source);
  assert.deepEqual(titleBlock, {
    title: "T $x$",
    authors: [{ marks: "1,2,$\\dag$", name: "A B" }, { marks: null, name: "C" }, { marks: null, name: "D" }],
    affiliations: [{ marks: "1", body: "Univ" }],
    date: null,
    abstract: "Abs",
    keywords: null,
  });
  assert.equal(toc, true);
  assert.equal(text.replace(/\s+/g, " "), "pre \\begin{document} body");
});

test("extractTitleBlock leaves ordinary commands alone", () => {
  const source = String.raw`\titleformat{a} \authoring{x} \begin{document} \titlespacing{b} \date{}\end{document}`;
  const { text, titleBlock } = extractTitleBlock(source);
  assert.equal(text, String.raw`\titleformat{a} \authoring{x} \begin{document} \titlespacing{b} \end{document}`);
  assert.equal(titleBlock.title, null);
  assert.deepEqual(titleBlock.authors, []);
});
