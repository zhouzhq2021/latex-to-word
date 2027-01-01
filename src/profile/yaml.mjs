// A YAML subset reader and writer for profiles.
//
// Profiles need block mappings, block sequences, scalars, quoted strings,
// flow lists ([a, b]), comments and `|`/`>` block scalars. That is the part
// of YAML people actually write by hand; supporting all of YAML would mean
// a dependency. Plain scalars that contain ": " or " #" are rejected with a
// hint to quote them. JSON files load unchanged.

const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const BLOCK_SCALAR = /^[-|][+-]?\d*$/;

export class YamlError extends Error {
  constructor(message, line) {
    super(line == null ? message : `${message} (line ${line})`);
    this.name = "YamlError";
  }
}

function unquoteDouble(value, line) {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = value[++i];
    const simple = { n: "\n", t: "\t", r: "\r", "\\": "\\", '"': '"', "0": "\0", a: "\x07", b: "\b", f: "\f", v: "\v", e: "\x1b", "/": "/" };
    if (next === "u") {
      out += String.fromCharCode(parseInt(value.slice(i + 1, i + 5), 16));
      i += 4;
    } else if (next === "x") {
      out += String.fromCharCode(parseInt(value.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (next === "\n") {
      // escaped newline: continuation
    } else if (next in simple) {
      out += simple[next];
    } else {
      throw new YamlError(`unknown escape "\\${next}"`, line);
    }
  }
  return out;
}

function splitFlow(text) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\" && quote === '"') i++;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "[" || ch === "{") depth++;
    else if (ch === "]" || ch === "}") depth--;
    else if (ch === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

export function parseScalar(raw, line) {
  const value = raw.trim();
  if (value === "" || value === "~" || value === "null" || value === "Null" || value === "NULL") return null;
  if (/^(true|True|TRUE|yes|on)$/.test(value)) return true;
  if (/^(false|False|FALSE|no|off)$/.test(value)) return false;
  if (value[0] === '"') {
    if (value.length < 2 || value[value.length - 1] !== '"') throw new YamlError(`unterminated string: ${value}`, line);
    return unquoteDouble(value.slice(1, -1), line);
  }
  if (value[0] === "'") {
    if (value.length < 2 || value[value.length - 1] !== "'") throw new YamlError(`unterminated string: ${value}`, line);
    return value.slice(1, -1).replaceAll("''", "'");
  }
  if (value[0] === "[") {
    if (!value.endsWith("]")) throw new YamlError(`unterminated flow list: ${value}`, line);
    return splitFlow(value.slice(1, -1)).map((part) => parseScalar(part, line));
  }
  if (value[0] === "{") {
    if (!value.endsWith("}")) throw new YamlError(`unterminated inline mapping: ${value}`, line);
    const out = {};
    for (const part of splitFlow(value.slice(1, -1))) {
      const idx = part.indexOf(":");
      if (idx < 0) throw new YamlError(`expected "key: value" inside {}`, line);
      out[String(parseScalar(part.slice(0, idx), line))] = parseScalar(part.slice(idx + 1), line);
    }
    return out;
  }
  if (NUMBER.test(value)) return Number(value);
  if (/: | #|\s#/.test(value)) {
    throw new YamlError(`ambiguous plain scalar "${value}": quote values that contain ": " or " #"`, line);
  }
  return value;
}

function stripComment(value, line) {
  let quote = null;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (quote) {
      if (ch === "\\" && quote === '"') i++;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "#" && (i === 0 || /\s/.test(value[i - 1]))) return value.slice(0, i);
  }
  if (quote) throw new YamlError(`unterminated string: ${value.trim()}`, line);
  return value;
}

/** Match `key: rest` at the start of text; returns null when text is not a mapping entry. */
function matchKey(text, line) {
  let key;
  let after;
  if (text[0] === '"' || text[0] === "'") {
    const quote = text[0];
    let j = 1;
    while (j < text.length && text[j] !== quote) {
      if (quote === '"' && text[j] === "\\") j++;
      j++;
    }
    if (j >= text.length) throw new YamlError(`unterminated quoted key: ${text}`, line);
    key = text.slice(0, j + 1);
    after = text.slice(j + 1);
  } else {
    const j = text.indexOf(":");
    if (j < 0) return null;
    key = text.slice(0, j);
    after = text.slice(j);
  }
  if (!(after === ":" || after.startsWith(": "))) return null;
  return { key, rest: after.slice(1).trim() };
}

/** Parse a YAML document into a JS value. */
export function parseYaml(source) {
  const lines = String(source).replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  const indentOf = (text) => text.length - text.trimStart().length;
  const isBlank = (text) => text.trim() === "" || text.trimStart().startsWith("#");
  const isDash = (text) => text.trim() === "-" || text.trim().startsWith("- ");
  const skipBlank = () => {
    while (i < lines.length && isBlank(lines[i])) i++;
  };

  function parseNode(minIndent) {
    skipBlank();
    if (i >= lines.length) return null;
    const ind = indentOf(lines[i]);
    if (ind < minIndent) return null;
    return isDash(lines[i]) ? parseSequence(ind) : parseMapping(ind);
  }

  function readBlockScalar(marker, parentIndent) {
    const folded = marker[0] === ">";
    const chomp = marker.includes("-") ? "strip" : marker.includes("+") ? "keep" : "clip";
    const collected = [];
    let contentIndent = null;
    while (i < lines.length) {
      const line = lines[i];
      if (line.trim() === "") {
        collected.push("");
        i++;
        continue;
      }
      const ind = indentOf(line);
      if (ind < parentIndent) break;
      if (contentIndent == null) contentIndent = ind;
      collected.push(line.slice(contentIndent));
      i++;
    }
    while (collected.length && collected[collected.length - 1] === "") collected.pop();
    let body = "";
    collected.forEach((entry, k) => {
      if (entry === "") {
        body += "\n";
        return;
      }
      if (k > 0 && collected[k - 1] !== "") body += folded ? " " : "\n";
      body += entry;
    });
    if (chomp !== "strip" && body !== "") body += "\n";
    return body;
  }

  function parseSequence(ind) {
    const out = [];
    for (;;) {
      skipBlank();
      if (i >= lines.length || indentOf(lines[i]) !== ind || !isDash(lines[i])) break;
      const trimmed = lines[i].trim();
      const rest = trimmed === "-" ? "" : trimmed.slice(2);
      if (rest === "" || rest.startsWith("#")) {
        i++;
        out.push(parseNode(ind + 1));
        continue;
      }
      const entry = matchKey(rest, i + 1);
      if (entry) {
        // "- key: value" opens a mapping whose first key sits on the dash line.
        const childIndent = ind + 2;
        lines[i] = " ".repeat(childIndent) + rest;
        out.push(parseMapping(childIndent));
        continue;
      }
      const lineNo = ++i;
      out.push(BLOCK_SCALAR.test(rest) ? readBlockScalar(rest, ind + 2) : parseScalar(stripComment(rest, lineNo), lineNo));
    }
    return out;
  }

  function parseMapping(ind) {
    const out = {};
    for (;;) {
      skipBlank();
      if (i >= lines.length) break;
      const line = lines[i];
      const here = indentOf(line);
      if (here < ind || isDash(line)) break;
      if (here > ind) throw new YamlError(`unexpected indentation`, i + 1);
      const text = stripComment(line.trim(), i + 1).trimEnd();
      if (text === "") {
        i++;
        continue;
      }
      const entry = matchKey(text, i + 1);
      if (!entry) throw new YamlError(`expected "key: value", got "${line.trim()}"`, i + 1);
      const key = String(parseScalar(entry.key, i + 1));
      const rest = entry.rest;
      const lineNo = ++i;
      if (rest === "" || rest.startsWith("#")) {
        skipBlank();
        if (i < lines.length && indentOf(lines[i]) > ind) out[key] = parseNode(indentOf(lines[i]));
        else if (i < lines.length && indentOf(lines[i]) === ind && isDash(lines[i])) out[key] = parseSequence(ind);
        else out[key] = null;
      } else if (BLOCK_SCALAR.test(rest)) {
        out[key] = readBlockScalar(rest, ind + 2);
      } else {
        out[key] = parseScalar(rest, lineNo);
      }
    }
    return out;
  }

  skipBlank();
  if (i >= lines.length) return {};
  const root = parseNode(0);
  skipBlank();
  if (i < lines.length) throw new YamlError(`unexpected content`, i + 1);
  return root ?? {};
}

function quoteYaml(value) {
  return `"${String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n").replaceAll("\t", "\\t")}"`;
}

function scalarYaml(value) {
  if (value == null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  const text = String(value);
  const plain = /^[A-Za-z0-9_][A-Za-z0-9 _./-]*$/.test(text) && !/^(true|false|null|yes|no|on|off|~)$/i.test(text);
  return plain ? text : quoteYaml(text);
}

function isEmptyObject(value) {
  return value != null && typeof value === "object" && Object.keys(value).length === 0;
}

const keyYaml = (key) => (/^[A-Za-z0-9_-]+$/.test(key) ? key : quoteYaml(key));

/** Serialize a profile-like JS value as readable YAML. */
export function stringifyYaml(value, indent = 0) {
  const pad = " ".repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}[]\n`;
    let out = "";
    for (const item of value) {
      if (item != null && typeof item === "object" && !Array.isArray(item) && !isEmptyObject(item)) {
        const entries = Object.entries(item);
        const [firstKey, firstValue] = entries[0];
        const inline = firstValue == null || typeof firstValue !== "object" || isEmptyObject(firstValue);
        out += `${pad}- ${keyYaml(firstKey)}:${inline ? ` ${scalarYaml(firstValue)}` : ""}\n`;
        if (!inline) out += stringifyYaml(firstValue, indent + 4);
        for (const [key, val] of entries.slice(1)) {
          const flat = val == null || typeof val !== "object" || isEmptyObject(val);
          out += `${pad}  ${keyYaml(key)}:${flat ? ` ${scalarYaml(val)}` : ""}\n`;
          if (!flat) out += stringifyYaml(val, indent + 4);
        }
      } else if (Array.isArray(item)) {
        out += `${pad}-\n${stringifyYaml(item, indent + 2)}`;
      } else {
        out += `${pad}- ${scalarYaml(item)}\n`;
      }
    }
    return out;
  }
  if (value != null && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) return `${pad}{}\n`;
    let out = "";
    for (const [key, val] of entries) {
      const flat = val == null || typeof val !== "object" || isEmptyObject(val);
      out += `${pad}${keyYaml(key)}:${flat ? ` ${scalarYaml(val)}` : ""}\n`;
      if (!flat) out += stringifyYaml(val, indent + 2);
    }
    return out;
  }
  return `${pad}${scalarYaml(value)}\n`;
}
