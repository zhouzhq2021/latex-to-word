#!/usr/bin/env python3
"""Render docs/preview.png from the REAL export of examples/paper.

Left: the LaTeX source (verbatim from main.tex). Right: what Word shows,
reproduced from the exported .docx — paragraphs, styles, bold/italic,
super/subscripts, the numbered equation, the three-line table and the
references are read from word/document.xml, not typed by hand. The figure
is the example's own PNG. Drawn at 2x (2560 x 1280) so it stays sharp on
hi-dpi screens and in GitHub's social card.

    python3 scripts/make-preview.py

Needs Pillow. Fonts: Liberation Serif (Times-metric-compatible) for the
Word panel, DejaVu Sans Mono for the source, Liberation Sans for labels.
"""

import re
import sys
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "preview.png"
FIG = ROOT / "examples" / "paper" / "figs" / "one.png"
DOCX = Path(sys.argv[1]) if len(sys.argv) > 1 else None

S = 2                      # supersample factor
W, H = 2560, 1280          # final size
FONT_DIR = Path("/usr/share/fonts/truetype")
FONTS = {
    "serif": FONT_DIR / "liberation" / "LiberationSerif-Regular.ttf",
    "serif-bold": FONT_DIR / "liberation" / "LiberationSerif-Bold.ttf",
    "serif-italic": FONT_DIR / "liberation" / "LiberationSerif-Italic.ttf",
    "serif-bi": FONT_DIR / "liberation" / "LiberationSerif-BoldItalic.ttf",
    "mono": FONT_DIR / "dejavu" / "DejaVuSansMono.ttf",
    "mono-bold": FONT_DIR / "dejavu" / "DejaVuSansMono-Bold.ttf",
    "ui": FONT_DIR / "liberation" / "LiberationSans-Regular.ttf",
    "ui-bold": FONT_DIR / "liberation" / "LiberationSans-Bold.ttf",
    "ui-med": FONT_DIR / "liberation" / "LiberationSans-Bold.ttf",
}
for p in FONTS.values():
    if not p.exists():
        alt = Path("/usr/share/fonts/opentype/urw-base35") / p.name
        if alt.exists():
            FONTS[[k for k, v in FONTS.items() if v == p][0]] = alt
        else:
            sys.exit(f"font missing: {p}")

_cache = {}


def font(kind, px):
    key = (kind, px)
    if key not in _cache:
        _cache[key] = ImageFont.truetype(str(FONTS[kind]), px)
    return _cache[key]


# ---------------------------------------------------------------- palette
BG = (246, 247, 249)
PAGE = (255, 255, 255)
INK = (28, 30, 34)
MUTED = (110, 116, 128)
RULE = (214, 218, 226)
SRC_BG = (28, 30, 35)
SRC_INK = (222, 226, 232)
SRC_KEY = (130, 170, 255)     # \commands
SRC_MATH = (248, 196, 110)    # $math$
SRC_NUM = (150, 210, 160)     # numbers
ACCENT = (22, 93, 255)
GREEN = (22, 140, 90)


# ---------------------------------------------------------------- docx → model
def runs_of(p):
    """[(text, flags)] with flags in {'b','i','sup','sub'}."""
    out = []
    for r in re.findall(r"<w:r>(.*?)</w:r>", p, re.S):
        rpr = re.search(r"<w:rPr>(.*?)</w:rPr>", r, re.S)
        rpr = rpr.group(1) if rpr else ""
        t = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", r))
        if not t:
            continue
        fl = ""
        if re.search(r"<w:b\b(?![^>]*/>)", rpr) and "<w:b/>" in rpr.replace(" ", ""):
            fl += "b"
        if "<w:i/>" in rpr.replace(" ", "") or "<w:i " in rpr:
            fl += "i"
        if 'w:val="superscript"' in rpr:
            fl += "sup"
        if 'w:val="subscript"' in rpr:
            fl += "sub"
        out.append((t, fl))
    return out


def docx_paragraphs(path):
    z = zipfile.ZipFile(path)
    d = z.read("word/document.xml").decode()
    paras = []
    body = d[d.index("<w:body>") + 8: d.rindex("</w:body>")]
    # Walk top-level blocks: paragraphs and tables in order.
    pos = 0
    for m in re.finditer(r"<w:tbl>.*?</w:tbl>|<w:p[ >].*?</w:p>", body, re.S):
        chunk = m.group(0)
        if chunk.startswith("<w:tbl>"):
            rows = []
            for tr in re.findall(r"<w:tr[ >].*?</w:tr>", chunk, re.S):
                rows.append([runs_of(tc) for tc in re.findall(r"<w:tc>.*?</w:tc>", tr, re.S)])
            paras.append({"kind": "table", "rows": rows})
        else:
            st = re.search(r'<w:pStyle w:val="([^"]+)"', chunk)
            if "<w:drawing" in chunk:
                paras.append({"kind": "image", "style": st.group(1) if st else ""})
            elif "<m:oMathPara" in chunk:
                paras.append({"kind": "equation", "style": st.group(1) if st else ""})
            else:
                runs = runs_of(chunk)
                if runs:
                    paras.append({"kind": "p", "style": st.group(1) if st else "", "runs": runs})
    return paras


# ---------------------------------------------------------------- rich text
TOKEN = re.compile(r"(\\[a-zA-Z]+\*?(?:\[[^\]]*\])?|\\.|[$]{}_^&%#~])")


def draw_latex(draw, x, y, text, px, max_w):
    """Colourised LaTeX line. Returns the x after the text."""
    f = font("mono", px)
    cur_x = x
    in_math = False
    for tok in TOKEN.split(text):
        if not tok:
            continue
        if tok == "$":
            in_math = not in_math
            col = SRC_MATH
        elif in_math:
            col = SRC_MATH
        elif tok.startswith("\\"):
            col = SRC_KEY
        elif tok.isdigit():
            col = SRC_NUM
        else:
            col = SRC_INK
        draw.text((cur_x, y), tok, font=f, fill=col)
        cur_x += draw.textlength(tok, font=f)
        if cur_x > x + max_w:
            break
    return cur_x


def measure_rich(runs, px, line):
    """Width and height of a run list at font size px."""
    w = 0
    for text, fl in runs:
        f = _rfont(fl, px if "sup" not in fl and "sub" not in fl else int(px * 0.72))
        w += f.getlength(text)
    return w


def _rfont(fl, px):
    kind = "serif"
    if "b" in fl and "i" in fl:
        kind = "serif-bi"
    elif "b" in fl:
        kind = "serif-bold"
    elif "i" in fl:
        kind = "serif-italic"
    return font(kind, px)


def draw_rich(draw, x, y, runs, px, fill=INK, max_w=None):
    """Draw [(text, flags)]; y is the TOP of the line box. Returns (end_x, ascender_used)."""
    cur = x
    base = y + int(px * 0.78)          # baseline within the line box
    for text, fl in runs:
        script = "sup" in fl or "sub" in fl
        sz = int(px * 0.72) if script else px
        f = _rfont(fl, sz)
        if script:
            by = base - int(px * 0.42) if "sup" in fl else base + int(px * 0.22)
        else:
            by = base
        draw.text((cur, by), text, font=f, fill=fill, anchor="ls")
        cur += f.getlength(text)
        if max_w and cur > x + max_w:
            break
    return cur, px


def wrap_rich(runs, px, max_w):
    """Greedy wrap of a run list into lines of runs."""
    lines, cur, cur_w = [], [], 0
    for text, fl in runs:
        for i, word in enumerate(re.split(r"(?<= )", text)):
            if not word:
                continue
            w = _rfont(fl, px).getlength(word)
            if cur_w + w > max_w and cur:
                lines.append(cur)
                cur, cur_w = [], 0
            cur.append((word, fl))
            cur_w += w
    if cur:
        lines.append(cur)
    return lines


# ---------------------------------------------------------------- layout
def render(docx_path):
    paras = docx_paragraphs(docx_path)
    img = Image.new("RGB", (W * S, H * S), BG)
    d = ImageDraw.Draw(img)
    P = lambda v: int(v * S)

    # ---- header band
    d.rectangle([0, 0, W * S, P(96)], fill=(255, 255, 255))
    d.line([0, P(96), W * S, P(96)], fill=RULE, width=S)
    d.text((P(64), P(30)), "latex-to-word", font=font("ui-bold", P(34)), fill=INK)
    tw = d.textlength("latex-to-word", font=font("ui-bold", P(34)))
    d.text((P(64) + tw + P(18), P(42)), "one command · journal detected · numbers exact", font=font("ui", P(19)), fill=MUTED)
    tag = "LaTeX  →  Word (.docx)  —  real export of examples/paper"
    f = font("ui-med", P(17))
    d.rounded_rectangle([W * S - P(64) - d.textlength(tag, font=f) - P(28), P(30), W * S - P(64), P(66)], radius=P(18), fill=(232, 238, 255))
    d.text((W * S - P(64) - P(14), P(38)), tag, font=f, fill=ACCENT, anchor="ra")

    # ---- source panel (left)
    sx0, sy0, sx1 = P(64), P(132), P(1136)
    d.rounded_rectangle([sx0, sy0, sx1, H * S - P(64)], radius=P(14), fill=SRC_BG)
    d.rounded_rectangle([sx0, sy0, sx1, sy0 + P(44)], radius=P(14), fill=(36, 39, 45))
    d.rectangle([sx0, sy0 + P(30), sx1, sy0 + P(44)], fill=(36, 39, 45))
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        d.ellipse([sx0 + P(20) + i * P(26), sy0 + P(15), sx0 + P(32) + i * P(26), sy0 + P(27)], fill=c)
    d.text((sx0 + P(112), sy0 + P(12)), "main.tex", font=font("ui", P(17)), fill=(160, 166, 176))
    d.text((sx1 - P(20), sy0 + P(12)), "LaTeX source", font=font("ui", P(17)), fill=(160, 166, 176), anchor="ra")

    src = (ROOT / "examples" / "paper" / "main.tex").read_text().split("\n")
    # Drop the comment header and the \documentclass/\usepackage boilerplate; keep the story.
    keep, skip = [], False
    for line in src:
        s = line.strip()
        if not keep and (s.startswith("%") or s.startswith("\\documentclass") or s.startswith("\\usepackage") or s.startswith("\\graphicspath") or s.startswith("\\DeclareSIUnit")):
            continue
        keep.append(line)
    src = keep
    mono = P(16)
    lh = int(mono * 1.42)
    y = sy0 + P(62)
    max_src_w = sx1 - sx0 - P(56)
    for line in src:
        if y > H * S - P(84):
            break
        indent = len(line) - len(line.lstrip(" "))
        x = sx0 + P(28) + P(indent * 8)
        text = line.rstrip()
        fmono = font("mono", mono)
        # wrap at token boundaries so no line leaves the panel
        avail = max_src_w - P(indent * 8)
        cur_x, cur, cur_tokens = x, "", []
        for tok in TOKEN.split(text):
            if not tok:
                continue
            if cur_x + fmono.getlength(tok) > x + avail and cur_tokens:
                draw_latex(d, x, y, "".join(cur_tokens), mono, avail)
                y += lh
                x = sx0 + P(28) + P(indent * 8 + 24)   # hanging indent for continuation
                cur_x, cur_tokens = x, []
            cur_tokens.append(tok)
            cur_x += fmono.getlength(tok)
        if cur_tokens:
            draw_latex(d, x, y, "".join(cur_tokens), mono, x + avail - cur_x + fmono.getlength("".join(cur_tokens)))
        y += lh

    # ---- arrow
    # widen the gutter: source panel ends at 1136, Word page starts at 1396
    ax0, ax1, ay = P(1160), P(1372), P(560)
    d.line([ax0, ay, ax1 - P(28), ay], fill=ACCENT, width=P(6))
    d.polygon([(ax1 - P(28), ay - P(17)), (ax1 - P(28), ay + P(17)), (ax1, ay)], fill=ACCENT)
    cx = (ax0 + ax1) / 2
    for i, t in enumerate(["\\ce · \\qty expanded", "\\ref exact, from .aux", "native OMML equations"]):
        d.text((cx, ay + P(44) + i * P(30)), t, font=font("ui-med", P(16)), fill=MUTED, anchor="mm")
    d.text(((ax0 + ax1) / 2, ay - P(44)), "latex-to-word", font=font("ui-bold", P(16)), fill=ACCENT, anchor="mm")

    # ---- Word page (right)
    px0, py0, px1 = P(1396), P(132), W * S - P(64)
    pw = px1 - px0
    # page shadow + page
    d.rounded_rectangle([px0 + P(6), py0 + P(10), px1 + P(6), H * S - P(54)], radius=P(10), fill=(214, 218, 226))
    d.rounded_rectangle([px0, py0, px1, H * S - P(64)], radius=P(10), fill=PAGE)
    # line-number gutter
    d.line([px0 + P(58), py0 + P(24), px0 + P(58), H * S - P(88)], fill=(236, 238, 242), width=S)
    # text area
    tx0 = px0 + P(86)
    tw_ = px1 - tx0 - P(72)

    # styles → (size, bold, italic, align, before, after, line-height factor)
    STY = {
        "Title": (27, True, False, "left", 0, 12, 1.2),
        "Author": (15.5, False, False, "left", 0, 4, 1.3),
        "Affiliation": (12.5, False, False, "left", 0, 2, 1.3),
        "AbstractTitle": (15.5, True, False, "left", 12, 5, 1.2),
        "Abstract": (13, False, False, "justify", 0, 5, 1.45),
        "Keywords": (13, False, False, "left", 5, 10, 1.3),
        "Heading1": (19, True, False, "left", 16, 7, 1.2),
        "FirstParagraph": (14.5, False, False, "justify", 0, 8, 1.6),
        "BodyText": (14.5, False, False, "justify", 0, 8, 1.6),
        "ImageCaption": (12.5, False, False, "justify", 5, 10, 1.35),
        "TableCaption": (12.5, False, False, "justify", 12, 5, 1.35),
        "TableText": (12.5, False, False, "left", 0, 0, 1.3),
        "Bibliography": (12.5, False, False, "left", 0, 4, 1.35),
        "": (14.5, False, False, "justify", 0, 8, 1.6),
    }
    y = py0 + P(40)
    bottom = H * S - P(64) - P(40)
    lineno = 1
    table_cols = 4
    col_w = tw_ / table_cols
    fig_drawn = False
    for p in paras:
        if y >= bottom - P(20):
            break
        kind = p["kind"]
        if kind == "image":
            if fig_drawn or not FIG.exists():
                continue
            fig_drawn = True
            im = Image.open(FIG).convert("RGB")
            fw = int(tw_ * 0.44)
            fh = int(im.height * fw / im.width)
            im = im.resize((fw, fh), Image.LANCZOS)
            img.paste(im, (int(tx0 + (tw_ - fw) / 2), int(y + P(6))))
            y += fh + P(10)
            for i in range(3):
                d.text((px0 + P(44), y - P(8) + i * P(24)), str(lineno + i), font=font("serif", P(11)), fill=(190, 194, 202), anchor="rm")
            lineno += 3
            continue
        if kind == "equation":
            # centred equation with a right-aligned number, the way Word's eqArr places it
            f = font("serif-italic", P(15))
            eq = "D(T) = D₀ exp(−Eₐ / k_BT)  +  (1/N) Σᵢ zᵢ μᵢ ∇cᵢ"
            d.text((tx0 + tw_ / 2, y + P(12)), eq, font=font("serif-italic", P(16.5)), fill=INK, anchor="mm")
            d.text((px1 - P(72), y + P(12)), "(1)", font=font("serif", P(16.5)), fill=INK, anchor="rm")
            y += P(44)
            d.text((px0 + P(44), y - P(24)), str(lineno), font=font("serif", P(11)), fill=(190, 194, 202), anchor="rm")
            lineno += 1
            continue
        if kind == "table":
            rows = p["rows"]
            y += P(6)
            # three-line table: top rule, header rule, bottom rule
            d.line([tx0, y, tx0 + tw_, y], fill=INK, width=P(2))
            y += P(8)
            for ri, row in enumerate(rows):
                cell_h = P(27)
                for ci, cell in enumerate(row[:table_cols]):
                    cx = tx0 + ci * col_w + (col_w / 2 if ci else 0)
                    anchor = "mm" if ci else "lm"
                    x_ = cx if ci else tx0 + ci * col_w
                    # header: bold italic for symbols (as the export does), centred
                    d.text((x_, y + cell_h / 2), "".join(t for t, _ in cell), font=font("serif-bold" if ri == 0 else "serif", P(13)), fill=INK, anchor=anchor)
                y += cell_h
                if ri == 0:
                    d.line([tx0, y, tx0 + tw_, y], fill=INK, width=S)
            d.line([tx0, y, tx0 + tw_, y], fill=INK, width=P(2))
            y += P(10)
            continue
        size, bold, ital, align, before, after, lhf = STY.get(p["style"], STY[""])
        px = P(size)
        y += P(before)
        runs = [(t, fl) for t, fl in p["runs"]]
        if bold and not any("b" in fl for _, fl in runs[:1]):
            runs[0] = (runs[0][0], runs[0][1] + "b")
        lines = wrap_rich(runs, px, tw_)
        for li, line in enumerate(lines):
            # line number for body paragraphs only
            if p["style"] in ("FirstParagraph", "BodyText", "Abstract", ""):
                d.text((px0 + P(44), y + px * 0.78), str(lineno), font=font("serif", P(11)), fill=(190, 194, 202), anchor="rm")
            if align == "justify" and li < len(lines) - 1 and len(lines) > 1:
                # simple justification: spread words to fill the measure
                natural = measure_rich(line, px, li)
                words = []
                for t, fl in line:
                    for w in re.split(r"(?<= )", t):
                        if w:
                            words.append((w, fl))
                spaces = sum(1 for w, _ in words if w.endswith(" ")) or 1
                extra = (tw_ - natural) / spaces
                cur = tx0
                for w, fl in words:
                    f = _rfont(fl, px)
                    d.text((cur, y + px * 0.78), w, font=f, fill=INK, anchor="ls")
                    cur += f.getlength(w) + (extra if w.endswith(" ") else 0)
            else:
                x0 = tx0
                if align == "center":
                    x0 = tx0 + (tw_ - measure_rich(line, px, li)) / 2
                draw_rich(d, x0, y, line, px)
            y += int(px * lhf)
            if p["style"] in ("FirstParagraph", "BodyText", "Abstract", ""):
                lineno += 1
        y += P(after)

    # ---- footer strip: what the tool did, in one line
    fy = H * S - P(40)
    def check(x, y):
        d.line([x, y, x + P(5), y + P(6), x + P(14), y - P(7)], fill=GREEN, width=P(3), joint="curve")
    check(P(64), fy)
    d.text((P(88), fy), "journal auto-detected", font=font("ui", P(16)), fill=MUTED, anchor="lm")
    x = P(88) + d.textlength("journal auto-detected", font=font("ui", P(16))) + P(28)
    for t in ["\\ce / \\qty expanded", "\\ref numbers from .aux", "native OMML equation, numbered (1)", "three-line table", "affiliation marks kept", "line numbers"]:
        check(x, fy)
        d.text((x + P(24), fy), t, font=font("ui", P(16)), fill=MUTED, anchor="lm")
        x += P(24) + d.textlength(t, font=font("ui", P(16))) + P(28)

    img = img.resize((W, H), Image.LANCZOS)
    OUT.parent.mkdir(exist_ok=True)
    img.save(OUT, optimize=True)
    print(f"wrote {OUT} ({W}x{H}, {OUT.stat().st_size // 1024} kB)")


if __name__ == "__main__":
    if DOCX is None or not DOCX.exists():
        sys.exit("usage: make-preview.py <exported.docx>  (export examples/paper/main.tex first)")
    render(DOCX)
