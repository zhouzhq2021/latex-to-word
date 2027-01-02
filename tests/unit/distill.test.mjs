import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, OpcPackage } from "../../src/docx/package.mjs";
import { distillProfile } from "../../src/docx/distill.mjs";

/**
 * A minimal OPC package: a stored (uncompressed) zip with the parts given.
 * Enough for the reader; no publisher content.
 */
function docx(parts) {
  const entries = Object.entries(parts);
  const local = [];
  const central = [];
  let offset = 0;
  const dosTime = 0, dosDate = 0x21; // 1980-01-01
  for (const [name, xml] of entries) {
    const data = Buffer.from(xml, "utf8");
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data) >>> 0;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); // local file header signature
    header.writeUInt16LE(20, 4); // version needed
    header.writeUInt16LE(0, 6); // flags
    header.writeUInt16LE(0, 8); // method: stored
    header.writeUInt16LE(dosTime, 10); header.writeUInt16LE(dosDate, 12);
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(data.length, 18); header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBuf.length, 26); header.writeUInt16LE(0, 28);
    local.push(header, nameBuf, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); // central directory header signature
    dir.writeUInt16LE(20, 4); // version made by
    dir.writeUInt16LE(20, 6); // version needed
    dir.writeUInt16LE(0, 8); // flags
    dir.writeUInt16LE(0, 10); // method: stored
    dir.writeUInt16LE(dosTime, 12); dir.writeUInt16LE(dosDate, 14);
    dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28); dir.writeUInt16LE(0, 30); dir.writeUInt16LE(0, 32); dir.writeUInt16LE(0, 34); dir.writeUInt16LE(0, 36); dir.writeUInt32LE(0, 38);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBuf);
    offset += header.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralBuf, end]);
}

const contentTypes = (overrides) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides}</Types>`;
const documentRels = (rels) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>${rels.map((r, i) => `<Relationship Id="rId${10 + i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${r.type}" Target="${r.target}"/>`).join("")}</Relationships>`;
const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const style = (id, name, { type = "paragraph", based, ppr = "", rpr = "" } = {}) =>
  `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${name}"/>${based ? `<w:basedOn w:val="${based}"/>` : ""}${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${rpr ? `<w:rPr>${rpr}</w:rPr>` : ""}</w:style>`;
const para = (styleId, text, { ppr = "", rpr = "" } = {}) =>
  `<w:p><w:pPr>${styleId ? `<w:pStyle w:val="${styleId}"/>` : ""}${ppr}</w:pPr><w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ""}<w:t>${text}</w:t></w:r></w:p>`;

/** Science Partner Journals: "Paragraph" is the running text, "Head" the title of a section. */
function spjTemplate() {
  const long = "Authors should describe the method in enough detail for a reader to reproduce the work, including instrument settings and source data. ".repeat(2);
  const styles = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="MS Mincho" w:hAnsi="Times New Roman"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>` +
    style("Normal", "Normal") +
    style("BaseText", "Base_Text", { ppr: '<w:spacing w:before="120"/>', rpr: '<w:sz w:val="24"/>' }) +
    style("Paragraph", "Paragraph", { based: "BaseText", ppr: '<w:ind w:firstLine="720"/>' }) +
    style("BaseHeading", "Base_Heading", { ppr: '<w:spacing w:before="240"/><w:outlineLvl w:val="0"/>', rpr: '<w:sz w:val="28"/>' }) +
    style("SX-Title", "SX-Title", { rpr: '<w:sz w:val="44"/><w:b/>' }) +
    style("Head", "Head", { based: "BaseHeading", ppr: '<w:spacing w:before="120" w:after="120"/><w:jc w:val="center"/>', rpr: "<w:b/>" }) +
    style("Level2Head", "Level 2 Head", { based: "BaseHeading", ppr: '<w:outlineLvl w:val="1"/>', rpr: '<w:sz w:val="24"/><w:i/>' }) +
    style("Authors", "Authors", { based: "BaseText", ppr: '<w:spacing w:after="360"/><w:jc w:val="center"/>' }) +
    style("SX-Affiliation", "SX-Affiliation", { rpr: '<w:sz w:val="16"/>' }) +
    style("AbstractSummary", "Abstract/Summary", { based: "BaseText" }) +
    style("Keywords", "Keywords", { based: "BaseText" }) +
    style("Legend", "Legend", { based: "BaseHeading", rpr: '<w:sz w:val="20"/>' }) +
    style("Tabletext", "Table text", { based: "BaseText", rpr: '<w:sz w:val="22"/>' }) +
    style("Referencesandnotes", "References and notes", { based: "BaseText", ppr: '<w:ind w:left="720" w:hanging="720"/>' }) +
    `</w:styles>`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>` +
    para("Head", "Results") +
    para("Paragraph", long, { ppr: '<w:spacing w:line="480" w:lineRule="auto"/>' }) +
    para("Paragraph", long, { ppr: '<w:spacing w:line="480" w:lineRule="auto"/>' }) +
    `<w:sectPr><w:footerReference w:type="default" r:id="rId10"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="994" w:right="1987" w:bottom="806" w:left="806"/><w:lnNumType w:countBy="1" w:restart="continuous"/></w:sectPr></w:body></w:document>`;
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W}><w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
  return docx({
    "[Content_Types].xml": contentTypes('<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'),
    "_rels/.rels": rootRels,
    "word/_rels/document.xml.rels": documentRels([{ type: "footer", target: "footer1.xml" }]),
    "word/styles.xml": styles,
    "word/document.xml": document,
    "word/footer1.xml": footer,
  });
}

/** MDPI: "MainText"/"Head1", a first section carries the page-number footer, the last section none. */
function mdpiTemplate() {
  const long = "Main text paragraphs: please use the template's styles for headings and body text, and keep the abstract under 200 words in total. ".repeat(2);
  const styles = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="MS Mincho" w:hAnsi="Times New Roman"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>` +
    style("Normal", "Normal", { rpr: '<w:sz w:val="24"/>' }) +
    style("MainText", "Main Text", { based: "Normal", ppr: '<w:spacing w:line="480" w:lineRule="auto"/>' }) +
    style("Head1", "Head 1", { based: "Normal", ppr: '<w:spacing w:line="360" w:lineRule="auto"/>', rpr: "<w:b/>" }) +
    style("Head2", "Head 2", { based: "Normal", ppr: '<w:spacing w:line="360" w:lineRule="auto"/>', rpr: "<w:i/>" }) +
    style("Title1", "Title1", { based: "Normal", rpr: "<w:b/>" }) +
    style("AuthorsFull", "Authors Full", { based: "Normal", rpr: "<w:i/>" }) +
    style("Addresses", "Addresses", { based: "Normal" }) +
    style("Abstract", "Abstract", { based: "Normal", ppr: '<w:spacing w:line="480" w:lineRule="auto"/>' }) +
    style("Legend", "Legend", { based: "Normal" }) +
    style("TableCaption", "TableCaption", { based: "Normal", ppr: '<w:spacing w:after="120" w:line="190" w:lineRule="exact"/><w:jc w:val="both"/>', rpr: '<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="16"/>' }) +
    style("TableBody", "TableBody", { based: "TableCaption" }) +
    style("Literature", "Literature", { based: "Normal", ppr: '<w:spacing w:line="480" w:lineRule="auto"/>' }) +
    `</w:styles>`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>` +
    para("Title1", "A Title That Is Long Enough", { rpr: '<w:sz w:val="40"/>' }) +
    para("Head1", "1. Introduction") +
    para("MainText", long, { ppr: '<w:spacing w:line="360" w:lineRule="auto"/>' }) +
    `<w:p><w:pPr><w:sectPr><w:footerReference w:type="default" r:id="rId10"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr></w:p>` +
    para("MainText", long, { ppr: '<w:spacing w:line="360" w:lineRule="auto"/>' }) +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1134" w:left="1417"/></w:sectPr></w:body></w:document>`;
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W}><w:p><w:r><w:instrText xml:space="preserve">PAGE   \\* MERGEFORMAT </w:instrText></w:r></w:p></w:ftr>`;
  return docx({
    "[Content_Types].xml": contentTypes('<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'),
    "_rels/.rels": rootRels,
    "word/_rels/document.xml.rels": documentRels([{ type: "footer", target: "footer1.xml" }]),
    "word/styles.xml": styles,
    "word/document.xml": document,
    "word/footer1.xml": footer,
  });
}

test("Science Partner Journals style names map to the profile", () => {
  const p = distillProfile(spjTemplate());
  assert.equal(p.fonts.latin, "Times New Roman");
  assert.equal(p.fonts.size, "12pt");
  assert.equal(p.fonts.eastAsia, undefined, "the docDefaults CJK fallback font is not a journal choice");
  assert.equal(p.paragraph.firstLineIndent, "0.5in");
  assert.equal(p.headings[1].size, "14pt");
  assert.equal(p.headings[1].align, "center");
  assert.equal(p.headings[1].bold, true);
  assert.equal(p.headings[2].italic, true);
  assert.equal(p.title.size, "22pt");
  assert.equal(p.titleBlock.author.align, "center");
  assert.equal(p.titleBlock.affiliation.size, "8pt");
  assert.equal(p.captions.size, "10pt");
  assert.equal(p.tables.size, "11pt");
  assert.equal(p.references.hangingIndent, "0.5in");
  assert.equal(p.page.size, "letter");
  assert.deepEqual(p.page.margins, { top: "49.7pt", right: "99.35pt", bottom: "40.3pt", left: "40.3pt" });
  assert.deepEqual(p.lineNumbering, { mode: "continuous", countBy: 1 });
  assert.deepEqual(p.pageNumbers, { enabled: true, position: "footer" });
});

test("MDPI style names map, and page numbers are inherited across sections", () => {
  const p = distillProfile(mdpiTemplate());
  assert.equal(p.paragraph.line, 2, "the style's double spacing wins over the sample paragraphs' 1.5");
  assert.ok(p.warnings.some((w) => /line spacing/.test(w)), "the contradiction is reported");
  assert.equal(p.headings[1].bold, true);
  assert.equal(p.headings[2].italic, true);
  assert.equal(p.title.size, "20pt", "title size read from the run formatting the style lacks");
  assert.equal(p.titleBlock.author.italic, true);
  assert.equal(p.titleBlock.abstract.line, 2);
  assert.equal(p.captions.size, "8pt");
  assert.equal(p.captions.align, "justify");
  assert.equal(p.tables.size, "8pt");
  assert.equal(p.page.size, "a4");
  assert.deepEqual(p.page.margins, { top: "70.85pt", right: "70.85pt", bottom: "56.7pt", left: "70.85pt" });
  assert.equal(p.lineNumbering, "none");
  assert.deepEqual(p.pageNumbers, { enabled: true, position: "footer" });
});

test("a template without any PAGE field has no page numbers, a running head is not a number", () => {
  const pkg = new OpcPackage(spjTemplate());
  pkg.set("word/footer1.xml", Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W}><w:p><w:r><w:t>Journal Name</w:t></w:r></w:p></w:ftr>`));
  assert.deepEqual(distillProfile(pkg.toBuffer()).pageNumbers, { enabled: false, position: "footer" });
});
