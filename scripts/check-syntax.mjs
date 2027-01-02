#!/usr/bin/env node
// Static checks: every .mjs parses, and the skill follows the
// agentskills.io conventions (name = directory, description present and
// short enough, SKILL.md under 500 lines).

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return ["node_modules", ".git"].includes(entry.name) ? [] : walk(full);
    return [full];
  });

let failed = 0;
const fail = (message) => {
  failed += 1;
  console.error(`check: ${message}`);
};

for (const file of walk(root).filter((f) => f.endsWith(".mjs"))) {
  const run = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (run.status !== 0) fail(`${path.relative(root, file)}: ${run.stderr.trim().split("\n")[0]}`);
}

for (const skillDir of walk(path.join(root, "skills")).filter((f) => f.endsWith("SKILL.md"))) {
  const dir = path.dirname(skillDir);
  const text = fs.readFileSync(skillDir, "utf8");
  const lines = text.split(/\r?\n/).length;
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!front) fail(`${path.relative(root, skillDir)}: no YAML front matter`);
  else {
    const get = (key) => new RegExp(`^${key}:\\s*(.*)$`, "m").exec(front[1])?.[1]?.trim().replace(/^["']|["']$/g, "");
    const name = get("name");
    const description = get("description");
    if (name !== path.basename(dir)) fail(`skill name "${name}" differs from directory ${path.basename(dir)}`);
    if (!description) fail(`${path.relative(root, skillDir)}: description missing`);
    else if (description.length > 1024) fail(`${path.relative(root, skillDir)}: description longer than 1024 characters`);
  }
  if (lines >= 500) fail(`${path.relative(root, skillDir)}: ${lines} lines (limit 500)`);
  // SKILL.md's version must follow package.json.
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
  const skillVersion = /^\s+version:\s*"?([^"\n]+)"?\s*$/m.exec(front?.[1] ?? "")?.[1];
  if (skillVersion && skillVersion !== pkgVersion) fail(`${path.relative(root, skillDir)}: version ${skillVersion} differs from package.json ${pkgVersion}`);
}

if (failed) {
  console.error(`check: ${failed} problem(s)`);
  process.exit(1);
}
console.log("check: ok");
