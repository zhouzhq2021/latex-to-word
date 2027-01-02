# latex-to-word

**Your LaTeX paper, as the Word file the journal asked for — in one command, with nothing lost.**

[![CI](https://github.com/zhouzhq2021/latex-to-word/actions/workflows/ci.yml/badge.svg)](https://github.com/zhouzhq2021/latex-to-word/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/latex-to-word?color=blue)](https://www.npmjs.com/package/latex-to-word)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/zhouzhq2021/latex-to-word?style=social)](https://github.com/zhouzhq2021/latex-to-word/stargazers)

[中文说明](README.zh-CN.md) · [Discussions](https://github.com/zhouzhq2021/latex-to-word/discussions) · [Report an issue](https://github.com/zhouzhq2021/latex-to-word/issues/new/choose)

![latex-to-word: LaTeX source on the left, the exported Word document on the right — title block with affiliation marks, abstract, resolved cross-references, a numbered equation, a figure, a three-line table and references](docs/preview.png)

## The 30-second version

"Please submit your manuscript as a Word file." If your paper is in LaTeX, that sentence usually costs a day: `pandoc paper.tex -o paper.docx` gets the text across and loses the things that make it a paper. Same source, both tools, no setup:

| In your `.tex` | plain pandoc gives | latex-to-word gives |
|---|---|---|
| `Gas \ce{CO2(g)} dissolves` | `Gas dissolves` — the formula is gone | `Gas CO₂(g) dissolves` |
| `\qty{0.1}{\electronvolt\per\atom}` | `0.1 eV ⁻¹` — a unit missing | `0.1 eV atom⁻¹` |
| `Eq.~\eqref{eq:a}` | `Eq. [eq:a]` — the label leaks into the text | `Eq. (1)` — the number, linked |
| `\author[1,2]{A. Smith}` + `\affil[1]{…}` | the author; the affiliation is dropped | author with `¹,²` marks, affiliations listed |
| `\cite{x}` with a compiled `.bbl` | the citation is unresolved | `[12]`, linked to entry 12 |

Those rows are not cherry-picked: they are pandoc 3.6 on a five-line file, next to latex-to-word on the same file. pandoc is a superb converter and this tool is built on it — it just does not know what a chemist's `\ce{}` means, where the figure numbers come from, or what a journal wants.

```bash
npm install -g latex-to-word
latex-to-word export main.tex        # → main.docx. That is the whole command.
```

The journal is detected from `\documentclass` (`elsarticle`, `sn-jnl`, `Definitions_mdpi`, `achemso`, `neurips_2026`…) or front matter `journal:`, and its format is applied: page size and margins, double or single spacing, line numbers, heading and caption sizes, three-line tables, reference list. Eleven profiles ship, from *Nature* and *Science* to MDPI, ACS and the ML conferences. Anything else: hand it the journal's Word template.

## Why it is different

**Numbers come from LaTeX, not from a guess.** Figure, table, equation and citation numbers are read from the `.aux` and `.bbl` your last compile produced — so the Word file says exactly what the PDF says, including `xr-hyper` cross-document references such as "Fig. S3" into the supporting information. No `.aux`? Numbers are counted from the source and the report says so. Nothing is silently invented.

**Chemistry and units are understood.** mhchem (`\ce`, `\pu`) and siunitx (`\qty`, `\SI`, `\num`, `\unit`, `\DeclareSIUnit`) expand into proper Word content before pandoc sees them. Simple inline math becomes text with real super- and subscripts that survive copy-paste; fractions, sums, matrices and cases become native OMML equations you can edit in Word. Numbered equations get a right-aligned number the way Word does it (`eqArr`), not a `\quad\text{(1)}` glued on.

**The title block survives.** pandoc drops `\affil` and affiliation marks. latex-to-word rebuilds title, authors with marks, affiliations, abstract and keywords — in the journal's order. For anonymous review (NeurIPS, ACL) one flag removes them.

**Every run is audited.** A report lists what was flattened, what stayed an equation, which references resolved, which images were found or converted. `latex-to-word audit out.docx` then checks the file itself: well-formed XML, balanced fields, bookmarks that links can reach, no leftover TeX, no `??`. If something is wrong, you read it in the terminal, not in the reviewer's email.

**Layout is a profile, not a fork of the script.** The same source exports for eleven venues with a flag; a journal's Word template is distilled with one command; one value is overridden with `--set tables.style=grid`. You never edit a 1,400-line converter to change a margin.

**It is honest about limits.** Beamer, TikZ-heavy figures and pixel-perfect replication of a two-column camera-ready are out of scope — and the docs say so instead of promising them.

## What else is out there

The pandoc column is what we measured on the file above. For the commercial add-ins we only claim what is generally true of their category; check their current feature lists before buying.

| | plain pandoc | Word add-ins (GrindEQ, TeX2Word) | online converters | latex-to-word |
|---|---|---|---|---|
| Native Word equations (OMML) | ✔ | ✔ | varies | ✔ |
| `\ce{}` / `\qty{}` (chemistry, units) | ✘ dropped | not advertised | ✘ | ✔ |
| `\ref` numbers from your `.aux` | ✘ guessed | ✘ (no access to the LaTeX build) | ✘ | ✔ |
| Bibliography from the compiled `.bbl`, linked `[n]` | ✘ | not advertised | ✘ | ✔ natbib + biblatex |
| Author marks + `\affil` kept | ✘ | ✔ | ✘ | ✔ |
| Journal formats (line numbers, spacing, three-line tables) | ✘ | ✘ | ✘ | ✔ 11 profiles + any Word template |
| Runs offline; manuscripts never leave the machine | ✔ | ✔ | **✘** | ✔ |
| Scriptable, CI-friendly, ships as an Agent Skill | ✔ | ✘ | ✘ | ✔ |
| Price | free | paid | free / freemium | free, MIT |

Add-ins are a reasonable choice if you live inside Word; online converters are fine for a homework sheet. This tool is for the paper that must not be uploaded anywhere and must come out in the journal's format.

## Quick start

Needs Node ≥ 18 and pandoc ≥ 3.0. Optional: `pdftoppm` or `gs` for PDF/EPS figures.

```bash
latex-to-word export main.tex                     # journal detected → main.docx, report printed
latex-to-word export main.tex --profile nature    # override: elsevier · nature · science · acs · mdpi · spj · neurips · acl · default · single · zh-thesis
latex-to-word export main.tex --reference-doc tpl.docx   # the journal's own Word template wins where it says something
latex-to-word export main.tex --set tables.style=grid --set page.size=letter
latex-to-word inspect main.tex                    # triage first: figures, equations, labels, missing images; writes nothing
latex-to-word audit manuscript.docx                # structural checks on any .docx
latex-to-word profiles science                     # print a profile as YAML, copy and edit
```

Markdown works the same way: front matter becomes the title block, `journal:` picks the profile, pipe tables become three-line tables.

## Journal profiles

| Profile | For | Detected from | What it sets |
|---|---|---|---|
| `elsevier` | Elsevier journals | `elsarticle`, `cas_*` | A4, Times 12 pt, double spaced, continuous line numbers |
| `nature` | Springer Nature (*Nature* family, *Scientific Reports*) | `sn-jnl`, `sn-*` | A4, 11 pt, double spaced, continuous line numbers |
| `science` | *Science* / *Science Advances* | `science` | US Letter, 12 pt, **single spaced** (as AAAS asks), page numbers |
| `acs` | ACS journals (JACS, *Nano Letters*, …) | `achemso` | US Letter, 12 pt, double spaced, line numbers, superscript citations |
| `mdpi` | MDPI journals | `Definitions_mdpi` | A4, 2.5 cm margins, double spaced, 8 pt Arial tables, numbered headings |
| `spj` | Science Partner Journals (*Energy Material Advances*, …) | `spj` | Letter, 1.25 in margins, Times 11 pt, bold figure callouts |
| `neurips` | NeurIPS / ICLR / ICML — review copy in Word | `neurips_*`, `iclr*`, `icml*` | Letter, 10 pt, 1.5 spacing, line numbers, **anonymous** |
| `acl` | ACL / EMNLP / NAACL — review copy in Word | `acl`, `emnlp*`, `naacl*` | A4, 11 pt, 1.5 spacing, line numbers, **anonymous** |
| `default` | anything else (`article`, `revtex`, IEEE…) | — | Times 12 pt, double spaced, continuous line numbers |
| `single` | reports, theses with their own spacing | — | single spaced |
| `zh-thesis` | 中文论文 | — | CJK fonts, 2-character first-line indent |

Each profile states its source in its header (`latex-to-word profiles science`). Publishers change rules and individual journals differ: a profile gets you 95 %, the journal's *Guide for Authors* has the rest, and `--set key=value` covers it.

A journal with a Word template and no profile yet:

```bash
latex-to-word profile from-docx Elsevier-template.docx -o elsevier.yaml
latex-to-word export main.tex --profile elsevier.yaml
```

The distiller knows the style names publishers actually use — `Paragraph`/`Head`/`Legend` (Science Partner Journals), `MainText`/`Head1`/`Literature` (MDPI), `Body Text`/`Heading 1` (Springer Nature, Elsevier), `Front/Title`/`Address` (Elsevier) — reads page numbers from footer PAGE fields rather than guessing, and when a template's sample text contradicts its own styles it says so in `warnings`. Templates are never committed here; only the names are known.

<details>
<summary>A minimal profile of your own</summary>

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

Every key with its default is in [`profiles/default.yaml`](profiles/default.yaml).
</details>

## Try it on the sample

```bash
git clone https://github.com/zhouzhq2021/latex-to-word && cd latex-to-word
node bin/cli.mjs export examples/paper/main.tex --profile mdpi -o paper.docx --report md
```

`examples/paper/main.tex` uses `\ce`, `\qty`, `booktabs`, `\ref`, a numbered equation and authblk-style authors. Open `paper.docx`: it is the picture at the top of this page.

## What it handles

| Area | LaTeX | Markdown |
|---|---|---|
| Structure | `\input`/`\include`, comments, `\graphicspath`, custom macros, `\tableofcontents` → Word TOC field | front matter, `toc: true` |
| Title block | `\title`, `\author[marks]`, `\affil`, `\date`, abstract, keywords, `\thanks`; `titleBlock.anonymous` for review | YAML `title`, `author`, `date`, `abstract`, `keywords` |
| Math | simple inline → text with real scripts; the rest → OMML; numbered equations right-aligned with bookmarks | same |
| Chemistry / units | `\ce`, `\pu`, `\qty`, `\SI`, `\num`, `\unit`, `\DeclareSIUnit` | raw `\ce{}`/`\qty{}` |
| Cross-references | `\ref`, `\eqref`, `\autoref`, `\cref`, `\pageref`; `xr-hyper` across documents; `fields` mode = live Word REF fields | — |
| Citations | `.bbl` from natbib **or** biblatex, `[n]` linked to the list; `.bib` + CSL via pandoc | `[@key]` |
| Figures | path and extension resolution, PDF/EPS → PNG (cached), width capped, caption bound | same |
| Tables | booktabs three-line (or grid), header repeat, rows never split, width fit | pipe tables |
| Layout | page setup, line numbers, page numbers, spacing, headings, captions, references | same |

## How it works

```
input (.md | .tex project)
  │ preflight: \input, comments, preamble, .aux/.bbl, figures
  ├─ pass 1: pandoc -t json ──► AST transforms (meaning: math, refs, cites, floats)
  ├─ pass 2: pandoc -f json -t docx --reference-doc (built at run time from the profile)
  └─ OOXML post-processing (layout: styles, tables, equations, sections) ──► .docx + report
```

Meaning is decided on pandoc's JSON AST, so Markdown and LaTeX converge on the same shapes; layout is applied afterwards on the OOXML by style id, driven entirely by the profile. The package is rewritten with a pure-JS zip writer that leaves untouched parts byte-identical. Runtime dependencies: Node and pandoc. Nothing else.

## Use it from an agent

`skills/latex-to-word` follows the [agentskills.io](https://agentskills.io) specification — Claude Code, ZCode and similar agents can run the whole workflow (triage → export → read the report → verify → deliver) from a sentence.

```bash
npx -y skills add zhouzhq2021/latex-to-word
# or by hand
mkdir -p ~/.agents/skills && ln -s "$(pwd)/skills/latex-to-word" ~/.agents/skills/latex-to-word
```

## Stars

[![Star History Chart](https://api.star-history.com/svg?repos=zhouzhq2021/latex-to-word&type=Date)](https://www.star-history.com/#zhouzhq2021/latex-to-word&Date)

The project is new — if it saved you a day, a star is what tells other people it exists.

## Community

Questions and showcase posts: [Discussions](https://github.com/zhouzhq2021/latex-to-word/discussions). Bugs and journal-profile requests: [Issues](https://github.com/zhouzhq2021/latex-to-word/issues) (there is a form for each). Security: [SECURITY.md](SECURITY.md). Everything runs locally — manuscripts never leave your machine.

## Limitations

- Not for beamer, TikZ-only figures, or reproducing a two-column camera-ready (CVPR, ACL final): those stay in LaTeX; the `neurips` and `acl` profiles are for review copies.
- Exact numbers need one prior LaTeX run (`.aux`); otherwise they are counted from the source, which can differ for `\include`-only builds.
- Equation numbers use Word's `eqArr`; LibreOffice renders it less faithfully (`--set equations.numbers=inline` if you work there).
- A journal profile is the publisher's stated format, not every journal's exception — check the *Guide for Authors*.

## Development

```bash
git clone https://github.com/zhouzhq2021/latex-to-word && cd latex-to-word
npm test          # 41 tests: unit + synthetic end-to-end (needs pandoc)
npm run check     # syntax, skill conventions, unit tests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md). The preview image is regenerated with `python3 scripts/make-preview.py <exported.docx>` from the real export of `examples/paper`.

## License

[MIT](LICENSE)
