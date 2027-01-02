# latex-to-word

**Deterministic LaTeX / Markdown → submission-ready Word (.docx).** A pandoc-based engine with journal profiles, native Word equations, three-line tables, resolved cross-references and citations, line numbers — plus an [Agent Skill](skills/latex-to-word) so an AI agent can run the whole workflow.

[![CI](https://github.com/zhouzhq2021/latex-to-word/actions/workflows/ci.yml/badge.svg)](https://github.com/zhouzhq2021/latex-to-word/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/latex-to-word?color=blue)](https://www.npmjs.com/package/latex-to-word)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[中文说明](README.zh-CN.md)

![latex-to-word: LaTeX source to submission-ready Word (.docx) side-by-side preview](docs/preview.png)

## Why

Most journals still ask for a Word file at submission, and `pandoc paper.tex -o paper.docx` is not enough: `\ce{}` and `\qty{}` vanish, `\ref` numbers are guessed, citations are lost, figures land at the wrong size, tables have no booktabs rules, there are no line numbers, and the result looks nothing like what the journal asked for. The usual answer — hours of retouching in Word — is where formatting errors creep in.

`latex-to-word` keeps everything deterministic and auditable:

- **Numbers come from the last LaTeX run.** `.aux` files supply the exact figure, table, equation and citation numbers (including `xr-hyper` cross-document references such as `SI-fig:1`); without an `.aux` they are counted from the source in document order.
- **Nothing is lost silently.** Every conversion is written to a report: what was flattened, what stayed an equation, what could not be resolved, which images are missing.
- **Layout is a profile, not code.** The same source exports for different journals with `--profile`, `--set key=value` or a journal Word template (`--reference-doc`).

## Install

Needs **Node ≥ 18** and **pandoc ≥ 3.0**. Optional: `pdftoppm` or `gs` for PDF/EPS figures.

```bash
npm install -g latex-to-word      # from npm (the release workflow publishes with provenance)
latex-to-word doctor

# without installing
npx -y latex-to-word export main.tex

# straight from GitHub (between releases)
npm install -g github:zhouzhq2021/latex-to-word
```

## Quick start

One command. The journal is detected from `\documentclass` (`elsarticle`, `sn-jnl`, `Definitions_mdpi`, …) or front matter `journal:`, and the right profile is applied:

```bash
latex-to-word export main.tex            # → main.docx, journal format auto-detected, report printed
```

Everything else is optional:

```bash
latex-to-word export main.tex --profile nature     # override detection: elsevier | nature | science | mdpi | spj | default | single | zh-thesis
latex-to-word export main.tex --reference-doc tpl.docx   # the journal's own Word template
latex-to-word inspect main.tex                     # triage first: figures, equations, labels, missing images (writes nothing)
latex-to-word audit manuscript.docx                 # structural checks on any .docx
latex-to-word profiles nature                       # print a bundled profile as YAML (copy and edit)
```

Every key of the schema is listed with its default in [`profiles/default.yaml`](profiles/default.yaml).

## Try it in 30 seconds

```bash
git clone https://github.com/zhouzhq2021/latex-to-word && cd latex-to-word
node bin/cli.mjs export examples/paper/main.tex -o paper.docx --report md   # LaTeX: \ce, \qty, booktabs, \ref, numbered equation
node bin/cli.mjs export examples/paper/notes.md -o notes.docx               # Markdown with front matter
```

Open `paper.docx`: title, authors with affiliation marks, abstract, a figure
with its caption, a centred equation with a right-aligned number and a
three-line table — and the resolved "Figure 1, Table 1, Eq. (1)" in the text.

## What it handles

| Area | LaTeX | Markdown |
|---|---|---|
| Structure | `\input`/`\include`, comments, `\graphicspath`, custom macros, `\tableofcontents` → Word TOC field | front matter (title, authors, abstract), `toc: true` |
| Title block | `\title`, `\author[marks]` (authblk), `\affil` / `\begin{affiliations}`, `\date`, abstract, `\keywords` / keyword environments, `\thanks` | YAML `title`, `author`, `date`, `abstract`, `keywords` |
| Math | simple inline math → text with real super/subscripts; the rest → native OMML equations; numbered equations get Word-native right-aligned numbers (`eqArr`) and bookmarks | same |
| Chemistry / units | `\ce`, `\pu` (mhchem), `\qty`, `\SI`, `\num`, `\unit` and `\DeclareSIUnit` (siunitx) | raw `\ce{}`/`\qty{}` in prose |
| Cross-references | `\ref`, `\eqref`, `\autoref`, `\cref`, `\pageref`; section numbering; `fields` mode emits live Word REF fields | — |
| Citations | `.bbl` from natbib/bibtex **or** biblatex (`[n]` linked to the reference list); `.bib` + CSL through pandoc | `[@key]` with `--bib`/`--csl` |
| Figures | path and extension resolution, PDF/EPS → PNG (cached), size capped to the text width, caption binding | same |
| Tables | booktabs three-line style (or grid), header repeat, cells that cannot split, width fitting | pipe tables |
| Typography | bold figure/table callouts, raised citations, non-breaking spaces, minus signs, degree sign, CJK font hints | same |
| Layout | page size/margins, line numbers, page numbers footer, double spacing, heading styles, caption styles, reference list | same |

### Journal profiles

The same manuscript, four journals, one flag:

| Profile | For | What it sets |
|---|---|---|
| `elsevier` | Elsevier journals — detected from `elsarticle`, `cas_*` | A4, Times 12 pt, double spaced, continuous line numbers |
| `nature` | Springer Nature (*Nature* family, *Scientific Reports*) — `sn-jnl`, `sn-*` | A4, 11 pt, double spaced, continuous line numbers |
| `science` | *Science* / *Science Advances* — `science` | US Letter, 12 pt, **single spaced** (AAAS asks for single), page numbers |
| `mdpi` | MDPI journals — `Definitions_mdpi` | A4, 2.5 cm margins, Times 12 pt, double spaced, 8 pt Arial tables, numbered headings |
| `spj` | Science Partner Journals (*Energy Material Advances*, …) | Letter, 1.25 in margins, Times 11 pt, bold figure callouts, three-line tables |
| `default` | Anything else (`article`, `revtex`, IEEE…) | Times 12 pt, double spaced, continuous line numbers |
| `single` | Reports, theses with their own spacing | Single spaced |
| `zh-thesis` | 中文论文 | CJK fonts, 2-character first-line indent |

Each profile states its source in its header (`latex-to-word profiles science`). Publishers change their rules and individual journals differ — the profile gets you 95 % of the way; check the journal's *Guide for Authors* for the rest and override with `--set key=value`.

Any other journal: hand its Word template to the tool.

```bash
latex-to-word profile from-docx Elsevier-template.docx -o elsevier.yaml   # distil fonts, spacing, headings, captions, page setup, title block
latex-to-word export main.tex --profile elsevier.yaml                       # or just: --reference-doc Elsevier-template.docx
```

The distiller knows the style names publishers actually use — `Paragraph`/`Head`/`Legend` (Science Partner Journals), `MainText`/`Head1`/`Literature` (MDPI), `Body Text`/`Heading 1` (Springer Nature, Elsevier) — reads page numbers from footer PAGE fields rather than guessing, and when a template's sample text contradicts its own styles it says so in `warnings` instead of guessing. Templates are never committed to this repository; only the names are known.

A minimal profile of your own — inherit and change what differs:

```yaml
inherits: default
name: my-journal
page: { size: letter, margins: { left: 1.25in, right: 1.25in, top: 1in, bottom: 1in } }
fonts: { latin: Times New Roman, size: 11pt }
paragraph: { line: 2.0, align: justify }
headings:
  1: { size: 17pt, align: center }
  2: { size: 15pt }
tables: { style: three-line }
captions: { size: 10pt }
callouts:
  - pattern: '(?<!Supplementary )(\b(?:Figure|Fig\.) )(\d{1,2})'
    style: bold
    scope: everywhere
```

## How it works

```
input (.md | .tex project)
  │ preflight: \input, comments, preamble, .aux/.bbl, figures
  ├─ pass 1: pandoc -t json ──► AST transforms (meaning: math, refs, cites, floats)
  ├─ pass 2: pandoc -f json -t docx --reference-doc (built at run time)
  └─ OOXML post-processing (layout: styles, tables, equations, sections) ──► .docx + report
```

Semantics are decided on pandoc's JSON AST so that Markdown and LaTeX converge on the same shapes; layout is applied afterwards on the OOXML by style id, driven entirely by the profile. The package is rewritten with a pure-JS zip writer: parts that were not touched stay byte-identical. The only runtime dependencies are Node and pandoc.

## Use it from an agent

`skills/latex-to-word` follows the [agentskills.io](https://agentskills.io) specification. Install it where your agent looks for skills:

```bash
# any agent that follows the agentskills.io convention (ZCode, Claude Code, …)
npx -y skills add zhouzhq2021/latex-to-word
# or by hand
mkdir -p ~/.agents/skills && ln -s "$(pwd)/skills/latex-to-word" ~/.agents/skills/latex-to-word
```

Then "convert this LaTeX project to Word for journal submission" (or 中文「把这篇 LaTeX 导出成 Word 投稿件」) triggers the skill's workflow: `doctor` → `inspect` → export with the right profile → read the report → verify → deliver.

## Community

Questions and showcase posts are welcome in [Discussions](https://github.com/zhouzhq2021/latex-to-word/discussions); bugs and journal-profile requests in [Issues](https://github.com/zhouzhq2021/latex-to-word/issues) (there is a form for each). Security reports: [SECURITY.md](SECURITY.md). Everything runs locally — manuscripts never leave your machine.

## Limitations

- Not a pixel-perfect converter: TikZ, beamer slides, custom float or class-specific layouts are out of scope.
- Exact numbers need a prior LaTeX run (`.aux`); otherwise they are counted from the source, which can differ from the PDF for `\include`-only builds.
- Equation numbers use Word's `eqArr` (Word-native); LibreOffice renders them less faithfully.
- `profile from-docx` reads fonts, sizes, spacing and page setup from a template, not every journal rule.

## Development

```bash
git clone https://github.com/zhouzhq2021/latex-to-word && cd latex-to-word
npm test          # unit + synthetic end-to-end tests (needs pandoc)
npm run check     # syntax + skill conventions + unit tests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
