import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stripComments, labelEquations, scanPreamble, extractTitleBlock, resolveConditionals } from "../../src/ast/latex-pre.mjs";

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

test("extractTitleBlock parses affiliations environment (with \\\\[len] and \\par) and \\keywords{}", () => {
  const source = [
    String.raw`\title{Title}`,
    String.raw`\author{A\textsuperscript{1,\#}}`,
    String.raw`\begin{document}\maketitle`,
    String.raw`\begin{affiliations}`,
    String.raw`$^{1}$Dept A, City.\\[0.5em]`,
    String.raw`$^{\#}$Equal contribution.\\*`,
    String.raw`\item $^{2}$Dept B, City.`,
    "\n\n",
    String.raw`E-mail: a@example.com`,
    String.raw`\end{affiliations}`,
    String.raw`\keywords{alpha; beta; gamma}`,
    " body",
    String.raw`\end{document}`,
  ].join("\n");
  const { text, titleBlock } = extractTitleBlock(source);
  assert.deepEqual(titleBlock.affiliations, [
    { marks: null, body: String.raw`$^{1}$Dept A, City.` },
    { marks: null, body: String.raw`$^{\#}$Equal contribution.` },
    { marks: null, body: String.raw`$^{2}$Dept B, City.` },
    { marks: null, body: "E-mail: a@example.com" },
  ]);
  assert.equal(titleBlock.keywords, "alpha; beta; gamma");
  assert.doesNotMatch(text, /0\.5em|affiliations|keywords/);
});

test("resolveConditionals picks the existing branch of \\IfFileExists", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-cond-"));
  fs.writeFileSync(path.join(dir, "exists.aux"), "");
  const out = resolveConditionals(
    String.raw`\IfFileExists{exists.aux}{YES}{NO} \IfFileExists{missing.aux}{YES}{NO}`,
    dir,
  );
  assert.equal(out, "YES NO");
});
