# Clodity v0.1

Clodity is a thin passthrough supervisor for coding-agent CLIs. Running `clodity-agent` opens the configured provider's native interactive UI. Press `Ctrl+]` to switch to another installed provider, restart the current provider, inspect status, return, or quit.

Clodity does not parse the child's UI or automatically detect rate limits. The user decides when to switch.

## Install

Clodity requires Node.js 20 or newer and at least one supported provider CLI.

```sh
npm install
npm link
```

Then run:

```sh
clodity-agent
clodity-agent "implement the task"
clodity-agent doctor
clodity-agent use codex
clodity-agent status
```

The default provider order is Claude Code, Codex, Antigravity, then Cursor Agent. If the configured default is unavailable, Clodity temporarily uses the first usable fallback without changing the saved default. Choosing a provider from the switch menu makes that provider the new default.

## Supported providers

Provider behavior lives in one adapter per CLI under `src/providers/`.

| Provider | Binary | Interactive initial prompt |
| --- | --- | --- |
| Claude Code | `claude` | positional prompt |
| Codex | `codex` | positional prompt |
| Antigravity | `agy` | `--prompt-interactive` |
| Cursor Agent | `cursor-agent` | positional prompt |

Install and authentication results are cached briefly in `~/.config/clodity/cache.json`. Credential files and offline status commands are used where available; an `unverified` result remains launchable so keychain-backed installations are not incorrectly rejected.

## Switching and handoff

Clodity forwards terminal input and output through a PTY, including the child's approval prompts, Ctrl+C handling, and full-screen UI. It intercepts only the configured escape key. On a switch it:

1. asks the child to terminate, then kills it after five seconds if needed;
2. writes `.clodity/handoff.md` with the task, the last 150 transcript lines, and read-only Git status information;
3. saves the selected provider as the default;
4. starts that provider in the same working directory with instructions to read the handoff.

The transcript ring buffer is always kept in memory for handoff. Full transcript logging is off by default because logs may contain secrets.

If the child exits or crashes independently, Clodity opens the menu and shows the exit code. It never relaunches a provider automatically.

Switching while the child is waiting on an approval prompt ends that pending action. Files remain untouched and the next agent receives the handoff, but it may repeat the interrupted step. This is an accepted v0.1 limitation.

## Configuration and project state

User configuration is stored at `~/.config/clodity/config.json`:

```json
{
  "defaultProvider": "claude",
  "fallbackOrder": ["claude", "codex", "agy", "cursor-agent"],
  "escapeKey": "ctrl+]",
  "logTranscripts": false
}
```

Project handoffs, session state, and optional logs live under `.clodity/`. Add this line to a project's `.gitignore` if you do not want that state committed:

```gitignore
.clodity/
```

Clodity never stages, commits, resets, or otherwise changes Git state.
