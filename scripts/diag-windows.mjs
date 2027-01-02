import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exportDocx } from "../src/pipeline.mjs";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-diag-"));
fs.mkdirSync(path.join(dir, "build"));
fs.writeFileSync(path.join(dir, "build", "main.aux"), String.raw`\newlabel{fig:main}{{1}{2}{}{}{}}` + "\n");
fs.writeFileSync(path.join(dir, "build", "main_bibcites.aux"), "\\bibcite{k1}{1}\n\\bibcite{k2}{2}\n\\bibcite{k3}{3}\n");
fs.writeFileSync(path.join(dir, "build", "si.aux"), String.raw`\newlabel{si:eq1}{{S1}{1}{}{}{}}` + "\n");
fs.writeFileSync(path.join(dir, "build", "si.bbl"), "");
fs.writeFileSync(path.join(dir, "si.tex"), [
  String.raw`\documentclass{article}`, String.raw`\usepackage{amsmath,xr-hyper}`,
  String.raw`\IfFileExists{build/main.aux}{\externaldocument[M-]{build/main}}{\externaldocument[M-]{main}}`,
  String.raw`\IfFileExists{build/main_bibcites.aux}{\input{build/main_bibcites.aux}}{}`,
  String.raw`\title{Supporting Information}`, String.raw`\begin{document}\maketitle`,
  String.raw`\section{Note S1}See main Fig.~\ref{M-fig:main}, Eq.~\eqref{si:eq1}, and refs~\cite{k1,k2,k3}.`,
  String.raw`\begin{equation}\label{si:eq1} x = y + 1 \end{equation}`,
  String.raw`\end{document}`,
].join("\n"));
const r = await exportDocx({ input: [path.join(dir, "si.tex")], output: path.join(dir, "si.docx") });
console.log("SI scenario:", JSON.stringify(r.summary));
for (const f of r.findings) if (f.level !== "ok") console.log("  ", f.level, f.code, "-", f.message);
const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "l2w-diag2-"));
fs.mkdirSync(path.join(d2, "figs"));
fs.copyFileSync(new URL("../examples/paper/figs/one.png", import.meta.url), path.join(d2, "figs", "one.png"));
fs.copyFileSync(new URL("../examples/paper/main.tex", import.meta.url), path.join(d2, "main.tex"));
for (const [name, set] of [["FIELDS", ["crossrefs.mode=fields", "equations.numbers=table", "headings.numbered=true"]], ["STATIC", []]]) {
  const r2 = await exportDocx({ input: [path.join(d2, "main.tex")], output: path.join(d2, `${name}.docx`), set });
  console.log(`${name} scenario:`, JSON.stringify(r2.summary));
  for (const f of r2.findings) if (f.level !== "ok") console.log("  ", f.level, f.code, "-", f.message);
}
