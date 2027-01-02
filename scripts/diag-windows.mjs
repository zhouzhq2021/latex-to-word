import fs from "node:fs";
import { runPandoc } from "../src/ast/pandoc.mjs";
const tex = String.raw`\documentclass{article}
\begin{document}
\section{Note S1}\label{sec:one}
Eq.~\eqref{eq:a} and Fig.~\ref{fig:b} and Sec.~\ref{sec:one} and page~\pageref{sec:one} and \autoref{fig:b} and \cref{eq:a}.
\begin{equation}\label{eq:a} x=y \end{equation}
\begin{figure}[ht]\centering\rule{1cm}{1cm}\caption{c}\label{fig:b}\end{figure}
\end{document}`;
const run = runPandoc(["-f", "latex", "-t", "json"], { input: tex });
const ast = JSON.parse(run.stdout.toString("utf8"));
console.log("HEADERIDS", ast.blocks.filter((b) => b.t === "Header").map((b) => b.c[1][0]).join(","));
const walk = (list) => { for (const n of list ?? []) { if (n.t === "Link") console.log("LINK", JSON.stringify(n.c[0][2]), "url=" + n.c[2][0], "text=" + JSON.stringify(n.c[1])); if (Array.isArray(n.c)) { if (["Link","Image","Span","Cite"].includes(n.t)) walk(n.c[1]); else if (n.t !== "Note") walk(n.c); } } };
for (const b of ast.blocks) { if (b.t === "Para" || b.t === "Plain") walk(b.c); }
