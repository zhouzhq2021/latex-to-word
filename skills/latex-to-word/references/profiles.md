# Profiles

A profile is YAML describing one output style. Bundled: `default`, `spj`,
`single`, `zh-thesis`. Every key with its default is listed in
`profiles/default.yaml` at the repository root (`latex-to-word profiles default`
prints it).

## Choosing

| Situation | Profile |
|---|---|
| Generic journal manuscript: Times 12 pt, double spaced, line numbers, page numbers | `default` |
| Science Partner Journals (EMA, Biomaterials Research, …): Letter, 1.25 in margins, Times 11 pt, bold figure callouts | `spj` |
| Single-spaced report | `single` |
| Chinese thesis skeleton (CJK fonts, 2-char indent) | `zh-thesis` |
| A journal with a Word template | `profile from-docx template.docx --out journal.yaml` or `--reference-doc template.docx` |

`--reference-doc` distills fonts, sizes, spacing and page setup from the
template and merges them over the chosen profile (the template wins where it
says something).

## Structure

```yaml
inherits: default          # deep-merge over a bundled profile
page:       { size: a4, margins: { left: 2cm, right: 2cm, top: 2.5cm, bottom: 2.5cm } }
lineNumbering: continuous  # continuous | perPage | none
pageNumbers: { enabled: true, position: footer, align: center, size: 10pt }
fonts:      { latin: Times New Roman, eastAsia: null, size: 12pt, math: Cambria Math, code: Consolas }
paragraph:  { line: 2.0, before: 0pt, after: 0pt, align: left, firstLineIndent: 0pt }
headings:
  numbered: false          # prefix "1.2 " to headings
  blankBefore: [1, 2]      # levels that get an empty paragraph in front
  1: { size: 14pt, bold: true, align: left, before: 12pt, after: 6pt }
title:      { size: 16pt, bold: true, align: center }
titleBlock: { abstractTitle: Abstract, keywordsLabel: "Keywords:", drop: [] } # alias: dropPatterns
toc:        { depth: 3, title: null }
captions:   { size: 10pt, align: left, figurePosition: below, tablePosition: above, patterns: { figure: "...", table: "..." } }
figures:    { maxWidth: textWidth, align: center, keepWithCaption: true }
tables:     { style: three-line, size: 10pt, widths: fit, repeatHeader: true, cantSplit: true }
equations:  { numbers: eqarr, numberFormat: "({n})", align: center }   # eqarr | table | inline | none
math:       { inline: flatten, blackboard: letter }                     # flatten | omml
citations:  { superscript: false, max: 400 }
callouts:   [ { pattern: "(\\bFigure )(\\d+)", style: bold, scope: body } ]
references: { headingPattern: "^(References|REFERENCES)$", hangingIndent: 0pt }
typography: { nbsp: keep, thinSpace: keep, shortMinusBeforeDigits: false, degreeFromCircle: true }
crossrefs:  { mode: static, figure: "Fig.", table: "Table", equation: "({n})", section: "Section {n}" }
```

Lengths take units (`1.25in`, `2cm`, `10pt`); a bare number is twips. Line
spacing is a multiple (`2.0`) or `exact 12pt`.

## Anonymous review copies

`titleBlock.anonymous: true` (built into `neurips` and `acl`) omits the author,
affiliation and date paragraphs. For any other profile:
`--set titleBlock.anonymous=true`.

## Auto-detection

`--profile` defaults to `auto`: the class or front-matter `journal:` is matched
against the bundled names and a table of publisher classes (`elsarticle`/`cas_*`
→ elsevier, `sn-jnl`/`sn-*` → nature, `science` → science, `achemso` → acs,
`Definitions_mdpi` → mdpi, `neurips_*`/`iclr*`/`icml*` → neurips,
`acl`/`emnlp*`/`naacl*` → acl). Conference classes are matched by prefix, so
`neurips_2027` works next year. Unknown classes fall back to `default` and the
log says so.

## Overrides

`--set key=value` (repeatable) overrides one dotted path; values are parsed as
YAML scalars, so `--set tables.style=grid`, `--set page.margins.left=2cm`,
`--set equations.numbers=none` all work. For anything with more than two or
three overrides, write a profile file that `inherits` the bundled one.

## Publisher templates at a glance

| Publisher | Running text | Section headings | Figure legend / table title | References | Notes |
|---|---|---|---|---|---|
| Science Partner Journals (`spj` profile) | `Paragraph` (0.5 in first-line indent) | `Head`, `Level2Head`, `Subhead` | `Legend` / `TableTitle` | `Referencesandnotes` | Letter, 0.56/1.38 in margins, continuous line numbers, footer page number; double spacing comes from the guide, not the style |
| MDPI (`mdpi` profile) | `MainText` | `Head1`/`Head2` | `Legend` / `TableCaption` + `TableBody` (8 pt Arial) | `Literature` | A4, 2.5 cm margins, no line numbers, page number inherited from an earlier section |
| Springer Nature | `Body Text` / `Text Body` | `Heading 1`… | `Caption` | `Bibliography` | `--reference-doc` |
| Elsevier (elsarticle) | `Body Text` or Normal | `Heading 1`… | `Caption` | `Bibliography` | `--reference-doc`; front matter often uses direct formatting |
| American Chemical Society | `Body` / `BodyText` | `Heading 1`… | `Figure` / `Table` | `Reference` | `acs` profile (Fast Format: Letter, double spaced, line numbers, superscript cites) |
| NeurIPS / ICLR / ICML (review copy) | — (single column LaTeX) | — | — | — | `neurips` profile: Letter, 10 pt, 1.5 spacing, line numbers, **anonymous** (`titleBlock.anonymous`) |
| ACL / EMNLP / NAACL (review copy) | — | — | — | — | `acl` profile: A4, 11 pt, 1.5 spacing, line numbers, **anonymous** |
| Generic / unknown | Normal | `Heading N` | `Caption` | `Bibliography` | `default` profile |

Conference camera-ready layouts (CVPR, ACL final: two columns) are **not**
reproduced in Word — say so and point the user to the official LaTeX style
files. The `neurips`/`acl` profiles are for review copies and co-author
annotation only.

`profile from-docx` reads these names, the title block (authors, affiliations,
abstract, keywords), table text size, page geometry, line numbering and whether
a footer carries a PAGE field. What the template says nowhere (a title style
that only inherits Normal's size) is filled from the formatting of the
template's own paragraphs, and anything that contradicts a style is listed in
the profile's `warnings` — read them, confirm against the journal's guide, and
set the value explicitly.

## Journal templates

`profile from-docx journal-template.docx --out journal.yaml` reads Normal /
Body Text (`Main Text`, `Base_Text`), Title, Heading 1–6 (`Head 1`,
`Level1Head`, `outlineLvl`), Caption (`Legend`, `TableTitle`), References
(`Bibliography`, `Literature`), footnotes, page size (`letter`, `a4`, …) and
margins, line spacing, and line numbering from the template (following
`<w:basedOn>` inheritance) and writes a profile. Review the YAML before using
it: a template's placeholder text is ignored, and multi-column or cover-page
`titlePg` flags are cleared when applying `--reference-doc`.

`crossrefs.mode: fields` emits Word `REF` / `PAGEREF` fields targeting
Word-valid bookmarks (`l2w_num_*` / `l2w_pg_*`), keeping prefixes like `Fig. `
and `(` `)` outside the field so pressing F9 updates only the number. For
numbered equation `REF` fields, pair it with `equations.numbers: table`; for
section `REF` fields, pair it with `headings.numbered: true`.
