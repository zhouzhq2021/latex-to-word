// Structural checks on the finished package: well-formed XML, relationships
// that resolve, balanced fields, unique bookmarks, leftover TeX, oversized
// images. These catch converter bugs and content the pipeline could not
// place, without pretending to be Word.

import { findAll, isElement, localName, parseXml, readPart, textContent } from "./docx/xml.mjs";

const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export function auditPackage(pkg, P = null) {
  const findings = [];
  const add = (level, code, message, detail = null) => findings.push({ level, code, message, detail });

  // 1. Every XML part parses and has no JS serialization leaks.
  for (const name of pkg.names()) {
    if (!/\.(xml|rels)$/.test(name)) continue;
    try {
      const parsed = parseXml(pkg.getText(name));
      for (const el of findAll(parsed.root)) {
        for (const [k, v] of el.attrs) {
          if (v.includes("[object") || v === "NaN") {
            add("error", "xml", `${name}: malformed attribute ${k}="${v}" on ${el.name}`);
          }
        }
      }
    } catch (error) {
      add("error", "xml", `${name} is not well-formed: ${error.message}`);
    }
  }

  if (!pkg.has("word/document.xml")) {
    add("error", "package", "word/document.xml is missing");
    return findings;
  }
  const doc = readPart(pkg.getText("word/document.xml"));

  // 2. Relationships referenced from the document exist.
  const rels = pkg.has("word/_rels/document.xml.rels") ? readPart(pkg.getText("word/_rels/document.xml.rels")) : null;
  const relIds = new Map();
  const relTargets = [];
  for (const rel of rels ? findAll(rels, "Relationship") : []) {
    relIds.set(rel.attrs.find(([k]) => k === "Id")?.[1], rel);
    const target = rel.attrs.find(([k]) => k === "Target")?.[1];
    const mode = rel.attrs.find(([k]) => k === "TargetMode")?.[1];
    if (target && mode !== "External") relTargets.push([target, rel]);
  }
  const used = new Set();
  for (const el of findAll(doc)) {
    for (const [key, value] of el.attrs) {
      if (key === "r:id" || key === "r:embed" || key === "r:link") {
        used.add(value);
        if (!relIds.has(value)) add("error", "rels", `${el.name} references ${value}, which is not in document.xml.rels`);
      }
    }
  }
  for (const [target, rel] of relTargets) {
    const part = target.startsWith("/") ? target.slice(1) : `word/${target}`.replaceAll("/./", "/");
    if (!pkg.has(part)) add("error", "rels", `relationship ${rel.attrs[0]?.[1]} points at missing part ${part}`);
  }

  // 3. Content types cover every part.
  if (pkg.has("[Content_Types].xml")) {
    const ct = readPart(pkg.getText("[Content_Types].xml"));
    const overrides = new Set(findAll(ct, "Override").map((el) => el.attrs.find(([k]) => k === "PartName")?.[1]));
    const defaults = new Map(findAll(ct, "Default").map((el) => [el.attrs.find(([k]) => k === "Extension")?.[1], true]));
    for (const name of pkg.names()) {
      if (name === "[Content_Types].xml" || name.endsWith("/")) continue;
      if (overrides.has("/" + name)) continue;
      const ext = name.split(".").pop().toLowerCase();
      if (!defaults.has(ext)) add("error", "content-types", `no content type for ${name}`);
    }
  }

  // 4. Fields balanced; bookmarks unique, integer ids, matching ends.
  let begin = 0;
  let end = 0;
  const bookmarks = new Map();
  const bookmarkIds = new Map();
  const bookmarkEnds = new Set();
  for (const fld of findAll(doc, "fldChar")) {
    const type = fld.attrs.find(([k]) => k === "w:fldCharType")?.[1];
    if (type === "begin") begin += 1;
    if (type === "end") end += 1;
  }
  for (const simple of findAll(doc, "fldSimple")) {
    begin += 1;
    end += 1;
  }
  if (begin !== end) add("error", "fields", `${begin} field beginnings but ${end} ends`);
  for (const mark of findAll(doc, "bookmarkStart")) {
    const id = mark.attrs.find(([k]) => k === "w:id")?.[1];
    if (id == null || !/^\d+$/.test(id)) add("error", "bookmarks", `bookmarkStart has invalid w:id "${id}"`);
    else if (bookmarkIds.has(id)) add("error", "bookmarks", `bookmarkStart w:id="${id}" is used more than once`);
    else bookmarkIds.set(id, true);
    const name = mark.attrs.find(([k]) => k === "w:name")?.[1];
    if (!name) continue;
    bookmarks.set(name, (bookmarks.get(name) ?? 0) + 1);
  }
  for (const mark of findAll(doc, "bookmarkEnd")) {
    const id = mark.attrs.find(([k]) => k === "w:id")?.[1];
    if (id != null) bookmarkEnds.add(id);
  }
  for (const id of bookmarkIds.keys()) {
    if (!bookmarkEnds.has(id)) add("error", "bookmarks", `bookmarkStart w:id="${id}" has no matching bookmarkEnd`);
  }
  for (const [name, count] of bookmarks) if (count > 1) add("error", "bookmarks", `bookmark "${name}" is defined ${count} times`);
  for (const link of findAll(doc, "hyperlink")) {
    const anchor = link.attrs.find(([k]) => k === "w:anchor")?.[1];
    if (anchor && !bookmarks.has(anchor)) add("warning", "links", `internal link to missing bookmark "${anchor}"`);
  }
  // Check REF / PAGEREF field instructions point to valid Word bookmarks.
  const fieldStack = [];
  const fieldInstrs = [];
  const collectFields = (node) => {
    if (!isElement(node)) return;
    const ln = localName(node);
    if (ln === "fldSimple") {
      const instr = node.attrs.find(([k]) => k === "w:instr")?.[1];
      if (instr) fieldInstrs.push(instr);
    } else if (ln === "fldChar") {
      const type = node.attrs.find(([k]) => k === "w:fldCharType")?.[1];
      if (type === "begin") fieldStack.push({ instr: "", inInstr: true });
      else if (type === "separate" && fieldStack.length) fieldStack[fieldStack.length - 1].inInstr = false;
      else if (type === "end" && fieldStack.length) {
        const closed = fieldStack.pop();
        if (closed.instr) fieldInstrs.push(closed.instr);
      }
    } else if (ln === "instrText" && fieldStack.length && fieldStack[fieldStack.length - 1].inInstr) {
      fieldStack[fieldStack.length - 1].instr += textContent(node);
    }
    for (const child of node.children) collectFields(child);
  };
  collectFields(doc);
  for (const instr of fieldInstrs) {
    const m = /^\s*(REF|PAGEREF)\s+([^\s\\]+)/i.exec(instr);
    if (!m) continue;
    const targetName = m[2];
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(targetName)) {
      add("warning", "fields", `${m[1].toUpperCase()} field targets invalid Word bookmark name "${targetName}"`);
    }
    if (!bookmarks.has(targetName)) {
      add("warning", "fields", `${m[1].toUpperCase()} field targets missing bookmark "${targetName}"`);
    }
  }

  // 5. Leftover TeX and unresolved markers in visible text.
  const body = findAll(doc, "body")[0];
  const textLeaves = findAll(doc, "t").filter((t) => t.name === "w:t");
  const suspicious = [];
  for (const leaf of textLeaves) {
    const text = textContent(leaf);
    if (/\\[a-zA-Z]{2,}\{/.test(text) || /\$[^$]+\$/.test(text) && /^\\/.test(text.trim())) suspicious.push(text.slice(0, 80));
    else if (/\[@[^\]]+\]/.test(text)) suspicious.push(`raw citation: ${text.slice(0, 60)}`);
    else if (/\?\?|\(\?\)/.test(text)) suspicious.push(`unresolved reference: ${text.slice(0, 60)}`);
  }
  const unique = [...new Set(suspicious)];
  for (const snippet of unique.slice(0, 20)) add("warning", "leftover", `text that still looks like source: ${snippet}`);
  if (unique.length > 20) add("warning", "leftover", `${unique.length - 20} more`);

  // 6. Images wider than the text area.
  if (P) {
    const max = P.page.textWidth * 635;
    for (const ext of findAll(doc, "extent")) {
      const cx = Number(ext.attrs.find(([k]) => k === "cx")?.[1]);
      if (cx > max) add("warning", "image", `image is ${Math.round(cx / 914400 * 100) / 100} in wide, text width is ${(max / 914400).toFixed(2)} in`);
    }
  }

  // 7. Empty captions next to figures.
  const paragraphs = findAll(doc, "p");
  for (const p of paragraphs) {
    const style = p.children.find((c) => isElement(c) && localName(c) === "pPr")?.children.find((c) => isElement(c) && localName(c) === "pStyle")?.attrs.find(([k]) => k === "w:val")?.[1];
    if ((style === "ImageCaption" || style === "TableCaption") && !textContent(p).trim()) add("warning", "caption", "empty caption paragraph");
  }
  void body;
  return findings;
}

export function summarize(findings) {
  const errors = findings.filter((f) => f.level === "error").length;
  const warnings = findings.filter((f) => f.level === "warning").length;
  return { errors, warnings };
}
