# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[SemVer](https://semver.org/).

## [Unreleased]

## [0.4.0] - 2027-01-03

### Added

- Bundled `acs` (American Chemical Society, Fast Format: US Letter, double
  spaced, line numbers, superscript citations) and two review-copy profiles
  for CCF-A machine-learning venues — `neurips` (NeurIPS / ICLR / ICML) and
  `acl` (ACL / EMNLP / NAACL): single column, line numbers, anonymous. The
  two-column camera-ready layouts (CVPR, ACL final) are not reproduced in Word.
- `titleBlock.anonymous: true` omits the author, affiliation and date
  paragraphs; on by default in `neurips` and `acl`.
- Conference document classes are matched by prefix, so `neurips_2027` and
  `iclr2027_conference` resolve without a table update every year.

### Changed

- `docs/preview.png` is rendered at 2560 × 1280 from the real export of
  `examples/paper` (`scripts/make-preview.py`), replacing the low-resolution
  PostScript drawing.
- README (EN/ZH) rewritten around a measured comparison against plain pandoc
  on the same file, an explicit statement of what differs, a competitor table
  that claims only verified facts, and a star-history chart.

## [0.3.0] - 2027-01-02

### Added

- Bundled `elsevier`, `nature` (Springer Nature) and `science` (AAAS)
  profiles, written from the publishers' instructions and with the source
  noted in each profile header. `science` is single-spaced on US Letter —
  AAAS asks for single spacing in initial manuscripts — and `nature` follows
  the Springer Nature template (double spaced, continuous line numbers).
- **Journal auto-detection.** `--profile` now defaults to `auto`: the profile
  is chosen from the LaTeX class (`elsarticle`/`cas_*` → elsevier,
  `sn-jnl`/`sn-*` → nature, `science` → science, `Definitions_mdpi` → mdpi)
  or a `journal:` key in Markdown front matter, else `default`. `latex-to-word
  export main.tex` is the whole command; `--journal` is an alias of
  `--profile`.
- `profile from-docx` / `--reference-doc` know the Elsevier (`Front/Title`,
  `Author`, `Address`, `Body Text`) and Springer Nature (`Text Body`,
  `Author names`, `Figure legend`) style names.

### Changed

- README quick start is one command; the journal-profile table lists all
  eight bundled profiles with what each sets and where it comes from.

## [0.2.0] - 2027-01-02

### Added

- Bundled `mdpi` profile (A4, 2.5 cm margins, double spaced, 8 pt Arial tables,
  no line numbers).
- `profile from-docx` / `--reference-doc` understand the style names real
  publisher templates use — Science Partner Journals (`Paragraph`, `Head`,
  `Level2Head`, `Legend`, `Tabletext`, `Referencesandnotes`, `SX-Title`), MDPI
  (`MainText`, `Head1`/`Head2`, `Literature`, `TableBody`), Springer Nature and
  Elsevier variants — and now also extract the title block (authors,
  affiliations, abstract, keywords), table text size, body first-line indent
  and table cell text size.
- When the template's own sample paragraphs contradict its styles (MDPI's body
  paragraphs are 1.5-spaced while the style says double), the style wins and
  the contradiction is reported in the profile's `warnings`.
- Direct formatting on the template's title and headings fills in sizes the
  styles leave to Normal (MDPI's `Title1` carries no size; its title runs are
  16 pt).

### Fixed

- Page numbers were reported missing for templates whose last section inherits
  the footer of an earlier one (MDPI), and a running head without a PAGE field
  was taken for a page number.
- The CJK fallback font from a template's `docDefaults` (`MS Mincho`) was
  reported as the journal's East Asian font.
- `OpcPackage` wrote untouched *stored* zip entries with the deflate method,
  which corrupts the archive when a template contains stored parts.

## [0.1.3] - 2027-01-02

### Fixed

- `latex-to-word version` and the help banner reported 0.1.1 on the 0.1.2
  package: the version was hard-coded in `src/cli.mjs`. It is now read from
  `package.json`, the skill's `version` follows it, and a test guards both.

## [0.1.2] - 2027-01-02

### Fixed

- Internal cross-reference links with pandoc ≥ 3.15 (what Chocolatey and most
  current package managers install). From 3.15 on, pandoc's docx writer hashes
  the bookmark names it derives from element ids and hashes link targets with
  a different input, so every `\ref`/`\eqref` link produced by the writer
  pointed at a bookmark that did not exist. All internal links, their target
  bookmarks (headings, figure and table captions) and the `fields`-mode
  number bookmarks are now written directly as OOXML under the label's own
  name, independent of the pandoc version.
- Headings without an explicit id get a stable `sec-1`, `sec-1-2` id instead of
  a per-run hash, so bookmarks, TOC entries and REF fields survive re-exports.

## [0.1.1] - 2027-01-02

### Added

- `examples/paper`: publication-style Arrhenius plot figure, richer showcase
  manuscript (`\keywords`, OMML fraction/sum equation, three-line table), and
  `main.bbl` references; `scripts/make-preview.mjs` and `docs/preview.png`
  side-by-side preview banner for README and GitHub Social preview.
- Support for `\keywords{...}` / `\keyword{...}` commands in addition to
  keyword environments, and `\IfFileExists{file}{then}{else}` conditional
  resolution in LaTeX preflight.
- `titleBlock.dropPatterns` accepted as an alias for `titleBlock.drop`; `spj`
  profile now drops `Short Title:`, `Running Title:`, and `Running Head:` by
  default; pre-body summary environments (`teaser`, `highlights`, `keypoints`,
  `graphicalabstract`, `tocentry`) render in the `Abstract` style and can be
  matched by `titleBlock.drop`.
- Aux-only shared citation resolution (`citationsFromAux`) for Supporting
  Information documents that import `main_bibcites.aux` without their own
  `.bbl`; non-empty `.bbl` discovery and fallback to `\externaldocument`
  target `.bbl` when needed; consecutive numeric citations folded with
  en-dashes (`[1–3, 5]`).
- `audit` now validates `bookmarkStart` integer `w:id` uniqueness, matching
  `bookmarkEnd` tags, and `REF`/`PAGEREF` Word bookmark names and targets.

### Fixed

- Author affiliation marks now appear after the author's name instead of before
  it; `\begin{affiliations}` splits on `\\[len]`, `\\*`, `\par`, and blank
  lines without leaking optional spacing arguments.
- `\dag`, `\ddag`, and escaped script symbols (`$^{\#}$`, `$^{1,2,\dag}$`)
  now flatten into real Word superscripts instead of remaining equation objects.
- `readAux` no longer mistakes biblatex `\abx@aux@cite{refsection}{key}`'s
  first argument (`0`) for a citation number; parses nested natbib `\bibcite`
  entries; `mergeAux` never prefixes citation keys with `xr-hyper` prefixes.
- `parseBiblatex` now handles Biber 3.x 4-level nested `\name` groups,
  `key={value}` fields, `\verb{doi}`/`\verb{url}` blocks, and `\bibrangedash` /
  `\bibinitperiod` / `\bibinitdelim`.
- `applyEquations` assigns monotonic integer bookmark `w:id`s instead of
  `NaN` on prefixed equation numbers (`S1`, `S2`, …), and `postProcess`
  deduplicates duplicate `bookmarkStart`/`bookmarkEnd` pairs emitted by pandoc
  when a LaTeX table carries multiple `\label` commands.
- `distillProfile` now reads `<w:sz w:val="..."/>` properly, follows
  `<w:basedOn>` inheritance, detects `Main Text` / `Head 1` / `Level1Head` /
  `Legend` / `References` / `Title` style aliases, matches standard page sizes
  (`letter`, `a4`, …), and formats quarter-inch margins cleanly;
  `applySections` clears inherited `titlePg` and `cols` from templates.
- `crossrefs.mode: fields` now emits Word-valid bookmark names
  (`l2w_num_*` / `l2w_pg_*`), fixes Pandoc `Span` attribute shape, preserves
  `Fig. ` / `(` `)` prefixes outside `REF` fields, bookmarks LaTeX captions
  without printed numbers, bookmarks bare numbers in `table`-mode equations and
  numbered headings, and handles `PAGEREF` targets.

## [0.1.0] - 2027-01-01

### Added

- First public release of the engine, CLI (`latex-to-word` / `l2w`), bundled
  profiles (`default`, `spj`, `single`, `zh-thesis`) and the Agent Skill.
- LaTeX project input: `\input`/`\include`, comment stripping, preamble scan
  (`\graphicspath`, `\DeclareSIUnit`, bibliography, `xr-hyper`
  `\externaldocument`), `.aux` numbers with nested-brace `\newlabel` support
  and `\@input` following, `.bbl` bibliographies (natbib and biblatex).
- Title block rebuilt from `\title`, `\author[marks]`, `\affil`, `\date`,
  abstract and keyword environments; Markdown front matter uses the same
  block. Profile section `titleBlock`, plus `toc`.
- Markdown input with YAML front matter, pipe tables, raw `\ce`/`\qty`.
- Math: simple inline formulas flattened to text with real scripts; others
  stay native OMML; numbered display equations get Word-native right-aligned
  numbers and bookmarks; mhchem and siunitx expansion.
- Cross-references resolved from the `.aux` or counted from the source;
  `fields` mode writes live Word REF fields.
- OOXML post-processing by style id: page setup, line numbers, page numbers,
  headings, captions, three-line tables, figure sizing, typography.
- `inspect`, `audit`, `profiles`, `profile from-docx`, `doctor` commands;
  text/markdown/JSON reports.
