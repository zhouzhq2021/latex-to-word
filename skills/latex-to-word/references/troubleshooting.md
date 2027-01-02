# Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `pandoc was not found` | pandoc missing or old | Install pandoc ≥ 3.0 or set `L2W_PANDOC=/path/to/pandoc`; `l2w.sh doctor` |
| `unresolved reference to "fig:x"` | label missing from `.aux` and not counted | Compile the project once; or the label sits inside math/caption text pandoc dropped — check `inspect` |
| `unresolved reference to "SI-fig:x"` | `\externaldocument` target `.aux` not found or stale | Compile the SI; keep both `.aux` next to the files or in `build/` |
| `no .aux … numbers are counted from the source` | never compiled | Numbers are best-effort; compile once for exact numbers |
| `.aux is older than …` warning | sources changed after the last run | Recompile |
| `citation … is not in the bibliography` | key missing from `.bbl` / `.bib` | Recompile (bibtex/biber); or pass `--bib refs.bib --csl style.csl` |
| `no .bbl found` | never compiled or `.bbl` elsewhere | `--bib path/to/main.bbl` |
| `image not found: figs/Fig1` | path relative to another dir, or unusual extension | `--resource-path figures:build`, or add `\graphicspath` |
| `cannot convert x.pdf: pdftoppm is not installed` | PDF/EPS figure, no rasterizer | Install poppler (`pdftoppm`) or ghostscript; or export the figure as PNG |
| `Could not convert TeX math …` | a macro texmath does not know | Define it with `\newcommand` in the preamble (pandoc expands it), or simplify; the math falls back to the raw TeX in Word — must be fixed |
| `text that still looks like source` (audit) | raw TeX or `[@key]` survived | Find the paragraph in Word; usually an unsupported macro in a caption — rewrite with plain constructs |
| `internal link to missing bookmark` | a `\ref` to a label pandoc dropped | Usually a label inside an equation that was flattened; check `inspect` |
| `expected N display equations, found M` | pandoc dropped or split an equation | Look for an unsupported environment (`aligned` inside `equation` is fine; `split` is not) |
| Title/authors missing | `\title` in a macro or class file | Put `\title{}`/`\author{}` directly in the main file (or an `\input` file) |
| Affiliation marks lost | class uses `\author{}` without `\affil` | Use `\author[1]{…}` + `\affil[1]{…}` (authblk) or `\textsuperscript` inside `\author` |
| Extra paragraphs after the title ("Short Title: …") | journal boilerplate in the source | `--set titleBlock.drop.0="^Short Title:"`, or delete in Word |
| Headings not numbered | profile `headings.numbered: false` | `--set headings.numbered=true` |
| Equation numbers not flush right (LibreOffice) | LibreOffice's `eqArr` layout | Use `--set equations.numbers=inline` or open in Word |
| Double spacing lost | style not applied | Check the profile's `paragraph.line`; Word: Styles pane → Body Text |
| Chinese text in wrong font | `fonts.eastAsia` null | `--set fonts.eastAsia=SimSun --set fonts.language=zh-CN` |
| `input not found` | wrong path | Absolute path, or run from the project directory |
| `profile from-docx` reports `warnings: body style says … the template's own paragraphs use …` | the template's sample text contradicts its styles (common in MDPI) | Follow the journal's guide; set the value explicitly (`--set paragraph.line=2.0`) |
| Journal template leaves title/headings at body size | the styles inherit Normal's size; the template formats runs directly | `from-docx` reads the template's run formatting; if the result still looks wrong, set `title.size` / `headings.N.size` by hand |
| Page numbers missing with `--reference-doc` | the template's last section inherits an earlier footer | Fixed since 0.2.0; otherwise `--set pageNumbers.enabled=true` |
| Template is a publisher PDF, not `.docx` | only Word templates can be distilled | Distil nothing: read the guide, write a YAML profile from `profiles/default.yaml` keys |

## Reading the report

Reports come as text (default), `--report md` or `--report json`; write a
copy with `--report-file`. Sections: counts (what was converted), issues
(`info` / `warning`, with the label or file), pandoc warnings, and the audit
of the written file. Fix in this order: audit errors → unresolved
references/citations → missing images → pandoc math warnings → layout.

## Exit codes

`0` success; `1` audit errors (or warnings with `--strict`); `2` usage error.
