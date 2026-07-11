# Clodity voice

Clodity speaks only in its own moments — launch notices, the menu, banners,
doctor, status, first run, recovery. It never injects a byte into the child's
stream while a session is live.

Rules:

- lowercase, terse, first person absent
- the `◆` glyph opens every Clodity-voiced line (`*` when NO_COLOR or piped)
- secondary lines are indented two spaces under the glyph line
- errors say what happened, then the one command that fixes it
- no emoji, no exclamation marks, no spinners longer than the wait
- one accent color (cyan); green means ready, yellow unverified, red blocked

Ten example strings:

1. `starting codex`
2. `claude is logged out · starting codex (logged in)`
3. `codex has covered your last 3 sessions · make it default: clodity-agent use codex`
4. `switched claude → codex`
5. `carried over: 14 file changes · 6 worklog entries · 22 min of session`
6. `found an interrupted session · claude · 23 min ago · 9 changes`
7. `no usable provider · install one: npm install -g @anthropic-ai/claude-code`
8. `47 min on codex · 21 changes · journal saved`
9. `handoff: .clodity/handoff.md`
10. `first run · pick a default agent · arrows move, enter confirms`
