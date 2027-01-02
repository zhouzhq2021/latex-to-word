import { runPandoc } from "../src/ast/pandoc.mjs";
import { OpcPackage } from "../src/docx/package.mjs";
const tex = String.raw`\documentclass{article}
\begin{document}
\section{Note S1}\label{sec:one}
Eq.~\eqref{eq:a} and Fig.~\ref{fig:b} and Sec.~\ref{sec:one}.
\begin{equation}\label{eq:a} x=y \end{equation}
\begin{figure}[ht]\centering\rule{1cm}{1cm}\caption{c}\label{fig:b}\end{figure}
\end{document}`;
const pass1 = runPandoc(["-f", "latex", "-t", "json"], { input: tex }).stdout;
const docx = runPandoc(["-f", "json", "-t", "docx", "-o", "-"], { input: pass1 }).stdout;
const x = new OpcPackage(docx).getText("word/document.xml");
console.log("BOOKMARKS", [...x.matchAll(/w:bookmarkStart[^>]*w:name="([^"]+)"/g)].map((m) => m[1]).join(","));
console.log("ANCHORS", [...x.matchAll(/w:anchor="([^"]+)"/g)].map((m) => m[1]).join(","));
// which element carries the hash bookmark?
for (const m of x.matchAll(/w:bookmarkStart[^>]*w:name="(_[0-9a-f]+)"/g)) {
  const after = x.slice(m.index, m.index + 400).replace(/<w:rPr>.*?<\/w:rPr>/g, "").replace(/\s+/g, " ");
  console.log("HASHED", m[1], "::", after.slice(0, 220));
}
