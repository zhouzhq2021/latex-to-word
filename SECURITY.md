# Security policy

`latex-to-word` runs entirely on your machine: it reads the project you point
it at, calls the local `pandoc`, and writes the `.docx` next to it. It has no
runtime dependencies, makes no network requests, and sends nothing anywhere.
Manuscripts never leave the computer they are converted on.

Please report vulnerabilities privately.

## Reporting a vulnerability

Open a private report at
[github.com/zhouzhq2021/latex-to-word/security/advisories/new](https://github.com/zhouzhq2021/latex-to-word/security/advisories/new),
or email the maintainer. Please do not open a public issue for a vulnerability.

You can expect an initial reply within a week. If a fix is warranted it ships in
a patch release and the reporter is credited in `CHANGELOG.md` unless they prefer
otherwise.

## What counts

- Ways `latex-to-word` could write outside the output path or overwrite a file
  it was not asked to (path handling in `--output`, `--reference-doc`,
  `\input`/`\include` resolution, image paths).
- Crashes or resource exhaustion on a crafted `.tex`/`.md`/`.docx` input.
- anything in the zip/XML readers (`src/docx/package.mjs`, `src/docx/xml.mjs`)
  that could be triggered by a malicious template `.docx`.

Not in scope: the output `.docx` faithfully reproducing the input — it is
supposed to.
