# Verification

Deliver only after these checks. Everything structural is covered by
`l2w.sh audit file.docx` (XML well-formed, relationships, content types,
balanced fields, unique bookmarks, internal links with targets, leftover TeX
or `[@key]`/`??`, oversized images, empty captions).

## Structural (always)

1. `audit` reports 0 errors. Warnings are read and either fixed or mentioned
   to the user.
2. The export report has no `unresolved reference` / `citation … not in the
   bibliography` lines, or the user knows why (no `.aux`, missing `.bbl`).
3. `images: N` in the report equals the number of figures in the source;
   `image not found` is absent.
4. Equation counts: `display equations numbered` equals the number of
   numbered environments in the source.

## Visual (when LibreOffice or Word is available)

Render to PDF and look at:

- **First page**: title, authors with affiliation marks, affiliations,
  abstract heading, keywords — in that order, each on its own style.
- **One figure**: within the text width, centred, caption below, caption kept
  with the figure (no page break between them).
- **One table**: three-line rules (top, under header, bottom), header repeated
  when the table breaks across pages, no row split in two, caption above.
- **One numbered equation**: centred, number flush right on the same line.
- **Line numbers** down the left margin (when the profile has them) and the
  page number in the footer.
- **References**: `[n]` in text matches the entry numbers; links jump.
- **TOC** (if any): shows headings; the reader may ask to update fields.

## In Word, tell the user to check

- Right-click the TOC → *Update Field* if the document has a TOC.
- Long tables: header rows repeat; rows do not split.
- Equations numbered with `eqArr`: numbers align at the right margin.
- Captions: figure/table callouts bold where the profile asks.

## Report what you did

Deliver with: the `.docx` path, the profile and overrides used, counts from
the report (figures, tables, equations, references), and anything the user
must verify manually. Never claim visual verification you did not perform.
