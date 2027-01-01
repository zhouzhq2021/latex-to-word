# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[SemVer](https://semver.org/).

## [Unreleased]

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
