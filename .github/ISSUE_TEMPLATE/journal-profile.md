---
name: Journal profile request
about: Ask for a bundled profile for a journal, or share one you distilled
title: "[Journal] "
labels: journal-profile
body:
  - type: input
    id: journal
    attributes:
      label: Journal
      placeholder: Energy Material Advances
    validations:
      required: true
  - type: input
    id: guide
    attributes:
      label: Link to the author guidelines (Word format section)
    validations:
      required: true
  - type: textarea
    id: requirements
    attributes:
      label: Format requirements
      description: Page size, margins, font and size, spacing, line numbers, headings, captions, references — as the guide states them.
    validations:
      required: true
  - type: textarea
    id: distilled
    attributes:
      label: Output of `latex-to-word profile from-docx template.docx`
      description: If the journal has a Word template, paste what the distiller reads from it (no template content, only the YAML).
      render: yaml
