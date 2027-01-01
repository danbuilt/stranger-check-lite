# Stranger Check Lite

The free, read-only logged-out check for web apps, including apps built with AI tools. It shows what a stranger who is not logged in can see before you launch.

## Requirements

- Claude Code
- Node.js 18 or newer

No npm packages are needed.


> **Works in Claude Code.** Needs Node 18+ and network access to the app you're checking.

## Install

Unzip the download or clone the repository into `~/.claude/skills/stranger-check-lite`.

From a zip:

```bash
mkdir -p ~/.claude/skills
unzip stranger-check-lite-v1.zip -d ~/.claude/skills
```

From Git, replacing `danbuilt/stranger-check-lite` with the repository's GitHub owner and name:

```bash
mkdir -p ~/.claude/skills
git clone https://github.com/danbuilt/stranger-check-lite.git ~/.claude/skills/stranger-check-lite
```

As a Claude Code plugin from the marketplace in this repository (same `danbuilt/stranger-check-lite` placeholder):

```
/plugin install stranger-check-lite --marketplace danbuilt/stranger-check-lite
```

Or from a terminal: `claude plugin install stranger-check-lite --marketplace danbuilt/stranger-check-lite`.

Check that `~/.claude/skills/stranger-check-lite/SKILL.md` exists, then restart Claude Code if the skill does not appear.

This folder is also a single-skill Claude Code plugin. To try it as a plugin without installing it:

```bash
claude --plugin-dir ./stranger-check-lite
```

## Usage

In Claude Code, say:

> Run stranger-check-lite on https://yourapp.com

Claude asks you to confirm that you own the app or have written permission to test it before sending any requests.

You can also run it directly:

```bash
node ~/.claude/skills/stranger-check-lite/scripts/run.js http://localhost:3000 --confirm-ownership --project .
```

| Option | Meaning |
|---|---|
| `--confirm-ownership` | Required. Confirms you own the app or have written permission to test it. |
| `--project <dir>` | Also looks through local source for app details and keys. |
| `--staging` | Marks a remote URL as a staging or preview deployment. |
| `--confirm-production` | Allows the check on a production app. |
| `--supabase-url <url>` | Sets the Supabase address if it was not found automatically. |
| `--out <dir>` | Changes the output folder. Default: `stranger-check-report`. |
| `--delay <ms>` | Increases the pause between requests. Minimum: 250 ms. |

The report is written to `stranger-check-report/report.md`. It stays on your computer. The `discovery.json` file in the same folder contains your public Supabase key, so avoid sharing that folder.

## What it checks

- Browser code, and optionally local source, for exposed secret keys. Keys are masked in the report.
- Supabase database tables, to see whether logged-out visitors can read rows.
- Supabase storage buckets, to see whether logged-out visitors can list files.
- Admin pages found in the app's code.
- Server functions and AI endpoints found in the app's code.

The check is read-only, sends requests one at a time, and checks only what it finds in the app. It records counts and column names, not row values. Supabase lists storage files through a read-only POST request; all other requests use GET or HEAD.

## What it doesn't check

- Cross-user access: whether one user can read, change, create or delete another user's data.
- Firebase and other non-Supabase databases and storage. On those apps, it still runs the secret scan and the page and function checks.
- Functions whose names suggest they may change data, send messages or charge money, database functions, and server functions that only accept POST requests.
- Admin screens that are drawn entirely in the browser may be listed for a manual look.
- Builder-specific fix prompts are not included. Each finding gets one general sentence of direction.

A report with no findings covers only what was checked. It does not mean the app has no other problems.

## Full version

The full Stranger Check ($19) adds cross-user read, edit, create and delete tests, paste-ready fix prompts for Lovable, Bolt and Cursor, and a full report. The $49 option adds Dan's personal review.

Find the link in the Upgrade section of the report. The link is defined in `scripts/config.js`; show it with:

```bash
node -p "require(process.argv[1]).UPGRADE_URL" ~/.claude/skills/stranger-check-lite/scripts/config.js
```

## License

MIT. See [LICENSE](LICENSE).

If no tables are found, the report says Incomplete. Rerun with `--project <path to your app's source folder>`, or publish the app and use the published URL.
