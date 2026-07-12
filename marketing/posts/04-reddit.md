# Reddit posts

Attach: `clodity-square-1080.png` or `clodity-agents-1080.png`  
Be a human: lead with the problem, not “please star my repo.”

---

## r/commandline · r/programming · r/node

**Title:** Clodity – free CLI that runs coding agents with their real TUIs and switches mid-task

**Body:**

I use several coding-agent CLIs (Claude Code, Codex, Cursor Agent, etc.) and hated juggling windows when one got rate-limited or another model was better for the next step.

Clodity is a small free tool that:
1. Launches each agent’s **native interactive TUI** (passthrough PTY)
2. Lets you press **Ctrl+]** to switch agents mid-task
3. Hands off context via a project journal (same cwd/files)

Agents supported: Claude Code, Codex, Cursor Agent, Grok Build, OpenCode, Copilot CLI, Antigravity.

```
npm i -g clodity
clodity
```

MIT, no account required for Clodity itself (you still log into whichever agents you use).

npm: https://www.npmjs.com/package/clodity  
GitHub: https://github.com/kshitizyadav6/clodity-agent  

Feedback welcome.

---

## r/ClaudeAI (adapt for Codex / Cursor subs)

**Title:** Free tool to stay in Claude Code’s real TUI, then hop to Codex/Cursor when you need to

**Body:**

If you already live in the Claude Code terminal UI, Clodity doesn’t replace it — it launches `claude` as-is, then Ctrl+] can switch you to Codex, Cursor Agent, Grok, OpenCode, Copilot CLI, or Antigravity mid-task with a handoff.

```
npm i -g clodity && clodity
```

Free/MIT: https://www.npmjs.com/package/clodity

---

## r/LocalLLaMA / OpenCode-friendly angle

**Title:** Thin free supervisor so OpenCode / multi-agent CLIs keep their own TUI

**Body:**

OpenCode users: Clodity can launch `opencode` interactively (`--prompt` for tasks) alongside Claude/Codex/etc., and switch between them with one hotkey without rebuilding a chat UI.

```
npm i -g clodity opencode-ai
clodity use opencode
clodity
```
