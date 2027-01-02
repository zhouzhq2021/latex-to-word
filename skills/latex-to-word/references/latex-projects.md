# LaTeX projects

## What is flattened

- `\input{…}` / `\include{…}` recursively (also inside the preamble, so
  `\input{sections/author_names}` works). Missing files are reported.
- `\IfFileExists{file}{then}{else}` conditionals are evaluated relative to the
  project directory before scanning `\externaldocument`, `\input`, or `\figdir`.
- `%` comments (outside verbatim), `comment` environments.
- `\graphicspath{{figs/}}` and `\newcommand{\figdir}{…}` for image lookup;
  `\DeclareSIUnit\rpm{rpm}` custom units; bibliography commands.
- Macros from the preamble (`\newcommand`, `\DeclareMathOperator`, `\def`)
  are kept for pandoc.
- `\input{…aux}` / `…bbl` are not inlined: `.aux` content feeds the number
  lookup, a `.bbl` feeds the bibliography.

## Title block

`\title`, `\author[marks]{Name}` (several `\author`s, or `\and` inside one;
marks sit after the name), `\affil[marks]{…}` or `\begin{affiliations}` /
`\begin{affiliation}` environments (split on `\\`, `\\[len]`, `\par`, or blank
lines), `\date{}`, `abstract`, and `\keywords{…}` or `keywords` /
`IEEEkeywords` environments are extracted and rebuilt as Title / Author /
Affiliation / Date / AbstractTitle / Abstract / Keywords paragraphs in that
order. `\thanks{}` becomes a footnote on the author. `\maketitle` is removed.

Journal-specific paragraphs, divs, or unnumbered sections that follow
`\maketitle` (a running head, "Short Title: …") can be dropped with
`--set titleBlock.drop.0="^Short Title:"` (alias `titleBlock.dropPatterns`);
the `spj` profile drops `Short Title:`, `Running Title:`, and `Running Head:`
by default. Recognized summary environments (`teaser`, `highlights`,
`keypoints`, `graphicalabstract`, `tocentry`) are styled with `Abstract`
unless dropped.

## Numbers: .aux

Looked up next to the main file and in `build/`; `\externaldocument[SI-]{…}`
targets (xr-hyper) are read with their prefix, so `Figure~\ref{SI-fig:1}`
resolves to the SI's number. `\@input{part.aux}` (from `\include`) is
followed. `\newlabel` values nest braces (captions with math) and are parsed
with a balanced scan. Without an `.aux`, figures, tables, equations and
sections are counted in document order and the report says so. An `.aux`
older than the sources triggers a warning.

## Bibliography: .bbl

A non-empty `.bbl` next to the main file or in `build/` is used automatically,
or pass `--bib file.bbl`. If a document declares a bibliography and has no own
`.bbl`, an `\externaldocument` target's `.bbl` is checked as a fallback.
Supporting Information documents that only import citation numbers via
`\input{main_bibcites.aux}` resolve inline `[n]` (folded as `[1–3, 5]`)
without duplicating the reference list or emitting dangling links.
natbib/bibtex `.bbl` entries are parsed by pandoc (journal formatting
preserved); biblatex/biber 3.x `.bbl` entries are formatted with a generic
numeric style (including `\verb{doi}` / `\verb{url}`) — for a journal-exact
style use `--bib refs.bib --csl style.csl` (pandoc's citeproc). Citation
numbers come from the `.aux` (`\bibcite`, `\abx@aux@number`) when present, else
from the printed order. Each `[n]` links to its entry when a reference list is
emitted.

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
