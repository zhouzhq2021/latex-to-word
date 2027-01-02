#!/usr/bin/env node
// Generate docs/preview.png (1280×640, 2:1) for README top and GitHub Social preview.
//
// Left panel: syntax-highlighted examples/paper/main.tex source.
// Right panel: rendered page of examples/paper/main.tex exported to Word
//   (via --word-page <png> from real Word / LibreOffice PDF, OR --word-shot <ui.png>
//    when passing a desktop Word UI screenshot with cursor inside an OMML equation).
//
// Usage:
//   node scripts/make-preview.mjs --word-page /tmp/l2w-verify/paper-page-1.png [-o docs/preview.png]
//   node scripts/make-preview.mjs --word-shot path/to/word-ui.png [-o docs/preview.png]

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const opts = {
    source: path.join(root, "examples", "paper", "main.tex"),
    wordPage: null,
    wordShot: null,
    out: path.join(root, "docs", "preview.png"),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--source") opts.source = argv[++i];
    else if (a === "--word-page") opts.wordPage = argv[++i];
    else if (a === "--word-shot") opts.wordShot = argv[++i];
    else if (a === "-o" || a === "--out") opts.out = argv[++i];
  }
  return opts;
}

function psStr(s) {
  return `(${s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")})`;
}

/** Read PNG dimensions (IHDR bytes 16..23). */
function pngSize(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error(`not a PNG: ${file}`);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/**
 * Convert a PNG to a raw RGB JPEG/PNM-free PostScript raster command using `gs`.
 * Wait: Ghostscript can decode JPEG directly with `/DCTDecode filter`! If input
 * is PNG, we convert it to a high-quality EPS via `pdftoppm` or `gs` (`eps2write`).
 * Here we render the PNG to an embedded EPS using Python stdlib or gs PDF?
 * Actually gs accepts `viewjpeg.ps` or reading a PDF directly via `run`? Even
 * simpler: convert the PNG to a tiny uncompressed PPM (P6) using `gs -sDEVICE=ppmraw`,
 * parse P6 header (width, height, raw RGB bytes), and write ASCII85-free hex or
 * `/ASCII85Decode` RGB `image` operator directly into PostScript! Zero extra deps.
 */
function pngToPsImage(pngPath, crop = null) {
  const tmpPpm = path.join(os.tmpdir(), `l2w-prev-${process.pid}-${Math.random().toString(36).slice(2)}.ppm`);
  const cropArgs = crop ? [String(crop.left), String(crop.top), String(crop.right), String(crop.bottom)] : ["0", "0", "0", "0"];
  const py = `
import struct, zlib, sys
data = open(sys.argv[1], "rb").read()
assert data[:8] == b"\\x89PNG\\r\\n\\x1a\\n"
pos = 8
idat = bytearray()
w = h = ct = bd = 0
while pos < len(data):
    ln = struct.unpack(">I", data[pos:pos+4])[0]
    tp = data[pos+4:pos+8]
    ch = data[pos+8:pos+8+ln]
    pos += 12 + ln
    if tp == b"IHDR":
        w, h, bd, ct = struct.unpack(">IIBB", ch[:10])
    elif tp == b"IDAT":
        idat.extend(ch)
    elif tp == b"IEND":
        break
assert bd == 8 and ct in (2, 6, 0), f"unsupported PNG mode ct={ct} bd={bd}"
bpp = 3 if ct == 2 else (4 if ct == 6 else 1)
raw = zlib.decompress(bytes(idat))
stride = w * bpp
out = bytearray(w * h * 3)
prev = bytearray(stride)
def paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    return a if pa <= pb and pa <= pc else (b if pb <= pc else c)
rp = 0
for y in range(h):
    flt = raw[rp]; rp += 1
    row = bytearray(raw[rp:rp+stride]); rp += stride
    if flt == 1:
        for i in range(bpp, stride): row[i] = (row[i] + row[i-bpp]) & 255
    elif flt == 2:
        for i in range(stride): row[i] = (row[i] + prev[i]) & 255
    elif flt == 3:
        for i in range(stride):
            a = row[i-bpp] if i >= bpp else 0
            row[i] = (row[i] + ((a + prev[i]) >> 1)) & 255
    elif flt == 4:
        for i in range(stride):
            a = row[i-bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i-bpp] if i >= bpp else 0
            row[i] = (row[i] + paeth(a, b, c)) & 255
    prev = row
    di = y * w * 3
    if ct == 2:
        out[di:di+w*3] = row
    elif ct == 6:
        for x in range(w):
            a = row[x*4+3] / 255.0
            out[di+x*3] = int(row[x*4]*a + 255*(1-a))
            out[di+x*3+1] = int(row[x*4+1]*a + 255*(1-a))
            out[di+x*3+2] = int(row[x*4+2]*a + 255*(1-a))
    else:
        for x in range(w):
            v = row[x]
            out[di+x*3] = out[di+x*3+1] = out[di+x*3+2] = v
cl, ct_f, cr, cb = [float(v) for v in sys.argv[3:7]]
x0 = int(w * cl); y0 = int(h * ct_f); x1 = int(w * (1.0 - cr)); y1 = int(h * (1.0 - cb))
cw = x1 - x0; ch_out = y1 - y0
if x0 or y0 or cr or cb:
    cropped = bytearray(cw * ch_out * 3)
    for y in range(ch_out):
        src_i = ((y0 + y) * w + x0) * 3
        dst_i = y * cw * 3
        cropped[dst_i:dst_i+cw*3] = out[src_i:src_i+cw*3]
    out = cropped
    w, h = cw, ch_out
open(sys.argv[2], "wb").write(out)
print(w, h)
`;
  const run = spawnSync("python3", ["-c", py, pngPath, tmpPpm, ...cropArgs], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`PNG decode failed: ${run.stderr}`);
  const [w, h] = run.stdout.trim().split(/\s+/).map(Number);
  const rgb = fs.readFileSync(tmpPpm);
  fs.rmSync(tmpPpm, { force: true });
  // Scale down mildly if huge so the PS file stays fast and compact.
  return { w, h, rgb };
}

/** Very clean syntax tokenizer for LaTeX source lines (RGB tuples). */
function tokenizeTexLine(line) {
  const C_TEXT = "0.86 0.89 0.94";
  const C_CMD = "0.49 0.72 1.00";     // blue
  const C_CHEM = "0.38 0.86 0.68";    // emerald/teal for \ce, \qty
  const C_MATH = "0.96 0.76 0.44";    // amber for $...$
  const C_COMMENT = "0.48 0.54 0.64"; // muted slate
  const C_BRACE = "0.66 0.72 0.82";
  const tokens = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === "%") {
      tokens.push([C_COMMENT, line.slice(i)]);
      break;
    }
    if (ch === "$") {
      const end = line.indexOf("$", i + 1);
      if (end > i) {
        tokens.push([C_MATH, line.slice(i, end + 1)]);
        i = end + 1;
        continue;
      }
    }
    if (ch === "\\") {
      const m = /^\\([a-zA-Z]+\*?|.)/.exec(line.slice(i));
      if (m) {
        const name = m[1];
        const col = ["ce", "qty", "SI", "unit", "num", "pu"].includes(name)
          ? C_CHEM
          : ["ref", "eqref", "cite", "label", "author", "affil", "title", "begin", "end"].includes(name)
            ? "0.80 0.64 0.98"
            : C_CMD;
        tokens.push([col, m[0]]);
        i += m[0].length;
        continue;
      }
    }
    if ("{}[]".includes(ch)) {
      tokens.push([C_BRACE, ch]);
      i += 1;
      continue;
    }
    let j = i;
    while (j < line.length && !"%$\\{}[]".includes(line[j])) j += 1;
    tokens.push([C_TEXT, line.slice(i, j)]);
    i = j;
  }
  return tokens;
}

function buildPostScript({ source, rightPng, isUiShot }) {
  // 1280 x 640 px @ 96 dpi -> 960 x 480 pt
  const W = 960;
  const H = 480;
  const rawLines = fs.readFileSync(source, "utf8").split(/\r?\n/);
  // Select the most informative ~28 lines (skip preamble boilerplate comments).
  const texLines = rawLines
    .filter((l) => !/^%/.test(l))
    .map((l) => l.replace(/\t/g, "  "))
    .slice(0, 31)
    .map((l) => (l.length > 69 ? l.slice(0, 66) + "..." : l));

  // Trim outer blank page margins for PDF page renders so typography fills the card crisply.
  const crop = isUiShot ? null : { left: 0.065, top: 0.085, right: 0.085, bottom: 0.135 };
  const { w: rw, h: rh, rgb } = pngToPsImage(rightPng, crop);
  // Save RGB stream as ASCII hex for Ghostscript /ASCIIHexDecode.
  const b64Chunks = [];
  for (let i = 0; i < rgb.length; i += 4096) b64Chunks.push(rgb.subarray(i, i + 4096).toString("hex"));
  const hexData = b64Chunks.join("\n");

  // Layout geometry (PostScript origin is bottom-left).
  const padX = 28;
  const cardTop = H - 62;
  const cardBot = 24;
  const cardH = cardTop - cardBot; // 394 pt
  const gap = 36;
  const cardW = (W - padX * 2 - gap) / 2; // 434 pt
  const leftX = padX;
  const rightX = padX + cardW + gap;

  // Header & optional bottom pill strip inside right card (zero overlap over page content).
  const hdrH = 26;
  const ftrH = isUiShot ? 4 : 28;
  const rightInnerPad = isUiShot ? 4 : 8;
  const availW = cardW - rightInnerPad * 2;
  const availH = cardH - hdrH - ftrH - 8;
  const scale = Math.min(availW / rw, availH / rh);
  const drawW = rw * scale;
  const drawH = rh * scale;
  const imgX = rightX + (cardW - drawW) / 2;
  const imgY = cardBot + ftrH + (availH - drawH) / 2 + 2;

  const linesPs = [];
  const codeTop = cardTop - hdrH - 14;
  const lineStep = 11.4;
  texLines.forEach((line, idx) => {
    const y = codeTop - idx * lineStep;
    if (y < cardBot + 10) return;
    const ln = String(idx + 1).padStart(2, " ");
    linesPs.push(`0.36 0.42 0.52 setrgbcolor ${leftX + 10} ${y.toFixed(1)} moveto ${psStr(ln)} show`);
    linesPs.push(`${leftX + 27} ${y.toFixed(1)} moveto`);
    for (const [col, text] of tokenizeTexLine(line)) {
      if (!text) continue;
      linesPs.push(`${col} setrgbcolor ${psStr(text)} show`);
    }
  });

  // Rounded rectangle helper (exact quarter-circle arcs)
  const roundRect = (x, y, w, h, r) => `
    newpath
    ${x + r} ${y} moveto
    ${x + w - r} ${y + r} ${r} -90 0 arc
    ${x + w - r} ${y + h - r} ${r} 0 90 arc
    ${x + r} ${y + h - r} ${r} 90 180 arc
    ${x + r} ${y + r} ${r} 180 270 arc
    closepath`;

  return `%!PS-Adobe-3.0
<< /PageSize [${W} ${H}] >> setpagedevice

% Subtle light slate gradient-like background
0.953 0.965 0.980 setrgbcolor
0 0 ${W} ${H} rectfill

% Top accent bar
0.118 0.361 0.690 setrgbcolor
0 ${H - 4} ${W} 4 rectfill

% Brand header
/Helvetica-Bold findfont 20 scalefont setfont
0.078 0.125 0.212 setrgbcolor
${padX} ${H - 33} moveto (latex-to-word) show

/Helvetica findfont 11.5 scalefont setfont
0.31 0.38 0.48 setrgbcolor
${padX + 140} ${H - 31} moveto (Deterministic LaTeX / Markdown  ->  submission-ready Word (.docx)) show

% Pill badges (top right)
/pill { % x y w label r g b
  /pb exch def /pg exch def /pr exch def
  /plbl exch def /pw2 exch def /py exch def /px exch def
  pr pg pb setrgbcolor
  newpath
  px 8 add py moveto
  px pw2 add 8 sub py 9 add 8 -90 0 arc
  px pw2 add 8 sub py 10 add 8 0 90 arc
  px 8 add py 10 add 8 90 180 arc
  px 8 add py 9 add 8 180 270 arc
  closepath fill
  /Helvetica-Bold findfont 8.2 scalefont setfont
  1 1 1 setrgbcolor
  px pw2 plbl stringwidth pop sub 2 div add py 6 add moveto plbl show
} def
${W - padX - 246} ${H - 36} 80 (OMML Math) 0.118 0.361 0.690 pill
${W - padX - 160} ${H - 36} 76 (Three-Line) 0.082 0.494 0.365 pill
${W - padX - 78} ${H - 36} 78 ${psStr(".aux / .bbl")} 0.420 0.282 0.690 pill

% Left card drop shadow + body (dark editor)
0.83 0.86 0.90 setrgbcolor
${roundRect(leftX + 2, cardBot - 3, cardW, cardH, 8)} fill
0.094 0.118 0.165 setrgbcolor
${roundRect(leftX, cardBot, cardW, cardH, 8)} fill

% Left card top bar
gsave
${roundRect(leftX, cardBot, cardW, cardH, 8)} clip
0.133 0.165 0.224 setrgbcolor
${leftX} ${cardTop - hdrH} ${cardW} ${hdrH} rectfill
0.93 0.37 0.34 setrgbcolor newpath ${leftX + 14} ${cardTop - 13} 3.6 0 360 arc fill
0.96 0.74 0.25 setrgbcolor newpath ${leftX + 26} ${cardTop - 13} 3.6 0 360 arc fill
0.29 0.77 0.40 setrgbcolor newpath ${leftX + 38} ${cardTop - 13} 3.6 0 360 arc fill
/Helvetica-Bold findfont 9 scalefont setfont
0.76 0.81 0.88 setrgbcolor
${leftX + 54} ${cardTop - 16} moveto (examples/paper/main.tex) show
/Helvetica findfont 8 scalefont setfont
0.50 0.56 0.66 setrgbcolor
${leftX + cardW - 116} ${cardTop - 16} moveto ${psStr("\\ce{}  \\qty{}  \\ref{}  \\cite{}")} show
grestore

% Code text
/Courier findfont 6.7 scalefont setfont
${linesPs.join("\n")}

% Center conversion arrow
/ax ${leftX + cardW + gap / 2} def
/ay ${cardBot + cardH / 2} def
0.118 0.361 0.690 setrgbcolor
newpath ax ay 13 0 360 arc fill
1 1 1 setrgbcolor 2.2 setlinewidth
newpath ax 6 sub ay moveto ax 5 add ay lineto stroke
newpath ax 1 add ay 4.5 add moveto ax 6 add ay lineto ax 1 add ay 4.5 sub lineto stroke

% Right card drop shadow + body (Word output)
0.83 0.86 0.90 setrgbcolor
${roundRect(rightX + 2, cardBot - 3, cardW, cardH, 8)} fill
1 1 1 setrgbcolor
${roundRect(rightX, cardBot, cardW, cardH, 8)} fill
0.78 0.82 0.87 setrgbcolor 0.8 setlinewidth
${roundRect(rightX, cardBot, cardW, cardH, 8)} stroke

% Right card top bar
gsave
${roundRect(rightX, cardBot, cardW, cardH, 8)} clip
0.118 0.361 0.690 setrgbcolor
${rightX} ${cardTop - hdrH} ${cardW} ${hdrH} rectfill
/Helvetica-Bold findfont 9 scalefont setfont
1 1 1 setrgbcolor
${rightX + 14} ${cardTop - 16} moveto ${psStr(isUiShot ? "paper.docx  -  Microsoft Word (Native OMML)" : "paper.docx  -  Generated Word Manuscript (.docx)")} show
/Helvetica findfont 8 scalefont setfont
0.82 0.90 1.00 setrgbcolor
${rightX + cardW - 112} ${cardTop - 16} moveto (Profile: default  |  Audit: 0 err) show

% Embedded Word page image
${rightX + 4} ${cardBot + ftrH} ${cardW - 8} ${cardH - hdrH - ftrH} rectclip
gsave
${imgX.toFixed(2)} ${imgY.toFixed(2)} translate
${drawW.toFixed(2)} ${drawH.toFixed(2)} scale
${rw} ${rh} 8 [${rw} 0 0 -${rh} 0 ${rh}]
currentfile /ASCIIHexDecode filter false 3 colorimage
${hexData}>
grestore
grestore

% Subtle dedicated bottom callout bar on the right card (zero overlap over content)
${isUiShot ? "" : `
gsave
${roundRect(rightX, cardBot, cardW, cardH, 8)} clip
0.953 0.965 0.980 setrgbcolor
${rightX} ${cardBot} ${cardW} ${ftrH} rectfill
0.85 0.88 0.92 setrgbcolor 0.6 setlinewidth
newpath ${rightX} ${cardBot + ftrH} moveto ${rightX + cardW} ${cardBot + ftrH} lineto stroke
grestore
${rightX + 12} ${cardBot + 5} 88 (Line numbers) 0.118 0.361 0.690 pill
${rightX + 106} ${cardBot + 5} 102 (Native OMML (1)) 0.118 0.361 0.690 pill
${rightX + 214} ${cardBot + 5} 96 (3-line booktabs) 0.082 0.494 0.365 pill
${rightX + 316} ${cardBot + 5} 106 (Resolved [1-3]) 0.420 0.282 0.690 pill
`}

showpage
%%EOF
`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rightPng = opts.wordShot ?? opts.wordPage;
  if (!rightPng || !fs.existsSync(rightPng)) {
    console.error("usage: node scripts/make-preview.mjs (--word-page <png> | --word-shot <png>) [-o docs/preview.png]");
    process.exit(2);
  }
  const ps = buildPostScript({ source: opts.source, rightPng, isUiShot: Boolean(opts.wordShot) });
  const tmpPs = path.join(os.tmpdir(), `l2w-preview-${process.pid}.ps`);
  fs.writeFileSync(tmpPs, ps, "utf8");
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  // 960 x 480 pt at 96 dpi = 1280 x 640 px exact!
  const gs = spawnSync(
    "gs",
    ["-q", "-dNOPAUSE", "-dBATCH", "-sDEVICE=png16m", "-r96", "-dTextAlphaBits=4", "-dGraphicsAlphaBits=4", `-sOutputFile=${opts.out}`, tmpPs],
    { encoding: "utf8" },
  );
  fs.rmSync(tmpPs, { force: true });
  if (gs.status !== 0) {
    console.error(`gs failed: ${gs.stderr}`);
    process.exit(1);
  }
  const size = pngSize(opts.out);
  console.log(`wrote ${opts.out} (${size.w}x${size.h}, ${(fs.statSync(opts.out).size / 1024).toFixed(1)} KB)`);
}

main();
