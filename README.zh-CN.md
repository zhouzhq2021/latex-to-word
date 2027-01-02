# latex-to-word

**一条命令，把你的 LaTeX 稿件变成期刊要的 Word 文件——什么都不丢。**

[![CI](https://github.com/zhouzhq2021/latex-to-word/actions/workflows/ci.yml/badge.svg)](https://github.com/zhouzhq2021/latex-to-word/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/latex-to-word?color=blue)](https://www.npmjs.com/package/latex-to-word)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/zhouzhq2021/latex-to-word?style=social)](https://github.com/zhouzhq2021/latex-to-word/stargazers)

[English](README.md) · [Discussions](https://github.com/zhouzhq2021/latex-to-word/discussions) · [提 Issue](https://github.com/zhouzhq2021/latex-to-word/issues/new/choose)

![latex-to-word：左侧 LaTeX 源码，右侧导出的 Word 文档——带单位角标的作者、摘要、解析后的交叉引用、编号公式、图、三线表、参考文献](docs/preview.png)

## 30 秒看懂

「请提供 Word 版稿件。」如果你的论文是 LaTeX 写的，这句话通常意味着一整天。`pandoc paper.tex -o paper.docx` 能把文字搬过去，但把**让它成为一篇论文的东西**弄丢了。同一份源码，两个工具，都不用配置：

| 你的 `.tex` 里 | 纯 pandoc 的输出 | latex-to-word 的输出 |
|---|---|---|
| `Gas \ce{CO2(g)} dissolves` | `Gas dissolves` —— **化学式没了** | `Gas CO₂(g) dissolves` |
| `\qty{0.1}{\electronvolt\per\atom}` | `0.1 eV ⁻¹` —— **丢了一个单位** | `0.1 eV atom⁻¹` |
| `Eq.~\eqref{eq:a}` | `Eq. [eq:a]` —— **label 原样漏进正文** | `Eq. (1)` —— 真实编号，可点击 |
| `\author[1,2]{A. Smith}` + `\affil[1]{…}` | 只有作者，**单位被丢弃** | 作者带 `¹,²` 角标，单位逐条列出 |
| `\cite{x}`（已编译 `.bbl`） | 引用无法解析 | `[12]`，链接到文献表第 12 条 |

这几行不是挑出来的：是 pandoc 3.6 跑一个五行文件，旁边放 latex-to-word 跑同一个文件。pandoc 是极好的转换器，本工具就建在它之上——它只是不知道化学家的 `\ce{}` 是什么意思、图号从哪里来、期刊要什么格式。

```bash
npm install -g latex-to-word
latex-to-word export main.tex        # → main.docx。就这一条命令。
```

期刊从 `\documentclass`（`elsarticle`、`sn-jnl`、`Definitions_mdpi`、`achemso`、`neurips_2026`……）或 front matter 的 `journal:` 自动识别，并套用对应格式：纸张与边距、双倍或单倍行距、行号、标题和图注字号、三线表、参考文献表。内置 11 个 profile，从 *Nature*、*Science* 到 MDPI、ACS 和机器学习会议。其他期刊：把它的 Word 模板交给工具。

## 有什么不同

**编号来自 LaTeX，不是猜的。** 图、表、公式、文献编号从你上次编译产生的 `.aux`/`.bbl` 读取——Word 里写的就是 PDF 里写的，包括 `xr-hyper` 跨文档引用（正文里的「图 S3」指向 SI）。没有 `.aux`？按源码计数，报告里明说。**绝不静默编造。**

**懂化学和单位。** mhchem（`\ce`、`\pu`）和 siunitx（`\qty`、`\SI`、`\num`、`\unit`、`\DeclareSIUnit`）在 pandoc 看到之前就展开成正确的 Word 内容。简单行内公式变成带真实上下标的文字，复制粘贴不丢；分式、求和、矩阵、分段函数变成 Word 原生 OMML 公式，可以直接编辑。编号公式的编号用 Word 自己的方式右对齐（`eqArr`），不是 `\quad\text{(1)}` 硬凑的。

**标题区完整保留。** pandoc 会丢掉 `\affil` 和作者角标。latex-to-word 按期刊顺序重建标题、带角标的作者、单位、摘要、关键词。匿名审稿（NeurIPS、ACL）一个开关就能去掉。

**每次运行都可审计。** 报告列出哪些被展开、哪些保留为公式、哪些引用已解析、哪些图片找到或转换了。`latex-to-word audit out.docx` 再检查文件本身：XML 良构、域配平、链接能到达书签、没有残留 TeX、没有 `??`。有问题你在终端里读到，而不是在审稿人的邮件里。

**版式是 profile，不是改脚本。** 同一份源码加个参数就能导出 11 个 venue 的格式；期刊的 Word 模板一条命令提炼；改一个值用 `--set tables.style=grid`。你永远不需要为了改一个页边距去编辑 1,400 行的转换器。

**对局限很诚实。** Beamer、TikZ 为主的图、像素级复刻双栏 camera-ready——不在范围内，文档里写明了，而不是承诺做不到的事。

## 市面上还有什么

pandoc 那一列是我们在上面那个文件上实测的。商业 Word 插件那一列只写它们这一类工具普遍成立的事实；购买前请查看各家最新的功能列表。

| | 纯 pandoc | Word 插件（GrindEQ、TeX2Word） | 在线转换网站 | latex-to-word |
|---|---|---|---|---|
| Word 原生公式（OMML） | ✔ | ✔ | 不一 | ✔ |
| `\ce{}` / `\qty{}`（化学、单位） | ✘ 丢弃 | 未宣称支持 | ✘ | ✔ |
| `\ref` 编号来自你的 `.aux` | ✘ 靠猜 | ✘（拿不到 LaTeX 编译结果） | ✘ | ✔ |
| 从编译好的 `.bbl` 生成文献表并链接 `[n]` | ✘ | 未宣称支持 | ✘ | ✔ natbib + biblatex |
| 保留作者角标 + `\affil` | ✘ | ✔ | ✘ | ✔ |
| 期刊格式（行号、行距、三线表） | ✘ | ✘ | ✘ | ✔ 11 个 profile + 任意 Word 模板 |
| 离线运行，稿件不离开你的电脑 | ✔ | ✔ | **✘** | ✔ |
| 可脚本化、CI 友好、附带 Agent Skill | ✔ | ✘ | ✘ | ✔ |
| 价格 | 免费 | 付费 | 免费 / 增值 | 免费，MIT |

如果你整天在 Word 里工作，插件是合理选择；在线转换做作业没问题。这个工具是为**不能上传到任何地方、又必须按期刊格式交付**的那篇论文做的。

## 快速开始

需要 Node ≥ 18 和 pandoc ≥ 3.0。可选：`pdftoppm` 或 `gs`（处理 PDF/EPS 图片）。

```bash
latex-to-word export main.tex                     # 自动识别期刊 → main.docx，报告打印到终端
latex-to-word export main.tex --profile nature    # 手动指定：elsevier · nature · science · acs · mdpi · spj · neurips · acl · default · single · zh-thesis
latex-to-word export main.tex --reference-doc tpl.docx   # 期刊自己的 Word 模板说了算
latex-to-word export main.tex --set tables.style=grid --set page.size=letter
latex-to-word inspect main.tex                    # 先分诊：图、公式、标签、缺失图片；不写文件
latex-to-word audit manuscript.docx                # 对任意 .docx 做结构检查
latex-to-word profiles science                     # 打印 profile 的 YAML，复制后修改
```

Markdown 同样适用：front matter 变成标题区，`journal:` 选 profile，管道表变成三线表。

## 期刊 profile

| Profile | 适用 | 识别自 | 设定了什么 |
|---|---|---|---|
| `elsevier` | Elsevier 期刊 | `elsarticle`、`cas_*` | A4、Times 12 pt、双倍行距、连续行号 |
| `nature` | Springer Nature（*Nature* 系列、*Scientific Reports*） | `sn-jnl`、`sn-*` | A4、11 pt、双倍行距、连续行号 |
| `science` | *Science* / *Science Advances* | `science` | US Letter、12 pt、**单倍行距**（AAAS 的要求）、页码 |
| `acs` | ACS 期刊（JACS、*Nano Letters* 等） | `achemso` | US Letter、12 pt、双倍行距、行号、上标引用 |
| `mdpi` | MDPI 期刊 | `Definitions_mdpi` | A4、2.5 cm 边距、双倍行距、8 pt Arial 表格、章节编号 |
| `spj` | Science Partner Journals（*Energy Material Advances* 等） | `spj` | Letter、1.25 in 边距、Times 11 pt、图表引用加粗 |
| `neurips` | NeurIPS / ICLR / ICML——Word 审稿版 | `neurips_*`、`iclr*`、`icml*` | Letter、10 pt、1.5 倍行距、行号、**匿名** |
| `acl` | ACL / EMNLP / NAACL——Word 审稿版 | `acl`、`emnlp*`、`naacl*` | A4、11 pt、1.5 倍行距、行号、**匿名** |
| `default` | 其他（`article`、`revtex`、IEEE…） | — | Times 12 pt、双倍行距、连续行号 |
| `single` | 报告、自有行距要求的论文 | — | 单倍行距 |
| `zh-thesis` | 中文论文 | — | CJK 字体、首行缩进两字 |

每个 profile 的头部都注明了依据（`latex-to-word profiles science`）。出版社会改规则、各刊也有差异：profile 覆盖 95%，其余在期刊的 *Guide for Authors* 里，用 `--set key=value` 覆盖。

有 Word 模板但没有 profile 的期刊：

```bash
latex-to-word profile from-docx Elsevier-template.docx -o elsevier.yaml
latex-to-word export main.tex --profile elsevier.yaml
```

提炼器认识出版社实际使用的样式名——`Paragraph`/`Head`/`Legend`（Science Partner Journals）、`MainText`/`Head1`/`Literature`（MDPI）、`Body Text`/`Heading 1`（Springer Nature、Elsevier）、`Front/Title`/`Address`（Elsevier）——页码从页脚的 PAGE 域读取而不是猜测；模板的示例文字与其自身样式矛盾时，会在 `warnings` 里说明。模板本身不会进入本仓库，只记录样式名。

<details>
<summary>自己写一个最小 profile</summary>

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

每个键及默认值见 [`profiles/default.yaml`](profiles/default.yaml)。
</details>

## 用示例试一下

```bash
git clone https://github.com/zhouzhq2021/latex-to-word && cd latex-to-word
node bin/cli.mjs export examples/paper/main.tex --profile mdpi -o paper.docx --report md
```

`examples/paper/main.tex` 用到了 `\ce`、`\qty`、`booktabs`、`\ref`、编号公式和 authblk 式的作者。打开 `paper.docx`：就是本页顶部那张图。

## 支持范围

| 领域 | LaTeX | Markdown |
|---|---|---|
| 结构 | `\input`/`\include`、注释、`\graphicspath`、自定义宏、`\tableofcontents` → Word 目录域 | front matter、`toc: true` |
| 标题区 | `\title`、`\author[角标]`、`\affil`、`\date`、摘要、关键词、`\thanks`；`titleBlock.anonymous` 用于匿名审稿 | YAML `title`、`author`、`date`、`abstract`、`keywords` |
| 公式 | 简单行内 → 带真实上下标的文字；其余 → OMML；编号公式右对齐并带书签 | 同左 |
| 化学 / 单位 | `\ce`、`\pu`、`\qty`、`\SI`、`\num`、`\unit`、`\DeclareSIUnit` | 文中的 `\ce{}`/`\qty{}` |
| 交叉引用 | `\ref`、`\eqref`、`\autoref`、`\cref`、`\pageref`；`xr-hyper` 跨文档；`fields` 模式 = 可更新的 Word REF 域 | — |
| 文献 | natbib **或** biblatex 的 `.bbl`，`[n]` 链接到文献表；`.bib` + CSL 走 pandoc | `[@key]` |
| 图片 | 路径与扩展名解析，PDF/EPS → PNG（带缓存），限制宽度，标题绑定 | 同左 |
| 表格 | booktabs 三线表（或网格表），表头跨页重复，行不拆分，宽度自适应 | 管道表 |
| 页面 | 页面设置、行号、页码、行距、标题、图注、文献表 | 同左 |

## 工作原理

```
输入（.md | .tex 工程）
  │ 预检：\input、注释、导言区、.aux/.bbl、图片
  ├─ 第 1 遍：pandoc -t json ──► AST 变换（语义：公式、引用、文献、浮动体）
  ├─ 第 2 遍：pandoc -f json -t docx --reference-doc（运行时由 profile 生成）
  └─ OOXML 后处理（版式：样式、表格、公式、节）──► .docx + 报告
```

语义在 pandoc 的 JSON AST 上处理，Markdown 与 LaTeX 由此汇聚到同一种结构；版式随后在 OOXML 层按样式 ID 施加，全部由 profile 驱动。包由纯 JS 的 zip 写入器重写，未触及的部件逐字节保持不变。运行时依赖：Node 和 pandoc。没有别的。

## 在 Agent 中使用

`skills/latex-to-word` 遵循 [agentskills.io](https://agentskills.io) 规范——Claude Code、ZCode 等助手一句话就能跑完整流程（分诊 → 导出 → 读报告 → 验证 → 交付）。

```bash
npx -y skills add zhouzhq2021/latex-to-word
# 或手动链接
mkdir -p ~/.agents/skills && ln -s "$(pwd)/skills/latex-to-word" ~/.agents/skills/latex-to-word
```

## Star

[![Star History Chart](https://api.star-history.com/svg?repos=zhouzhq2021/latex-to-word&type=Date)](https://www.star-history.com/#zhouzhq2021/latex-to-word&Date)

项目刚起步——如果它帮你省下了一天，一个 star 就是让其他人知道它存在的方式。

## 社区

提问与展示：[Discussions](https://github.com/zhouzhq2021/latex-to-word/discussions)。Bug 与期刊 profile 需求：[Issues](https://github.com/zhouzhq2021/latex-to-word/issues)（各有专属表单）。安全：[SECURITY.md](SECURITY.md)。一切都在本地运行——稿件不会离开你的电脑。

## 局限

- 不适用于 beamer、TikZ 为主的图、或复刻双栏 camera-ready（CVPR、ACL 终稿）：那些留在 LaTeX；`neurips` 和 `acl` profile 用于审稿版。
- 精确编号需要先编译过一次 LaTeX（`.aux`）；否则按源码计数，对只用 `\include` 的工程可能与 PDF 不一致。
- 公式编号使用 Word 的 `eqArr`；LibreOffice 的渲染略逊（如果你用 LibreOffice，`--set equations.numbers=inline`）。
- 期刊 profile 是出版社声明的格式，不是每本期刊的例外——请核对 *Guide for Authors*。

## 开发

```bash
git clone https://github.com/zhouzhq2021/latex-to-word && cd latex-to-word
npm test          # 41 个测试：单元 + 合成端到端（需要 pandoc）
npm run check     # 语法、skill 规范、单元测试
```

见 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [CHANGELOG.md](CHANGELOG.md)。预览图用 `python3 scripts/make-preview.py <exported.docx>` 从 `examples/paper` 的真实导出重新生成。

## 许可证

[MIT](LICENSE)
