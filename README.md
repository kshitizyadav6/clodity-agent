# Clodity

[![npm version](https://img.shields.io/npm/v/clodity.svg)](https://www.npmjs.com/package/clodity)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js >= 20.6](https://img.shields.io/badge/node-%3E%3D20.6-brightgreen.svg)](https://nodejs.org)
[![free forever](https://img.shields.io/badge/price-free%20forever-success.svg)](LICENSE)

### One terminal. Every coding agent. Their real UI — not a knockoff.

**Clodity is free.** Install once. Drop into Claude Code, Codex, Cursor Agent, Grok Build, OpenCode, Copilot CLI, or Antigravity — each running **its own native TUI**, with approvals, spinners, and full-screen modes untouched.

Hit a limit? Prefer another model? Press **`Ctrl+]`**, pick a different agent, and keep working. Same project. Same files. A clean handoff. No browser tab farm. No “which window was I in?”

```sh
npm install -g clodity --allow-scripts=clodity,node-pty
clodity
```

Aliases: `cly` · `clodity-agent`  
**MIT licensed · no account · no paid tier · no telemetry in the package**

---

## Works with your agents — their CLIs, their TUIs

Clodity does **not** rebuild agent UIs. It launches each CLI inside a real terminal session so you get the product you already know:

| Agent | CLI | What you get in Clodity |
| --- | --- | --- |
| **Claude Code** | `claude` | Anthropic’s full interactive TUI — prompts, plan mode, approvals |
| **Codex** | `codex` | OpenAI’s Codex terminal agent, native UX |
| **Cursor Agent** | `cursor-agent` | Cursor’s agent CLI, interactive session |
| **Grok Build** | `grok` | xAI Grok Build interactive CLI |
| **OpenCode** | `opencode` | Provider-agnostic open agent TUI |
| **GitHub Copilot CLI** | `copilot` | Copilot’s interactive terminal agent |
| **Antigravity** | `agy` | Antigravity interactive CLI |

Install any of those CLIs, log in the normal way, then run Clodity. Prefer one default; switch anytime.

**The pitch in one line:** *your agents, their terminals — one hotkey to switch.*

---

## Why people use it

- **Native TUIs only** — zero reimplementation; what you see is the real agent
- **Switch mid-task** — `Ctrl+]` → pick provider → handoff continues the work
- **One project state** — same directory, files, and git tree for every agent
- **You stay in control** — no auto-failover, no silent hijacks; you choose when to switch
- **Free forever** — MIT; pull from npm and go

---

## Install (free)

Requires **Node.js 20.6+** and at least one supported agent CLI on your machine.

```sh
npm install -g clodity --allow-scripts=clodity,node-pty
```

(`npm i -g clodity` is the same idea. Allow install scripts so the terminal engine can set up correctly.)

Then:

```sh
clodity                         # start your default agent’s TUI
clodity "implement the task"    # start with a task
clodity doctor                  # see which agents are installed & logged in
clodity use codex               # set default (fuzzy: use cursor → cursor-agent)
clodity status
clodity --version
```

Other commands: `--fresh`, `handoff`, `logs`, `onboard`. Update with `npm update -g clodity`.

**Links for sharing**

- npm: https://www.npmjs.com/package/clodity  
- GitHub: https://github.com/kshitizyadav6/clodity-agent  

### From source (contributors)

```sh
git clone https://github.com/kshitizyadav6/clodity-agent.git
cd clodity-agent
npm install
npm link
```

---

## First run

With no config file, `clodity` runs a sub-minute setup: the wordmark, a live rollcall whose rows appear as the parallel checks complete, an arrow-key picker preselecting the first ready provider, one screen teaching the `Ctrl+]` gesture, and then it launches the chosen provider — the tutorial is the product. With zero launchable providers it prints the fix commands and exits; the next run re-enters first-run. In a pipe it skips straight to sensible defaults and prints what was chosen.

The default provider order is Claude Code, Codex, Antigravity, Cursor Agent, Grok Build, OpenCode, then Copilot CLI; newly shipped providers merge into a stored order at the end, never reordering what you set. OpenCode is provider-agnostic, so "logged in" means at least one model provider is usable (auth store, common API-key env vars, or a local endpoint) and it is never reported as logged out. Copilot CLI rides the GitHub credential chain (`copilot login`, token env vars, or `gh auth status` as the offline check); a login without a Copilot seat only surfaces at launch on current versions.

Resolution is auth-aware: providers classify as ready (installed and logged in), unverified (installed, auth unknown), blocked (confirmed logged out), or missing. The default launches when ready or unverified; a blocked default is skipped for the first ready provider in the chain (then the first unverified) — a logged-in second choice beats a logged-out default. When that happens Clodity says so (`claude is logged out · starting codex (logged in)`), and after three consecutive skips it suggests `clodity use codex` once per launch. The default never changes silently; `status` shows both the stored default and what would actually launch. In the menu, ready providers sort first and blocked ones are dimmed with a logged-out tag — still selectable, with a warning on the confirm step, since you may know better than a stale cache.

Every session start prints one line — `clodity · Ctrl+] for menu` — so the escape hatch is never a secret.

Clodity does not parse the child's UI or automatically detect rate limits. The user decides when to switch. Clodity speaks only in its own moments — lowercase, one cyan accent, every line opened by the `◆` glyph — and never injects a byte into the child's stream while a session is live. `NO_COLOR` or a pipe degrades everything to plain text (see `VOICE.md`).

## Supported providers (technical)

Provider behavior lives in one adapter per CLI under `src/providers/`.

| Provider | Binary | Interactive initial prompt | Instruction file |
| --- | --- | --- | --- |
| Claude Code | `claude` | positional prompt | `CLAUDE.md` |
| Codex | `codex` | positional prompt | `AGENTS.md` |
| Antigravity | `agy` | `--prompt-interactive` | `AGENTS.md` |
| Cursor Agent | `cursor-agent` | positional prompt | `AGENTS.md` |
| Grok Build | `grok` | positional prompt | `AGENTS.md` |
| OpenCode | `opencode` | `--prompt` (positional is a project path) | `AGENTS.md` |
| Copilot CLI | `copilot` | `--interactive` (`-p` is print mode) | `AGENTS.md` |

Install and authentication results are cached briefly in `~/.config/clodity/cache.json`. Credential files and offline status commands are used where available; an `unverified` result remains launchable so keychain-backed installations are not incorrectly rejected. `doctor` prints a fix line for every provider that is missing or logged out.
## The journal

While a session runs, Clodity keeps a continuously written journal under `.clodity/journal/`:

- `state.json` — sequence counter, per-session activity counter, provider, task, and a pointer to the provider's own native session log (Claude Code and Codex).
- `worklog.md` — intent lines. A managed block in the provider's instruction file asks the agent to append one line per edit or completed step (`HH:MM · did · file(s) · why · next · agent`). For Claude Code, a PostToolUse hook installed in `.claude/settings.local.json` appends `hook`-tagged edit lines automatically while the session is live.
- `events.log` — facts recorded by a file watcher, independent of what any agent says: one `edit · file +a -d` line per change batch, plus session lifecycle lines.
- `transcript.log` — the ANSI-stripped output tee, flushed at most every 250ms and capped at 5000 lines.

Everything the journal writes — and the rendered handoff — passes through one sanitizer that masks `sk-…`, `Bearer …`, `ghp_…`, `AWS_…=…`, and long base64-looking values behind an equals sign.

The managed instruction block is fenced with `<!-- clodity:begin -->` / `<!-- clodity:end -->`. If Clodity created the file it is removed when the session ends; if your file already existed, only the fenced block is rewritten and it is marked inactive on exit.

## Switching and handoff

Clodity forwards terminal input and output through a PTY, including the child's approval prompts, Ctrl+C handling, and full-screen UI. It intercepts only the configured escape key. Inside the menu, selecting a provider shows a confirm step — only Enter fires the switch; Esc and Ctrl+C cancel and never kill anything.

On a confirmed switch Clodity:

1. asks the child to terminate, then kills it after five seconds if needed;
2. renders `.clodity/handoff.md` from the journal — task, worklog tail, observed events, git state, and pointers to the full transcript and native session log;
3. saves the selected provider as the default;
4. starts that provider in the same working directory with instructions to read the handoff.

If nothing happened during the session — no worklog lines, no observed edits — the switch is a no-op: no handoff is written and the next provider starts bare, exactly as if you had started there.

Every carried-over session shows its receipts, read from the journal: the takeover banner reports file changes, worklog entries, and session minutes plus the handoff path; a clean quit prints one summary line (suppressed when nothing happened); `status` is a one-line-each glance at the effective provider, the live session, and the last handoff's age.

Git state in the handoff is tri-state (clean / dirty / unavailable); a timeout is reported as unavailable, never as a clean tree. Clodity never stages, commits, resets, or otherwise changes Git state.

If the child exits or crashes independently, Clodity opens the menu with the exit code, defaulting to Restart — or "Restart with handoff" when the journal holds real activity. It never relaunches a provider automatically.

Switching while the child is waiting on an approval prompt ends that pending action. Files remain untouched and the next agent receives the handoff, but it may repeat the interrupted step. This remains an accepted limitation.

## Session recovery

If a session dies without teardown — a crash, a lost SSH connection, `kill -9` — the next launch notices the dead supervisor PID and, when the journal holds activity from the last 24 hours, offers one block: `[r] resume with handoff · [f] fresh session · [v] view handoff` (plain Enter resumes). Resume renders the handoff from the journal at the moment of death and launches the default with the takeover prompt; fresh moves the journal aside to `.clodity/journal/archive/<ts>/`, never deleting it. Older interruptions archive silently and `status` mentions it once; crashed-but-idle sessions just get cleaned up; `clodity --fresh` bypasses the prompt for scripts.

## Teardown guarantees

Every exit path — menu quit, child exit, SIGINT/SIGTERM/SIGHUP, an unhandled error — runs one idempotent teardown: the child is terminated (with SIGKILL escalation), the journal is flushed and closed, the instruction block and hooks are removed, the terminal is restored to cooked mode with the cursor visible, and `.clodity/session.json` is cleared only when both the PID and the random session token match.

## Configuration and project state

User configuration is stored at `~/.config/clodity/config.json`:

```json
{
  "defaultProvider": "claude",
  "fallbackOrder": ["claude", "codex", "agy", "cursor-agent", "grok"],
  "escapeKey": "ctrl+]",
  "logTranscripts": false
}
```

Project handoffs, the journal, session state, and optional logs live under `.clodity/`. Add this line to a project's `.gitignore` if you do not want that state committed (`status` warns when `logTranscripts` is on and it is missing):

```gitignore
.clodity/
```

Raw session logs are off by default because transcripts can contain secrets; the journal's sanitizer masks the common shapes but is not a guarantee.

## Free and open source

Clodity is **free forever** under the [MIT License](LICENSE). No account, no paid tier, no telemetry baked into the package. Use it, fork it, ship it.

```sh
npm install -g clodity --allow-scripts=clodity,node-pty
clodity
```

- npm: https://www.npmjs.com/package/clodity  
- Source: https://github.com/kshitizyadav6/clodity-agent  

## Share this

**Short**

> Clodity — free CLI that runs Claude Code, Codex, Cursor Agent, Grok, OpenCode, Copilot CLI & Antigravity with **their own native TUIs**. Switch agents mid-task with Ctrl+].  
> `npm i -g clodity` → https://www.npmjs.com/package/clodity

**Social / X**

> Stop juggling agent terminals.  
> Clodity launches Claude Code, Codex, Cursor, Grok Build, OpenCode, Copilot CLI, and Antigravity — each with its real TUI — and lets you switch mid-task. Free & open source.  
> npm i -g clodity

**Show HN / forums**

> Show HN: Clodity – free passthrough so coding-agent CLIs keep their own TUI; switch with one hotkey  
>  
> I got tired of bouncing between Claude Code, Codex, Cursor Agent, etc. Clodity is a thin PTY supervisor: you get each agent’s native interactive UI, then Ctrl+] to hand off the task to another installed CLI. MIT, no account.

## Contributing

`main` is protected. Open a pull request — do not push to `main` directly. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © Kshitiz Yadav