// Reading .aux files: the numbers LaTeX actually assigned.
//
// \newlabel{key}{{number}{page}{title}{anchor}{}} comes from natbib/bibtex
// runs and from hyperref; biblatex writes \abx@aux@number{N}{key} for
// numeric styles and \abx@aux@cite{N}{key} for the order of first citation.
// Cleveref's "@cref" entries are skipped. Using these when the project was
// compiled keeps every \ref identical to the PDF; without them the
// pipeline counts figures, tables, equations and citations in source order.

export function readAux(text) {
  const labels = new Map();
  const cites = new Map();
  for (const m of text.matchAll(/\\newlabel\{([^}]+)\}\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
    const name = m[1];
    if (name.startsWith("@")) continue;
    const number = /^\{([^{}]*)\}/.exec(m[2]);
    if (number) labels.set(name, number[1]);
  }
  for (const m of text.matchAll(/\\bibcite\{([^}]+)\}\{(\d+)\}/g)) cites.set(m[1], Number(m[2]));
  for (const m of text.matchAll(/\\abx@aux@number\{(\d+)\}\{([^}]+)\}/g)) cites.set(m[2], Number(m[1]));
  for (const m of text.matchAll(/\\abx@aux@cite\{(\d+)\}\{([^}]+)\}/g)) if (!cites.has(m[2])) cites.set(m[2], m[1]);
  return { labels: Object.fromEntries(labels), cites: Object.fromEntries(cites) };
}

/** Merge several .aux readings, optionally prefixing keys (xr-hyper's \externaldocument[SI-]{…}). */
export function mergeAux(parts) {
  const labels = {};
  const cites = {};
  for (const [prefix, aux] of parts) {
    if (!aux) continue;
    for (const [key, value] of Object.entries(aux.labels)) labels[prefix + key] = value;
    for (const [key, value] of Object.entries(aux.cites)) cites[prefix + key] = value;
  }
  return { labels, cites };
}
