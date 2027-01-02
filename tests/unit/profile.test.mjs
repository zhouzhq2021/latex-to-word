import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseYaml, stringifyYaml } from "../../src/profile/yaml.mjs";
import { bundledProfilePath, loadProfile } from "../../src/profile/loader.mjs";
import { DEFAULT_PROFILE, mergeProfiles, normalizeProfile, validateProfile, compileProfile } from "../../src/profile/schema.mjs";

const isObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);

test("YAML round-trips nested maps, lists, quoted strings and numbers", () => {
  const value = { name: "x", list: ["a", "b"], nested: { depth: { n: 1.5, flag: true, text: null } }, quoted: 'Fig. (n): "q"' };
  assert.deepEqual(parseYaml(stringifyYaml(value)), value);
  const doc = parseYaml("a: 1\nb: [x, y]\nc:\n  d: 2pt\ne: \"Figure S1: text\"\nf: null\n");
  assert.deepEqual(doc, { a: 1, b: ["x", "y"], c: { d: "2pt" }, e: "Figure S1: text", f: null });
});

test("every default is documented in default.yaml with the same value", () => {
  const documented = parseYaml(fs.readFileSync(bundledProfilePath("default"), "utf8"));
  const missing = [];
  const walk = (ref, got, pathSoFar) => {
    for (const [key, value] of Object.entries(ref)) {
      if (["name", "inherits", "description"].includes(key)) continue;
      const p = [...pathSoFar, key];
      if (isObject(value)) walk(value, isObject(got?.[key]) ? got[key] : {}, p);
      else if (JSON.stringify(got?.[key]) !== JSON.stringify(value)) missing.push(p.join("."));
    }
  };
  walk(DEFAULT_PROFILE, documented, []);
  assert.deepEqual(missing, []);
});

test("profiles merge over their parent and --set overrides win", () => {
  const merged = normalizeProfile(mergeProfiles(DEFAULT_PROFILE, { page: { margins: { left: "2in" } }, tables: { style: "grid" } }));
  assert.equal(merged.page.margins.left, "2in");
  assert.equal(merged.page.margins.right, "1in");
  const P = loadProfile("default", { set: ["tables.style=none", "page.size=a4"] });
  assert.equal(P.tables.style, "none");
  assert.equal(P.raw.page.size, "a4");
  const spj = loadProfile("spj", { set: [] });
  assert.equal(spj.fonts.latin, "Times New Roman");
  assert.ok(spj.problems.length === 0);
});

test("compiled profile exposes title block and toc settings", () => {
  const P = compileProfile(normalizeProfile(DEFAULT_PROFILE));
  assert.equal(P.titleBlock.abstractTitle, "Abstract");
  assert.equal(P.titleBlock.abstractHeading.bold, true);
  assert.equal(P.titleBlock.affiliation.size, 20);
  assert.equal(P.titleBlock.author.size, null);
  assert.deepEqual(P.toc, { depth: 3, title: null });
  assert.equal(P.titleBlock.author.align, "center");
});

test("validation rejects bad values and accepts the defaults", () => {
  assert.deepEqual(validateProfile(normalizeProfile(DEFAULT_PROFILE)), []);
  const bad = validateProfile(normalizeProfile(mergeProfiles(DEFAULT_PROFILE, { tables: { style: "nope" }, fonts: { size: "big" }, page: { size: "poster" }, titleBlock: { author: { align: "middle" } }, toc: { depth: 0 } })));
  const paths = bad.map((p) => p.path).sort();
  assert.deepEqual(paths, ["fonts.size", "page.size", "tables.style", "titleBlock.author.align", "toc.depth"]);
  assert.ok(bad.every((p) => p.level === "error"));
});

test("titleBlock.dropPatterns aliases titleBlock.drop and spj drops running-title boilerplate", () => {
  const normalized = normalizeProfile(mergeProfiles(DEFAULT_PROFILE, { titleBlock: { dropPatterns: ["^Boilerplate:"] } }));
  assert.deepEqual(normalized.titleBlock.drop, ["^Boilerplate:"]);
  assert.equal(normalized.titleBlock.dropPatterns, undefined);
  const spj = loadProfile("spj", { set: [] });
  assert.ok(spj.titleBlock.drop.some((rule) => rule.re?.test("Short Title: My Paper")));
});

test("the CLI reports package.json's version, and so does the skill", async () => {
  const { VERSION } = await import("../../src/cli.mjs");
  const pkg = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(VERSION, pkg.version);
  const skill = fs.readFileSync(new URL("../../skills/latex-to-word/SKILL.md", import.meta.url), "utf8");
  assert.match(skill, new RegExp(`^\\s+version: "?${pkg.version.replace(/\\./g, "\\.")}"?\\s*$`, "m"));
});

test("the journal is detected from the LaTeX class or front matter, else default", async () => {
  const { detectProfile } = await import("../../src/profile/loader.mjs");
  assert.equal(detectProfile({ documentclass: "elsarticle" }), "elsevier");
  assert.equal(detectProfile({ documentclass: "cas_sc" }), "elsevier");
  assert.equal(detectProfile({ documentclass: "sn-jnl" }), "nature");
  assert.equal(detectProfile({ documentclass: "sn-mathphys-num" }), "nature");
  assert.equal(detectProfile({ documentclass: "science" }), "science");
  assert.equal(detectProfile({ documentclass: "Definitions_mdpi" }), "mdpi");
  assert.equal(detectProfile({ documentclass: "achemso" }), "acs");
  assert.equal(detectProfile({ documentclass: "neurips_2026" }), "neurips");
  assert.equal(detectProfile({ documentclass: "iclr2026_conference" }), "neurips");
  assert.equal(detectProfile({ documentclass: "acl" }), "acl");
  assert.equal(detectProfile({ journal: "ARR" }), "acl");
  assert.equal(detectProfile({ journal: "MDPI" }), "mdpi");
  assert.equal(detectProfile({ journal: "spj" }), "spj");
  assert.equal(detectProfile({ documentclass: "article" }), "default");
  assert.equal(detectProfile({ documentclass: "revtex4-2" }), "default");
  assert.equal(detectProfile({}), "default");
});

test("every bundled profile loads, validates and is listed", async () => {
  const { listBundledProfiles, loadProfile } = await import("../../src/profile/loader.mjs");
  const names = listBundledProfiles();
  for (const name of ["default", "single", "spj", "mdpi", "elsevier", "nature", "science", "acs", "neurips", "acl"]) assert.ok(names.includes(name), name);
  for (const name of names) {
    const P = loadProfile(name, { set: [] });
    assert.deepEqual(P.problems.filter((p) => p.level === "error"), [], name);
    const description = P.raw?.description ?? P.description;
    assert.ok(description && description.length > 20, `${name} needs a description`);
  }
  // The three publisher profiles disagree on purpose; keep the facts straight.
  const science = loadProfile("science", { set: [] });
  assert.equal(science.raw.page.size, "letter");
  assert.equal(science.paragraph.line.line, 240, "AAAS asks for single spacing");
  assert.equal(science.lineNumbering.mode, "none");
  const nature = loadProfile("nature", { set: [] });
  assert.equal(nature.paragraph.line.line, 480);
  assert.equal(nature.lineNumbering.mode, "continuous");
  const elsevier = loadProfile("elsevier", { set: [] });
  assert.equal(elsevier.raw.page.size, "a4");
  assert.equal(elsevier.lineNumbering.mode, "continuous");
  // ACS Fast Format: Letter, double spaced, superscript citations.
  const acs = loadProfile("acs", { set: [] });
  assert.equal(acs.raw.page.size, "letter");
  assert.equal(acs.paragraph.line.line, 480);
  assert.equal(acs.citations.superscript, true);
  // Review profiles are anonymous.
  for (const name of ["neurips", "acl"]) assert.equal(loadProfile(name, { set: [] }).titleBlock.anonymous, true, name);
});
