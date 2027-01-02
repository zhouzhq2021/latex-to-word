---
name: latex-to-word
description: Convert LaTeX projects or Markdown into submission-ready Word (.docx). Use when the user asks to turn a .tex or LaTeX paper, thesis, supporting information or Markdown manuscript into Word or docx, export a journal submission file, convert equations and \ce or \qty chemistry and units into Word-native math, apply a journal format (line numbers, double spacing, Times New Roman, three-line tables, captions), resolve \ref and \cite numbers from .aux or .bbl files, or audit a Word file's structure. Trigger phrases include LaTeX to Word, convert to docx, Word submission, 导出 Word, 转成 docx, 把 LaTeX 转成 Word. Not for beamer slides, TikZ-only figures or pixel-perfect layout replication.
license: MIT
metadata:
  author: Zhongquan Zhou
  version: "0.4.0"
  source: https://github.com/zhouzhq2021/latex-to-word
---

# LaTeX / Markdown → Word

A deterministic engine (Node + pandoc, nothing else) turns a LaTeX project or a
Markdown file into a Word document that follows a journal's rules, and reports
exactly what it did. Layout is a **profile** (YAML); meaning is decided on
pandoc's AST; the OOXML is post-processed by style id.

## When to use

- A `.tex` file (single file or a project with `\input`, `.aux`, `.bbl`) or a
  `.md` manuscript must become `.docx`, usually for journal submission.
- The user wants Word-native equations, three-line tables, line numbers, and
  figure/table/equation/citation numbers that match the compiled PDF.
- A journal's Word template should be honoured (`--reference-doc`).

## When not to use

- Beamer slides, posters, TikZ-only figures, class-specific layouts (`revtex`,
  `elsarticle` title pages): the body text converts, the layout does not.
- Pixel-identical PDF → Word: say so and stop.
- The source has never been compiled and exact numbers matter: ask the user to
  run LaTeX once first (numbers come from `.aux`).

## Workflow

Run every command through `scripts/l2w.sh` (uses the checkout's CLI, else the
installed one, else `npx -y latex-to-word`). Quote paths with spaces.

1. **Doctor** — `l2w.sh doctor`. Needs Node ≥ 18 and pandoc ≥ 3.0; `pdftoppm` or
   `gs` only matter for PDF/EPS figures. If something is missing, say what and stop.
2. **Inspect** — `l2w.sh inspect <input>`. Read the counts and notes: missing
   images, unresolved references, no `.aux`/`.bbl`, unsupported macros.
   Ask the user only when the answer changes the result: which journal/profile,
   and whether a Word template exists.
3. **Profile** — usually nothing to do: the journal is detected from
   `\documentclass` (`elsarticle`, `sn-jnl`, `Definitions_mdpi`, `science`)
   or front matter `journal:`. Bundled: `elsevier`, `nature` (Springer
   Nature), `science`, `acs`, `mdpi`, `spj`, `neurips` and `acl` (anonymous
   review copies), `default`, `single`, `zh-thesis`.
   Pass `--profile name` when detection is wrong, `--reference-doc
   template.docx` when the journal has a Word template, `--set key=value`
   for one override. Details: `references/profiles.md`.
4. **Export**
   ```bash
   l2w.sh export main.tex -o build/manuscript.docx --report md --report-file build/manuscript.report.md   # profile auto-detected
   ```
   Write outputs into a build folder or next to the source; never over a file
   the user wrote by hand. For paper + SI, export both main and SI documents.
5. **Read the report** and fix by configuration, never by editing the user's
   source without asking (`references/troubleshooting.md`):
   - audit `errors` → must be fixed before delivering.
   - `unresolved reference to …`, `citation … not in the bibliography` → usually a
     missing or stale `.aux`/`.bbl`: ask the user to recompile LaTeX, re-export.
   - `image not found` → add `--resource-path`.
   - `Could not convert TeX math` → an unsupported macro; see `references/math-and-chemistry.md`.
6. **Verify** — `l2w.sh audit build/manuscript.docx`; if LibreOffice is
   available, render to PDF/PNG and look at the first page, one figure, one
   table, one equation (`references/verification.md`).
7. **Deliver** — the `.docx` path, the profile used, and what the report
   flagged. Tell the user what to check in Word (TOC update, fields refresh,
   long tables).

## Commands

```
l2w.sh doctor
l2w.sh inspect <input.md | main.tex>
l2w.sh export <input> [-o out.docx] [--profile name|file] [--set key=value] [--reference-doc template.docx]   # profile auto-detected
                      [--resource-path a:b] [--bib file.bib|file.bbl] [--csl style.csl]
                      [--report text|md|json] [--report-file report.md] [--strict]
l2w.sh audit <file.docx> [--json]
l2w.sh profiles [name]
l2w.sh profile from-docx <template.docx> [-o profile.yaml]
```

Exit code 1 when the audit found errors (`--strict`: warnings too).

## LaTeX projects in one paragraph

The main file is flattened (`\input`/`\include`, comments, `\IfFileExists`,
`\graphicspath`, custom macros, `\DeclareSIUnit`); `\title`, `\author[marks]`,
`\affil` / `\begin{affiliations}`, `\keywords`, and the abstract become the
title block; `\tableofcontents` becomes a Word TOC field; numbered equations
keep their numbers and get bookmarks; `.aux` files (next to the file or in
`build/`, plus `xr-hyper` `\externaldocument` targets) supply the numbers; a
`.bbl` next to the file or in `build/` supplies the reference list (natbib or
biblatex), and SI documents with only `.aux` citation numbers resolve inline
`[n]` without duplicating the reference list. More: `references/latex-projects.md`.

## Hard rules

- Never modify the user's `.tex`/`.md` sources or an existing `.docx` in place.
- Everything runs locally; never upload manuscript content anywhere.
- Do not guess numbers silently: if `.aux` is missing, say numbers were counted
  from the source.
- Prefer a profile change over a manual Word edit; tell the user which key.

## Reference files

- `references/profiles.md` — schema overview, journal templates, common overrides.
- `references/latex-projects.md` — multi-file projects, `.aux`/`.bbl`, `xr-hyper`, title block.
- `references/math-and-chemistry.md` — text vs. OMML, equation numbering, siunitx/mhchem.
- `references/verification.md` — what to check before delivering.
- `references/troubleshooting.md` — symptoms → fixes.
