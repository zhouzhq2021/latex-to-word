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
import { readPart, findAll, textContent, attr } from "../../src/docx/xml.mjs";
import { distillProfile } from "../../src/docx/distill.mjs";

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
  assert.equal(ps[1].text, "Alice One1,2,†");
  assert.equal(ps[2].text, "Bob Two2");
  assert.equal(styles.filter((s) => s === "Affiliation").length, 2);
  assert.equal(ps[3].text, "1Dept of Chemistry, Univ A");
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

test("affiliations environment, \\keywords{}, spj boilerplate drop, and teaser env work together", { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-e2e-aff-"));
  const tex = [
    String.raw`\documentclass{article}`,
    String.raw`\title{Affiliations Demo}`,
    String.raw`\author{Alice\textsuperscript{1,\#}, Bob\textsuperscript{2,*}}`,
    String.raw`\begin{document}\maketitle`,
    String.raw`\begin{affiliations}`,
    String.raw`$^{1}$Dept A, City.\\[0.5em]`,
    String.raw`$^{\#}$Equal contribution.\\`,
    String.raw`$^{2}$Dept B, City.`,
    String.raw`\end{affiliations}`,
    String.raw`\noindent\textbf{Short Title:} Running Demo`,
    String.raw`\begin{abstract}Short summary.\end{abstract}`,
    String.raw`\keywords{foo; bar}`,
    String.raw`\begin{teaser}One-line teaser text.\end{teaser}`,
    String.raw`\section{Introduction}Body text.`,
    String.raw`\end{document}`,
  ].join("\n");
  fs.writeFileSync(path.join(dir, "main.tex"), tex);
  const { summary, report } = await exportDocx({ input: [path.join(dir, "main.tex")], output: path.join(dir, "out.docx"), profile: "spj" });
  assert.equal(summary.errors, 0, JSON.stringify(report.issues));
  const ps = paragraphs(new OpcPackage(fs.readFileSync(path.join(dir, "out.docx"))));
  const styles = ps.map((p) => p.style);
  const text = ps.map((p) => p.text);
  assert.equal(styles.filter((s) => s === "Affiliation").length, 3);
  assert.ok(!text.some((t) => /0\.5em/.test(t)), "optional \\[0.5em] must not leak");
  assert.ok(!text.some((t) => /^Short Title:/.test(t)), "spj drops Short Title boilerplate");
  assert.ok(styles.includes("Keywords"));
  assert.ok(text.some((t) => /^Keywords:\s*foo; bar$/.test(t)));
  assert.ok(text.some((t) => /^Teaser:\s*One-line teaser text\.$/.test(t)));
});

test("SI document resolves \\IfFileExists, shared main_bibcites.aux, 0-byte .bbl, and S-numbered equation bookmarks", { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-e2e-si-"));
  fs.mkdirSync(path.join(dir, "build"));
  fs.writeFileSync(path.join(dir, "build", "main.aux"), String.raw`\newlabel{fig:main}{{1}{2}{}{}{}}` + "\n");
  fs.writeFileSync(path.join(dir, "build", "main_bibcites.aux"), "\\bibcite{k1}{1}\n\\bibcite{k2}{2}\n\\bibcite{k3}{3}\n");
  fs.writeFileSync(path.join(dir, "build", "si.aux"), String.raw`\newlabel{si:eq1}{{S1}{1}{}{}{}}` + "\n");
  fs.writeFileSync(path.join(dir, "build", "si.bbl"), "");
  const tex = [
    String.raw`\documentclass{article}`,
    String.raw`\usepackage{amsmath,xr-hyper}`,
    String.raw`\IfFileExists{build/main.aux}{\externaldocument[M-]{build/main}}{\externaldocument[M-]{main}}`,
    String.raw`\IfFileExists{build/main_bibcites.aux}{\input{build/main_bibcites.aux}}{}`,
    String.raw`\title{Supporting Information}`,
    String.raw`\begin{document}\maketitle`,
    String.raw`\section{Note S1}See main Fig.~\ref{M-fig:main}, Eq.~\eqref{si:eq1}, and refs~\cite{k1,k2,k3}.`,
    String.raw`\begin{equation}\label{si:eq1} x = y + 1 \end{equation}`,
    String.raw`\begin{table}[ht]\centering\caption{Two labels.}\label{tab:a}\label{tab:b}`,
    String.raw`\begin{tabular}{lc}\toprule A & B\\ \midrule 1 & 2\\ \bottomrule\end{tabular}\end{table}`,
    String.raw`\end{document}`,
  ].join("\n");
  fs.writeFileSync(path.join(dir, "si.tex"), tex);
  const { summary, report } = await exportDocx({ input: [path.join(dir, "si.tex")], output: path.join(dir, "si.docx") });
  assert.equal(summary.errors, 0, JSON.stringify(report.issues));
  assert.equal(summary.warnings, 0, JSON.stringify(report.issues));
  const pkg = new OpcPackage(fs.readFileSync(path.join(dir, "si.docx")));
  const docXml = pkg.getText("word/document.xml");
  assert.doesNotMatch(docXml, /w:id="NaN"/);
  const ps = paragraphs(pkg);
  const body = ps.find((p) => p.text.startsWith("See main"))?.text ?? "";
  assert.match(body, /Fig\. 1, Eq\. \(S1\), and refs \[1–3\]\./);
  assert.ok(!ps.some((p) => p.text === "References"), "SI aux-only mode must not duplicate References");
});

test("biber 3.2 .bbl parses nested names, \\verb{doi}, and ignores \\abx@aux@cite{0}", { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-e2e-biber-"));
  fs.mkdirSync(path.join(dir, "build"));
  fs.writeFileSync(
    path.join(dir, "build", "main.aux"),
    "\\abx@aux@cite{0}{alpha}\n\\abx@aux@cite{0}{beta}\n",
  );
  const bbl = [
    "% $ biblatex bbl format version 3.2 $",
    "\\refsection{0}",
    "  \\datalist[entry]{none/global//global/global}",
    "    \\entry{alpha}{article}{}",
    "      \\name{author}{2}{}{%",
    "        {{hash=111}{%",
    "           family={Park},",
    "           familyi={P\\bibinitperiod},",
    "           given={Hyunsoo},",
    "           giveni={H\\bibinitperiod}}}%",
    "        {{hash=222}{%",
    "           family={Walsh},",
    "           familyi={W\\bibinitperiod},",
    "           given={Aron},",
    "           giveni={A\\bibinitperiod}}}%",
    "      }",
    "      \\field{journaltitle}{Nat. Mach. Intell.}",
    "      \\field{title}{Synthetic Study One}",
    "      \\field{volume}{8}",
    "      \\field{year}{2026}",
    "      \\field{pages}{1087\\bibrangedash 1099}",
    "      \\verb{doi}",
    "      \\verb 10.1000/synthetic.1",
    "      \\endverb",
    "    \\endentry",
    "    \\entry{beta}{article}{}",
    "      \\name{author}{1}{}{%",
    "        {{hash=333}{%",
    "           family={Lin},",
    "           given={Mei}}}%",
    "      }",
    "      \\field{journaltitle}{Chem. Sci.}",
    "      \\field{title}{Synthetic Study Two}",
    "      \\field{year}{2025}",
    "    \\endentry",
    "  \\enddatalist",
    "\\endrefsection",
  ].join("\n");
  fs.writeFileSync(path.join(dir, "build", "main.bbl"), bbl);
  const tex = [
    String.raw`\documentclass{article}`,
    String.raw`\usepackage{biblatex}`,
    String.raw`\addbibresource{refs.bib}`,
    String.raw`\title{Biblatex Demo}`,
    String.raw`\begin{document}\maketitle`,
    String.raw`\section{Intro}Work~\cite{alpha,beta}.`,
    String.raw`\printbibliography`,
    String.raw`\end{document}`,
  ].join("\n");
  fs.writeFileSync(path.join(dir, "main.tex"), tex);
  const { summary, report } = await exportDocx({ input: [path.join(dir, "main.tex")], output: path.join(dir, "out.docx") });
  assert.equal(summary.errors, 0, JSON.stringify(report.issues));
  const text = paragraphs(new OpcPackage(fs.readFileSync(path.join(dir, "out.docx")))).map((p) => p.text).join("\n");
  assert.match(text, /Work \[1, 2\]\./);
  assert.doesNotMatch(text, /\[0\]/);
  assert.match(text, /Park H\., Walsh A\./);
  assert.match(text, /1087–1099/);
  assert.match(text, /https:\/\/doi\.org\/10\.1000\/synthetic\.1/);
});

test("distillProfile round-trips a generated docx, and fields mode emits valid Word REF/PAGEREF bookmarks", { skip }, async () => {
  const dir = project();
  const outFields = path.join(dir, "fields.docx");
  const { summary, report } = await exportDocx({
    input: [path.join(dir, "main.tex")],
    output: outFields,
    set: ["crossrefs.mode=fields", "equations.numbers=table", "headings.numbered=true"],
  });
  assert.equal(summary.errors, 0, JSON.stringify(report.issues));
  assert.equal(summary.warnings, 0, JSON.stringify(report.issues));
  const pkg = new OpcPackage(fs.readFileSync(outFields));
  const docXml = pkg.getText("word/document.xml");
  assert.match(pkg.getText("word/settings.xml"), /<w:updateFields w:val="true"/);
  assert.match(docXml, /REF l2w_num_fig_one \\h/);
  assert.match(docXml, /REF l2w_num_tab_one \\h/);
  assert.match(docXml, /REF l2w_num_eq_one \\h/);
  assert.match(docXml, /REF l2w_num_sec_intro \\h/);
  const distilled = distillProfile(fs.readFileSync(outFields));
  assert.equal(distilled.page.size, "letter");
  assert.equal(distilled.fonts.size, "12pt");
  assert.equal(distilled.headings[1].size, "14pt");
  assert.equal(distilled.headings[1].keepNext, true);
  assert.equal(distilled.title.size, "16pt");
});

test("an anonymous review profile drops authors, affiliations and the date", { skip }, async () => {
  const dir = project();
  const { summary } = await exportDocx({ input: [path.join(dir, "main.tex")], output: path.join(dir, "anon.docx"), profile: "neurips" });
  assert.equal(summary.errors, 0);
  const ps = paragraphs(new OpcPackage(fs.readFileSync(path.join(dir, "anon.docx"))));
  const styles = ps.map((p) => p.style);
  assert.equal(ps[0].style, "Title");
  assert.ok(!styles.includes("Author") && !styles.includes("Affiliation") && !styles.includes("Date"), styles.join(","));
  assert.equal(ps[1].style, "AbstractTitle");
  assert.match(pkgText(dir, "anon.docx"), /<w:lnNumType/, "review copies carry line numbers");
});

test("export without --profile applies the journal detected from the document class", { skip }, async () => {
  const dir = project();
  const tex = fs.readFileSync(path.join(dir, "main.tex"), "utf8").replace("\\documentclass[12pt]{article}", "\\documentclass[12pt]{elsarticle}");
  fs.writeFileSync(path.join(dir, "main.tex"), tex);
  const { summary, report } = await exportDocx({ input: [path.join(dir, "main.tex")], output: path.join(dir, "auto.docx") });
  assert.equal(summary.errors, 0, JSON.stringify(report.issues));
  const pkg = new OpcPackage(fs.readFileSync(path.join(dir, "auto.docx")));
  const docXml = pkg.getText("word/document.xml");
  assert.match(docXml, /<w:pgSz w:w="11906"/, "elsarticle → elsevier profile → A4");
  assert.match(docXml, /<w:lnNumType/, "elsevier profile numbers lines");
  const stylesXml = pkg.getText("word/styles.xml");
  const body = /<w:style [^>]*w:styleId="BodyText"[\s\S]*?<\/w:style>/.exec(stylesXml)?.[0] ?? "";
  assert.match(body, /w:line="480"/, "double spaced");
});

function pkgText(dir, file) {
  return new OpcPackage(fs.readFileSync(path.join(dir, file))).getText("word/document.xml");
}
