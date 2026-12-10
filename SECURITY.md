# Security

## Reporting

Please report vulnerabilities privately through **GitHub → Security → Report a vulnerability** on this repository rather than in a public issue.

## Design notes

- **Prompt injection.** Video titles, descriptions, captions and frames are untrusted. In scheduled runs the brief writer is an agent CLI limited to file read/write (no shell, no web). Its output is validated (structure, limits, timestamps that must match real evidence) and HTML-escaped before rendering. Delivery destinations come only from your local watchlist.
- **Secrets.** Bot tokens are read only from `secrets.env` in your private workspace (created with mode 0600). They are never logged, never written to the repository, and never sent anywhere except the matching Slack or Telegram API.
- **Private data.** Your watchlist, queue state, digests and PDFs live in your workspace outside this repository (default `~/Video Briefs`, which has a `*` `.gitignore`). Never attach them to issues.
- **Access.** Nothing here bypasses YouTube access controls. Members-only, private or restricted videos are not summarized without your own access.

When filing a normal bug, remove tokens, chat IDs and private channel IDs from any logs you paste.
