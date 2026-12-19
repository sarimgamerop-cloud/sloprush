<div align="center">

<a href="https://github.com/sarimgamerop-cloud/sloprush">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-on-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="./assets/logo-on-light.png">
    <img alt="SlopRush" src="./assets/logo-on-light.png" width="520">
  </picture>
</a>

<br>

### <img src="./assets/icons/zap.png" alt="" width="24" height="24" style="vertical-align: middle"> Stop shipping AI slop. Start rushing good websites.

**One file. Zero dependencies. Any coding agent.**
SlopRush scaffolds an agent-driven workflow that makes your AI build sites that actually look designed.

<br>

![Node](https://img.shields.io/badge/node-%E2%89%A518-5BF0A0?style=for-the-badge&logo=nodedotjs&logoColor=white&labelColor=17171c)
![Dependencies](https://img.shields.io/badge/dependencies-0-00D9F5?style=for-the-badge&labelColor=17171c)
![Single file](https://img.shields.io/badge/single_file-sloprush.mjs-FFD83D?style=for-the-badge&labelColor=17171c)
![Agents](https://img.shields.io/badge/agents-15_supported-A8F5C6?style=for-the-badge&labelColor=17171c)

<br>

[**Quick start**](#-quick-start) ·
[**How it works**](#-how-it-works) ·
[**Usage**](#-usage) ·
[**What you get**](#-what-you-get) ·
[**Agents**](#-supported-agents) ·
[**FAQ**](#-faq)

<br>

<img src="./assets/icon.png" alt="" width="110">

</div>

<br>

---

<br>

## <img src="./assets/icons/rocket.png" alt="" width="22" height="22" style="vertical-align: middle"> Quick start

> **Requires:** [Node.js](https://nodejs.org) 18 or newer. That's the whole install. No `npm install`, no build step.

```bash
git clone https://github.com/sarimgamerop-cloud/sloprush.git
cd sloprush
node sloprush.mjs
```

That's it. A wizard walks you through the rest. <img src="./assets/icons/star.png" alt="" width="16" height="16" style="vertical-align: middle">

<details>
<summary><b><img src="./assets/icons/lightbulb.png" alt="" width="16" height="16" style="vertical-align: middle"> Heads up on Node versions</b></summary>

<br>

SlopRush itself runs on Node 18+. The Context7 MCP server it can set up for your agent needs Node **22.13+**. If you skip MCP servers, 18 is plenty.

</details>

<br>

## <img src="./assets/icons/compass.png" alt="" width="22" height="22" style="vertical-align: middle"> How it works

<div align="center">
  <img src="./assets/workflow.png" alt="SlopRush workflow: clone and run, answer the wizard, it scaffolds, it installs the kit, hand it to your agent" width="100%">
</div>

<br>

1. **Clone & run.** Clone the repo, `cd` in, run `node sloprush.mjs`.
2. **Answer the wizard.** Site type, audience, palette, fonts, style, stack, sections, motion, quality bar. Skip anything and it becomes **AUTO**: your agent researches the best option itself.
3. **It scaffolds.** Writes a `brief/`, a `design.md`, a `PROMPT.md` and the rules file your agent reads.
4. **It installs the kit.** Design skills, MCP servers and an optional UI component kit, for exactly the agents you picked.
5. **Hand it to the agent.** Fill in `brief/content.md`, launch your agent in the folder, paste `PROMPT.md`.

<br>

## <img src="./assets/icons/sparkles.png" alt="" width="22" height="22" style="vertical-align: middle"> Built with SlopRush

<table>
<tr>
<td width="50%" valign="top">
<a href="./assets/shoptrack.png"><img src="./assets/shoptrack.png" alt="ShopTrack homepage: Know what your shop did today, with a searchable day book and daily takings" width="100%"></a>
<p><b>ShopTrack</b> — a searchable day book for shop takings, stock counts and supplier orders.</p>
</td>
<td width="50%" valign="top">
<a href="./assets/portfolio.png"><img src="./assets/portfolio.png" alt="Sarim Ali portfolio homepage: I build software that holds up" width="100%"></a>
<p><b>Sarim Ali Portfolio</b> — a portfolio for a full-stack developer, built around projects and the stack behind them.</p>
</td>
</tr>
</table>

<br>

## <img src="./assets/icons/sliders.png" alt="" width="22" height="22" style="vertical-align: middle"> Usage

```bash
node sloprush.mjs                     # full wizard
node sloprush.mjs ./my-site           # wizard, folder pre-answered
node sloprush.mjs ./my-site --yes     # no questions, the AI decides everything
node sloprush.mjs --dry-run           # preview only, writes and installs nothing
```

### Options

| Flag | What it does |
| :--- | :--- |
| `-d, --dir <path>` | Target directory (asked interactively if omitted) |
| `-a, --agent <ids>` | Comma list of agents, e.g. `opencode,claude-code,cursor`. Default: auto-detect what's installed |
| `-g, --global` | Install skills globally (`~`) instead of into the project |
| `-y, --yes` | No questions, the AI decides every design decision |
| `--no-install` | Create files only, install nothing |
| `--no-git` | Skip `git init` |
| `--no-ui` | Skip the shadcn/ui + Magic UI kit |
| `--dry-run` | Show what would happen |
| `-h, --help` | Show all options |

### Examples

```bash
# I know my agents, just scaffold it
node sloprush.mjs ./portfolio -a claude-code,cursor

# Files only, I'll handle installs myself
node sloprush.mjs ./portfolio --no-install --no-git

# Hands-off: let the AI make every call
node sloprush.mjs ./portfolio --yes
```

<br>

## <img src="./assets/icons/package.png" alt="" width="22" height="22" style="vertical-align: middle"> What you get

```text
my-site/
├── brief/
│   ├── overview.md          # what the site is and why
│   ├── content.md           # fill every [FILL] here
│   ├── audience.md          # who it's for
│   ├── auto-decisions.md    # what the AI will decide, and how
│   ├── references/          # drop 3-5 inspiration sites here
│   └── assets/
├── tools/
│   └── ui.mjs               # shadcn/ui + Magic UI registry helper
├── design.md                # palette, type, spacing, motion
├── PROMPT.md                # paste this into your agent
├── AGENTS.md / CLAUDE.md …  # rules file for each agent you chose
├── setup.txt                # transcript of every answer + command
└── .workflow/               # saved answers and the install log
```

<br>

## <img src="./assets/icons/wrench.png" alt="" width="22" height="22" style="vertical-align: middle"> What gets installed

<table>
<tr>
<td width="33%" valign="top">

#### <img src="./assets/icons/palette.png" alt="" width="18" height="18" style="vertical-align: middle"> Skills

- **Hallmark**: anti-slop design skill
- **web-design-guidelines**: Vercel's review skill
- **frontend-design**: Anthropic's design skill *(optional)*

</td>
<td width="33%" valign="top">

#### <img src="./assets/icons/plug.png" alt="" width="18" height="18" style="vertical-align: middle"> MCP servers

- **Playwright**: the agent sees and screenshots the real page
- **Context7**: current framework docs, not stale training data

</td>
<td width="33%" valign="top">

#### <img src="./assets/icons/blocks.png" alt="" width="18" height="18" style="vertical-align: middle"> UI kit

- **shadcn/ui** + **Magic UI**
- Registry-first through `tools/ui.mjs`
- No MCP server, so no standing token cost

</td>
</tr>
</table>

Optional extras: `puppeteer-core` for browser checks, and Playwright Chromium (~150 MB).

> <img src="./assets/icons/shield.png" alt="" width="14" height="14" style="vertical-align: middle"> Skills can run scripts. Everything installed is logged to `.workflow/setup.log` so you can skim it.

<br>

## <img src="./assets/icons/bot.png" alt="" width="22" height="22" style="vertical-align: middle"> Supported agents

SlopRush auto-detects what you have installed and writes the right rules file and MCP config for each.

<div align="center">

| | | | |
| :---: | :---: | :---: | :---: |
| **opencode** | **Claude Code** | **Cursor** | **OpenAI Codex CLI** |
| **Gemini CLI** | **GitHub Copilot** | **Windsurf** | **Cline** |
| **Roo Code** | **Kilo Code** | **Goose** | **Amp** |
| **Factory Droid** | **Kiro CLI** | **Qwen Code** | **Antigravity** |

</div>

<br>

## <img src="./assets/icons/refresh.png" alt="" width="22" height="22" style="vertical-align: middle"> Resume anytime

Every finished step is saved. Hit `Ctrl+C` whenever you like, then run SlopRush on the same folder again and it offers to reuse your saved answers. Command-line flags always win over restored answers.

```bash
node tools/ui.mjs setup      # one-time, once your React + Tailwind app exists
node tools/ui.mjs list       # browse components by hand
node tools/ui.mjs add <name> # install a component
```

<br>

## <img src="./assets/icons/help.png" alt="" width="22" height="22" style="vertical-align: middle"> FAQ

<details>
<summary><b>Do I need to run <code>npm install</code>?</b></summary>

<br>

No. SlopRush is a single `.mjs` file with zero dependencies. Clone, `cd`, `node sloprush.mjs`.

</details>

<details>
<summary><b>What does "AUTO" mean?</b></summary>

<br>

Any wizard question you skip becomes AUTO. Your agent researches the best option itself using Hallmark, Context7 and Playwright, then records its decision in `brief/auto-decisions.md`.

</details>

<details>
<summary><b>My terminal shows weird symbols or no colour.</b></summary>

<br>

Set `SLOPRUSH_ASCII=1` for plain ASCII symbols, or `NO_COLOR=1` to turn colour off.

</details>

<details>
<summary><b>Can I try it without changing anything?</b></summary>

<br>

Yes: `node sloprush.mjs --dry-run` shows what would happen and writes nothing.

</details>

<br>

---

<div align="center">

<br>

<img src="./assets/icon.png" alt="SlopRush" width="64">

**Built to make AI-made websites look human-made.**

<sub>Found it useful? Leave a <img src="./assets/icons/star.png" alt="" width="16" height="16" style="vertical-align: middle"> and rush some slop out of the internet.</sub>

<br>

![agents](https://img.shields.io/badge/-ai--agents-17171c?style=flat-square)
![claude-code](https://img.shields.io/badge/-claude--code-17171c?style=flat-square)
![cursor](https://img.shields.io/badge/-cursor-17171c?style=flat-square)
![codex](https://img.shields.io/badge/-codex-17171c?style=flat-square)
![web-design](https://img.shields.io/badge/-web--design-17171c?style=flat-square)
![scaffolder](https://img.shields.io/badge/-scaffolder-17171c?style=flat-square)
![mcp](https://img.shields.io/badge/-mcp-17171c?style=flat-square)
![nodejs](https://img.shields.io/badge/-nodejs-17171c?style=flat-square)
![zero-dependencies](https://img.shields.io/badge/-zero--dependencies-17171c?style=flat-square)

</div>
