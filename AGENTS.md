Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

# Clodity v0.1: Passthrough Agent with Manual Provider Switching

Audience: Claude Code, building this from scratch as a new repo.

## What v0.1 is

A thin supervisor. Running `clodity` drops you straight into your default agent's own UI with no menu and no required arguments. It feels like typing `claude`, except with an exit ramp to every other agent you have. The child CLI's own UI, commands, and approval prompts run untouched. When the user wants to move to a different agent, they press one hotkey, pick a provider from a small menu, and Clodity writes a handoff brief, ends the current session cleanly, and relaunches the task on the chosen provider.

There is no automatic rate limit detection in v0.1. The user already sees the limit message in the native UI. They decide when to switch. This removes the most fragile part of the design, since limit wording changes between CLI releases and false positives would kill sessions mid-work.

No orchestration, no roles, no memory hierarchy either. v0.1 is: rollcall, passthrough, switch on demand.

## Assumptions to verify first

- Target CLIs for v0.1: Claude Code (`claude`), Codex (`codex`), Cursor CLI (`cursor-agent`), Antigravity (`agy`, verify the actual binary name since it may differ per install). Confirm each binary name, how each accepts an initial prompt as an argument, and where each stores credentials. These change between releases, so verify against installed versions at implementation time and keep all of it in per-provider adapter files, never inline.
- Runtime: Node with `node-pty`, or Rust with `portable-pty`. Pick based on what ships a single easy install. Node is fine for v0.1.

---

## Phase 1: Provider registry and rollcall

### 1.1 Adapter interface
One file per provider under `src/providers/`. Each adapter declares:

```
{
  id, displayName,
  binary,                     // executable name
  detectInstall(),            // which/where lookup + --version
  detectAuth(),               // see 1.2
  launchArgs(initialPrompt)   // argv to start a session with a prompt
}
```

### 1.2 Auth detection
Three levels, cheapest first:
1. Credential file or keychain entry exists for that provider.
2. If the CLI has any offline status/whoami command, run it.
3. Otherwise report `unverified` and let the first real launch confirm. Do not burn tokens on probe prompts.

### 1.3 Default resolution
`clodity` with no args launches immediately. Resolution order:

1. `defaultProvider` from config, if it's installed and authed.
2. Otherwise the fallback chain, first available wins: `claude` > `codex` > `agy` > `cursor-agent`.
3. If nothing is available, print the rollcall table with a one-line hint on installing or logging in, and exit.

When the default is unavailable and a fallback is used, print one line saying so ("claude not found, starting codex") and keep the config default unchanged. Falling back is temporary; only an explicit user switch changes the default.

The install/auth check must be fast, under ~150ms, since it runs on every launch. Cache binary paths and credential-file checks in `~/.config/clodity/cache.json` with a short TTL, and always fall through to a real check on a cache miss.

### 1.4 Sticky default
When the user switches providers through the hotkey menu, the chosen provider is written to config as the new `defaultProvider`. From then on, plain `clodity` starts there. The menu should say this on the confirm line ("switch to codex and make it default"). No separate prompt, one action does both, because a hidden second setting is how tools get confusing.

### 1.5 Rollcall
The full table (provider, installed, version, auth status) lives behind `clodity doctor`. The same data backs the switch menu, which only lists usable providers.

Acceptance: on a machine with two of four CLIs logged in, `clodity doctor` shows exactly that, plain `clodity` starts the correct one silently, and after a switch to another provider, the next plain `clodity` starts the new one.

---

## Phase 2: PTY passthrough and the switch hotkey

This is the core and it has to be boring and correct.

### 2.1 Spawn
Launch the child inside a PTY sized to the real terminal. Put the user's terminal in raw mode. Pipe stdin bytes to the child PTY unmodified. Pipe child output bytes to stdout unmodified. Forward terminal resize (SIGWINCH) to the PTY. Forward Ctrl+C and friends as bytes, not signals, so the child's own handling works.

The result must be indistinguishable from running the CLI directly. Test with each provider's interactive approval menus, spinners, and full-screen modes.

### 2.2 The tee
While mirroring output, keep a ring buffer of the last ~2000 lines, ANSI-stripped. Its only job is feeding the handoff brief. Optionally also write a session log file under `.clodity/logs/`, off by default since transcripts can contain secrets. Config flag `logTranscripts`.

ANSI stripping must handle cursor movement and screen clears without corrupting the line buffer. Use an existing library, do not hand-roll.

### 2.3 The hotkey menu
One key Clodity intercepts instead of forwarding, tmux style. Default `Ctrl+]`, configurable because it will collide with someone's workflow.

Pressing it pauses forwarding and shows a compact menu on the alternate screen:

- The list of other available providers. Picking one triggers the switch (Phase 3).
- Restart current provider.
- Show status.
- Return to session.
- Quit Clodity.

Keep the menu to arrow keys and enter, drawn with plain ANSI. Closing it restores the child's screen exactly, so on returning, redraw by asking the child to repaint (send a resize wiggle: shrink the PTY by one column and restore it, which makes full-screen TUIs redraw). Test this against each provider.

Acceptance: run each provider through a full task including its approval prompts, under Clodity and bare, and confirm identical behavior. Open and close the menu mid-spinner and mid-approval-prompt without visual corruption. Resize the terminal mid-run.

---

## Phase 3: Handoff

### 3.1 What transfers
The working directory is the real shared state. Every provider runs in the same cwd, so files carry over for free. On top of that, Clodity writes `.clodity/handoff.md`:

- The original task, captured when the user ran `clodity "do the thing"`. If Clodity was started with no prompt, capture the user's first typed line from the stdin tee as a best guess and label it as such.
- The last 150 ANSI-stripped transcript lines.
- `git status --short` and the names of files modified during the session, when the directory is a repo. v0.1 never commits, stages, or touches git state. Read only.
- One line stating which provider the work came from and that the user requested the switch.

### 3.2 The switch
1. User picks a provider from the hotkey menu.
2. Send the current child a graceful terminate, escalate to kill after 5 seconds.
3. Write the handoff file.
4. Write the chosen provider to config as the new `defaultProvider` (see 1.4).
5. Launch the chosen provider with an initial prompt: "You are taking over an in-progress task from another agent. Read .clodity/handoff.md first, then continue." Pass it through `launchArgs()`.
6. Print a short one-line banner between sessions saying what happened, then go silent again.

### 3.3 Child exits on its own
If the child dies without the user asking for a switch (crash, or the user quit the CLI from inside), show the same menu with one extra line stating the exit code. The user chooses: switch, restart, or quit. Never relaunch anything automatically.

### 3.4 Known rough edge, document it
If the user switches while the child is mid-approval-prompt, the pending action dies with the child. The next agent sees the handoff brief and the untouched files, which is safe but may repeat a step. Accept this for v0.1 and say so in the README rather than building recovery machinery.

Acceptance: start a task on one provider, press the hotkey mid-run, pick another, and verify the handoff file exists, the new provider launched with the prompt, and the banner showed. Kill the child externally with `kill -9` and confirm the menu appears instead of a hang.

---

## Phase 4: Commands and config

- `clodity` alone starts the default provider directly, resolved per 1.3. No picker, no rollcall, straight into the agent's UI.
- `clodity "task"` does the same but passes the task as the agent's initial prompt. Optional, and also the best source for the handoff brief's task line, so use it when present.
- `clodity use codex` sets the default without starting a session, for people who want to change it outside the hotkey menu.
- `clodity doctor`: the rollcall table.
- `clodity status`: current session, last handoff, current default.
- Config at `~/.config/clodity/config.json`: `defaultProvider`, `fallbackOrder` (default `["claude","codex","agy","cursor-agent"]`), escape key, `logTranscripts`.
- `.clodity/` is per-project state. Suggest adding it to `.gitignore` in the README, do not edit the user's gitignore in v0.1.

---

## Build order

Phase 2 first, as a bare passthrough with a hardcoded provider, because if the PTY layer is flaky nothing else matters. Then the hotkey menu, then 1, then 3, then 4. Ship when a manual mid-task switch between two real CLIs works cleanly and the kill -9 case shows the menu.

## Out of scope for v0.1

Automatic rate limit detection and failover. Deferred deliberately, and the design leaves the door open: the transcript tee already exists, so a later version can add pattern scanning per adapter and trigger the same switch path the hotkey uses. Also out: multi-agent parallelism, roles, memory, approval tiers, git writes of any kind, MCP, cross-machine state. Resist all of it. The value here is that it never gets in the way and never loses the task when the user moves between agents.
