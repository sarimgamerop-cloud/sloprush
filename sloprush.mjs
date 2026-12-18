#!/usr/bin/env node
// sloprush.mjs  ·  SlopRush
// Interactive scaffolder for an agent-driven, anti-"AI slop" website workflow.
// Zero dependencies. Needs Node 18+ (Context7 MCP itself needs 22.13+).
//
//   node sloprush.mjs                    full wizard
//   node sloprush.mjs ./my-site          wizard, directory pre-answered
//   node sloprush.mjs ./my-site --yes    no questions, the AI decides everything
//
// Run with --help for all options.

import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync, appendFileSync, copyFileSync } from "node:fs";
import { join, resolve, dirname, basename } from "node:path";
import { homedir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import readline from "node:readline";
import { createInterface } from "node:readline/promises";

// ════════════════════════════════════════════════════════════════════════════
// args
// ════════════════════════════════════════════════════════════════════════════
const opts = { agents: null, global: false, install: true, git: true, ui: true, dry: false, yes: false, dir: null, help: false };
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "-a" || a === "--agent") opts.agents = argv[++i];
    else if (a.startsWith("--agent=")) opts.agents = a.slice(8);
    else if (a === "-d" || a === "--dir") opts.dir = argv[++i];
    else if (a.startsWith("--dir=")) opts.dir = a.slice(6);
    else if (a === "-g" || a === "--global") opts.global = true;
    else if (a === "--no-install") opts.install = false;
    else if (a === "--no-git") opts.git = false;
    else if (a === "--no-ui") opts.ui = false;
    else if (a === "--dry-run") opts.dry = true;
    else if (a === "-y" || a === "--yes") opts.yes = true;
    else if (a.startsWith("-")) console.error(`Unknown option ${a} (ignored)`);
    else if (!opts.dir) opts.dir = a;
  }
}
const DRY = opts.dry;

if (opts.help) {
  console.log(`
SlopRush - agent workflow scaffolder

Usage: node sloprush.mjs [directory] [options]

  -d, --dir <path>       Target directory (asked interactively if omitted)
  -a, --agent <ids>      Comma list of agents, e.g. opencode,claude-code,cursor
                         (default: auto-detect installed agents)
  -g, --global           Install skills globally (~) instead of into the project
  -y, --yes              No questions: the AI decides every design decision
      --no-install       Create files only, install nothing
      --no-git           Skip git init
      --no-ui            Skip the shadcn/ui + Magic UI kit (tool, skill, rules)
      --dry-run          Show what would happen, write and install nothing
  -h, --help             This help

Any answer you skip in the wizard becomes AUTO: the agent researches the best
option itself (Hallmark skill + Context7 + Playwright) and records it.
`);
  process.exit(0);
}

// ════════════════════════════════════════════════════════════════════════════
// terminal styling
// ════════════════════════════════════════════════════════════════════════════
const OUT = process.stdout;
const COLOR = !!OUT.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";
const TRUE = COLOR && /truecolor|24bit/i.test(process.env.COLORTERM || "");
const INTERACTIVE = !!process.stdin.isTTY && !!OUT.isTTY && !opts.yes;

const wrap = (o, cl) => (s) => (COLOR ? `\x1b[${o}m${s}\x1b[${cl}m` : String(s));
const c = {
  bold: wrap(1, 22), dim: wrap(2, 22), italic: wrap(3, 23),
  red: wrap(31, 39), green: wrap(32, 39), yellow: wrap(33, 39), blue: wrap(34, 39),
  magenta: wrap(35, 39), cyan: wrap(36, 39), gray: wrap(90, 39), white: wrap(97, 39),
};
const to256 = (r, g, b) => 16 + 36 * Math.round(r / 51) + 6 * Math.round(g / 51) + Math.round(b / 51);
const fgRgb = (r, g, b) => wrap(TRUE ? `38;2;${r};${g};${b}` : `38;5;${to256(r, g, b)}`, 39);
const bgRgb = (r, g, b) => wrap(TRUE ? `48;2;${r};${g};${b}` : `48;5;${to256(r, g, b)}`, 49);
const hex2rgb = (h) => [0, 2, 4].map((i) => parseInt(h.replace("#", "").slice(i, i + 2), 16));
const rgb2hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
const mix = (h1, h2, t) => { const a = hex2rgb(h1), b = hex2rgb(h2); return rgb2hex(...a.map((v, i) => v + (b[i] - v) * t)); };
// All symbols live here as \u escapes (only glyphs WITHOUT an emoji form, so terminals never swap in colour emoji). Set SLOPRUSH_ASCII=1 (or TERM=linux) for plain ASCII.
const UNICODE = process.env.SLOPRUSH_ASCII !== "1" && process.env.TERM !== "linux";
const S = UNICODE ? {
  tick: "\u2713", cross: "\u2717", warn: "\u25B2", auto: "\u2726", dia: "\u25C6", dia2: "\u25C8",
  ask: "\u25B8", ptr: "\u276F", on: "\u25CF", off: "\u25CB", chk: "\u25C9", unchk: "\u25EF",
  add: "\u271A", upd: "\u21BB", skip: "\u2298", stop: "\u25A0", star: "\u2605",
  gear: "\u2756", down: "\u25BC", pen: "\u270E", go: "\u27A4", dots: "\u2026",
  n1: "\u278A", n2: "\u278B", n3: "\u278C",
} : {
  tick: "v", cross: "x", warn: "!", auto: "*", dia: "#", dia2: "#", ask: ">", ptr: ">", on: "(*)", off: "( )",
  chk: "[x]", unchk: "[ ]", add: "+", upd: "~", skip: "=", stop: "#", star: "*",
  gear: "*", down: "v", pen: "*", go: ">", dots: "...", n1: "1.", n2: "2.", n3: "3.",
};
const swatch = (hex) => (COLOR ? bgRgb(...hex2rgb(hex))("  ") : "");

const STOPS = [[0, 229, 255], [124, 255, 178], [255, 226, 89]];
function grad(text, stops = STOPS) {
  if (!COLOR) return text;
  const chars = [...text];
  return chars.map((ch, i) => {
    if (ch === " ") return ch;
    const t = chars.length < 2 ? 0 : i / (chars.length - 1);
    const seg = t * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(seg));
    const f = seg - k;
    const col = stops[k].map((v, j) => v + (stops[k + 1][j] - v) * f);
    return fgRgb(...col.map(Math.round))(ch);
  }).join("");
}

const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
function clip(s, w) {
  let out = "", vis = 0;
  for (let i = 0; i < s.length;) {
    if (s[i] === "\x1b") {
      const m = /^\x1b\[[0-9;]*m/.exec(s.slice(i));
      if (m) { out += m[0]; i += m[0].length; continue; }
    }
    if (vis >= w) { if (COLOR) out += "\x1b[0m"; break; }
    out += s[i]; vis++; i++;
  }
  return out;
}
const cols = () => (OUT.columns || 80);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nap = (ms) => (COLOR ? sleep(ms) : Promise.resolve());
const log = (m = "") => console.log(m);

const showCursor = () => { if (OUT.isTTY) OUT.write("\x1b[?25h"); };
const hideCursor = () => { if (OUT.isTTY) OUT.write("\x1b[?25l"); };
process.on("exit", showCursor);
function abort() {
  showCursor();
  let note = "";
  try {
    // Progress is already on disk (every finished step is saved). Just log the stop and say how to resume.
    if (root && !DRY && existsSync(SETUP_TXT())) {
      appendFileSync(SETUP_TXT(), `\n[${new Date().toISOString()}] ABORTED (Ctrl+C)\n`);
      if (loadAnswerSnapshot()) note = `\n  ${c.dim("Your answers so far are saved in setup.txt. Run again on the same folder to resume.")}`;
    }
  } catch {}
  console.log(`\n\n  ${c.yellow(S.stop)} Aborted.${note}\n`);
  process.exit(130);
}
process.on("SIGINT", abort);
process.on("SIGTERM", abort);
process.on("SIGHUP", abort);
if (process.stdin.isTTY) readline.emitKeypressEvents(process.stdin);

// ════════════════════════════════════════════════════════════════════════════
// UI primitives
// ════════════════════════════════════════════════════════════════════════════
async function banner() {
  const G = {
    S: ["███████╗", "██╔════╝", "███████╗", "╚════██║", "███████║", "╚══════╝"],
    L: ["██╗     ", "██║     ", "██║     ", "██║     ", "███████╗", "╚══════╝"],
    O: [" ██████╗ ", "██╔═══██╗", "██║   ██║", "██║   ██║", "╚██████╔╝", " ╚═════╝ "],
    P: ["██████╗ ", "██╔══██╗", "██████╔╝", "██╔═══╝ ", "██║     ", "╚═╝     "],
    R: ["██████╗ ", "██╔══██╗", "██████╔╝", "██╔══██╗", "██║  ██║", "╚═╝  ╚═╝"],
    U: ["██╗   ██╗", "██║   ██║", "██║   ██║", "██║   ██║", "╚██████╔╝", " ╚═════╝ "],
    H: ["██╗  ██╗", "██║  ██║", "███████║", "██╔══██║", "██║  ██║", "╚═╝  ╚═╝"],
  };
  const art = [0, 1, 2, 3, 4, 5].map((r) => [..."SLOPRUSH"].map((ch) => G[ch][r]).join(""));
  log();
  if (cols() < 72) log("  " + grad(`${S.dia} S l o p R u s h`));
  else for (const l of art) { log("  " + grad(l)); await nap(45); }
  log();
  log("  " + c.bold(grad(`${S.star} SlopRush`)) + c.dim("  ·  agent workflow scaffolder  ·  anti-slop websites  ·  any coding agent"));
  log();
}

const SEC_ICONS = [S.dia, S.dia2, S.auto, S.gear, S.pen, S.go];
function section(n, total, title) {
  const left = `  \u2501\u2501 ${SEC_ICONS[(n - 1) % SEC_ICONS.length]} ${n}/${total} `;
  const fill = "\u2501".repeat(Math.max(4, Math.min(cols() - 4, 64) - strip(left).length - title.length - 2));
  log(`\n${grad(left + title + " " + fill)}\n`);
}

function box(title, lines0, color = c.cyan, gap = false) {
  const lines = gap ? lines0.flatMap((l, i) => (i < lines0.length - 1 ? [l, ""] : [l])) : lines0;
  const inner = Math.min(cols() - 8, Math.max(strip(title).length + 2, ...lines.map((l) => strip(l).length)));
  const top = `  ${color("\u256D\u2500")} ${c.bold(title)} ${color("\u2500".repeat(Math.max(1, inner - strip(title).length - 1)) + "\u256E")}`;
  log(top);
  for (const l of lines) {
    const t = clip(l, inner);
    log(`  ${color("\u2502")} ${t}${" ".repeat(Math.max(0, inner - strip(t).length))} ${color("\u2502")}`);
  }
  log(`  ${color("\u2570" + "\u2500".repeat(inner + 2) + "\u256F")}`);
}

const bar = (f, w = 30) => { const n = Math.round(f * w); return grad("\u2588".repeat(n) || "") + c.gray("\u2591".repeat(w - n)); };

function spinner(text) {
  const frames = "\u280B\u2819\u2839\u2838\u283C\u2834\u2826\u2827\u2807\u280F".split("");
  let i = 0, cur = text;
  const t0 = Date.now();
  const secs = () => c.dim(`${((Date.now() - t0) / 1000).toFixed(1)}s`);
  let id = null;
  if (COLOR) {
    hideCursor();
    id = setInterval(() => OUT.write("\r\x1b[2K" + clip(`  ${c.cyan(frames[i++ % frames.length])} ${cur} ${secs()}`, cols() - 1)), 80);
  } else log(`  ${S.dots} ${text}`);
  return {
    update(t) { cur = t; },
    stop(state, msg) {
      if (id) { clearInterval(id); OUT.write("\r\x1b[2K"); showCursor(); }
      const icon = state === "ok" ? c.green(S.tick) : state === "warn" ? c.yellow(S.warn) : c.red(S.cross);
      log(`  ${icon} ${msg ?? cur} ${COLOR ? secs() : ""}`);
    },
  };
}

// ---- setup transcript / reusable answers ---------------------------------
const SETUP_TXT = () => join(root, "setup.txt");
const ANSWER_MARKER = "\n--- SLOPRUSH_SAVED_ANSWERS_JSON ---\n";
const ANSWER_END = "\n--- END_SLOPRUSH_SAVED_ANSWERS_JSON ---\n";
function recordPrompt(question, answer) {
  if (DRY || !root) return;
  try {
    mkdirSync(root, { recursive: true });
    appendFileSync(SETUP_TXT(), `[${new Date().toISOString()}] ${question}\n> ${String(answer ?? "(AUTO / skipped)")}\n\n`);
  } catch {}
}
function saveAnswerSnapshot(A) {
  if (DRY || !root) return;
  try {
    const p = SETUP_TXT();
    let prior = existsSync(p) ? readFileSync(p, "utf8") : "# SlopRush setup transcript\n\nThis file records manual prompts, selected answers, commands, output, and failures.\n";
    const oldAt = prior.indexOf(ANSWER_MARKER);
    if (oldAt >= 0) {
      const oldEnd = prior.indexOf(ANSWER_END, oldAt + ANSWER_MARKER.length);
      if (oldEnd >= 0) prior = prior.slice(0, oldAt) + prior.slice(oldEnd + ANSWER_END.length);
    }
    writeFileSync(p, prior + ANSWER_MARKER + JSON.stringify(A, null, 2) + ANSWER_END);
  } catch {}
}
function loadAnswerSnapshot() {
  const p = SETUP_TXT();
  if (!existsSync(p)) return null;
  try {
    const raw = readFileSync(p, "utf8");
    const at = raw.lastIndexOf(ANSWER_MARKER);
    if (at < 0) return null;
    const end = raw.indexOf(ANSWER_END, at + ANSWER_MARKER.length);
    if (end < 0) return null;
    const value = JSON.parse(raw.slice(at + ANSWER_MARKER.length, end));
    return value && typeof value === "object" && value.installs && Array.isArray(value.agents) ? value : null;
  } catch { return null; }
}

// Command-line flags always win over answers restored from setup.txt.
function applyFlagOverrides(A) {
  const ov = [];
  if (opts.agents) { A.agents = parseAgentList(opts.agents); ov.push("--agent"); }
  if (opts.global) { A.scope = "global"; ov.push("--global"); }
  if (ov.length) log(`  ${c.cyan(S.dia)} Command-line flags override the saved answers: ${ov.join(", ")}`);
}

// ---- text prompt -----------------------------------------------------------
async function ask(question, { hint = "Enter to skip", def = "", validate, collapse = true } = {}) {
  const rl = createInterface({ input: process.stdin, output: OUT });
  rl.on("SIGINT", () => { rl.close(); abort(); });
  let lines = 0;
  try {
    for (;;) {
      log(`  ${c.cyan(S.ask)} ${c.bold(question)}${hint ? " " + c.dim(`(${hint})`) : ""}`);
      const raw = (await rl.question(`  ${c.cyan("\u203A")} ${def ? c.dim(`[${def}] `) : ""}`)).trim();
      lines += 2;
      const v = raw || def;
      if (validate && v) {
        const err = validate(v);
        if (err) { log(`    ${c.red(S.cross)} ${err}`); lines += 1; continue; }
      }
      rl.close();
      recordPrompt(question, v || "(AUTO / skipped)");
      if (collapse && lines * 1 < 12 && v.length < cols() - 12) {
        OUT.write(`\x1b[${lines}A\x1b[0J`);
        log(`  ${v ? c.green(S.tick) : c.cyan(S.auto)} ${question}  ${v ? c.white(v) : c.cyan("AUTO")}`);
      } else log();
      return v;
    }
  } finally { rl.close(); }
}

// ---- arrow-key select / multi-select --------------------------------------
const AUTO_OPT = { label: `${S.auto} Let the AI decide`, value: null, auto: true, exclusive: true, desc: "researches with Hallmark \u00B7 Context7 \u00B7 Playwright" };

function pick(question, options, { multi = false, def = 0, defaults = [], hint = "" } = {}) {
  return new Promise((resolveP) => {
    const n = options.length;
    let idx = Math.min(def, n - 1);
    let sel = new Set(defaults);
    let drawn = 0;
    const stdin = process.stdin;

    const draw = () => {
      if (drawn) OUT.write(`\x1b[${drawn}A\x1b[0J`);
      const w = cols() - 2;
      const lines = [`  ${c.cyan(S.ask)} ${c.bold(question)}${hint ? " " + c.dim(hint) : ""}`];
      options.forEach((o, i) => {
        const active = i === idx;
        const mark = multi ? (sel.has(o.value) ? c.green(S.chk) : c.gray(S.unchk)) : (active ? c.cyan(S.on) : c.gray(S.off));
        const ptr = active ? c.cyan(S.ptr) : " ";
        let label = o.auto ? c.cyan(o.label) : o.label;
        if (active) label = c.bold(label);
        lines.push(`  ${ptr} ${mark} ${label}${o.sw ? "  " + o.sw : ""}${o.tag ? "  " + o.tag : ""}${o.desc ? "  " + c.dim(o.desc) : ""}`);
      });
      lines.push(c.dim(multi ? "     \u2191/\u2193 move \u00B7 space toggle \u00B7 a all \u00B7 enter confirm" : "     \u2191/\u2193 move \u00B7 enter select \u00B7 1-9 jump"));
      OUT.write(lines.map((l) => clip(l, w)).join("\n") + "\n");
      drawn = lines.length;
    };

    const result = () => (multi ? [...sel] : options[idx].value);
    const finish = () => {
      stdin.removeListener("keypress", onKey);
      stdin.setRawMode(false);
      stdin.pause();
      OUT.write(`\x1b[${drawn}A\x1b[0J`);
      showCursor();
      let shown;
      if (multi) {
        const labels = options.filter((o) => sel.has(o.value)).map((o) => (o.auto ? "AUTO" : o.label));
        shown = labels.length ? labels.join(", ") : "none";
      } else shown = options[idx].auto ? "AUTO" : options[idx].label;
      recordPrompt(question, shown);
      const hasAuto = options.some((o) => o.exclusive);
      const isAuto = multi ? hasAuto && (sel.size === 0 || (sel.size === 1 && sel.has(null))) : options[idx].auto;
      log(clip(`  ${isAuto ? c.cyan(S.auto) : c.green(S.tick)} ${question}  ${isAuto ? c.cyan("AUTO") : c.white(shown)}`, cols() - 1));
      resolveP(result());
    };

    const toggle = (o) => {
      if (o.exclusive) { sel = sel.has(o.value) ? new Set() : new Set([o.value]); return; }
      for (const x of options) if (x.exclusive) sel.delete(x.value);
      sel.has(o.value) ? sel.delete(o.value) : sel.add(o.value);
    };

    const onKey = (str, key = {}) => {
      if (key.ctrl && key.name === "c") return abort();
      if (key.name === "up" || key.name === "k") idx = (idx - 1 + n) % n;
      else if (key.name === "down" || key.name === "j") idx = (idx + 1) % n;
      else if (/^[1-9]$/.test(str || "")) idx = Math.min(n - 1, Number(str) - 1);
      else if (multi && key.name === "space") toggle(options[idx]);
      else if (multi && key.name === "a") {
        const all = options.filter((o) => !o.exclusive);
        const full = all.every((o) => sel.has(o.value));
        sel = full ? new Set() : new Set(all.map((o) => o.value));
      } else if (key.name === "return") return finish();
      draw();
    };

    hideCursor();
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("keypress", onKey);
    draw();
  });
}

const confirm = (q, def = true) =>
  pick(q, [{ label: "Yes", value: true }, { label: "No", value: false }], { def: def ? 0 : 1 });

// ════════════════════════════════════════════════════════════════════════════
// registries
// ════════════════════════════════════════════════════════════════════════════
// rules : instruction file the agent reads        mcp : how MCP servers get registered
const AGENTS = [
  { id: "opencode", name: "opencode", bins: ["opencode"], dirs: ["~/.config/opencode", "~/.opencode"], rules: "AGENTS.md", mcp: "opencode", launch: "opencode" },
  { id: "claude-code", name: "Claude Code", bins: ["claude"], dirs: ["~/.claude"], rules: "CLAUDE.md", mcp: "mcp-json", launch: "claude" },
  { id: "cursor", name: "Cursor", bins: ["cursor"], dirs: ["~/.cursor"], rules: "AGENTS.md", mcp: "cursor", launch: "cursor ." },
  { id: "codex", name: "OpenAI Codex CLI", bins: ["codex"], dirs: ["~/.codex"], rules: "AGENTS.md", mcp: "codex", launch: "codex" },
  { id: "gemini-cli", name: "Gemini CLI", bins: ["gemini"], dirs: ["~/.gemini"], rules: "GEMINI.md", mcp: "gemini", launch: "gemini" },
  { id: "github-copilot", name: "GitHub Copilot", bins: ["copilot"], dirs: ["~/.copilot"], rules: ".github/copilot-instructions.md", mcp: "vscode", launch: "code ." },
  { id: "windsurf", name: "Windsurf", bins: ["windsurf"], dirs: ["~/.codeium/windsurf"], rules: "AGENTS.md", mcp: "windsurf", launch: "windsurf ." },
  { id: "cline", name: "Cline", bins: [], dirs: ["~/.cline"], rules: ".clinerules/workflow.md", mcp: "manual", launch: "code ." },
  { id: "roo", name: "Roo Code", bins: [], dirs: ["~/.roo"], rules: ".roo/rules/workflow.md", mcp: "roo", launch: "code ." },
  { id: "kilo", name: "Kilo Code", bins: ["kilo"], dirs: ["~/.kilocode"], rules: "AGENTS.md", mcp: "manual", launch: "kilo" },
  { id: "goose", name: "Goose", bins: ["goose"], dirs: ["~/.config/goose"], rules: "AGENTS.md", mcp: "manual", launch: "goose" },
  { id: "amp", name: "Amp", bins: ["amp"], dirs: ["~/.config/amp"], rules: "AGENTS.md", mcp: "manual", launch: "amp" },
  { id: "droid", name: "Factory Droid", bins: ["droid"], dirs: ["~/.factory"], rules: "AGENTS.md", mcp: "manual", launch: "droid" },
  { id: "kiro-cli", name: "Kiro CLI", bins: ["kiro-cli"], dirs: ["~/.kiro"], rules: "AGENTS.md", mcp: "manual", launch: "kiro-cli" },
  { id: "qwen-code", name: "Qwen Code", bins: ["qwen"], dirs: ["~/.qwen"], rules: "AGENTS.md", mcp: "manual", launch: "qwen" },
  { id: "antigravity", name: "Antigravity", bins: [], dirs: ["~/.gemini/antigravity"], rules: "AGENTS.md", mcp: "manual", launch: "antigravity ." },
];
const agentSpec = (id) => AGENTS.find((a) => a.id === id) ?? { id, name: id, rules: "AGENTS.md", mcp: "manual", launch: id };

const MCP_SERVERS = {
  playwright: { cmd: "npx", args: ["-y", "@playwright/mcp@latest"] },
  context7: { cmd: "npx", args: ["-y", "@upstash/context7-mcp"] },
};

const SKILLS = [
  { id: "hallmark", label: "Hallmark \u00B7 anti-slop design skill", repo: "nutlope/hallmark", skill: null, def: true },
  { id: "wdg", label: "web-design-guidelines \u00B7 Vercel review skill", repo: "vercel-labs/agent-skills", skill: "web-design-guidelines", def: true },
  { id: "frontend-design", label: "frontend-design \u00B7 Anthropic design skill", repo: "anthropics/skills", skill: "frontend-design", def: false },
];
const TOOLS = [
  { id: "puppeteer", label: "puppeteer-core \u00B7 Hallmark browser checks", cmd: "npm i -g puppeteer-core", def: true },
  { id: "pw-browser", label: "Playwright Chromium (~150 MB download)", cmd: "npx -y playwright install chromium", def: false },
];

const COLOR_SCHEMES = [
  { id: "ink-acid", label: "Ink & Acid", mode: "dark", mood: "sharp, techy, high-contrast", bg: "#0A0A0B", surface: "#151517", text: "#F2F2EE", muted: "#8B8B85", accent: "#C8F031" },
  { id: "paper-vermilion", label: "Paper & Vermilion", mode: "light", mood: "editorial, warm, confident", bg: "#F4F0E8", surface: "#EAE4D8", text: "#16130F", muted: "#6B645A", accent: "#E8431F" },
  { id: "forest-terminal", label: "Forest Terminal", mode: "dark", mood: "calm, developer, organic", bg: "#0C1410", surface: "#13201A", text: "#DCEBDD", muted: "#7E9A86", accent: "#5CE08A" },
  { id: "sand-cobalt", label: "Sand & Cobalt", mode: "light", mood: "friendly, trustworthy, clear", bg: "#F6F1E7", surface: "#ECE5D6", text: "#1A1A1A", muted: "#6E675B", accent: "#1F3FFF" },
  { id: "mono-brutal", label: "Mono Brutalist", mode: "light", mood: "stark, loud, no-nonsense", bg: "#FFFFFF", surface: "#F0F0F0", text: "#000000", muted: "#555555", accent: "#FF3B00" },
  { id: "nordic-frost", label: "Nordic Frost", mode: "light", mood: "clean, quiet, professional", bg: "#EEF2F4", surface: "#E0E7EB", text: "#1D2A33", muted: "#5C6F7B", accent: "#2A7F9E" },
  { id: "sunset-clay", label: "Sunset Clay", mode: "dark", mood: "warm, cosy, premium", bg: "#1A1210", surface: "#261A16", text: "#F6E9DF", muted: "#A58B7C", accent: "#FF8A4C" },
  { id: "rose-editorial", label: "Rose Editorial", mode: "light", mood: "refined, fashion, expressive", bg: "#FBF5F3", surface: "#F2E6E2", text: "#2A1B1F", muted: "#7C6168", accent: "#B5173E" },
];

const FONT_PAIRS = [
  { id: "editorial", label: "Editorial serif", display: "Fraunces", body: "Instrument Sans", desc: "literary, warm" },
  { id: "swiss", label: "Swiss grotesk", display: "Hanken Grotesk", body: "Hanken Grotesk", desc: "neutral, precise" },
  { id: "mono-tech", label: "Technical mono", display: "JetBrains Mono", body: "IBM Plex Sans", desc: "developer, raw" },
  { id: "bold-display", label: "Bold display", display: "Bricolage Grotesque", body: "DM Sans", desc: "characterful, modern" },
  { id: "humanist", label: "Humanist", display: "Newsreader", body: "Public Sans", desc: "readable, trustworthy" },
  { id: "poster", label: "Condensed poster", display: "Anton", body: "Work Sans", desc: "loud, headline-driven" },
  { id: "geometric", label: "Geometric", display: "Syne", body: "Manrope", desc: "artsy, contemporary" },
];

const STYLES = [
  { id: "editorial", label: "Editorial", desc: "big type, asymmetric grid, strong hierarchy" },
  { id: "swiss", label: "Swiss / minimal", desc: "rigid grid, lots of whitespace, restraint" },
  { id: "brutalist", label: "Brutalist", desc: "raw borders, hard shadows, unapologetic" },
  { id: "glass", label: "Glassmorphism", desc: "frosted layers, depth, soft light" },
  { id: "terminal", label: "Retro terminal", desc: "monospace, grid lines, CRT accents" },
  { id: "playful", label: "Playful", desc: "bright colour, rounded shapes, bouncy motion" },
  { id: "luxury", label: "Dark luxury", desc: "deep tones, thin type, slow motion" },
  { id: "maximal", label: "Maximalist", desc: "layered, dense, collage energy" },
];

const SITE_TYPES = ["Portfolio", "Landing page", "SaaS / product marketing", "Agency / studio", "Blog / publication", "Docs / knowledge base", "E-commerce storefront", "Event / conference", "Local business"];
const STACKS = ["Next.js (App Router)", "Astro", "SvelteKit", "Nuxt", "Vite + React", "Plain HTML / CSS / JS"];
const STYLINGS = ["Tailwind CSS", "CSS Modules", "Vanilla CSS (custom properties)"];
const SECTIONS = ["Hero", "About", "Projects / Work", "Services", "Case studies", "Pricing", "Testimonials (real only)", "Blog / Writing", "FAQ", "Contact", "Footer"];
const MOTIONS = [
  { label: "None", value: "None: static, instant transitions", desc: "fastest, simplest" },
  { label: "Subtle", value: "Subtle: hover states, small fades/slides on scroll", desc: "polished, safe" },
  { label: "Expressive", value: "Expressive: choreographed, scroll-driven, view transitions", desc: "memorable, costs perf" },
];
const DENSITIES = [
  { label: "Airy", value: "Airy: generous whitespace, large type" },
  { label: "Balanced", value: "Balanced" },
  { label: "Dense", value: "Dense: information-rich, tight rhythm" },
];
const QUALITIES = [
  { label: "Standard", value: "Standard: Lighthouse \u2265 90 (perf + a11y), WCAG 2.2 AA", desc: "sensible default" },
  { label: "Strict", value: "Strict: Lighthouse \u2265 95, WCAG 2.2 AA, full keyboard + reduced-motion audit", desc: "slower to ship" },
];

// What each AUTO item means for the agent
const DECISIONS = [
  ["siteType", "Site type", "Infer from the owner's content and references; confirm at the hero gate."],
  ["audience", "Audience", "Propose a primary visitor + what they must believe; confirm with the owner."],
  ["action", "Primary action", "Pick the single action the page exists to drive (hire, buy, sign up, contact)."],
  ["tone", "Tone words", "Derive 3 'is' and 3 'must NOT be' words from audience + references."],
  ["palette", "Colour scheme", "Hallmark + Playwright: render 3 candidate palettes on the real hero, check WCAG AA contrast, pick one."],
  ["themeMode", "Light / dark mode", "Decide from audience, palette and style. Support prefers-color-scheme if both."],
  ["fonts", "Typography", "Hallmark: shortlist 3 pairings, check licensing + availability (Google Fonts / Fontshare), test on the hero."],
  ["style", "Visual style", "Study brief/references with Playwright; choose one coherent direction, avoid default SaaS look."],
  ["density", "Density", "Match to content volume and audience attention."],
  ["motion", "Motion", "Match to style; always honour prefers-reduced-motion."],
  ["hero", "Hero concept", "Sketch 2-3 hero concepts in words, build only the best."],
  ["stack", "Framework", "Context7: read current docs for 2-3 candidates; choose the smallest tool that meets the brief."],
  ["styling", "Styling approach", "Context7: follow the chosen framework's current recommended approach."],
  ["sections", "Sections / pages", "Derive from site type, audience and references; no filler sections."],
  ["quality", "Quality bar", "Default to Standard unless the brief says otherwise."],
  ["references", "Visual references", "Find 3-5 real sites that fit; screenshot with Playwright into brief/references/ with a specific 'why'; confirm with the owner."],
  ["spacing", "Spacing scale & grid", "Pick a base unit, max width and grid that fit the style; record in design.md."],
];

// ════════════════════════════════════════════════════════════════════════════
// environment helpers
// ════════════════════════════════════════════════════════════════════════════
const tilde = (p) => (p.startsWith("~") ? join(homedir(), p.slice(1)) : p);
const has = (cmd) => spawnSync(process.platform === "win32" ? `where ${cmd}` : `command -v ${cmd}`, { shell: true, stdio: "ignore" }).status === 0;
const safeId = (s) => /^[a-z0-9][a-z0-9._-]*$/i.test(s);

function detectAgents() {
  return AGENTS.map((a) => {
    const bin = a.bins.find(has);
    const dir = a.dirs.map(tilde).find(existsSync);
    return { ...a, found: !!(bin || dir), via: bin ? "binary" : dir ? "config" : null };
  });
}

function findChrome() {
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "brave-browser", "microsoft-edge"];
  if (names.some(has)) return true;
  const paths = ["/Applications/Google Chrome.app", "/Applications/Chromium.app", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"];
  return paths.some(existsSync);
}

// ════════════════════════════════════════════════════════════════════════════
// wizard
// ════════════════════════════════════════════════════════════════════════════
const HINT_AUTO = "Enter to skip \u00B7 the AI decides";
const HINT_ASK = "Enter to skip \u00B7 the agent will ask you";
const normHex = (v) => {
  let h = v.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split("").map((x) => x + x).join("");
  return /^[0-9a-f]{6}$/i.test(h) ? "#" + h.toUpperCase() : null;
};
const hexCheck = (v) => (normHex(v) ? null : "Enter a hex colour like #C8F031 or #fa0");
const list = (s) => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
const val = (s) => (s && s.trim() ? s.trim() : null);

async function pickOrOther(question, items, { objects = false, otherLabel = "Other\u2026" } = {}) {
  const options = [AUTO_OPT, ...items.map((i) => (objects ? i : { label: i, value: i })), { label: otherLabel, value: "__other" }];
  const v = await pick(question, options);
  if (v === "__other") return val(await ask(`${question} (describe)`, { hint: "Enter to skip" }));
  return v;
}

async function wizard(root0, seed = null) {
  const A = seed ? { ...seed } : { agents: [], scope: opts.global ? "global" : "project", installs: { skills: [], tools: [], mcp: true, ui: opts.ui } };
  const done = new Set(Array.isArray(A.__done) ? A.__done : []);
  delete A.__partial; delete A.__done;
  const TOTAL = 6;
  // Every finished step is written to setup.txt immediately, so Ctrl+C (or a crash)
  // never loses more than the step that was in progress.
  const save = () => saveAnswerSnapshot({ ...A, __partial: true, __done: [...done] });
  const step = async (id, fn) => { if (done.has(id)) return; await fn(); done.add(id); save(); };
  const head = (n, title, ids) => { if (ids.some((i) => !done.has(i))) section(n, TOTAL, title); };
  if (seed) log(`  ${c.green(S.tick)} Resuming: ${done.size} step(s) already answered, skipping those.\n`);

  // --- 1 project
  head(1, "Project", ["name", "description", "siteType", "owner", "projects"]);
  await step("name", async () => { A.name = (await ask("Project / site name", { def: basename(root0), hint: "Enter = folder name" })) || basename(root0); });
  await step("description", async () => { A.description = val(await ask("One-line description of the site", { hint: HINT_ASK })); });
  await step("siteType", async () => { A.siteType = await pickOrOther("What kind of site is it?", SITE_TYPES); });
  await step("owner", async () => { A.owner = val(await ask("Owner / brand name to show on the site", { hint: HINT_ASK })); });
  await step("projects", async () => { A.projects = list(await ask("Key projects / offerings (comma separated names)", { hint: HINT_ASK })); });

  // --- 2 audience
  head(2, "Audience & tone", ["audience", "action", "tone"]);
  await step("audience", async () => { A.audience = val(await ask("Who visits this site?", { hint: HINT_AUTO })); });
  await step("action", async () => { A.action = val(await ask("What should they do? (primary action)", { hint: HINT_AUTO })); });
  await step("tone", async () => {
    const toneIs = list(await ask("Tone: 3 words it IS (comma separated)", { hint: HINT_AUTO }));
    const toneNot = list(await ask("Tone: 3 words it must NOT be", { hint: HINT_AUTO }));
    A.tone = toneIs.length || toneNot.length ? { is: toneIs, not: toneNot } : null;
  });

  // --- 3 look
  head(3, "Look & feel", ["palette", "themeMode", "fonts", "style", "density", "motion", "hero"]);
  await step("palette", async () => {
    const palOpts = [AUTO_OPT, ...COLOR_SCHEMES.map((p) => ({
      label: p.label, value: p.id, desc: `${p.mode} \u00B7 ${p.mood}`,
      sw: c.gray("\u2595") + [p.bg, p.surface, p.accent, p.text, p.muted].map(swatch).join("") + c.gray("\u258F"),
    })), { label: "Custom hex colours\u2026", value: "__custom" }];
    const palId = await pick("Colour scheme", palOpts, { hint: "(\u2191/\u2193 to preview)" });
    if (palId === "__custom") {
      const bg = normHex(await ask("Background hex", { hint: "e.g. #0A0A0B", def: "#0A0A0B", validate: hexCheck }));
      const text = normHex(await ask("Text hex", { hint: "e.g. #F2F2EE", def: "#F2F2EE", validate: hexCheck }));
      const accent = normHex(await ask("Accent hex", { hint: "e.g. #C8F031", def: "#C8F031", validate: hexCheck }));
      A.palette = { label: "Custom", mode: "custom", bg, text, accent, surface: mix(bg, text, 0.07), muted: mix(bg, text, 0.55) };
    } else A.palette = COLOR_SCHEMES.find((p) => p.id === palId) ?? null;
  });
  await step("themeMode", async () => {
    A.themeMode = await pick("Light / dark mode", [
      AUTO_OPT,
      { label: "Light only", value: "Light only" },
      { label: "Dark only", value: "Dark only" },
      { label: "Both (follow system + manual toggle)", value: "Both: prefers-color-scheme plus a manual toggle" },
    ]);
  });
  await step("fonts", async () => {
    const fontId = await pick("Typography", [AUTO_OPT, ...FONT_PAIRS.map((f) => ({
      label: f.label, value: f.id, desc: `${f.display} + ${f.body} \u00B7 ${f.desc}`,
    }))]);
    A.fonts = FONT_PAIRS.find((f) => f.id === fontId) ?? null;
  });
  await step("style", async () => {
    const styleId = await pick("Visual style", [AUTO_OPT, ...STYLES.map((s) => ({ label: s.label, value: s.id, desc: s.desc }))]);
    A.style = STYLES.find((s) => s.id === styleId) ?? null;
  });
  await step("density", async () => { A.density = await pick("Density", [AUTO_OPT, ...DENSITIES]); });
  await step("motion", async () => { A.motion = await pick("Motion", [AUTO_OPT, ...MOTIONS]); });
  await step("hero", async () => { A.hero = val(await ask("Hero idea, if you have one", { hint: HINT_AUTO })); });

  // --- 4 tech
  head(4, "Tech & structure", ["stack", "styling", "sections", "quality"]);
  await step("stack", async () => { A.stack = await pickOrOther("Framework", STACKS); });
  await step("styling", async () => { A.styling = await pick("Styling approach", [AUTO_OPT, ...STYLINGS.map((s) => ({ label: s, value: s }))]); });
  await step("sections", async () => {
    const secs = await pick("Sections / pages", [AUTO_OPT, ...SECTIONS.map((s) => ({ label: s, value: s }))], { multi: true, defaults: [null], hint: "(space to select)" });
    A.sections = secs && secs.length ? secs.filter((x) => x !== null) : null;
    if (A.sections && !A.sections.length) A.sections = null;
  });
  await step("quality", async () => { A.quality = await pick("Quality bar", [AUTO_OPT, ...QUALITIES]); });

  // --- 5 content & references
  head(5, "Content & references", ["email", "links", "references", "never"]);
  await step("email", async () => { A.email = val(await ask("Contact email", { hint: HINT_ASK })); });
  await step("links", async () => { A.links = list(await ask("GitHub / socials / other links (comma separated)", { hint: HINT_ASK })); });
  await step("references", async () => {
    const refs = list(await ask("Reference sites you like (URLs, comma separated)", { hint: "Enter to skip \u00B7 the AI finds some" }));
    A.references = refs.length ? refs : null;
  });
  await step("never", async () => { A.never = list(await ask("Anything the agent must NEVER do or use? (comma separated)", { hint: "optional" })); });

  // --- 6 agents & install
  head(6, "Agents & installation", ["agents", "scope", "installs"]);
  await step("agents", async () => { A.agents = await chooseAgents(); });
  await step("scope", async () => {
    if (!opts.global) {
      A.scope = (await pick("Install skills where?", [
        { label: "Project-local", value: "project", desc: "recommended \u00B7 stays inside this folder" },
        { label: "Global (~)", value: "global", desc: "available to every project" },
      ])) ?? "project";
    }
  });
  await step("installs", async () => {
    if (!opts.install) return;
    const all = [
      ...SKILLS.map((s) => ({ label: s.label, value: `skill:${s.id}` })),
      ...TOOLS.map((t) => ({ label: t.label, value: `tool:${t.id}` })),
      { label: "MCP servers \u00B7 Playwright + Context7", value: "mcp" },
      ...(opts.ui ? [{ label: "UI kit \u00B7 shadcn/ui + Magic UI (tool + skill, no MCP)", value: "ui" }] : []),
    ];
    const defaults = [...SKILLS.filter((s) => s.def).map((s) => `skill:${s.id}`), ...TOOLS.filter((t) => t.def).map((t) => `tool:${t.id}`), "mcp", ...(opts.ui ? ["ui"] : [])];
    const chosen = await pick("What should be installed?", all, { multi: true, defaults, hint: "(space to toggle)" });
    A.installs = {
      skills: chosen.filter((x) => x.startsWith("skill:")).map((x) => x.slice(6)),
      tools: chosen.filter((x) => x.startsWith("tool:")).map((x) => x.slice(5)),
      mcp: chosen.includes("mcp"),
      ui: opts.ui && chosen.includes("ui"),
    };
  });
  return A;
}

async function chooseAgents() {
  const det = detectAgents();
  const found = det.filter((a) => a.found);
  if (opts.agents) return parseAgentList(opts.agents);
  const options = det.map((a) => ({
    label: a.name, value: a.id,
    tag: a.found ? c.green(S.on + " detected") : "",
    desc: a.found ? `(${a.via})` : "",
  }));
  options.push({ label: "Other agent (type its id)\u2026", value: "__other" });
  log(`  ${c.dim(found.length ? `Detected ${found.length} agent(s) on this machine, pre-selected.` : "No agents detected automatically, pick yours.")}\n`);
  const chosen = await pick("Which agents should this workflow support?", options, { multi: true, defaults: found.length ? found.map((a) => a.id) : ["opencode"], hint: "(space to toggle)" });
  let ids = chosen.filter((x) => x !== "__other");
  if (chosen.includes("__other")) {
    const extra = await ask("Agent id(s), comma separated", { hint: "any id the `skills` CLI accepts", validate: (v) => (list(v).every(safeId) ? null : "Use letters, numbers, - . _ only") });
    ids = ids.concat(list(extra));
  }
  return ids.length ? [...new Set(ids)] : found.length ? found.map((a) => a.id) : ["opencode"];
}

function parseAgentList(s) {
  const ids = [...new Set(list(s))];
  const bad = ids.filter((x) => !safeId(x));
  if (bad.length) { console.error(`Invalid agent id(s): ${bad.join(", ")}`); process.exit(1); }
  return ids;
}

function nonInteractiveAnswers(root0) {
  const found = detectAgents().filter((a) => a.found).map((a) => a.id);
  return {
    name: basename(root0), description: null, siteType: null, owner: null, projects: [], audience: null, action: null, tone: null,
    palette: null, themeMode: null, fonts: null, style: null, density: null, motion: null, hero: null, stack: null, styling: null,
    sections: null, quality: null, email: null, links: [], references: null, never: [],
    agents: opts.agents ? parseAgentList(opts.agents) : found.length ? found : ["opencode"],
    scope: opts.global ? "global" : "project",
    installs: { skills: SKILLS.filter((s) => s.def).map((s) => s.id), tools: TOOLS.filter((t) => t.def).map((t) => t.id), mcp: true, ui: opts.ui },
  };
}

// ════════════════════════════════════════════════════════════════════════════
// content generation
// ════════════════════════════════════════════════════════════════════════════
const AUTO_TXT = "AUTO (the agent decides, see brief/auto-decisions.md)";
const LOCK_TXT = "decide before locking (agent proposes, owner approves)";
const ASK_TXT = "[FILL] (ask the owner, never invent)";
const isEmpty = (v) => v == null || (Array.isArray(v) && !v.length) || v === "";
const show = (v, kind = "auto") => (isEmpty(v) ? (kind === "auto" ? AUTO_TXT : ASK_TXT) : Array.isArray(v) ? v.join(", ") : v);
const bullets = (arr, fallback) => (arr && arr.length ? arr.map((x) => `- ${x}`).join("\n") : `- ${fallback}`);

function autoKeys(A) {
  const state = { ...A, spacing: null, references: A.references };
  return DECISIONS.filter(([k]) => isEmpty(state[k]));
}

function snapshot(A) {
  return [
    `- Name: ${A.name}`,
    `- Type: ${show(A.siteType)}`,
    `- Framework: ${show(A.stack)} \u00B7 Styling: ${show(A.styling)}`,
    `- Quality bar: ${show(A.quality)}`,
  ].join("\n");
}

// ════════════════════════════════════════════════════════════════════════════
// UI kit: shadcn/ui + Magic UI, registry-first (no MCP server = no standing token cost)
// ════════════════════════════════════════════════════════════════════════════
const UI_TOOL_SRC = String.raw`#!/usr/bin/env node
// tools/ui.mjs  -  registry-first UI components (shadcn/ui + Magic UI).
// Zero dependencies. Offline catalog, so looking things up costs no network
// and almost no tokens.
//
//   node tools/ui.mjs setup                  one-time: shadcn init + register @magicui
//   node tools/ui.mjs find "marquee logos"   what fits? (top matches, one line each)
//   node tools/ui.mjs list [category]        compact catalog
//   node tools/ui.mjs add <name...>          install (names resolve to shadcn or @magicui)
//
// Add --dir <path> to point at the app folder (default: auto-detected).

import { existsSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const MAGIC_URL = "https://magicui.design/r/{name}.json";

// source:name:category:what it is (snapshot Dec 2026; find falls back to a live search)
const CATALOG = [
  "magicui:marquee:layout:infinite scrolling row or column of logos, testimonials, cards",
  "magicui:bento-grid:layout:bento grid for features and showcases",
  "magicui:dock:layout:macOS-style dock, magnifying icon navigation",
  "magicui:animated-list:layout:list whose items appear one by one, notifications feed",
  "magicui:terminal:layout:animated fake terminal, typing code lines",
  "magicui:hero-video-dialog:layout:hero thumbnail that opens a video modal",
  "magicui:tweet-card:layout:embed a tweet or post as a card",
  "magicui:avatar-circles:layout:overlapping avatar stack, social proof",
  "magicui:file-tree:layout:file and folder tree",
  "magicui:code-comparison:layout:side by side code diff, before and after",
  "magicui:scroll-progress:layout:reading or scroll progress bar",
  "magicui:icon-cloud:visual:3D rotating cloud of tech, coding or skill icons",
  "magicui:orbiting-circles:visual:icons orbiting a centre, integrations, tech stack",
  "magicui:globe:visual:interactive 3D globe",
  "magicui:dotted-map:visual:dotted world map with markers, locations",
  "magicui:animated-beam:visual:beams connecting elements, integrations diagram",
  "magicui:lens:visual:magnifier lens over an image",
  "magicui:pixel-image:visual:pixelated image reveal",
  "magicui:animated-circular-progress-bar:visual:circular progress, skill level gauge",
  "magicui:glyph-matrix:visual:glyph or LED matrix display",
  "magicui:backlight:visual:soft glow behind an element",
  "magicui:magic-card:card:spotlight glow card following the mouse",
  "magicui:border-beam:card:light beam travelling around a border",
  "magicui:shine-border:card:animated shining border",
  "magicui:neon-gradient-card:card:neon gradient border card",
  "magicui:glare-hover:card:glare sweep on hover",
  "magicui:safari:device:browser window mockup for screenshots",
  "magicui:iphone:device:iPhone frame mockup",
  "magicui:android:device:Android phone frame mockup",
  "magicui:blur-fade:motion:fade and blur entrance on load or scroll",
  "magicui:pointer:motion:custom animated pointer",
  "magicui:smooth-cursor:motion:smooth custom cursor",
  "magicui:progressive-blur:motion:gradual blur at an edge, scroll fade",
  "magicui:scroll-based-velocity:motion:marquee text that speeds up with scroll",
  "magicui:cool-mode:motion:particles on click",
  "magicui:animated-theme-toggler:motion:animated light and dark toggle",
  "magicui:confetti:motion:confetti burst",
  "magicui:text-animate:text:per word or character text entrance animation",
  "magicui:typing-animation:text:typewriter text",
  "magicui:word-rotate:text:rotating words inside a headline",
  "magicui:number-ticker:text:animated counting number, stats",
  "magicui:text-reveal:text:scroll driven text reveal",
  "magicui:dia-text-reveal:text:gradient wipe text reveal",
  "magicui:hyper-text:text:scramble or decode text on hover",
  "magicui:morphing-text:text:text morphing between words",
  "magicui:spinning-text:text:text on a circular path",
  "magicui:highlighter:text:hand drawn highlight, underline or circle on text",
  "magicui:text-3d-flip:text:3D flip text",
  "magicui:kinetic-text:text:kinetic typography",
  "magicui:comic-text:text:comic style text",
  "magicui:sparkles-text:text:sparkling text",
  "magicui:aurora-text:text:aurora gradient text",
  "magicui:line-shadow-text:text:text with moving line shadow",
  "magicui:video-text:text:video visible through text",
  "magicui:animated-shiny-text:text:shimmer sweep text, announcement badge",
  "magicui:animated-gradient-text:text:animated gradient text",
  "magicui:rainbow-button:button:rainbow gradient button",
  "magicui:shimmer-button:button:shimmer button",
  "magicui:ripple-button:button:ripple on click button",
  "magicui:shiny-button:button:shiny button",
  "magicui:pulsating-button:button:pulsating call to action button",
  "magicui:interactive-hover-button:button:button with hover fill and arrow",
  "magicui:flickering-grid:background:flickering grid background",
  "magicui:animated-grid-pattern:background:animated grid pattern",
  "magicui:grid-pattern:background:static grid pattern",
  "magicui:interactive-grid-pattern:background:grid that reacts to the mouse",
  "magicui:retro-grid:background:retro perspective grid",
  "magicui:dot-pattern:background:dot pattern",
  "magicui:hexagon-pattern:background:hexagon pattern",
  "magicui:striped-pattern:background:striped pattern",
  "magicui:ripple:background:concentric ripple rings",
  "magicui:meteors:background:falling meteor streaks",
  "magicui:particles:background:interactive particles",
  "magicui:floating-3d-particles:background:floating 3D particles",
  "magicui:light-rays:background:light rays, spotlight beams",
  "magicui:noise-texture:background:grain and noise texture overlay",
  "magicui:dither:background:dithered gradient background",
  "magicui:warp-background:background:warp perspective background",
  "shadcn:button:ui:button",
  "shadcn:card:ui:card container with header, content, footer",
  "shadcn:badge:ui:badge, tag, pill",
  "shadcn:avatar:ui:avatar image with fallback",
  "shadcn:separator:ui:divider line",
  "shadcn:skeleton:ui:loading placeholder",
  "shadcn:accordion:ui:accordion, FAQ, collapsible sections",
  "shadcn:tabs:ui:tabs",
  "shadcn:carousel:ui:carousel, slider of cards or images",
  "shadcn:navigation-menu:ui:site header navigation with dropdowns",
  "shadcn:sheet:ui:side drawer, mobile menu",
  "shadcn:drawer:ui:bottom drawer",
  "shadcn:dialog:ui:modal dialog",
  "shadcn:alert-dialog:ui:confirm dialog",
  "shadcn:popover:ui:popover",
  "shadcn:tooltip:ui:tooltip",
  "shadcn:hover-card:ui:hover preview card",
  "shadcn:dropdown-menu:ui:dropdown menu",
  "shadcn:command:ui:command palette, search box",
  "shadcn:breadcrumb:ui:breadcrumb",
  "shadcn:pagination:ui:pagination",
  "shadcn:table:ui:table",
  "shadcn:form:ui:form with validation",
  "shadcn:input:ui:text input, email field",
  "shadcn:textarea:ui:multiline input, contact message",
  "shadcn:label:ui:form label",
  "shadcn:select:ui:select dropdown",
  "shadcn:checkbox:ui:checkbox",
  "shadcn:radio-group:ui:radio group",
  "shadcn:switch:ui:toggle switch",
  "shadcn:slider:ui:range slider",
  "shadcn:toggle:ui:toggle button",
  "shadcn:progress:ui:progress bar",
  "shadcn:alert:ui:alert banner",
  "shadcn:sonner:ui:toast notifications",
  "shadcn:scroll-area:ui:custom scroll area",
  "shadcn:collapsible:ui:collapsible",
  "shadcn:calendar:ui:calendar date picker",
].map((l) => { const [src, name, cat, ...rest] = l.split(":"); return { src, name, cat, hint: rest.join(":") }; });

// ---- helpers ---------------------------------------------------------------
const argv = process.argv.slice(2);
const di = argv.indexOf("--dir");
let dirArg = null;
if (di >= 0) { dirArg = argv[di + 1]; argv.splice(di, 2); }
const [cmd, ...rest] = argv;

const die = (m) => { console.error(m); process.exit(1); };
const hasPkg = (d) => existsSync(join(d, "package.json"));
function findApp() {
  if (dirArg) return resolve(dirArg);
  const here = process.cwd();
  if (hasPkg(here)) return here;
  const skip = new Set(["node_modules", "tools", "brief", "screenshots", ".git", ".workflow", ".next", "dist", "build"]);
  // Search two levels below the workflow root; monorepos commonly keep apps in apps/web.
  const queue = [{ dir: here, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift();
    if (depth >= 2) continue;
    let names = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const n of names) {
      const p = join(dir, n);
      if (skip.has(n) || n.startsWith(".")) continue;
      try {
        if (!statSync(p).isDirectory()) continue;
        if (hasPkg(p)) return p;
        queue.push({ dir: p, depth: depth + 1 });
      } catch {}
    }
  }
  return null;
}
function sh(command, cwd) {
  return spawnSync(command, { shell: true, cwd, stdio: "inherit" }).status === 0;
}
function readJson(p) { return JSON.parse(readFileSync(p, "utf8")); }
function registerMagic(app) {
  const p = join(app, "components.json");
  if (!existsSync(p)) return false;
  const j = readJson(p);
  j.registries = j.registries || {};
  if (j.registries["@magicui"] === MAGIC_URL) return true;
  j.registries["@magicui"] = MAGIC_URL;
  writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
  console.log("registered @magicui in components.json");
  return true;
}
async function verifyMagic(name) {
  const url = MAGIC_URL.replace("{name}", encodeURIComponent(name));
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) return { ok: false, reason: "HTTP " + response.status, url };
    const data = await response.json();
    if (!data || typeof data !== "object" || !Array.isArray(data.files))
      return { ok: false, reason: "response is not a shadcn registry item", url };
    return { ok: true, url };
  } catch (e) { return { ok: false, reason: e.message || "network error", url }; }
}
const stem = (w) => w.replace(/(ing|es|s)$/, "");
function score(e, words) {
  let s = 0, matched = 0;
  const name = e.name.replace(/-/g, " ");
  const hint = e.hint.toLowerCase();
  for (const w of words) {
    const st = stem(w);
    let m = 0;
    if (e.name === w) m += 6;
    if (name.includes(st)) m += 2;
    if (hint.includes(st)) m += 3;
    if (e.cat === w) m += 1;
    if (m) { s += m; matched++; }
  }
  return s + (matched > 1 ? 2 * (matched - 1) : 0);
}
const spec = (n) => {
  if (n.includes("@") || n.includes("/")) return n;
  const e = CATALOG.find((x) => x.name === n);
  return e && e.src === "magicui" ? "@magicui/" + n : n;
};

// ---- commands --------------------------------------------------------------
if (cmd === "find") {
  const q = rest.join(" ").toLowerCase();
  const words = q.split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  if (!words.length) die('usage: node tools/ui.mjs find "<what you need>"');
  const hits = CATALOG.map((e) => ({ e, s: score(e, words) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 8);
  if (hits.length) {
    for (const { e } of hits) console.log(e.name + "  [" + e.src + "]  " + e.hint);
    console.log("-> node tools/ui.mjs add <name>");
  } else {
    console.log("no offline match; trying a live Magic UI search...");
    const app = findApp();
    if (!app || !existsSync(join(app, "components.json")) || !sh('npx shadcn@latest search @magicui -q "' + q.replace(/"/g, "") + '"', app)) {
      console.log("nothing found: write it by hand and say so in your report.");
    }
  }
} else if (cmd === "list") {
  const cat = rest[0];
  const groups = {};
  for (const e of CATALOG) if (!cat || e.cat === cat || e.src === cat) (groups[e.src + "/" + e.cat] ||= []).push(e.name);
  for (const [g, names] of Object.entries(groups)) console.log(g + ": " + names.join(", "));
} else if (cmd === "verify") {
  const requested = rest.length ? rest : CATALOG.filter((e) => e.src === "magicui").map((e) => e.name);
  if (!requested.length) die("no Magic UI catalog entries to verify");
  let failed = 0;
  for (const name of requested) {
    const result = await verifyMagic(name.replace(/^@magicui\//, ""));
    console.log((result.ok ? "OK" : "MISSING/UNVERIFIED") + "  " + name + (result.reason ? "  (" + result.reason + ")" : ""));
    if (!result.ok) failed++;
  }
  console.log("\nVerified " + (requested.length - failed) + "/" + requested.length + "; " + failed + " unavailable or unverified.");
  if (failed) process.exitCode = 1;
} else if (cmd === "add") {
  if (!rest.length) die("usage: node tools/ui.mjs add <name...>");
  const app = findApp();
  if (!app) die("no app found. Create the app first, then run: node tools/ui.mjs setup");
  if (!existsSync(join(app, "components.json"))) die("shadcn is not set up yet. Run: node tools/ui.mjs setup");
  const specs = rest.map(spec);
  const magicNames = specs.filter((s) => s.startsWith("@magicui/")).map((s) => s.slice(9));
  for (const name of magicNames) {
    const check = await verifyMagic(name);
    if (!check.ok) die("Magic UI component '" + name + "' could not be verified (" + check.reason + "). Check its name with: node tools/ui.mjs verify " + name);
  }
  if (magicNames.length && !registerMagic(app)) die("could not register @magicui; components.json is missing");
  console.log("installing: " + specs.join(" "));
  if (!sh("npx shadcn@latest add " + specs.join(" ") + " -y", app)) process.exit(1);
  console.log("done. Read the files listed above before using them, then adapt them to design.md.");
} else if (cmd === "setup") {
  const app = findApp();
  if (!app) die("no app found. Create a React + Tailwind app first, then re-run: node tools/ui.mjs setup");
  console.log("app: " + app);
  if (!existsSync(join(app, "components.json"))) {
    const pkg = readJson(join(app, "package.json"));
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const hasReact = !!(deps.react || deps.next);
    let hasTailwind = !!deps.tailwindcss;
    for (const file of ["tailwind.config.js", "tailwind.config.ts", "tailwind.config.mjs", "tailwind.config.cjs"]) hasTailwind ||= existsSync(join(app, file));
    // Tailwind v4 is commonly configured directly in CSS rather than a JS config.
    for (const dir of ["src", "app", "styles"]) {
      try { for (const f of readdirSync(join(app, dir))) if (/\.css$/i.test(f)) {
        const css = readFileSync(join(app, dir, f), "utf8");
        if (/@import\s+[\"']tailwindcss|@tailwind\s+(base|utilities)/.test(css)) hasTailwind = true;
      } } catch {}
    }
    if (!hasReact || !hasTailwind) {
      die("Project preflight failed: React/Next dependency: " + (hasReact ? "yes" : "not detected") + "; Tailwind CSS: " + (hasTailwind ? "yes" : "not detected") + ".\nInstall/configure React and Tailwind first, or run 'npx shadcn@latest init' manually in " + app + ", then rerun this setup.");
    }
    console.log("running shadcn init...");
    if (!sh("npx shadcn@latest init -y -d", app)) {
      console.error("Non-interactive shadcn init failed. Retrying the interactive initializer when a terminal is available...");
      if (!(process.stdin.isTTY && process.stdout.isTTY && sh("npx shadcn@latest init", app)))
        die("shadcn init failed. Review the project setup and run 'npx shadcn@latest init' manually in " + app + "; then rerun 'node tools/ui.mjs setup --dir \"" + app + "\"'.");
    }
  } else console.log("components.json already exists, keeping it");
  if (!registerMagic(app)) die("components.json missing after init");
  console.log("ready. Registry configured; no components installed yet. Use: node tools/ui.mjs add <name>");
  console.log("shadcn installs each component and its declared dependencies on demand.");
  console.log("Verify catalog entries with: node tools/ui.mjs verify");
} else {
  console.log([
    "ui.mjs - registry-first UI components (shadcn/ui + Magic UI)",
    "  setup              one-time: shadcn init + register @magicui",
    '  find "<idea>"      best matches, one line each',
    "  list [category]    compact catalog (layout, visual, card, device, motion, text, button, background, ui)",
    "  add <name...>      verify then install into the app",
    "  verify [name...]   check catalog entries against the live registry",
    "  --dir <path>       app folder (default: auto-detect)",
  ].join("\n"));
}
`;

const UI_SKILL_MD = `---
name: ui-registry
description: Use BEFORE writing any UI component, section, background, text effect, animation or layout in this project. Finds and installs ready-made shadcn/ui and Magic UI components instead of inventing them. Triggers - button, card, dialog, nav, menu, form, tabs, accordion, marquee, bento grid, hero effect, animated text, background pattern, device mockup, dock, globe, icon cloud.
---
# ui-registry

Registry first, hand-written last. The tool is tools/ui.mjs (offline catalog, tiny output).

1. \`node tools/ui.mjs find "<what you need>"\` lists the best matches, one line each.
2. \`node tools/ui.mjs add <name>\` installs from shadcn/ui or Magic UI. Names resolve on their own.
3. Read the file(s) the CLI reports, then adapt props, colours, radii, fonts and motion to design.md tokens. Never ship the demo look.
4. Fresh app only: \`node tools/ui.mjs setup\` once (shadcn init + registers @magicui). This does not bulk-install components; \`add\` installs each requested component and its declared dependencies. Needs React + Tailwind.

Rules
- shadcn/ui primitives are the default for standard UI: buttons, forms, dialogs, tabs, nav, cards, accordions, sheets.
- Magic UI is for effects the brief or design.md calls for. Two or three per page at most. Overused effects are the fastest way to look AI-made.
- Check each installed effect respects prefers-reduced-motion; add the guard if it does not.
- Write a component by hand only when find returns nothing, and say so in your report.
- Install only what you use; delete the rest. Do not browse magicui.design or paste its docs into context.
`;

const uiKitActive = (A) =>
  A.installs?.ui !== false &&
  (!A.stack || /next|react/i.test(A.stack)) &&
  (!A.styling || /tailwind/i.test(A.styling));

const UI_RULES = `
## UI components: registry first (MUST)
This project has shadcn/ui and the Magic UI registry wired in (skill: ui-registry, tool: tools/ui.mjs).
- Before hand-writing ANY component (button, card, dialog, nav, form, marquee, background, text effect, bento grid, device mock...), run
  \`node tools/ui.mjs find "<idea>"\`. If something fits: \`node tools/ui.mjs add <name>\`, read the installed file, adapt it to design.md.
- shadcn/ui primitives are the default for all standard UI. Use Magic UI effects only where the design calls for them, 2-3 per page at most.
- Hand-write a component only when find returns nothing, and list those in your report.
- When the app exists, run \`node tools/ui.mjs setup\` once. If you choose the stack/styling yourself, prefer Next.js or Vite + React with Tailwind so this kit works.
`;

function rulesText(A) {
  return `
# Workflow rules: ${A.name}

Project snapshot
${snapshot(A)}

## Rules

1. Read design.md and every file in brief/ first. If a fact is missing
   (marked **[FILL]**), ask the owner. Never invent testimonials, stats,
   clients, awards, job titles or copy claims.
2. **AUTO items are yours to decide.** For anything marked AUTO in brief/ or
   design.md, follow brief/auto-decisions.md: research with your tools
   (Playwright on brief/references/ and real comparable sites, Context7 for
   library docs, the hallmark skill for direction), shortlist 2-3 options with
   a one-line reason each, choose one, then record it in design.md and in the
   register. Facts are never AUTO: ask for those.
3. Check library APIs with Context7 (MCP) before using them.
4. Use the hallmark skill. Build only the hero, screenshot it with Playwright
   at 390px and 1440px, list every AUTO choice you made, and wait for approval
   before building anything else.
5. After each section, screenshot at mobile (390px) and desktop (1440px) and
   fix problems.
6. Once design.md is LOCKED it stays locked: no new fonts, colours or spacing
   values without asking.
7. Always: semantic HTML, visible keyboard focus, alt text, and respect
   prefers-reduced-motion.
8. Before finishing, run sloplint with --render and the web-design-guidelines
   review. Run Lighthouse (performance + accessibility, against the quality bar
   in brief/overview.md) and the project build. Report what still fails; do not
   claim it is done while checks fail.
9. Treat brief/references/ as the visual target. Compare screenshots against
   them and say where the build differs.

${uiKitActive(A) ? UI_RULES : ""}
## Pipeline
Brief -> resolve AUTO items -> references -> build hero -> approve -> build rest -> automated checks -> human review
`;
}

function overviewMd(A) {
  return `
# Overview

## Project
- Name: ${A.name}
- One-line description: ${show(A.description, "ask")}
- Site type: ${show(A.siteType)}
- Owner / brand: ${show(A.owner, "ask")}

## Goals
- Primary action: ${show(A.action)}
- Hero idea: ${show(A.hero)}

## Tech
- Framework: ${show(A.stack)}
- Styling: ${show(A.styling)}
- Sections / pages: ${show(A.sections)}

## Quality bar
- ${show(A.quality)}
- Always: responsive 390px to 1440px+, keyboard accessible, reduced-motion safe.
`;
}

function contentMd(A) {
  return `
# Content (real text only)

> Fields marked **[FILL]** are facts only the owner knows. The agent must ask,
> never guess.

## Site / brand name
- ${A.owner ?? "[FILL]"}

## One-line description
- ${A.description ?? "[FILL]"}

## Sections and copy
(Paste actual headlines, paragraphs, project descriptions.)
Planned sections: ${show(A.sections)}

## Projects / offerings
${A.projects.length ? A.projects.map((p) => `### ${p}\n- [FILL] summary / stack / role / live link / repo link / screenshot in brief/assets/`).join("\n\n") : "### Project 1\n- [FILL] Name / summary / stack / role / live link / repo link / screenshot in brief/assets/"}

## About
- [FILL] 3 to 5 sentences, first person.

## Real numbers / stats (only ones that can be backed up)
- None provided. Do not show any unless listed here.

## Links
- Email: ${A.email ?? "[FILL]"}
${A.links.length ? A.links.map((l) => `- ${l}`).join("\n") : "- [FILL] GitHub / other"}

## Things the agent must NOT invent
- testimonials, client logos, statistics, awards, job titles
`;
}

function audienceMd(A) {
  return `
# Audience

## Who visits?
- ${show(A.audience)}

## What should they do? (primary action)
- ${show(A.action)}

## What do they need to believe before they do it?
- ${LOCK_TXT}

## Tone
- It is: ${A.tone && A.tone.is.length ? A.tone.is.join(", ") : AUTO_TXT}
- It must NOT be: ${A.tone && A.tone.not.length ? A.tone.not.join(", ") : AUTO_TXT}
`;
}

function referencesMd(A) {
  return `
# References

Drop 3-5 screenshots here (ref-1.png, ref-2.png, ...). For each, say WHY you
like it, specifically (e.g. "dense type, no cards, strong grid"), not
"clean" or "modern".

${A.references ? "## Sites the owner likes (capture each with Playwright, then note why)\n" + A.references.map((u, i) => `- ref-${i + 1}.png: ${u}\n  - why:`).join("\n") : "## AUTO\nNo references given. The agent finds 3-5 real sites that fit the type, style and audience, screenshots them with Playwright, writes the specific 'why' for each, then asks the owner to confirm.\n\n- ref-1.png:\n- ref-2.png:\n- ref-3.png:"}
`;
}

function designMd(A) {
  const p = A.palette, f = A.fonts, s = A.style;
  const tokens = p ? `
\`\`\`css
:root {
  --bg: ${p.bg};
  --surface: ${p.surface};
  --text: ${p.text};
  --muted: ${p.muted};
  --accent: ${p.accent};
}
\`\`\`
Check text/background and accent/background contrast against WCAG AA before locking.` : "";
  return `
# Design system (lock after approval)

Status: DRAFT  <- change to LOCKED once the hero is approved

## Direction
- Visual style: ${s ? `${s.label} (${s.desc})` : AUTO_TXT}
- Density: ${show(A.density)}
- Mode: ${show(A.themeMode)}

## Typography
- Display: ${f ? f.display : AUTO_TXT}
- Body: ${f ? f.body : AUTO_TXT}
- Scale: ${LOCK_TXT}

## Colour
- Scheme: ${p ? `${p.label}${p.mode && p.mode !== "custom" ? ` (${p.mode})` : ""}` : AUTO_TXT}
${p ? `- Background: ${p.bg}\n- Surface: ${p.surface}\n- Text: ${p.text}\n- Muted: ${p.muted}\n- Accent: ${p.accent}` : "- Background:\n- Text:\n- Accent:"}
- Rules for accent use: ${LOCK_TXT}
${tokens}

## Spacing and layout
- Base unit: ${AUTO_TXT}
- Max content width: ${AUTO_TXT}
- Grid: ${AUTO_TXT}

## Motion
- ${show(A.motion)}
- Always honour prefers-reduced-motion.

## Never do
- Purple/blue gradients as default, generic card grids, emoji as icons,
  stock "Trusted by" logo rows, invented testimonials.
${A.never.map((x) => `- ${x}`).join("\n")}
`;
}

function autoDecisionsMd(A) {
  const autos = autoKeys(A);
  if (!autos.length) return `\n# AUTO decisions\n\nEverything was specified by the owner. Nothing for the agent to decide.\n`;
  return `
# AUTO decisions

The owner skipped these on purpose: **decide them yourself, with tools**.

## Procedure (per item)
1. Research. Use Playwright to look at brief/references/ and real comparable
   sites, Context7 for current library docs, the hallmark skill for design
   direction. Do not decide from memory alone.
2. Shortlist 2-3 candidates, one line of reasoning each, judged against the
   audience, tone and primary action in brief/.
3. Pick one. Where it is visual, prove it: screenshot it on the real hero.
4. Record the choice in design.md (replace the AUTO text) and in the register
   below.
5. Present all AUTO choices to the owner at the hero approval gate. They can
   override any of them.

Facts (names, copy, links, numbers) are never AUTO. Ask the owner.

## How to decide each item
${autos.map(([, label, how]) => `- **${label}**: ${how}`).join("\n")}

## Register
| Decision | Status | Chosen | Why |
|---|---|---|---|
${autos.map(([, label]) => `| ${label} | OPEN | | |`).join("\n")}
`;
}

function promptMd(A) {
  const first = agentSpec(A.agents[0]).rules;
  return `
# Kickoff prompt

Start your agent in this folder and paste:

> Read ${first}, design.md and everything in brief/. Resolve every AUTO item
> as described in brief/auto-decisions.md (research with Playwright, Context7
> and the hallmark skill; shortlist, choose, record). Ask me for every [FILL]
> fact. Then build ONLY the hero, screenshot it at 390px and 1440px, compare
> it with brief/references/, list the AUTO choices you made, and stop for my
> approval.${uiKitActive(A) ? `
>
> UI components: use \`node tools/ui.mjs find\` and \`add\` (shadcn/ui + Magic UI)
> before hand-writing anything. Run \`node tools/ui.mjs setup\` once the app exists.` : ""}
`;
}

function readmeMd(A, ruleFiles) {
  const launch = A.agents.map((id) => `- ${agentSpec(id).name}: \`${agentSpec(id).launch}\``).join("\n");
  return `
# ${A.name}

Agent workflow for building high-quality, non-generic websites.
Configured for: ${A.agents.join(", ")}

## Start
1. Fill every **[FILL]** in brief/content.md (the agent will ask for the rest).
2. Optionally add 3-5 references to brief/references/ with notes.
3. Review design.md. Anything marked AUTO is decided by the agent.
4. Start your agent in this folder:
${launch}
5. Paste the prompt from PROMPT.md. It follows ${ruleFiles.join(" / ")}.

## Setup history
SlopRush records manual answers, selected options, install commands, output and failures in setup.txt. Re-run SlopRush against this same folder to reuse the saved answers when offered.

${uiKitActive(A) ? `## UI kit (shadcn/ui + Magic UI)
No MCP server, so no standing context cost. The agent uses \`tools/ui.mjs\`
(find / add / setup) and the \`ui-registry\` skill. Once the React + Tailwind app
exists: \`node tools/ui.mjs setup\`. Browse by hand: \`node tools/ui.mjs list\`.

` : ""}## Check that the skills are visible
\`\`\`
npx skills list
\`\`\`

## Comparing builders
Give Hallmark and any other design skill the same brief on separate git
branches, then compare screenshots.
`;
}

function buildPlan(A) {
  const plan = [];
  const ruleFiles = [...new Set(A.agents.map((a) => agentSpec(a).rules))];
  for (const f of ruleFiles) plan.push({ rel: f, content: rulesText(A) });
  if (uiKitActive(A)) {
    plan.push({ rel: "tools/ui.mjs", content: UI_TOOL_SRC }, { rel: ".agents/skills/ui-registry/SKILL.md", content: UI_SKILL_MD });
    if (A.agents.includes("claude-code")) plan.push({ rel: ".claude/skills/ui-registry/SKILL.md", content: UI_SKILL_MD });
  }
  plan.push(
    { rel: "brief/overview.md", content: overviewMd(A) },
    { rel: "brief/content.md", content: contentMd(A) },
    { rel: "brief/audience.md", content: audienceMd(A) },
    { rel: "brief/auto-decisions.md", content: autoDecisionsMd(A) },
    { rel: "brief/references/README.md", content: referencesMd(A) },
    { rel: "brief/assets/.gitkeep", content: "" },
    { rel: "design.md", content: designMd(A) },
    { rel: "PROMPT.md", content: promptMd(A) },
    { rel: "README.md", content: readmeMd(A, ruleFiles) },
    { rel: ".gitignore", content: "\nnode_modules/\n.next/\ndist/\n.env*\nscreenshots/\n.workflow/setup.log\nsetup.txt\n.DS_Store\n" },
    { rel: ".workflow/answers.json", content: JSON.stringify({ ...A, createdBy: "SlopRush" }, null, 2) + "\n" },
  );
  return { plan, ruleFiles };
}

// ════════════════════════════════════════════════════════════════════════════
// file output
// ════════════════════════════════════════════════════════════════════════════
let root = "";
let OVERWRITE = false;
const results = [];
const manual = [];
const counts = { create: 0, skip: 0, merge: 0, overwrite: 0 };

function fileLine(st, rel, note = "") {
  const icon = { create: c.green(S.add), overwrite: c.yellow(S.upd), merge: c.yellow(S.upd), skip: c.gray(S.skip) }[st];
  const word = { create: "create ", overwrite: "replace", merge: "merge  ", skip: "skip   " }[st];
  log(clip(`  ${icon} ${st === "skip" ? c.gray(word) : word} ${st === "skip" ? c.gray(rel) : rel}${note ? " " + c.dim(note) : ""}`, cols() - 1));
  counts[st]++;
}

function writeFile(rel, content) {
  const p = join(root, rel);
  const exists = existsSync(p);
  if (exists && !OVERWRITE) return fileLine("skip", rel, "(exists)");
  if (!DRY) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, content.replace(/^\n/, "")); }
  fileLine(exists ? "overwrite" : "create", rel);
}

function mergeJson(path, patch, { abs = false, backup = false } = {}) {
  const p = abs ? path : join(root, path);
  const shown = abs ? p.replace(homedir(), "~") : path;
  let cur = {};
  if (existsSync(p)) {
    try { cur = JSON.parse(readFileSync(p, "utf8")); }
    catch {
      log(`  ${c.yellow(S.warn)} ${shown} is not plain JSON (comments?). Not touching it.`);
      manual.push(`Add to ${shown}:\n${JSON.stringify(patch, null, 2)}`);
      results.push({ label: `Config ${shown}`, ok: false });
      return;
    }
  }
  const out = deepMerge(cur, patch);
  const existed = existsSync(p);
  if (!DRY) {
    mkdirSync(dirname(p), { recursive: true });
    if (existed && backup) copyFileSync(p, p + ".sloprush.bak");
    writeFileSync(p, JSON.stringify(out, null, 2) + "\n");
  }
  fileLine(existed ? "merge" : "create", shown, backup && existed ? "(backup .sloprush.bak)" : "");
  results.push({ label: `Config ${shown}`, ok: true });
}

function deepMerge(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return [...new Set([...a, ...b])];
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const out = { ...a };
    for (const k of Object.keys(b)) out[k] = k in a ? deepMerge(a[k], b[k]) : b[k];
    return out;
  }
  return b;
}

function configureMcp(A) {
  const std = () => Object.fromEntries(Object.entries(MCP_SERVERS).map(([k, s]) => [k, { command: s.cmd, args: s.args }]));
  const stdio = () => Object.fromEntries(Object.entries(MCP_SERVERS).map(([k, s]) => [k, { type: "stdio", command: s.cmd, args: s.args }]));
  const seen = new Set();
  for (const id of A.agents) {
    const kind = agentSpec(id).mcp;
    if (seen.has(kind) && kind !== "manual") continue;
    seen.add(kind);
    switch (kind) {
      case "opencode": {
        const mcp = {};
        for (const [k, s] of Object.entries(MCP_SERVERS)) mcp[k] = { type: "local", command: [s.cmd, ...s.args], enabled: true };
        mergeJson("opencode.json", { $schema: "https://opencode.ai/config.json", instructions: ["design.md", "brief/*.md"], mcp });
        break;
      }
      case "mcp-json": mergeJson(".mcp.json", { mcpServers: stdio() }); break;
      case "cursor": mergeJson(".cursor/mcp.json", { mcpServers: std() }); break;
      case "gemini": mergeJson(".gemini/settings.json", { mcpServers: std() }); break;
      case "roo": mergeJson(".roo/mcp.json", { mcpServers: std() }); break;
      case "vscode": mergeJson(".vscode/mcp.json", { servers: stdio() }); break;
      case "windsurf": mergeJson(join(homedir(), ".codeium/windsurf/mcp_config.json"), { mcpServers: std() }, { abs: true, backup: true }); break;
      case "codex": break; // via CLI in the install phase
      default: {
        const lines = Object.entries(MCP_SERVERS).map(([k, s]) => `  ${k}: ${s.cmd} ${s.args.join(" ")}`).join("\n");
        manual.push(`${agentSpec(id).name}: add these two local MCP servers in its own MCP config (command + args):\n${lines}`);
        results.push({ label: `MCP servers (${id}): add manually`, ok: false });
      }
    }
  }
}

// ════════════════════════════════════════════════════════════════════════════
// command runner (async, animated)
// ════════════════════════════════════════════════════════════════════════════
const LOG = () => join(root, ".workflow", "setup.log");
function locateReactApp(base) {
  const skip = new Set(["node_modules", ".git", ".next", "dist", "build", ".workflow", "tools"]);
  const queue = [{ dir: base, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift();
    try {
      const pkgPath = join(dir, "package.json");
      if (existsSync(pkgPath)) {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
        const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
        if (deps.react || deps.next) return dir;
      }
    } catch {}
    if (depth >= 2) continue;
    try {
      for (const name of readdirSync(dir)) {
        if (skip.has(name) || name.startsWith(".")) continue;
        const child = join(dir, name);
        try { if (statSync(child).isDirectory()) queue.push({ dir: child, depth: depth + 1 }); } catch {}
      }
    } catch {}
  }
  return null;
}

function runCmd(label, cmd, { quiet = false, showOutput = 0 } = {}) {
  return new Promise((res) => {
    if (DRY) {
      log(`  ${c.gray(S.off)} ${label} ${c.dim("[dry-run]")}\n    ${c.dim("$ " + cmd)}`);
      results.push({ label, ok: true, note: "dry-run" });
      return res({ ok: true, out: "" });
    }
    const sp = spinner(label);
    let out = "";
    const child = spawn(cmd, { shell: true, cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1" } });
    const onData = (d) => {
      out += d;
      if (out.length > 300000) out = out.slice(-150000);
      const last = strip(String(d)).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop();
      if (last) sp.update(`${label} ${c.dim("\u00B7 " + last.slice(0, Math.max(10, cols() - label.length - 20)))}`);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    const timer = setTimeout(() => child.kill("SIGTERM"), 4 * 60 * 1000);
    const done = (code, err) => {
      clearTimeout(timer);
      const ok = code === 0;
      try {
        mkdirSync(join(root, ".workflow"), { recursive: true });
        appendFileSync(LOG(), `\n$ ${cmd}\n${err ? err.message + "\n" : ""}${strip(out)}\n[exit ${code}]\n`);
        appendFileSync(SETUP_TXT(), `\n[${new Date().toISOString()}] INSTALL ${ok ? "SUCCESS" : "FAILED"}: ${label}\n$ ${cmd}\n${err ? err.message + "\n" : ""}${strip(out)}\n[exit ${code}]\n`);
      } catch {}
      sp.stop(ok ? "ok" : "fail", label);
      if (!ok) {
        const tail = strip(out).split(/\r?\n/).filter((l) => l.trim()).slice(-5);
        for (const t of tail) log(`    ${c.gray(clip(t, cols() - 8))}`);
        log(`    ${c.dim("full log: .workflow/setup.log")}`);
        log();
        manual.push(`Run manually in ${root}:\n  ${cmd}`);
      } else if (showOutput) {
        for (const t of strip(out).split(/\r?\n/).filter((l) => l.trim()).slice(0, showOutput)) log(`    ${c.gray(clip(t, cols() - 8))}`);
      }
      if (!quiet) results.push({ label, ok });
      res({ ok, out });
    };
    child.on("close", (code) => done(code));
    child.on("error", (e) => done(1, e));
  });
}

// ════════════════════════════════════════════════════════════════════════════
// main
// ════════════════════════════════════════════════════════════════════════════
async function main() {
  await banner();

  // --- environment check
  const [maj, min] = process.versions.node.split(".").map(Number);
  if (maj < 18) { console.error(`  ${c.red(S.cross)} Node ${process.versions.node} is too old. Need 18+ (22.13+ for Context7).`); process.exit(1); }
  const env = [
    [`Node ${process.versions.node}`, maj > 22 || (maj === 22 && min >= 13) ? "ok" : "warn", "Context7 MCP needs 22.13+"],
    ["npx", has("npx") ? "ok" : "fail", "needed for skills + MCP servers"],
    ["git", has("git") ? "ok" : "warn", "optional, for git init"],
    ["Chrome / Chromium", findChrome() ? "ok" : "warn", "Hallmark browser checks need it"],
  ];
  for (const [label, st, why] of env) {
    const icon = st === "ok" ? c.green(S.tick) : st === "warn" ? c.yellow(S.warn) : c.red(S.cross);
    log(`  ${icon} ${label}${st !== "ok" ? c.dim("  " + why) : ""}`);
    await nap(90);
  }
  log();
  if (DRY) log(`  ${c.yellow(S.warn + " dry-run: nothing will be written or installed")}\n`);
  if (!INTERACTIVE) log(`  ${c.cyan(S.auto)} non-interactive: every design decision becomes AUTO\n`);

  // --- directory (always first)
  let dirInput = opts.dir;
  if (!dirInput) {
    if (INTERACTIVE) {
      dirInput = await ask("Where should the workflow be created?", {
        def: "./my-site", hint: "path, ~ allowed", collapse: false,
        validate: (v) => { const p = resolve(tilde(v)); return existsSync(p) && !statSync(p).isDirectory() ? "That path is a file, not a folder" : null; },
      });
    } else dirInput = "./my-site";
  }
  root = resolve(process.cwd(), tilde(dirInput));
  if (existsSync(root) && !statSync(root).isDirectory()) { console.error(`  ${c.red(S.cross)} ${root} is a file.`); process.exit(1); }
  // Check for reusable data BEFORE creating this run's transcript. Merely
  // finding setup.txt is not enough: a fresh file contains only its header.
  const setupFileExistedBeforeRun = existsSync(SETUP_TXT());
  const savedAnswers = setupFileExistedBeforeRun ? loadAnswerSnapshot() : null;
  if (!DRY) {
    mkdirSync(root, { recursive: true });
    if (!setupFileExistedBeforeRun) {
      writeFileSync(SETUP_TXT(), "# SlopRush setup transcript\n\nThis file records manual prompts, selected answers, commands, output, and failures.\n");
    }
  }
  log(`  ${c.green(S.tick)} Target  ${c.white(root)}`);
  let reuseSavedSetup = false;
  let resumeSeed = null;
  if (savedAnswers && savedAnswers.__partial) {
    const n = Array.isArray(savedAnswers.__done) ? savedAnswers.__done.length : 0;
    log(`  ${c.cyan(S.dia)} Found an unfinished setup in ${SETUP_TXT()} (${n} step(s) answered before it stopped).`);
    if (INTERACTIVE) {
      const r = await pick("Resume where you left off?", [
        { label: "Resume", value: true, desc: "keep the saved answers, ask only what is left" },
        { label: "Start fresh", value: false },
      ]);
      if (r) resumeSeed = savedAnswers;
      recordPrompt("Resume unfinished setup from setup.txt", r ? "yes" : "no");
    } else log(`  ${c.dim("Non-interactive run: ignoring the unfinished setup and starting fresh.")}`);
  } else if (savedAnswers) {
    log(`  ${c.cyan(S.dia)} Found reusable setup answers from an earlier run: ${SETUP_TXT()}`);
    if (INTERACTIVE) reuseSavedSetup = await confirm("Reuse the saved setup answers from setup.txt?");
    else reuseSavedSetup = true;
    recordPrompt("Reuse previous setup.txt answers", reuseSavedSetup ? "yes" : "no");
  } else if (setupFileExistedBeforeRun) {
    log(`  ${c.dim("Existing setup.txt has no valid saved-answer snapshot; starting a fresh setup.")}`);
  } else {
    log(`  ${c.dim("Created a new setup.txt transcript for this run.")}`);
  }

  // setup.txt is SlopRush's own transcript, not a pre-existing project file.
  // Ignore it when deciding whether the target folder needs the overwrite dialog.
  const preExistingProjectEntries = existsSync(root)
    ? readdirSync(root).filter((entry) => entry !== "setup.txt")
    : [];
  if (preExistingProjectEntries.length) {
    log(`  ${c.yellow(S.warn)} Folder is not empty (${preExistingProjectEntries.length} project entries).`);
    if (INTERACTIVE) {
      const m = await pick("How should existing files be handled?", [
        { label: "Keep existing files", value: "keep", desc: "only create what is missing" },
        { label: "Overwrite generated files", value: "over", desc: "replace brief/, design.md, rules files" },
        { label: "Cancel", value: "cancel" },
      ]);
      if (m === "cancel") { log(`\n  ${c.yellow(S.stop)} Cancelled.\n`); process.exit(0); }
      OVERWRITE = m === "over";
    }
  }

  // --- questions
  let A;
  if (reuseSavedSetup && savedAnswers && !savedAnswers.__partial) {
    A = { ...savedAnswers, installs: { ...savedAnswers.installs, ui: opts.ui && savedAnswers.installs?.ui !== false } };
    log(`  ${c.green(S.tick)} Reusing saved answers from setup.txt${INTERACTIVE ? "" : " (non-interactive: reused automatically)"}`);
    applyFlagOverrides(A);
  } else if (reuseSavedSetup && !savedAnswers) {
    log(`  ${c.yellow(S.warn)} setup.txt has no reusable answer snapshot; starting a fresh setup.`);
  }
  if (!A && INTERACTIVE) {
    const mode = resumeSeed ? "guided" : await pick("How do you want to set this up?", [
      { label: "Guided", value: "guided", desc: "answer questions \u00B7 press Enter to let the AI decide any of them" },
      { label: "Express", value: "express", desc: "skip all design questions \u00B7 the AI decides everything" },
    ]);
    if (mode === "guided") { A = await wizard(root, resumeSeed); if (resumeSeed) applyFlagOverrides(A); }
    else {
      A = nonInteractiveAnswers(root);
      section(1, 1, "Agents & installation");
      A.agents = await chooseAgents();
      if (!opts.global) A.scope = (await pick("Install skills where?", [{ label: "Project-local", value: "project", desc: "recommended" }, { label: "Global (~)", value: "global" }])) ?? "project";
    }
  } else if (!A) A = nonInteractiveAnswers(root);
  saveAnswerSnapshot(A);

  // --- review
  log();
  const autos = autoKeys(A);
  const row = (k, v, kind = "auto") => `${c.gray(k.padEnd(13))} ${isEmpty(v) ? (kind === "auto" ? c.cyan(S.auto + " AUTO") : c.yellow("? ask owner")) : c.white(Array.isArray(v) ? v.join(", ") : v)}`;
  box("Review", [
    row("Project", A.name),
    row("Type", A.siteType),
    row("Audience", A.audience),
    row("Palette", A.palette ? `${A.palette.label}  ${[A.palette.bg, A.palette.surface, A.palette.accent, A.palette.text].map(swatch).join("")}` : null),
    row("Fonts", A.fonts ? `${A.fonts.display} + ${A.fonts.body}` : null),
    row("Style", A.style?.label),
    row("Motion", A.motion?.split(":")[0]),
    row("Framework", A.stack),
    row("Sections", A.sections),
    row("Agents", A.agents.join(", ")),
    row("UI kit", A.installs.ui === false ? "off" : uiKitActive(A) ? "shadcn/ui + Magic UI (registry-first)" : "off (stack/styling not React + Tailwind)"),
    row("Skills", `${A.scope === "global" ? "global" : "project-local"}${opts.install ? "" : " (install skipped)"}`),
    "",
    `${c.cyan(S.auto)} ${autos.length} decision(s) left to the AI, resolved with Hallmark + Context7 + Playwright`,
  ]);
  log();
  if (INTERACTIVE && !(await confirm("Create the workflow now?"))) { log(`\n  ${c.yellow(S.stop)} Cancelled. Nothing was written.\n`); process.exit(0); }

  // --- scaffold
  log(`\n${grad(`  \u2501\u2501 ${S.add} Scaffolding \u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`)}\n`);
  if (!DRY) mkdirSync(join(root, ".workflow"), { recursive: true });
  const { plan, ruleFiles } = buildPlan(A);
  for (let i = 0; i < plan.length; i++) {
    writeFile(plan[i].rel, plan[i].content);
    await nap(28);
  }
  log(`  ${bar(1)} ${c.dim(`${plan.length} files`)}`);
  results.push({ label: `Workflow files (${plan.length})`, ok: true });

  // --- agent configs
  log(`\n${grad(`  \u2501\u2501 ${S.gear} Agent configuration \u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`)}\n`);
  for (const id of A.agents) log(`  ${c.cyan(S.dia)} ${agentSpec(id).name} ${c.dim(`\u2192 ${agentSpec(id).rules}`)}`);
  log();
  if (A.installs.mcp !== false) configureMcp(A);
  else log(`  ${c.gray("=")} MCP configuration skipped`);

  // --- installs
  if (!opts.install) log(`\n  ${c.gray("--no-install given, skipping installs.")}`);
  else {
    if (opts.git && has("git") && !existsSync(join(root, ".git"))) {
      log();
      await runCmd("git init", "git init -q");
    }
    log(`\n${grad(`  \u2501\u2501 ${S.down} Installing \u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`)}\n`);
    log(`  ${c.dim("Skills can run scripts: skim them if you care. Output is logged to .workflow/setup.log")}\n`);

    if (!has("npx")) {
      log(`  ${c.red(S.cross)} npx not found, cannot install skills or tools.`);
      results.push({ label: "Skills and tools (npx missing)", ok: false });
    } else {
      const flags = A.agents.map((a) => `-a ${a}`).join(" ");
      const scope = A.scope === "global" ? "-g " : "";
      for (const id of A.installs.skills) {
        const s = SKILLS.find((x) => x.id === id);
        if (!s) continue;
        await runCmd(`Skill \u00B7 ${s.label}`, `npx -y skills add ${s.repo}${s.skill ? ` --skill ${s.skill}` : ""} ${flags} ${scope}-y`);
      }
      for (const id of A.installs.tools) {
        const t = TOOLS.find((x) => x.id === id);
        if (t) await runCmd(`Tool \u00B7 ${t.label}`, t.cmd);
      }
    }

    if (A.installs.mcp !== false) {
      for (const id of A.agents) {
        const kind = agentSpec(id).mcp;
        if (kind === "codex") {
          if (DRY || has("codex")) {
            for (const [k, s] of Object.entries(MCP_SERVERS)) await runCmd(`MCP \u00B7 ${k} \u2192 codex`, `codex mcp add ${k} -- ${s.cmd} ${s.args.join(" ")}`);
          } else {
            manual.push(`Codex CLI not found. After installing it:\n${Object.entries(MCP_SERVERS).map(([k, s]) => `  codex mcp add ${k} -- ${s.cmd} ${s.args.join(" ")}`).join("\n")}`);
            results.push({ label: "MCP servers (codex): add manually", ok: false });
          }
        }
        if (kind === "mcp-json" && (DRY || has("claude"))) await runCmd("Context7 skill \u00B7 Claude Code", "npx -y ctx7 setup --claude");
      }
    }
    if (uiKitActive(A)) {
      const appDir = locateReactApp(root);
      if (appDir) {
        const rel = appDir === root ? "." : appDir.slice(root.length + 1);
        log(`  ${c.cyan(S.dia)} React app detected: ${rel}`);
        await runCmd("UI kit \u00B7 shadcn/ui + Magic UI registry", `node tools/ui.mjs setup --dir "${appDir.replace(/"/g, '\"')}"`);
      } else {
        results.push({ label: "UI kit setup deferred", ok: false, note: "no React/Vite package found at root or within two subfolder levels; run node tools/ui.mjs setup --dir <app> after creating the app" });
        try { appendFileSync(SETUP_TXT(), `\n[${new Date().toISOString()}] UI KIT DEFERRED: no React/Vite app found under ${root}\n`); } catch {}
      }
    }
    log();
    await runCmd("Verify installed skills", "npx -y skills list", { quiet: true, showOutput: 14 });
  }

  // --- summary
  log(`\n${grad(`  \u2501\u2501 ${S.star} Done \u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`)}\n`);
  const okN = results.filter((r) => r.ok).length;
  box("Summary", [
    ...results.map((r) => `${r.ok ? c.green(S.tick + " OK  ") : c.yellow(S.warn + " TODO")}  ${r.label}${r.note ? c.dim(` (${r.note})`) : ""}`),
    "",
    `${bar(results.length ? okN / results.length : 1, 24)} ${c.dim(`${okN}/${results.length}`)}   ${c.dim(`${counts.create} created \u00B7 ${counts.merge + counts.overwrite} updated \u00B7 ${counts.skip} kept`)}`,
  ], results.some((r) => !r.ok) ? c.yellow : c.green);

  if (manual.length) {
    log(`\n  ${c.yellow(S.warn + " Do these by hand:")}`);
    for (const m of [...new Set(manual)]) for (const line of m.split("\n")) log(`    ${c.gray(line)}`);
  }
  try {
    const manualText = [...new Set(manual)].join("\n\n");
    const resultText = results.map((r) => `${r.ok ? "OK" : "FAILED/TODO"}: ${r.label}${r.note ? " (" + r.note + ")" : ""}`).join("\n");
    appendFileSync(SETUP_TXT(), `\nMANUAL ACTIONS REQUIRED\n${manualText || "None"}\n\nINSTALL SUMMARY\n${resultText}\n`);
  } catch {}
  const first = agentSpec(A.agents[0]);
  log(`\n  ${c.bold("Next")}`);
  log(`    ${c.cyan(S.n1)} cd "${root}"`);
  log(`    ${c.cyan(S.n2)} fill the ${c.yellow("[FILL]")} items in brief/content.md`);
  log(`    ${c.cyan(S.n3)} ${first.launch}   ${c.dim("then paste the prompt from PROMPT.md")}`);
  try { appendFileSync(SETUP_TXT(), `\n[${new Date().toISOString()}] SETUP FINISHED\nTarget: ${root}\nResult: ${okN}/${results.length} successful\n`); } catch {}
  log(`\n  ${c.dim(`Project: ${root}`)}`);
  log(`  ${c.dim(`Transcript: ${SETUP_TXT()}`)}\n`);
}

main().catch((e) => {
  try { if (root) appendFileSync(SETUP_TXT(), `\n[${new Date().toISOString()}] FATAL ERROR\n${e?.stack || e}\n`); } catch {}
  showCursor(); console.error(`\n  ${c.red(S.cross)} ${e?.stack || e}`); process.exit(1);
});
