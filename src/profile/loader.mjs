// Profile loading: bundled by name, from a YAML/JSON file, with --set
// overrides, inheritance and validation.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseYaml } from "./yaml.mjs";
import { DEFAULT_PROFILE, compileProfile, mergeProfiles, normalizeProfile, setPath, validateProfile } from "./schema.mjs";

export const BUNDLED_DIR = fileURLToPath(new URL("../../profiles/", import.meta.url));

export function listBundledProfiles() {
  if (!fs.existsSync(BUNDLED_DIR)) return [];
  return fs
    .readdirSync(BUNDLED_DIR)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => name.replace(/\.ya?ml$/, ""))
    .sort();
}

export function bundledProfilePath(name) {
  return path.join(BUNDLED_DIR, `${name}.yaml`);
}

export function describeBundledProfiles() {
  return listBundledProfiles().map((name) => {
    const source = fs.readFileSync(bundledProfilePath(name), "utf8");
    const data = parseYaml(source);
    return { name, description: data.description ?? "", inherits: data.inherits ?? null, path: bundledProfilePath(name) };
  });
}

export function readProfileFile(file) {
  const source = fs.readFileSync(file, "utf8");
  const data = /\.json$/i.test(file) ? JSON.parse(source) : parseYaml(source);
  if (data == null || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${file} does not contain a profile mapping`);
  }
  return data;
}

/**
 * Parse a `--set key=value` override. The value is a YAML scalar, so
 * `--set tables.style=grid`, `--set captions.size=9pt`, `--set
 * callouts=[{pattern: "Fig\\.", style: bold}]` all work.
 */
export function parseSetting(text) {
  const index = text.indexOf("=");
  if (index < 0) throw new Error(`--set expects key=value, got "${text}"`);
  const key = text.slice(0, index).trim();
  const raw = text.slice(index + 1).trim();
  if (!key) throw new Error(`--set expects key=value, got "${text}"`);
  return { key, value: parseYaml(`value: ${raw}`).value };
}

/** Resolve `inherits` chains; each link may be a bundled name or a file next to the child. */
export function resolveProfileChain(data, originDir, seen = new Set()) {
  const parent = data.inherits;
  if (!parent) return [data];
  if (seen.has(parent)) throw new Error(`profile inheritance cycle at "${parent}"`);
  seen.add(parent);
  let parentData;
  let parentDir = originDir;
  const candidates = [path.resolve(originDir, `${parent}.yaml`), path.resolve(originDir, parent), bundledProfilePath(parent)];
  const file = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  if (file) {
    parentData = readProfileFile(file);
    parentDir = path.dirname(file);
  } else if (listBundledProfiles().includes(parent)) {
    parentData = readProfileFile(bundledProfilePath(parent));
  } else {
    throw new Error(`profile "${data.name ?? "(file)"}" inherits unknown profile "${parent}"`);
  }
  return [...resolveProfileChain(parentData, parentDir, seen), data];
}

/**
 * Load and compile a profile.
 * @param {string} [spec] bundled name or path to a .yaml/.yml/.json file
 * @param {{ set?: string[] }} [options]
 */
/**
 * LaTeX document classes and front-matter journal names → bundled profile.
 * @type {Record<string, string>}
 */
export const CLASS_TO_PROFILE = {
  // Elsevier
  elsarticle: "elsevier", cassc: "elsevier", casdc: "elsevier", cascommon: "elsevier", elscls: "elsevier", elsdoc: "elsevier",
  // Springer Nature
  snjnl: "nature", snarticle: "nature", nature: "nature", snbasic: "nature", snmathphysnum: "nature", snmathphysay: "nature", snaps: "nature", snvancouver: "nature", snapa: "nature", snchicago: "nature", snmathphys: "nature", svjour3: "nature", snjournal: "nature",
  // AAAS
  science: "science", aaas: "science", scienceadvances: "science",
  // American Chemical Society (achemso, the ACS LaTeX class; "acs" style names)
  achemso: "acs", acs: "acs", jacs: "acs", acsapp: "acs",
  // ACL Rolling Review and the *ACL family
  acl: "acl", arr: "acl", emnlp: "acl", naacl: "acl", aclarr: "acl",
  // NeurIPS / ICLR / ICML (review format)
  neurips: "neurips", iclr: "neurips", icml: "neurips", nips: "neurips",
  // MDPI
  mdpi: "mdpi", definitionsmdpi: "mdpi",
  // Science Partner Journals
  spj: "spj", ema: "spj", "sciencepartnerjournals": "spj",
  // Others fall back to default (IEEE, ACM, revtex, article… have no bundled profile).
};

/**
 * Which bundled profile fits a source? `info.documentclass` comes from the
 * LaTeX preamble, `info.journal` from front matter (`journal: mdpi`) or --set.
 * An explicit profile or file name always wins.
 */
export function detectProfile({ documentclass = null, journal = null } = {}) {
  // Keys are compared without separators: "sn-jnl", "sn_jnl", "SNJNL" all match.
  const key = String(journal ?? documentclass ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (listBundledProfiles().includes(key)) return key;
  if (CLASS_TO_PROFILE[key]) return CLASS_TO_PROFILE[key];
  // Conference classes carry a year and a variant suffix that changes every
  // year (neurips_2026, iclr2026_conference, emnlp2023): longest prefix wins.
  const prefix = Object.keys(CLASS_TO_PROFILE).filter((k) => key.startsWith(k) && k.length >= 4).sort((a, b) => b.length - a.length)[0];
  return prefix ? CLASS_TO_PROFILE[prefix] : "default";
}

export function loadProfile(spec = "default", options = {}) {
  let data;
  let originDir = process.cwd();
  if (spec == null || spec === "default" || listBundledProfiles().includes(spec)) {
    data = listBundledProfiles().includes(spec ?? "default") ? readProfileFile(bundledProfilePath(spec ?? "default")) : { ...DEFAULT_PROFILE };
  } else if (fs.existsSync(spec)) {
    data = readProfileFile(spec);
    originDir = path.dirname(path.resolve(spec));
  } else {
    throw new Error(`profile "${spec}" is not a bundled profile (${listBundledProfiles().join(", ")}) or a file`);
  }
  let merged = DEFAULT_PROFILE;
  for (const layer of resolveProfileChain(data, originDir)) {
    const { inherits, ...rest } = layer;
    merged = mergeProfiles(merged, rest);
  }
  for (const text of options.set ?? []) {
    const { key, value } = parseSetting(text);
    merged = setPath(merged, key, value);
  }
  merged.name = typeof merged.name === "string" && merged.name ? merged.name : spec;
  const profile = normalizeProfile(merged);
  const problems = validateProfile(profile);
  const errors = problems.filter((problem) => problem.level === "error");
  if (errors.length) {
    throw new Error(`invalid profile "${profile.name}":\n  ${errors.map((problem) => `${problem.path}: ${problem.message}`).join("\n  ")}`);
  }
  const compiled = compileProfile(profile);
  compiled.problems = problems;
  return compiled;
}
