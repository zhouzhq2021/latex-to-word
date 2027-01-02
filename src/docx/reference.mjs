// The reference document pandoc styles its output with.
//
// It is built at run time from the user's own pandoc
// (`--print-default-data-file reference.docx`) and then rewritten from the
// profile, so the result tracks the pandoc version actually in use and no
// pandoc data file ships with this package. A journal's own template can be
// given instead; styles pandoc needs but the template lacks are copied in
// from pandoc's defaults before the profile is applied on top.

import fs from "node:fs";
import { OpcPackage } from "./package.mjs";
import { readPart, writePart } from "./xml.mjs";
import { addMissingStyles, buildStyles } from "./styles.mjs";
import { defaultReferenceDocx } from "../ast/pandoc.mjs";

/**
 * @param {object} P compiled profile
 * @param {{ template?: string }} [options]
 * @returns {Buffer} the reference .docx
 */
export function buildReferenceDocx(P, { template } = {}) {
  let base = new OpcPackage(defaultReferenceDocx());
  if (template) {
    base = new OpcPackage(fs.readFileSync(template));
    const stylesXml = base.getText("word/styles.xml");
    if (!stylesXml) throw new Error(`${template} is not a Word template: word/styles.xml is missing`);
    const root = readPart(stylesXml);
    addMissingStyles(root, readPart(defaultStylesXml()));
    base.set("word/styles.xml", writePart(root));
  }
  const root = readPart(base.getText("word/styles.xml"));
  buildStyles(root, P);
  base.set("word/styles.xml", writePart(root));
  return base.toBuffer();
}

let cachedDefaultStyles;
function defaultStylesXml() {
  if (!cachedDefaultStyles) cachedDefaultStyles = new OpcPackage(defaultReferenceDocx()).getText("word/styles.xml");
  return cachedDefaultStyles;
}
