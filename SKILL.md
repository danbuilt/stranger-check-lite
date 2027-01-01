---
name: stranger-check-lite
description: The free logged-out check for a web app the user owns. Read-only scan of browser code for exposed secret keys and of Supabase tables, storage buckets, admin pages, server functions and AI endpoints for data a logged-out stranger can see. Writes a short plain-English report. Use when the user asks to run stranger-check-lite, a free pre-launch check, or a logged-out check on their own app.
---

# Stranger Check Lite

The free, read-only check that shows the owner what a logged-out stranger can see in their app.

Below, `SKILL_DIR` means the folder that contains this SKILL.md (usually `~/.claude/skills/stranger-check-lite`; as a plugin, the folder Claude loaded this skill from). Set it to the actual absolute path. All scripts are plain Node 18+ with no dependencies.

Output goes to `stranger-check-report/` in the current project: `discovery.json`, `secrets.json`, `logged-out.json` and `report.md`.

## Safety guardrails (always follow)

1. **Only apps the owner controls.** Ask for confirmation before any request to the app. If the user cannot confirm that the app is theirs or that they have written permission to test it, stop.
2. **Read-only.** Check only as a logged-out visitor. Never create, change or remove any data, and do not log in to the app. Supabase uses a read-only POST request to list the files in a storage bucket; it does not change anything.
3. **Skip side effects.** Do not call functions that may send email, charge money, call webhooks or change data.
4. **No row values.** Evidence is counts and column names only. Never write real row values, file names or response data to the report or show them in chat.
5. **Mask secrets.** Show a found key only as its type plus the first and last few characters. Full values must never be written to the report or chat. `discovery.json` keeps the public Supabase anon key so the scripts can call the API; do not paste it into chat or the report.
6. **No brute force or guessing.** Only tables, buckets, routes and functions found in the app's own code or public files are checked. No wordlists, no rate-limit evasion, no bypassing login. Do not add your own probes with curl or other tools beyond what the scripts do.
7. **Gentle load.** Requests run one at a time, with at least 250 ms between them and a small limit per table. Stop if the app starts refusing requests or returning rate-limit errors.
8. **Honest results.** Anything not checked is labeled Not checked. Never say the app is completely safe or has no other problems; say only what was and wasn't found.

## Steps

1. Check Node with `node --version`. If it is missing or below 18, stop and tell the user to install Node 18 or newer.
2. Get the app URL if the user did not give one.
3. Ask: "Is this app yours, or do you have written permission to test it?" Wait for confirmation and stop if it is not given.
4. Recommend a staging or preview deployment. For anything other than localhost, ask whether the URL is staging or production. If it is production, explain that the check is read-only but will still send requests to the live app, and ask whether to continue.
5. If the project source is open in the current folder, include `--project .`; otherwise omit it. Run:

```bash
node "$SKILL_DIR/scripts/run.js" https://yourapp.com --confirm-ownership --project . --staging
```

   - Local app: omit `--staging` and `--confirm-production`.
   - Production: replace `--staging` with `--confirm-production`, only after the user agrees.
   - If the app uses Supabase on a custom domain and discovery did not find it, ask the user for that address and add `--supabase-url <url>`. Confirm the user is allowed to test that backend too.
   - `--out <dir>` changes the output folder. If an existing folder holds a different report, use a new folder.
6. Read `stranger-check-report/report.md`. If no tables were found (for example, a preview returns 401), tell the user: no tables could be found, so table checks didn't run; rerun with `--project <path to your app's source folder>`, or publish the app and use the published URL. If discovery found nothing because the app redirected to another address, tell the user and ask before checking that address.

## Network errors and proxies

The scripts automatically honor `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` on Node 22.21.0+ (22.x) and Node 24+. On older Node, they warn that the proxy is ignored; tell the user to upgrade if a proxy is needed. In Claude Code cloud sessions, the user must allow both the app's host and the Supabase host in the environment's network access settings.

If the command exits with code 2 or the report says **Incomplete**, tell the user plainly that the check is incomplete and which checks could not run. If the app or its database could not be reached, say that the network checks did not run and that they need to check network access, the cloud environment's allowed hosts, or proxy settings. Never describe an Incomplete result, or a run that scanned only local files, as a pass. Still report any problems that were found, keeping the warning first. Do not try to bypass the environment's network policy.

The output folder (`--out`), other Stranger Check report folders, `node_modules`, `.git`, `dist` and `build` are excluded from local project scans. When summarizing, state whether the deployed browser code, local files, or both were scanned, using the counts in the report. If the deployed browser code was not scanned, say so explicitly.

## Outcomes

- **Exposed**: the check showed access that should not be possible.
- **Protected**: the logged-out request was refused or returned no data. An empty table or bucket can look the same.
- **Needs review**: the check ran but could not decide automatically.
- **Not checked**: the check did not run. Never describe it as safe.

## Finish

Summarize for the user in plain English: the verdict, how many checks ran, the findings with most serious first, and the location of the report.

At the end of the run, give the list from the report's "What this free version did not check" section. In that same closing part, mention the full version **once**, factually, using the report's Upgrade section and the link defined in `scripts/config.js`. Do not nag, repeat the pitch, or promote the full version earlier in the run.

This free version provides one general sentence of direction per finding. Do not present the free report as covering everything. The user can rerun the same command after making changes.
