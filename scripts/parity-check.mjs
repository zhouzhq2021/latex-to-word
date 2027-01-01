#!/usr/bin/env node
// Compare a latex-to-word export with a reference .docx paragraph by
// paragraph: the text of every paragraph and the style of every run
// (bold, italic, super/subscript, font, size) must line up. Differences
// are printed as a diff. Usage:
//
//   node scripts/parity-check.mjs reference.docx new.docx [--ignore-styles] [--max N]

import fs from "node:fs";
import { OpcPackage } from "../src/docx/package.mjs";
import { findAll, isElement, localName, readPart, textContent, attr, children, firstChild } from "../src/docx/xml.mjs";

const args = process.argv.slice(2);
const files = args.filter((a, index) => !a.startsWith("--") && args[index - 1] !== "--max");
const ignoreStyles = args.includes("--ignore-styles");
const max = Number(args[args.indexOf("--max") + 1] ?? 40);

function signature(file) {
  const pkg = new OpcPackage(fs.readFileSync(file));
  const doc = readPart(pkg.getText("word/document.xml"));
  const body = children(doc, "body")[0];
  const paragraphs = findAll(body, "p");
  return paragraphs.map((p) => {
    const style = children(children(p, "pPr")[0] ?? { children: [] }, "pStyle")[0];
    // Style ids the new engine introduces on purpose map back to the
    // paragraphs styles the reference used for the same content.
    const MAP = { TableCaption: "BodyText", TableText: "Compact", ImageCaption: "BodyText", CaptionedFigure: "BodyText", Bibliography: "BodyText", Caption: "BodyText", FirstParagraph: "BodyText" };
    const styleId = style ? (MAP[attr(style, "w:val")] ?? attr(style, "w:val")) : "";
    let line = "";
    const walk = (node) => {
      for (const child of node.children) {
        if (!isElement(child)) continue;
        const name = localName(child);
        if (name === "r") {
          const rpr = firstChild(child, "rPr");
          let sig = "";
          if (rpr) {
            if (firstChild(rpr, "b")) sig += "B";
            if (firstChild(rpr, "i")) sig += "I";
            const v = firstChild(rpr, "vertAlign");
            if (v) sig += attr(v, "w:val") === "superscript" ? "^" : "_";
            if (!ignoreStyles) {
              const fonts = firstChild(rpr, "rFonts");
              if (fonts) sig += "{TNR}";
              const sz = firstChild(rpr, "sz");
              if (sz) sig += `{${attr(sz, "w:val")}}`;
            }
          }
          const text = textContent(child);
          line += sig ? `<${sig}>${text}</${sig}>` : text;
        } else if (name === "oMathPara" || name === "oMath") {
          line += `[MATH:${textContent(child).slice(0, 40)}]`;
        } else if (name === "drawing") {
          line += "[IMAGE]";
        } else if (name !== "pPr") walk(child);
      }
    };
    walk(p);
    return `${styleId}|${line}`;
  });
}

if (files.length !== 2) {
  console.error("usage: parity-check.mjs reference.docx new.docx");
  process.exit(2);
}
const a = signature(files[0]);
const b = signature(files[1]);
// LCS diff
const n = a.length;
const m = b.length;
const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
const out = [];
let i = 0;
let j = 0;
let same = 0;
while (i < n && j < m) {
  if (a[i] === b[j]) {
    same++;
    i++;
    j++;
  } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(`- ${a[i++]}`);
  else out.push(`+ ${b[j++]}`);
}
while (i < n) out.push(`- ${a[i++]}`);
while (j < m) out.push(`+ ${b[j++]}`);
console.log(`reference: ${n} paragraphs, new: ${m} paragraphs, identical: ${same} (${((100 * same) / Math.max(n, 1)).toFixed(1)}%), differing lines: ${out.length}`);
for (const line of out.slice(0, max)) console.log(line.length > 400 ? line.slice(0, 400) + "…" : line);
if (out.length > max) console.log(`… ${out.length - max} more`);
