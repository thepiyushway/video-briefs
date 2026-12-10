# Security

## Reporting

Please report vulnerabilities privately through **GitHub → Security → Report a vulnerability** on this repository rather than in a public issue.

## Design notes

- **Prompt injection.** Video titles, descriptions, captions and frames are untrusted. In scheduled runs the brief is written by your agent CLI inside one work folder per video, with file tools only. For Claude Code that is `claude -p --restricted --strict-mcp-config --tools Read,Write,Edit,Glob`: no shell, no web, none of your settings, hooks, plugins or MCP servers, and file access limited to the work folder. The writing rules are copied into that folder so the writer never needs access to the skill's own scripts. Its output is validated (structure, limits, timestamps that must match real evidence) and HTML-escaped before rendering. Delivery destinations come only from your local watchlist.
- **Secrets.** Bot tokens are read only from `secrets.env` in your private workspace (created with mode 0600). They are never logged, never written to the repository, and never sent anywhere except the matching Slack or Telegram API. Setup never asks for a token in a chat.
- **Private data.** Your watchlist, queue state, digests and PDFs live in your workspace outside this repository (default `~/Video Briefs`, which has a `*` `.gitignore`). Never attach them to issues.
- **Installer.** The `npx` installer changes nothing unless it runs in a terminal or is given `--agent` / `--yes`. Tools are installed with brew, winget or pipx only after you agree (or with `--yes`); it never runs `sudo`. `uninstall` removes only copies it installed.
- **Access.** Nothing here bypasses YouTube access controls. Members-only, private or restricted videos are not summarized without your own access.

When filing a normal bug, remove tokens, chat IDs and private channel IDs from any logs you paste.
