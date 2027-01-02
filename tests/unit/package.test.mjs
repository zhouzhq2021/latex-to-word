import { test } from "node:test";
import assert from "node:assert/strict";
import { OpcPackage, entrySignature } from "../../src/docx/package.mjs";
import { defaultReferenceDocx, findPandoc } from "../../src/ast/pandoc.mjs";

const skip = findPandoc() ? false : "pandoc is not installed";

test("package parts can be replaced, added and dropped while the rest stays byte-identical", { skip }, () => {
  const original = new OpcPackage(defaultReferenceDocx());
  const before = Object.fromEntries(original.names().map((name) => [name, entrySignature(original, name)]));
  assert.ok(original.has("word/styles.xml") && original.has("word/document.xml"));

  original.set("word/styles.xml", Buffer.from("<?xml version=\"1.0\"?><w:styles/>"));
  original.set("word/footer9.xml", Buffer.from("<f/>"));
  original.delete("docProps/core.xml");

  const rewritten = new OpcPackage(original.toBuffer());
  assert.equal(rewritten.getText("word/styles.xml"), "<?xml version=\"1.0\"?><w:styles/>");
  assert.equal(rewritten.getText("word/footer9.xml"), "<f/>");
  assert.equal(rewritten.has("docProps/core.xml"), false);
  for (const name of rewritten.names()) {
    if (["word/styles.xml", "word/footer9.xml", "docProps/core.xml"].includes(name)) continue;
    assert.deepEqual(entrySignature(rewritten, name), before[name], name);
  }
});

test("a text part round-trips through parse and serialize", { skip }, async () => {
  const { parseXml, serializeDocument } = await import("../../src/docx/xml.mjs");
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:p xmlns:w="w"><w:r><w:t xml:space="preserve">a &amp; b</w:t></w:r></w:p>';
  const { root } = parseXml(xml);
  const out = serializeDocument(root);
  assert.match(out, /a &amp; b/);
  assert.match(out, /xml:space="preserve"/);
  assert.equal((out.match(/<w:r>/g) ?? []).length, 1);
});
