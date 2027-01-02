# Math and chemistry

## What becomes text, what stays an equation

The flattener turns inline math into runs with real super/subscripts when
that is lossless. It handles: letters, Greek and symbols, numbers,
`\mathrm` / `\text` / `\operatorname` / `\mathbf` / `\mathit` / `\mathbb`,
scripts (`x_i`, `10^{-3}`, nested `m^{a}_{t,i}`, `^{\#}`, `\dag`, `\ddag`),
`\,` thin spaces, binary operators (`=`, `+`, `\times`, `\le`), `\circ`
(degree on the baseline). Everything else — `\mathcal`, `\mathfrak`, `\frac`,
`\sqrt`, `\sum`, `\int`, `\begin{cases}`, matrices, `\big` delimiters with
tall content — stays a native OMML equation so Word treats it as math.

Profile knobs:

- `math.inline: flatten | omml` — flatten simple inline math to text (default)
  or keep every inline formula as an equation.
- `math.blackboard: letter | unicode` — `\mathbb{R}` as `R` (upright) or `ℝ`.
- `equations.numbers: eqarr | table | inline | none` — display equation numbers.
- `equations.numberFormat: "({n})"` — the number's printed form.
- `typography.shortMinusInScripts`, `shortMinusBeforeDigits` — use a hyphen
  instead of U+2212 in scripts / before digits (some journals prefer the
  short sign).

## Chemistry (mhchem)

`\ce{2H2 + O2 -> 2H2O}`, `\ce{Fe^3+}`, `\ce{CO2(g)}`, `\ce{Na+}`, charges,
isotopes (`^{22}Na+`), hydration dots, reaction arrows, `(aq)/(s)/(l)/(g)`
states, and `\pu{mol%}` / `\pu{kJ mol-1}` unit expressions expand to TeX
that the flattener then turns into text (subscripts real, charges as
superscripts). Unsupported syntax raises a `ChemError` that is reported as
`ce: …` in the report; the original `\ce{}` is then left for pandoc.

## Units (siunitx)

`\qty{25}{\celsius}` → `25°C`, `\qty{0.1}{\electronvolt\per\atom}` →
`0.1 eV atom⁻¹`, `\SI{5}{\nano\meter}` → `5 nm`, `\num{1.5e-3}` →
`1.5 × 10⁻³`, `\unit{…}`, `\DeclareSIUnit` units. Powers apply to the unit
they follow (`\per\second\squared` → s⁻²); `\square`/`\cubic` prefix powers.
Percent signs are escaped when emitted as TeX.

## Display equations

- Pandoc's LaTeX reader wraps display math in its own paragraph
  (`m:oMathPara`); the OOXML stage centres it and appends the number.
- Numbers come from `\tag{n}`, else the `.aux` (`\newlabel{eq:x}`), else a
  counter over numbered environments. Unnumbered (`align*`, `\[ … \]`) stay
  unnumbered.
- `eqarr` mode is Word-native (equation centred, number flush right via
  `m:eqArr` with `m:maxDist`). LibreOffice renders `eqArr` less faithfully —
  if the user works in LibreOffice, suggest `equations.numbers: inline`.
- Every labelled equation gets a bookmark named after its label, so a `\ref`
  link in the text jumps to it.

## Attached scripts

`g$^{-1}$`, `Na$_{12}$`, `cm⁻¹` (Unicode super/subscript characters) become
real `Superscript`/`Subscript` runs — never an OMML equation that drops the
digits to the baseline.
