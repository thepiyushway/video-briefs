@../AGENTS.md

## Claude Code notes

- `/setup` (in `.claude/commands/setup.md`) runs the guided install from `docs/agent-setup.md`.
- Project permissions in `.claude/settings.json` pre-allow only read-only checks and tests; installs,
  schedules and delivery setup still ask first.
- Validate plugin changes with `claude plugin validate .` before committing.
