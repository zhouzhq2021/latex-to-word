---
name: Bug report
about: Something converted wrongly, crashed, or produced a broken .docx
title: "[Bug] "
labels: bug
body:
  - type: markdown
    attributes:
      value: |
        Thanks for the report. Please **do not paste unpublished manuscript content** — a minimal synthetic example that reproduces the problem is far more useful and keeps your paper private.
  - type: input
    id: version
    attributes:
      label: latex-to-word version
      description: "`latex-to-word version`"
      placeholder: 0.1.3
    validations:
      required: true
  - type: input
    id: pandoc
    attributes:
      label: pandoc version
      description: "`pandoc --version | head -1` (≥ 3.0)"
      placeholder: 3.6.4
    validations:
      required: true
  - type: dropdown
    id: os
    attributes:
      label: OS
      options: [Linux, macOS, Windows (WSL), Windows]
    validations:
      required: true
  - type: textarea
    id: input
    attributes:
      label: Minimal input
      description: The smallest `.tex`/`.md` that shows the problem. Synthetic, please.
      render: latex
    validations:
      required: true
  - type: textarea
    id: command
    attributes:
      label: Command and profile
      render: shell
      placeholder: latex-to-word export main.tex --profile spj -o out.docx
    validations:
      required: true
  - type: textarea
    id: expected
    attributes:
      label: What happened vs. what you expected
      description: Paste the relevant lines of the report / `latex-to-word audit out.docx`.
    validations:
      required: true
