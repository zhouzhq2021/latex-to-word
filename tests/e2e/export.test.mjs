// End-to-end exports of synthetic documents (no real manuscript content).
// Requires pandoc; skipped otherwise.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { exportDocx } from "../../src/pipeline.mjs";
import { findPandoc } from "../../src/ast/pandoc.mjs";
import { OpcPackage, crc32 } from "../../src/docx/package.mjs";
import { readPart } from "../../src/docx/xml.mjs";
import { findAll, localName, textContent, attr } from "../../src/docx/xml.mjs";

const skip = findPandoc() ? false : "pandoc is not installed";

/** A valid 1×1 red PNG, written by hand so the fixtures carry no binaries. */
function tinyPng() {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([length, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.from([0, 0xff, 0, 0]))), chunk("IEND", Buffer.alloc(0))]);
}

const MAIN_TEX = String.raw`\documentclass[12pt]{article}
\usepackage{siunitx,mhchem,booktabs,graphicx,amsmath}
\graphicspath{{figs/}}
\DeclareSIUnit\rpm{rpm}
\DeclareSIUnit\atom{atom}
\title{A Study of \ce{NaCl} Solutions}
\author[1,2,$\dag$]{Alice One}
\author[2]{Bob Two}
\affil[1]{Dept of Chemistry, Univ A}
\affil[2]{Dept of Physics, Univ B}
\begin{document}
\maketitle
\begin{abstract}
Solutions kept at \qty{25}{\celsius} diffuse with $k = 10^{-3}$.
\end{abstract}
\section{Intro}\label{sec:intro}
See Figure~\ref{fig:one}, Table~\ref{tab:one}, Eq.~\eqref{eq:one} and Section~\ref{sec:intro}.
Gas \ce{CO2(g)} dissolves; the barrier is \qty{0.1}{\electronvolt\per\atom} and the rate \qty{2}{\rpm}.
\begin{figure}[ht]\centering\includegraphics{one}\caption{A figure.}\label{fig:one}\end{figure}
\begin{equation}\label{eq:one} E = mc^2 \end{equation}
\begin{table}[ht]\centering\caption{A table.}\label{tab:one}
\begin{tabular}{lcc}\toprule A & B & C\\ \midrule 1 & \qty{2}{\rpm} & 3\\ \bottomrule\end{tabular}\end{table}
\end{document}
`;

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-e2e-"));
  fs.mkdirSync(path.join(dir, "figs"));
  fs.writeFileSync(path.join(dir, "figs", "one.png"), tinyPng());
  fs.writeFileSync(path.join(dir, "main.tex"), MAIN_TEX);
  return dir;
}

const paragraphs = (pkg) => {
  const doc = readPart(pkg.getText("word/document.xml"));
  return findAll(doc, "p").map((p) => ({
    style: attr(findAll(p, "pStyle")[0] ?? { attrs: [] }, "w:val") ?? "",
    text: textContent(p).replace(/\s+/g, " ").trim(),
    bookmarks: findAll(p, "bookmarkStart").map((b) => attr(b, "w:name")),
    images: findAll(p, "drawing").length,
    math: findAll(p, "oMath").length,
  }));
};

test("a multi-file LaTeX project exports with resolved numbers, a title block and a clean audit", { skip }, async () => {
  const dir = project();
  const { summary, report } = await exportDocx({ input: [path.join(dir, "main.tex")], output: path.join(dir, "out.docx") });
  assert.equal(summary.errors, 0, JSON.stringify(report.issues));
  const pkg = new OpcPackage(fs.readFileSync(path.join(dir, "out.docx")));
  const ps = paragraphs(pkg);
  const text = ps.map((p) => p.text);
  const styles = ps.map((p) => p.style);
  assert.equal(ps[0].style, "Title");
  assert.equal(ps[0].text, "A Study of NaCl Solutions");
  assert.equal(styles.filter((s) => s === "Author").length, 2);
  assert.equal(styles.filter((s) => s === "Affiliation").length, 2);
  assert.ok(styles.includes("AbstractTitle") && styles.includes("Abstract"));
  assert.ok(text.some((t) => /^Intro$/.test(t)));
  const body = text.find((t) => t.startsWith("See Figure")) ?? "";
  assert.match(body, /Figure 1, Table 1, Eq\. \(1\) and Section 1\./);
  assert.ok(text.some((t) => /Gas CO2\(g\) dissolves; the barrier is 0\.1 eV atom-1 and the rate 2 rpm/.test(t)), text.join("\n"));
  assert.ok(text.includes("2 rpm"), text.join("\n"));
  assert.ok(text.some((t) => /^A figure\.$/.test(t)));
  assert.equal(ps.reduce((n, p) => n + p.images, 0), 1);
  assert.ok(ps.reduce((n, p) => n + p.math, 0) >= 1);
  const labelled = ps.find((p) => p.bookmarks.includes("eq:one"));
  assert.ok(labelled && labelled.math >= 1, "the labelled equation paragraph carries its bookmark");
  const stylesXml = pkg.getText("word/styles.xml");
  for (const id of ["Title", "Author", "Affiliation", "Date", "AbstractTitle", "Abstract", "Keywords", "Heading1", "TableText"]) {
    assert.ok(stylesXml.includes(`w:styleId="${id}"`), id);
  }
  assert.ok(pkg.getText("word/document.xml").includes("<w:lnNumType"), "line numbering applied");
});

test("Markdown with front matter exports to the same shape", { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-e2e-md-"));
  const md = ["---", "title: Notes on $x^2$", "author:", "  - Alice One", "abstract: |", "  Short abstract.", "---", "", "# Intro", "", "Inline $a_{1}$ and **bold** text with a citation [@key].", "", "| A | B |", "|---|---|", "| 1 | 2 |", ""].join("\n");
  fs.writeFileSync(path.join(dir, "notes.md"), md);
  const { summary } = await exportDocx({ input: [path.join(dir, "notes.md")], output: path.join(dir, "out.docx") });
  assert.equal(summary.errors, 0);
  const ps = paragraphs(new OpcPackage(fs.readFileSync(path.join(dir, "out.docx"))));
  assert.deepEqual(ps.slice(0, 4).map((p) => p.style), ["Title", "Author", "AbstractTitle", "Abstract"]);
  assert.equal(ps[0].text, "Notes on x2");
  assert.equal(ps[3].text, "Short abstract.");
  assert.ok(ps.some((p) => p.style === "Heading1" && p.text === "Intro"));
});

test("inspect runs the whole AST stage without writing a file", { skip }, async () => {
  const dir = project();
  const { report, output } = await exportDocx({ input: [path.join(dir, "main.tex")], inspect: true });
  assert.equal(output, null);
  assert.equal(fs.existsSync(path.join(dir, "main.docx")), false);
  assert.ok(report.counts.titleBlock >= 5);
  assert.equal(report.counts.refsUnresolved, 0);
  assert.equal(report.counts.imagesMissing ?? 0, 0);
});
