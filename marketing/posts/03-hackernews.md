# Hacker News — Show HN

## Title (pick one)

**Recommended:**  
Show HN: Clodity – keep each coding-agent CLI’s own TUI, switch with one hotkey

Alternates:  
- Show HN: Clodity – free multi-agent CLI switcher that doesn’t replace the TUI  
- Show HN: Clodity – PTY passthrough so Claude/Codex/Cursor keep their native UIs  

## Body

I got tired of bouncing between Claude Code, Codex, Cursor Agent, and friends whenever one hit a limit or another model was better for the next step.

Clodity is a thin PTY supervisor. It launches each agent’s **real interactive CLI** (not a reimplemented chat UI), then lets you switch mid-task with Ctrl+]. Same working directory; optional handoff brief from a live journal.

Supported today:
- Claude Code (`claude`)
- Codex (`codex`)
- Cursor Agent (`cursor-agent`)
- Grok Build (`grok`)
- OpenCode (`opencode`)
- GitHub Copilot CLI (`copilot`)
- Antigravity (`agy`)

Intentionally no automatic rate-limit failover — you decide when to switch.

Install:
```
npm install -g clodity --allow-scripts=clodity,node-pty
clodity
```

npm: https://www.npmjs.com/package/clodity  
GitHub: https://github.com/kshitizyadav6/clodity-agent  

Happy to answer questions about the PTY/hotkey design.
