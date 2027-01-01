# LaTeX projects

## What is flattened

- `\input{…}` / `\include{…}` recursively (also inside the preamble, so
  `\input{sections/author_names}` works). Missing files are reported.
- `%` comments (outside verbatim), `comment` environments.
- `\graphicspath{{figs/}}` and `\newcommand{\figdir}{…}` for image lookup;
  `\DeclareSIUnit\rpm{rpm}` custom units; bibliography commands.
- Macros from the preamble (`\newcommand`, `\DeclareMathOperator`, `\def`)
  are kept for pandoc.
- `\input{…aux}` / `…bbl` are not inlined: `.aux` content feeds the number
  lookup, a `.bbl` feeds the bibliography.

## Title block

`\title`, `\author[marks]{Name}` (several `\author`s, or `\and` inside one),
`\affil[marks]{…}`, `\date{}`, `abstract` and `keywords` / `IEEEkeywords`
environments are extracted and rebuilt as Title / Author / Affiliation / Date /
AbstractTitle / Abstract / Keywords paragraphs in that order. `\thanks{}`
becomes a footnote on the author. `\maketitle` is removed.

Journal-specific paragraphs that follow `\maketitle` (a running head, "Short
Title: …") are body paragraphs; drop them with `--set titleBlock.drop.0="^Short Title:"`
(see the schema) or edit them in Word.

## Numbers: .aux

Looked up next to the main file and in `build/`; `\externaldocument[SI-]{…}`
targets (xr-hyper) are read with their prefix, so `Figure~\ref{SI-fig:1}`
resolves to the SI's number. `\@input{part.aux}` (from `\include`) is
followed. `\newlabel` values nest braces (captions with math) and are parsed
with a balanced scan. Without an `.aux`, figures, tables, equations and
sections are counted in document order and the report says so. An `.aux`
older than the sources triggers a warning.

## Bibliography: .bbl

A `.bbl` next to the main file or in `build/` is used automatically, or pass
`--bib file.bbl`. natbib/bibtex `.bbl` entries are parsed by pandoc (journal
formatting preserved); biblatex `.bbl` entries are formatted with a generic
numeric style — for a journal-exact style use `--bib refs.bib --csl style.csl`
(pandoc's citeproc). Citation numbers come from the `.aux` (`\bibcite`,
`\abx@aux@number`) when present, else from the printed order. Each `[n]` links
to its entry.

## Math, chemistry, units

- `\ce{…}`, `\pu{…}` (mhchem) → TeX inside math, text in prose.
- `\qty`, `\SI`, `\num`, `\unit` (siunitx) → TeX, with `\DeclareSIUnit` units.
- Simple inline math becomes text with real super/subscripts (`10^{-3}`,
  `R_{\mathrm{wp}}`, `25^{\circ}C`, `\mathrm{eV\,atom^{-1}}`); anything with
  fractions, sums, matrices, cases stays an OMML equation.
- Numbered environments (`equation`, `align`, `gather`, …) get the number from
  `\tag` or the `.aux`, else a counter; numbers sit right-aligned in Word
  (`eqArr`), `equations.numbers: table` uses a borderless 3-column table
  instead. Every labelled equation gets a bookmark, so `\eqref` links work.
- `\label` inside math is dropped from the TeX and recorded; `\ref` inside
  math becomes a link.

## Cross-references

`\ref`, `\eqref`, `\autoref`, `\cref`, `\pageref` → the number, or
`Fig. n` / `Table n` / `Eq. (n)` for the labelled forms (names in
`crossrefs.*`; `\figurename` from the preamble wins). `crossrefs.mode:
fields` writes live Word REF/PAGEREF fields (Word refreshes them on open).
