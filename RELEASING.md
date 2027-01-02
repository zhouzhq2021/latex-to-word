# Releasing

A release is one commit and one tag; everything else runs by itself.

## Checklist

1. **Every change is on `main` and CI is green.** One push per change — a
   red push emails every watcher.
2. **`CHANGELOG.md`** has an entry under *Unreleased* for everything a user
   will notice. Read it once as a user: no internal jargon, no claims that
   were not verified.
3. **Versions line up.** `package.json` and `skills/latex-to-word/SKILL.md`
   carry the same `version`; `npm run check` enforces the skill, a test
   enforces the CLI banner.

## Cut the release

```bash
npm run check && npm test                     # both green, locally
# edit CHANGELOG.md: "## [Unreleased]" → "## [x.y.z] - YYYY-MM-DD" (+ a fresh empty Unreleased)
# edit package.json + skills/latex-to-word/SKILL.md: version → x.y.z
git commit -am "x.y.z: <one-line summary>"
git tag -a vx.y.z -m "latex-to-word x.y.z"
git push origin main vx.y.z                  # one push: CI and Release both trigger from it
```

The **Release** workflow then runs the tests again, publishes with
provenance, waits until npm actually serves the tarball, and installs the
published package in a clean directory to run a real export. When the run
is green, a user can `npm i -g latex-to-word` and get exactly this commit.
If the wait step fails, npm is slow — re-run the job, do not re-publish.

## After the workflow is green

```bash
gh release create vx.y.z --title "vx.y.z — <summary>" --notes-file <(sed -n '/## \[x.y.z\]/,/^## \[/p' CHANGELOG.md | sed '$d') --latest
```

That is the whole release. Announce from `~/latex-to-word-announce.md`.

## SemVer, practically

- **patch**: fixes, profile corrections, anything where a user would not
  have to change a command.
- **minor**: new profiles, new profile keys with defaults, new flags.
- **major**: removing or renaming a flag, a profile key, or changing what an
  existing profile produces by default.

## If something has to be unpublished or a tag moved

Never force-push a tag. npm keeps every version; publish a fix as the next
patch instead. If a version truly must go (a leaked secret, a broken
install), `npm deprecate latex-to-word@x.y.z "use x.y.(z+1)"` first — that
keeps the registry consistent — and only then unpublish, within npm's
policy window.

## The full history

`main` is squashed to one commit per release. The unsquashed history up to
0.3.0 lives on `archive/full-history-before-squash`; the npm provenance of
versions 0.1.0–0.3.0 refers to those commits, so the branch stays.

## Housekeeping that is not a release

- A new journal profile: add `profiles/<name>.yaml` with its source in the
  header, register it in `CLASS_TO_PROFILE` if a document class should map
  to it, add the row to the README tables (both languages) and
  `skills/latex-to-word/references/profiles.md`, and add the name to the
  test that lists bundled profiles.
- A publisher's Word template was checked: update the aliases in
  `src/docx/distill.mjs` and add a synthetic fixture in
  `tests/unit/distill.test.mjs` — never commit the template.
- The preview image: `node bin/cli.mjs export examples/paper/main.tex -o /tmp/p.docx --profile spj &&
  python3 scripts/make-preview.py /tmp/p.docx` (needs Pillow; look at the
  result before committing it).
