# Stranger Check Lite

Stranger Check Lite is a free, read-only Claude Code skill that shows what a visitor can see in your web app without logging in. It scans your home page and same-site browser scripts for secret keys. On Supabase apps, it also checks whether a logged-out visitor can read database tables or list files in storage buckets, and it checks the admin pages, server functions and API endpoints it finds. On Firebase and other backends, it runs the secret scan and checks pages and endpoints, but not the database or storage.

Lite doesn't test access between signed-in users. It also skips functions whose names suggest they send messages, charge money or change data, and it doesn't call database functions. Anything it didn't check is marked Not checked, so a report with no findings only covers what ran.

## Requirements

Claude Code, Node.js 18 or newer, and network access to the app you're checking. No npm packages to install.

## Install

In Claude Code, run:

```text
/plugin install stranger-check-lite-scripts --marketplace danbuilt/stranger-check-lite
```

This adds this repository as a marketplace and installs the plugin. It needs Claude Code 2.1.275 or later. If Claude Code doesn't pick up the plugin right away, run `/reload-plugins` or start a new session.

You can also run the same install from your terminal with `claude plugin install stranger-check-lite-scripts --marketplace danbuilt/stranger-check-lite`.

To install it as a standalone skill instead, clone the repository into your skills folder:

```bash
mkdir -p ~/.claude/skills
git clone https://github.com/danbuilt/stranger-check-lite.git ~/.claude/skills/stranger-check-lite
```

## Example prompts

Use your own app's address:

- `Run stranger-check-lite on https://yourapp.com and tell me what a logged-out visitor can see.`
- `Run stranger-check-lite on my local app at http://localhost:3000 and include this project's source.`
- `Run stranger-check-lite again on https://yourapp.com and list anything you couldn't check.`

Before sending any requests, Claude asks you to confirm that you own the app or have written permission to test it. For anything other than a local app, it also asks whether the address is staging or production, and it waits for your agreement before checking production.

## What Lite reads, sends and saves

Lite runs four bundled Node scripts in order: `discover.js`, `scan-secrets.js`, `check-logged-out.js` and `report-lite.js`, started by `run.js`. They fetch the app's home page, the same-site JavaScript it loads, and the admin pages and API endpoints they find. If they find a Supabase backend and its public anon or publishable key, they send that key to the backend to check tables, storage buckets and edge functions. If your project is open in Claude Code's current folder, Claude also includes that project, and Lite reads its source and configuration files, including `.env` files.

Lite doesn't log in or change your app's data. It sends requests one at a time, at least 250 ms apart. Requests use GET or HEAD, except for the POST that Supabase uses to list files in a storage bucket, which only reads. When fetching the home page, Lite follows redirects only if they stay on the same site.

Responses can contain personal data if your app exposes it. Lite processes those responses in memory and saves the results in `stranger-check-report/` in the current folder:

- `discovery.json`: the app address, project folder, discovered tables, buckets, routes and endpoints, and the full public Supabase key, if found.
- `secrets.json`: the files and URLs scanned, and the type, location and masked value of each key found.
- `logged-out.json`: the result of each check, with HTTP status codes, row and file counts, column names and response field names.
- `report.md`: a readable summary of those results, with a general fix direction for each finding.

Lite doesn't save database row values, storage file names or full secret keys. A rerun in the same output folder replaces these four files; otherwise they stay on your computer until you delete them. Avoid posting the whole folder, because `discovery.json` contains the full public key.

Lite has no telemetry and doesn't send your code or reports to Paper Plate Software. The report that Claude reads is part of your Claude Code session and is handled under Anthropic's terms and your Claude Code settings.

## Run it from the terminal

For a standalone install:

```bash
node ~/.claude/skills/stranger-check-lite/scripts/run.js http://localhost:3000 --confirm-ownership --project .
```

`--confirm-ownership` is required. `--project .` includes local source. A remote app needs either `--staging` or `--confirm-production`. Use `--supabase-url <url>` for a Supabase backend on a custom domain, `--out <dir>` to change the output folder, and `--delay <ms>` to wait longer between requests. If no tables are found, rerun with `--project` pointing at your app's source.

## Network access and proxies

The scripts automatically use `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` (or their lowercase forms) on Node 22.21.0 and later 22.x releases, and Node 24 and later. They start new Node processes with `NODE_USE_ENV_PROXY=1`; no npm packages are needed. Hosts listed in `NO_PROXY` are contacted directly, including local development hosts if you list them there.

On older Node versions (18 through 22.20, and 23), the scripts print a warning and include it in the report. Those versions do not send requests through the configured proxy automatically. Upgrade Node to use the proxy.

In Claude Code cloud sessions, the user must allow both the app's host and the Supabase host (for example `your-project.supabase.co`) in the environment's network access settings. Using the proxy does not grant access to hosts that the environment blocks.

## Incomplete checks and local files

A request that fails because of DNS, a refused connection, a proxy block, a timeout, or a server or rate-limit error is **Not checked**, unless another response already proved an exposure. If no request gets an HTTP response, or core checks cannot run, the report says **Incomplete** and the command exits with code 2. Scanning only local files never produces a clean result.

Local project scans exclude the `--out` folder, current and previous Stranger Check report folders, `node_modules`, `.git`, `dist` and `build`. The report lists browser code and local project files separately, with the number of files scanned in each. If the deployed app page cannot be fetched, the report says that its deployed browser code was **NOT scanned**.

## Privacy and support

- Privacy policy: https://paperplatesoftware.com/privacy
- Support: dan@paperplatesoftware.com or [GitHub issues](https://github.com/danbuilt/stranger-check-lite/issues)

## Paid version

The [paid Stranger Check](https://paperplatesoftware.com/stranger-check) ($19, or $49 with my written review) adds tests between signed-in users and fix prompts for Lovable, Bolt and Cursor.

## License

[MIT](LICENSE)
