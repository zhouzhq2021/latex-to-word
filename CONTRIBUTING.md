# Contributing

Thanks for helping. The project is small on purpose — Node and pandoc are the
only runtime dependencies — so please keep it that way.

## Setup

```bash
git clone https://github.com/zhouzhq2021/latex-to-word
cd latex-to-word
npm test          # unit + end-to-end tests (needs pandoc ≥ 3.0)
npm run check     # syntax, skill conventions, unit tests
```

There is nothing to install: the package has no dependencies.

## Where things live

| Path | Role |
|---|---|
| `src/ast/` | pandoc JSON AST transforms (meaning): math, chemistry, units, cross-references, citations, LaTeX pre-processing, images |
| `src/docx/` | OOXML post-processing (layout): package, XML DOM, styles, tables, equations, sections, typography |
| `src/profile/` | profile schema: defaults, deep merge, validation, compilation |
| `profiles/` | bundled YAML profiles |
| `skills/latex-to-word/` | the Agent Skill |
| `tests/unit`, `tests/e2e` | `node:test` suites; e2e builds synthetic documents at run time |

Rule of thumb: anything that changes *what the document says* belongs in the
AST stage; anything that changes *how it looks* belongs in the OOXML stage and
must be driven by a profile key.

## Ground rules

- **Never commit manuscript content.** Tests use synthetic fixtures only.
  Real papers stay on your machine; if you need a case for a bug report, write
  the smallest made-up example that reproduces it.
- **Add a test for every fix.** Unit tests run without pandoc; mark a test
  `{ skip: findPandoc() ? false : "pandoc is not installed" }` if it needs it.
- **Keep `profiles/default.yaml` in sync with `DEFAULT_PROFILE`** — a test
  checks that every default is documented there.
- **Keep `SKILL.md` under 500 lines** and put details in `references/`.
- Update `CHANGELOG.md` under *Unreleased*.

## Releasing

Maintainers cut a release with one commit and one tag; the Release workflow
tests, publishes with provenance, waits for npm to serve the tarball and
smoke-installs the result. The steps are in [RELEASING.md](RELEASING.md).

## Pull requests

Fork, create a branch, commit with a short imperative message, and open the
pull request against `main`. CI runs on Ubuntu, macOS and Windows with Node
20/22/24. By contributing you agree that your contributions are licensed under
the MIT License.
