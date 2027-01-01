// Human-readable and machine-readable reports.

// Counters worth showing, in reading order, with labels for people.
const ORDER = [
  ["Header", "headings"], ["Para", "paragraphs"], ["Table", "tables"], ["Image", "images"], ["Figure", "figures"],
  ["Note", "footnotes"], ["Cite", "citations"], ["Link", "links"], ["CodeBlock", "code blocks"],
  ["mathFlattened", "inline math flattened to text"], ["mathKeptAsEquation", "inline math kept as equations"],
  ["display", "display equations"], ["equationsNumbered", "display equations numbered"], ["labels", "labels"],
  ["figuresRebuilt", "figures rebuilt from image + caption"], ["tableCaptions", "table captions attached"], ["captionNotes", "caption notes styled"],
  ["callouts", "callouts styled"], ["citationsRaised", "citations raised"], ["typographyFixes", "typography fixes"],
  ["fitted", "tables width-fitted"], ["nonRectangular", "tables with merged cells (widths kept)"], ["imagesCapped", "images scaled to the text width"],
  ["imagesBound", "image paragraphs kept with captions"], ["blankParagraphs", "blank paragraphs before headings"],
  ["trivialMathAsText", "attached scripts as text"], ["spacesNormalized", "special spaces normalized"], ["fontHints", "CJK runs hinted"],
];

export function formatReport(result, style = "text") {
  const { report, findings = [], summary } = result;
  if (style === "json") {
    return JSON.stringify(
      { output: result.output ?? null, counts: report.counts, notes: report.notes ?? [], issues: report.issues, pandocWarnings: report.pandocWarnings ?? [], findings },
      null,
      2,
    );
  }
  const md = style === "markdown";
  const lines = [];
  const heading = (text) => lines.push(md ? `## ${text}` : `${text}:`);
  const item = (text) => lines.push(`  ${text}`);
  if (md) {
    lines.push("# latex-to-word report", "");
    if (result.output) lines.push(`Output: \`${result.output}\``, "");
  } else if (result.output) {
    lines.push(`wrote ${result.output}`);
  }
  const counts = report.counts ?? {};
  const entries = ORDER.filter(([key]) => counts[key] != null && counts[key] !== 0).map(([key, label]) => `${label}: ${counts[key]}`);
  if (entries.length) {
    heading("Content");
    entries.forEach(item);
  }
  if (report.notes?.length) {
    heading("Layout");
    report.notes.forEach(item);
  }
  const issues = groupIssues(report.issues ?? []);
  if (issues.length) {
    heading("Issues");
    for (const issue of issues) item(`${issue.level}: ${issue.message}${issue.count > 1 ? ` (×${issue.count})` : ""}${issue.detail ? ` — ${issue.detail}` : ""}`);
  }
  const warnings = [...new Set(report.pandocWarnings ?? [])];
  if (warnings.length) {
    heading("Pandoc warnings");
    warnings.slice(0, 30).forEach((line) => item(line.replace(/^\[WARNING\]\s*/, "")));
    if (warnings.length > 30) item(`… ${warnings.length - 30} more`);
  }
  if (findings.length) {
    heading(`Audit (${summary.errors} errors, ${summary.warnings} warnings)`);
    findings.slice(0, 40).forEach((finding) => item(`${finding.level}: ${finding.message}`));
    if (findings.length > 40) item(`… ${findings.length - 40} more`);
  } else if (summary) {
    heading("Audit: clean");
  }
  return lines.join("\n");
}

const INFO_CODES = new Set(["aux", "figurename", "bibliography", "externaldocument", "input"]);

function groupIssues(issues) {
  const map = new Map();
  for (const issue of issues) {
    const key = `${issue.message}\u0000${issue.detail ?? ""}`;
    if (map.has(key)) map.get(key).count += 1;
    else map.set(key, { ...issue, level: issue.level ?? (INFO_CODES.has(issue.code) ? "info" : "warning"), count: 1 });
  }
  return [...map.values()];
}
