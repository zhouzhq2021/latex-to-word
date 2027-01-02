# latex-to-word

**把 LaTeX / Markdown 确定性地导出为可投稿的 Word（.docx）。** 基于 pandoc 的转换引擎：期刊 profile、Word 原生公式、三线表、精确解析的交叉引用与文献编号、行号——并附带 [Agent Skill](skills/latex-to-word)，让 AI 助手一键跑完整个流程。

[![CI](https://github.com/zhouzhq2021/latex-to-word/actions/workflows/ci.yml/badge.svg)](https://github.com/zhouzhq2021/latex-to-word/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/latex-to-word?color=blue)](https://www.npmjs.com/package/latex-to-word)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[English](README.md)

![latex-to-word：LaTeX 源码导出为投稿级 Word（.docx）左右对比图](docs/preview.png)

## 为什么需要它

大多数期刊投稿仍要求 Word 稿件，而 `pandoc paper.tex -o paper.docx` 远远不够：`\ce{}`、`\qty{}` 直接消失，`\ref` 编号靠猜，文献引用丢失，图片尺寸不对，表格没有 booktabs 线，没有行号，结果与期刊要求相去甚远。通常的解法——在 Word 里手工返工数小时——正是格式错误滋生的地方。

`latex-to-word` 把一切都做成确定、可审计的：

- **编号来自上一次 LaTeX 编译。** `.aux` 提供精确的图、表、公式和文献编号（含 `xr-hyper` 跨文档引用如 `SI-fig:1`）；没有 `.aux` 时按源码出现顺序计数。
- **不会有东西被静默丢弃。** 每次转换都生成报告：哪些公式被展开成文本、哪些保留为公式、哪些引用无法解析、哪些图片缺失。
- **版式是 profile，不是代码。** 同一份源码用 `--profile`、`--set key=value` 或期刊 Word 模板（`--reference-doc`）导出成不同期刊的格式。

## 安装

需要 **Node ≥ 18** 和 **pandoc ≥ 3.0**。可选：`pdftoppm` 或 `gs`（处理 PDF/EPS 图片）。

```bash
npm install -g latex-to-word      # 来自 npm（release workflow 发布，带 provenance）
latex-to-word doctor

# 不安装直接运行
npx -y latex-to-word export main.tex

# 直接从 GitHub 安装（版本之间）
npm install -g github:zhouzhq2021/latex-to-word
```

## 快速开始

```bash
latex-to-word export main.tex -o manuscript.docx                 # LaTeX 工程（自动查找 \input、.aux、.bbl）
latex-to-word export paper.md --profile spj -o paper.docx        # Markdown + 期刊 profile
latex-to-word inspect main.tex                                   # 分诊：图、公式、标签、缺失图片，不写文件
latex-to-word audit manuscript.docx                              # 对任意 .docx 做结构检查
latex-to-word profiles spj                                       # 打印内置 profile 的 YAML
latex-to-word profile from-docx template.docx --out journal.yaml # 从期刊 Word 模板提炼 profile
```

一个最小 YAML profile：

```yaml
inherits: default
name: my-journal
page: { size: letter, margins: { left: 1.25in, right: 1.25in, top: 1in, bottom: 1in } }
fonts: { latin: Times New Roman, size: 11pt }
paragraph: { line: 2.0, align: justify }
headings:
  1: { size: 17pt, align: center }
  2: { size: 15pt }
tables: { style: three-line }
captions: { size: 10pt }
callouts:
  - pattern: '(?<!Supplementary )(\b(?:Figure|Fig\.) )(\d{1,2})'
    style: bold
    scope: everywhere
```

schema 的每个键及默认值都列在 [`profiles/default.yaml`](profiles/default.yaml) 里。

## 30 秒试用

```bash
git clone https://github.com/zhouzhq2021/latex-to-word && cd latex-to-word
node bin/cli.mjs export examples/paper/main.tex -o paper.docx --report md   # LaTeX：\ce、\qty、booktabs、\ref、编号公式
node bin/cli.mjs export examples/paper/notes.md -o notes.docx               # 带 front matter 的 Markdown
```

打开 `paper.docx`：标题、带单位角标的作者、摘要、带标题的图、居中且右侧编号的公式、三线表——正文里的「Figure 1, Table 1, Eq. (1)」已全部解析。

## 支持范围

| 领域 | LaTeX | Markdown |
|---|---|---|
| 结构 | `\input`/`\include`、注释、`\graphicspath`、自定义宏、`\tableofcontents` → Word 目录域 | front matter（标题、作者、摘要）、`toc: true` |
| 标题区 | `\title`、`\author[角标]`（authblk）、`\affil` / `\begin{affiliations}`、`\date`、abstract、`\keywords` 与关键词环境、`\thanks` | YAML `title`、`author`、`date`、`abstract`、`keywords` |
| 公式 | 简单行内公式 → 带真实上下标的文本；其余 → Word 原生 OMML；编号公式右侧编号（`eqArr`）并带书签 | 同左 |
| 化学 / 单位 | `\ce`、`\pu`（mhchem），`\qty`、`\SI`、`\num`、`\unit` 和 `\DeclareSIUnit`（siunitx） | 文中的 `\ce{}`/`\qty{}` |
| 交叉引用 | `\ref`、`\eqref`、`\autoref`、`\cref`、`\pageref`；章节编号；`fields` 模式生成可更新的 Word REF 域 | — |
| 文献 | natbib/bibtex 或 biblatex 的 `.bbl`（`[n]` 链接到文献表）；`.bib` + CSL 走 pandoc | `[@key]` 配合 `--bib`/`--csl` |
| 图片 | 路径与扩展名解析，PDF/EPS → PNG（带缓存），限制到版心宽度，与标题绑定 | 同左 |
| 表格 | booktabs 三线表（或网格表），表头跨页重复，行不拆分，宽度自适应 | 管道表 |
| 排版细节 | 图表引用加粗、文献上标、不断行空格、负号、度数符号、CJK 字体提示 | 同左 |
| 页面 | 纸张/边距、行号、页脚页码、双倍行距、标题样式、标题样式、文献表 | 同左 |

### 期刊适配

同一份稿件，换个参数就是另一个期刊的格式：

| Profile | 适用 | 设定了什么 |
|---|---|---|
| `default` | 通用投稿 | Times 12 pt、双倍行距、连续行号、页码 |
| `spj` | Science Partner Journals（*Energy Material Advances*、*Biomaterials Research* 等） | Letter、1.25 in 边距、Times 11 pt、正文图表引用加粗、三线表 |
| `mdpi` | MDPI 期刊（*Applied Sciences*、*Materials*、*Batteries* 等） | A4、2.5 cm 边距、Times 12 pt、双倍行距、8 pt Arial 表格、无行号、章节编号 |
| `single` | 报告、自有行距要求的论文 | 以上全部，单倍行距 |
| `zh-thesis` | 中文论文 | CJK 字体、首行缩进两字、`参考文献` 标题 |

其他期刊：把它的 Word 模板交给工具。

```bash
latex-to-word profile from-docx Elsevier-template.docx -o elsevier.yaml   # 提炼字体、行距、标题、图注、页面设置、标题区
latex-to-word export main.tex --profile elsevier.yaml                       # 或直接 --reference-doc Elsevier-template.docx
```

提炼器认识出版社实际使用的样式名——`Paragraph`/`Head`/`Legend`（Science Partner Journals）、`MainText`/`Head1`/`Literature`（MDPI）、`Body Text`/`Heading 1`（Springer Nature、Elsevier）——页码从页脚的 PAGE 域读取而不是猜测；当模板的示例文字与其自身样式矛盾时，会在 `warnings` 里说明，而不是替你猜。模板本身不会进入本仓库，只记录样式名。

## 工作原理

```
输入（.md | .tex 工程）
  │ 预检：\input、注释、导言区、.aux/.bbl、图片
  ├─ 第 1 遍：pandoc -t json ──► AST 变换（语义：公式、引用、文献、浮动体）
  ├─ 第 2 遍：pandoc -f json -t docx --reference-doc（运行时生成）
  └─ OOXML 后处理（版式：样式、表格、公式、节）──► .docx + 报告
```

语义在 pandoc 的 JSON AST 上处理，Markdown 与 LaTeX 由此汇聚到同一种结构；版式随后在 OOXML 层按样式 ID 施加，全部由 profile 驱动。包由纯 JS 的 zip 写入器重写：未触及的部件逐字节保持不变。运行时只依赖 Node 和 pandoc。

## 在 Agent 中使用

`skills/latex-to-word` 遵循 [agentskills.io](https://agentskills.io) 规范。把它链接到你的 Agent 查找 skill 的位置：

```bash
# 任何遵循 agentskills.io 约定的 Agent（ZCode、Claude Code 等）
npx -y skills add zhouzhq2021/latex-to-word
# 或手动链接
mkdir -p ~/.agents/skills && ln -s "$(pwd)/skills/latex-to-word" ~/.agents/skills/latex-to-word
```

之后说「把这个 LaTeX 工程导出成投稿用 Word」或 "convert this LaTeX project to Word for journal submission" 就会触发 skill 的工作流：`doctor` → `inspect` → 选 profile 导出 → 读报告 → 验证 → 交付。

## 社区

提问与展示欢迎到 [Discussions](https://github.com/zhouzhq2021/latex-to-word/discussions)；Bug 与期刊 profile 需求请提 [Issue](https://github.com/zhouzhq2021/latex-to-word/issues)（各有专属表单）。安全问题见 [SECURITY.md](SECURITY.md)。一切都在本地运行——稿件不会离开你的电脑。

## 局限

- 不是像素级保真的转换器：TikZ、beamer 幻灯片、自定义浮动体和文档类专属版式不在范围内。
- 精确编号需要先编译过一次 LaTeX（`.aux`）；否则按源码计数，对只用 `\include` 的工程可能与 PDF 不一致。
- 公式编号使用 Word 的 `eqArr`（Word 原生）；LibreOffice 的渲染略逊。
- `profile from-docx` 读取模板的字体、字号、间距和页面设置，而非期刊的全部规则。

## 开发

```bash
git clone https://github.com/zhouzhq2021/latex-to-word && cd latex-to-word
npm test          # 单元测试 + 合成端到端测试（需要 pandoc）
npm run check     # 语法 + skill 规范 + 单元测试
```

见 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [CHANGELOG.md](CHANGELOG.md)。

## 许可证

[MIT](LICENSE)
