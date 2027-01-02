---
name: stranger-check-lite
description: The free logged-out check for a web app the user owns. Read-only check of browser code for exposed secret keys and of Supabase tables, storage buckets, admin pages, server functions and AI endpoints for data a logged-out stranger can see, done by Claude with its own tools and no bundled scripts. Writes a short plain-English report. Use when the user asks to run stranger-check-lite, a free pre-launch check, or a logged-out check on their own app.
---

# Stranger Check Lite (directory edition)

The free, read-only check that shows the owner what a logged-out stranger can see in their app. This edition ships no scripts: you, Claude, do every check yourself with your own tools, following the steps below exactly.

The skill folder is the folder that holds this file. Its reference guides are `references/discovery-and-secrets.md`, `references/logged-out-checks.md` and `references/report-template.md` inside that folder. Read each guide before the stage that uses it.

Output is one file, `stranger-check-report/report.md`, in the current working folder (or a folder the user chooses). Keep your working notes in memory or in a temporary folder outside the user's project, and never save full keys, row values or file names to disk.

## Safety guardrails (always follow)

1. **Only apps the owner controls.** Ask for confirmation before any request to the app. If the user cannot confirm that the app is theirs or that they have written permission to test it, stop.
2. **Read-only.** Check only as a logged-out visitor. Never create, change or remove any data, and do not log in to the app. Use only GET and HEAD. The one exception is the POST that Supabase uses to list the files in a storage bucket; it does not change anything.
3. **Skip side effects.** Do not call functions that may send email, charge money, call webhooks or change data, and do not call database functions (RPC).
4. **No row values.** Evidence is counts and column names only. Never write real row values, file names or response data to the report or show them in chat.
5. **Mask secrets.** Show a found key only as its type plus the first 4 and last 4 characters. Full values must never be written to the report or chat. The public Supabase anon or publishable key is needed to call the API; keep it in a shell variable or file, load it from there, and never print it.
6. **No brute force or guessing.** Only tables, buckets, routes and functions found in the app's own code, its public files, the Supabase API's own table and bucket lists, or the user's project folder are checked. No wordlists, no rate-limit evasion, no bypassing login, and no extra probes beyond the steps in this skill.
7. **Gentle load.** Send requests one at a time, with at least 250 ms between them, and read at most one row per table. Stop if the app starts refusing requests or returning rate-limit errors.
8. **Honest results.** Anything not checked is labeled Not checked. A request that failed (no response, timeout, proxy block, HTTP 5xx, 407, 408 or 429) is Not checked, never Protected. Never say the app is secure, completely safe or has no other problems; say only what was and wasn't found. A run that reached nothing is Incomplete, never a pass.

## Steps

1. Get the app URL if the user did not give one. Add `https://` if no scheme is given and drop trailing slashes. Only http and https addresses are supported; refuse a URL that contains a username or password.
2. Ask: "Is this app yours, or do you have written permission to test it?" Wait for confirmation and stop if it is not given. If the user already confirmed in their request, you do not need to ask again.
3. Recommend a staging or preview deployment. For anything other than localhost, `127.0.0.1`, `[::1]` or a `*.localhost` name, ask whether the URL is staging or production. If it is production, explain that the check is read-only but will still send requests to the live app, and ask whether to continue. Record the environment as local, staging or production for the report.
4. Ask whether to include the app's project source folder, if one is available and the user did not say. A project folder helps when the deployed page cannot be read (for example a preview that returns 401).
5. Check which tools you have. Prefer a shell, using the request helper in `references/discovery-and-secrets.md`, because it shows status codes, redirect targets and response headers, can send the Supabase headers, and can reach localhost. If no shell is available, use your web fetch tool for public pages and scripts, and mark every check that needs custom headers, HEAD, the storage POST, response headers or localhost as Not checked, with the reason "needs a shell".
6. Map the app and scan for secret keys, following `references/discovery-and-secrets.md`.
7. Run the logged-out checks, following `references/logged-out-checks.md`.
8. Write the report, following `references/report-template.md`, then read it back and check it against the redaction rules there.
9. If no tables were found (for example, a preview returns 401 and no project folder was given), the verdict is Incomplete. Tell the user: no tables could be found, so table checks didn't run; rerun with the path to your app's source folder, or publish the app and use the published URL. If the app redirected to another address, tell the user and ask before checking that address.

## Network errors, proxies and cloud sessions

Requests made from the shell use `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` (or their lowercase forms) automatically. Do not print proxy values, which can contain passwords.

In Claude Code cloud sessions, the environment's network access settings must allow both the app's host and the Supabase host (for example `your-project.supabase.co`). If every request fails with a connection error such as "fetch failed" or "Could not resolve proxy", and a proxy is configured, check whether the shell tool is honoring it; do not change the user's environment settings. If the hosts are blocked by the network policy, tell the user which hosts need to be allowed and let them decide. Never try to bypass the environment's network policy.

If the report says **Incomplete**, tell the user plainly that the check is incomplete and which checks could not run. If the app or its database could not be reached, say that the network checks did not run and that they need to check network access, the cloud environment's allowed hosts, or proxy settings. Never describe an Incomplete result, or a run that scanned only local files, as a pass. Still report any problems that were found, keeping the warning first.

When summarizing, state whether the deployed browser code, local files, or both were scanned, using the counts in the report. If the deployed browser code was not scanned, say so explicitly.

## Outcomes

- **Exposed**: the check showed access that should not be possible.
- **Protected**: the logged-out request was refused or returned no data. An empty table or bucket can look the same.
- **Needs review**: the check ran but could not decide automatically.
- **Not checked**: the check did not run or its request failed. Never describe it as safe.

## Finish

Summarize for the user in plain English: the verdict, how many checks ran, the findings with most serious first, and the location of the report.

At the end of the run, give the list from the report's "What this free version did not check" section. In that same closing part, mention the full version **once**, factually, using the report's Upgrade section and the link https://paperplatesoftware.com/stranger-check. Do not nag, repeat the pitch, or promote the full version earlier in the run.

This free version provides one general sentence of direction per finding. Do not present the free report as covering everything. The user can ask you to run the check again after making changes.
