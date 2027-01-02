# Stranger Check Lite

Stranger Check Lite is a free, read-only check that shows what a visitor can see in your web app without logging in. It looks through your home page and same-site browser scripts for secret keys. On Supabase apps, it also checks whether a logged-out visitor can read database tables or list files in storage buckets, and it checks the admin pages, server functions and API endpoints it finds. On Firebase and other backends, it runs the secret scan and checks pages and endpoints, but not the database or storage.

Lite is free, and it promotes the paid version: each report ends with one line about the paid Stranger Check and a link to it (see [Paid version](#paid-version)).

This is the directory edition. It contains only written instructions, with no scripts or dependencies. Claude follows those instructions and does each check itself with its own tools. A script-based edition with the same checks is kept at the root of this repository for other install methods.

Lite doesn't test access between signed-in users. It also skips functions whose names suggest they send messages, charge money or change data, and it doesn't call database functions. Anything it didn't check is marked Not checked, so a report with no findings only covers what ran. A run that couldn't reach the app is reported as Incomplete, never as a pass.

## Requirements

Claude Code, and network access to the app you're checking and to its Supabase backend, if it has one. Nothing needs to be installed. The checks that read response headers work best when Claude can make requests from a shell; without one, those checks are marked Not checked.

## Install

Install Stranger Check Lite from the Claude plugin directory in Claude Code, or from the directory listing on claude.ai. See the [plugin directory documentation](https://code.claude.com/docs/en/discover-plugins) for how to find and install directory plugins. If Claude Code doesn't pick up the plugin right away, run `/reload-plugins` or start a new session.

## Example prompts

Use your own app's address:

- `Run stranger-check-lite on https://yourapp.com and tell me what a logged-out visitor can see.`
- `Run stranger-check-lite on my local app at http://localhost:3000 and include this project's source.`
- `Run stranger-check-lite again on https://yourapp.com and list anything you couldn't check.`

Before sending any requests, Claude asks you to confirm that you own the app or have written permission to test it. For anything other than a local app, it also asks whether the address is staging or production, and it waits for your agreement before checking production.

## What Lite reads, sends and saves

Claude fetches the app's home page, the same-site JavaScript it loads, and the admin pages and API endpoints it finds. If it finds a Supabase backend and its public anon or publishable key, it sends that key to the backend to check tables, storage buckets and edge functions. If you give it your project's source folder, it also reads that project's source and configuration files, including `.env` files.

Lite doesn't log in or change your app's data. Requests go out one at a time, at least 250 ms apart. Requests use GET or HEAD, except for the POST that Supabase uses to list files in a storage bucket, which only reads. When fetching the home page, redirects are followed only if they stay on the same site.

Responses can contain personal data if your app exposes it. Claude reads those responses while it works and saves only a summary in `stranger-check-report/report.md` in the current folder, with a general fix direction for each finding. The report doesn't contain database row values, storage file names or full secret keys. A rerun in the same folder replaces the report; otherwise it stays on your computer until you delete it.

Lite has no telemetry and doesn't send your code or reports to Paper Plate Software. What Claude reads is part of your Claude session and is handled under Anthropic's terms and your settings.

## Network access and proxies

Requests made from the shell use `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` automatically. In Claude Code cloud sessions, allow both the app's host and the Supabase host (for example `your-project.supabase.co`) in the environment's network access settings. Using a proxy does not grant access to hosts that the environment blocks.

If no tables can be found, for example because a preview address returns 401, the report says Incomplete and suggests rerunning with your app's source folder, or publishing the app and using the published URL.

## Privacy and support

- Privacy policy: https://paperplatesoftware.com/privacy
- Support: dan@paperplatesoftware.com or [GitHub issues](https://github.com/danbuilt/stranger-check-lite/issues)

## Paid version

**Heads-up: Lite promotes the paid version.** At the end of each run, Lite adds one line about the paid Stranger Check, with a link to it, to the `report.md` it writes (in an "Upgrade" section) and to Claude's closing summary. It appears once per run, after the results, and nowhere else.

The [paid Stranger Check](https://paperplatesoftware.com/stranger-check) ($19, or $49 with my written review) adds tests between signed-in users and fix prompts for Lovable, Bolt and Cursor.

## License

[MIT](LICENSE)
