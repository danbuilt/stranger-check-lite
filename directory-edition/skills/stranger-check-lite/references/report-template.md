# Report format and verdict rules

Write `stranger-check-report/report.md` in the current working folder, or in the folder the user chose. If that folder already holds a `report.md` that does not start with "# Stranger Check Lite report", do not overwrite it; use another folder and say so. When done, delete the temporary working folder.

## Redaction (check before and after writing)

- No full secret key, private key block, JWT or full Supabase anon or publishable key. Keys appear only masked.
- No database row values, storage file or folder names, or raw responses.
- Replace any email address with `[email hidden]`.
- In table cells, escape `|` as `\|`, and write `<` and `>` as `&lt;` and `&gt;`.

## The "What was tested" rows

List, in this order:

1. Secret keys, browser code: the browser-code line from the discovery guide, with its result.
2. Secret keys, local files: only if a project folder was included.
3. Each table, sorted by name: "Table".
4. Each bucket, sorted by name: "Storage bucket".
5. Each admin route: "Admin page".
6. Each function: "AI endpoint" if it is an AI endpoint, otherwise "Server function".
7. Each database function: "Database function", Not checked.
8. If no tables were found at all, one row: "Tables | Database tables | Not checked".

"checks ran" is the number of these rows whose result is not Not checked. "not run" is the rest.

## Verdict

Decide in this order:

1. **Incomplete** if no request in the whole run got an HTTP response (every request failed, or none was sent). Put this warning under the verdict: "Could not reach the app or its database. Nothing on the network was checked. Check network access or proxy settings and rerun." Add "Error: <host>: <error>" for up to 3 distinct errors, then: "Check network access, DNS, and HTTP_PROXY/HTTPS_PROXY/NO_PROXY settings. In Claude Code cloud sessions, allow both the app host and the Supabase host in the environment's network access settings."
2. **Incomplete** if any core check could not run. Core checks that failed:
   - The app page could not be reached (no response), or returned HTTP 5xx, 407, 408 or 429.
   - No database table checks ran (no tables found), or none of them could be completed.
   - A logged-out check of a table, bucket, admin page or server function had a failed or inconclusive request.
   - The app page could not be reached during the logged-out checks.
   - The browser secret scan failed because of a network error on the page.

   Put this warning under the verdict: "Core checks could not all run." followed by up to 4 of the reasons. If any request failed, add the network hint above.
3. **Incomplete** if no tables were found, even when nothing else failed.
4. **Problems found** if there is at least one finding.
5. **Incomplete** if coverage was partial: the app page returned a 4xx such as 401, 403 or 404 (or redirected to another origin), a browser script could not be scanned, app mapping had a network issue, or a local file could not be read. Put under the verdict: "Some checks could not run. This report is incomplete; see the skipped checks below."
6. **No checks could be completed** if no row ran.
7. Otherwise **No problems found in what was checked**, followed by "This only covers the checks listed below. See \"What this free version did not check\"."

Whenever no tables were found, also add: "No tables could be found, so table checks didn't run; rerun with the path to your app's source folder, or publish the app and use the published URL." (in bold).

Never use the words secure or safe for the app.

## Findings

Order by severity: Critical, High, Medium, Low. Number them F1, F2, and so on. Use "A" or "An" before the key type as English requires ("An AWS...", "An OpenAI...").

| Source | Severity | Title | Evidence | Why it matters | Direction |
|---|---|---|---|---|---|
| Secret in browser code | pattern severity | A/An <type> is exposed in your browser code | "<type>: `<masked>`. Found at `<url>:<line>` (browser)." | Anyone who opens your app can copy this key and use it as if they were you, which can expose data or run up charges. | Revoke this key with its provider, create a new one and keep the new one only on the server. |
| Secret in local source | pattern severity | A/An <type> was found in your local project files | "<type>: `<masked>`. Found at `<path>:<line>` (source)." | If this file is shared, committed or shipped to the browser, others can use this key as if they were you. | Revoke this key if it has ever been shared or published, and keep the replacement in a server-only environment variable. |
| Secret in local .env file | pattern severity | A/An <type> was found in your local project files | same, with "(env file)" | same | Make sure this environment file is never shared or committed, and revoke the key if it may have leaked. |
| Table Exposed | Critical | Anyone can read the `<table>` table without logging in | "HTTP <status>. Rows visible while logged out: <count>." (or "At least one row was returned." if no count) "Columns: `a`, `b`." | If sensitive columns: "Anyone can collect private information from this table without an account, including `email`, `phone`." Otherwise "Anyone can collect the records in this table without an account." | Unless this data is meant to be public, turn on row level security for this table so logged-out visitors can't read it and each signed-in user reads only their own rows, after you confirm in the database schema which column records the owner (possible: <columns among user_id, owner_id, profile_id, created_by>). If none of those columns appear, end with "rather than assuming it is the row key" instead of the possible list. |
| Admin page Exposed | High | Anyone can open the `<route>` page and see what looks like user data | "HTTP 200. The page contains <signs>." | Strangers may see private information or a page meant only for administrators. | Make the server require an administrator to be logged in before returning this page or its data. |
| Function returns data | High | The `<name>` server function returns data without logging in | "HTTP <status>. Response fields: `a`." | Strangers may read private data, although no change is needed if this data is intentionally public. | Require visitors to log in on the server before this function returns anything that is not meant to be public. |
| Bucket Exposed | Medium | Anyone can list the files in the `<bucket>` storage bucket without logging in | "HTTP <status>. Items listed: <n>." Add "The bucket is marked public." if so. | Strangers can see which files exist, and file names themselves can reveal private information. | Restrict listing of this storage bucket to the users who are allowed to see its files. |
| AI endpoint reachable | Medium | The `<name>` AI endpoint may be usable without logging in | "HTTP <status>. The endpoint answered a logged-out request." | If strangers can use this endpoint, they can run up charges on your AI account. | Check this endpoint and require visitors to log in, with usage limits, before it calls the AI service. |

A Needs review result that is not one of the findings above goes under "Needs a manual look" as "<Area> `<target>`: <reason>".

## Template

Fill in the angle-bracket parts. Omit the lines marked optional when they do not apply.

```markdown
# Stranger Check Lite report

## Verdict

**<VERDICT>**

<optional, bold: the warning line from the verdict rules>

<optional, bold: the no-tables line>

<optional: Findings: <n> Critical, <n> High, <n> Medium, <n> Low. Omit zero counts.>

<ran> checks ran; <not run> not run. <optional: <n> item(s) need(s) a manual look.>

<optional, only for "No problems found in what was checked": This only covers the checks listed below. See "What this free version did not check".>

## What was tested

| | |
|---|---|
| App URL | <APP_URL> |
| Time | <Mon D, YYYY, h:mm AM/PM TZ> (<ISO 8601 UTC>) |
| Backend | <supabase, firebase, custom-api or unknown> |
| Environment | <local, staging or production> |
| Visitor | Logged out, read-only |

| Area | Target | Result |
|---|---|---|
| <Area> | <target> | <result> |

A Protected result means the logged-out request was refused or returned no data. An empty table or bucket can look the same.

## Findings

<If none: "No problems were found in the checks that ran." Or, if the verdict is Incomplete: "The check is incomplete. No findings were recorded in the parts that ran; this is not a pass.">

### F1. <Severity>: <Title>

- **Evidence:** <evidence>
- **Why it matters:** <why>
- **Direction:** <direction>

## Needs a manual look

<optional section>

- <Area> `<target>`: <reason>

## For information

<optional section>

- <Key type>: `<masked>` (public by design; access rules still need to protect your data)
- <Key type>: `<masked>` (looks like a placeholder)
- Storage bucket `<bucket>` is public: anyone who has a file link can download that file.   <only if the bucket was not Exposed>

## What this free version did not check

- **Cross-user access was not tested:** this run did not check whether one user can read, change, create or delete another user's data.
- **Builder-specific fix prompts are not included:** this report gives only a general direction for each finding.
- **Other limitations:** only a limited sample was read, and server functions that do not answer a simple read request were not tested further.

### Skipped or incomplete in this run

<or, if nothing was skipped: "No additional checks were skipped in this run.">

- <item>: <reason>

## Upgrade

The full Stranger Check ($19) adds cross-user read, edit, create and delete tests, paste-ready fix prompts for Lovable, Bolt and Cursor, and a full report. The $49 option adds Dan's personal review.

[Get the full Stranger Check](https://paperplatesoftware.com/stranger-check)
```

## Skipped or incomplete list

Include, without duplicates:

- "Secret key scan: no files could be scanned." if nothing was scanned.
- "Secret key scan: " plus each secret-scan note, such as "Deployed browser code was NOT scanned: could not fetch app page for the secret scan (HTTP 401)."
- "App mapping: " plus each mapping note that starts with "Could not", "App URL returned", "Stopped after", "Project folder not found" or "The app redirected".
- Each Not checked table, bucket, admin page or function: "<Area> `<target>`: <reason>".
- Each database function: "Database function `<name>`: database functions are not called by this version."
- If no tables were found: "Database tables: no table names were found." for Supabase, otherwise "Database tables: this version checks tables only on Supabase, and no usable Supabase configuration was found."
- If no buckets were found: "Storage buckets: no storage buckets were found, so none were checked." for Supabase, otherwise "Storage buckets: this version checks storage only on Supabase, and no usable Supabase configuration was found."
- If no admin routes were found: "Admin pages: no admin pages were found in the app code, so none were checked."
- If no functions were found: "Server functions and AI endpoints: none were found, so none were checked."
- "Incomplete coverage: " plus each coverage problem from the verdict rules, for example "The app page returned HTTP 401; deployed browser code may not have been checked.", "No database table checks ran.", "No network check received an HTTP response." or "The secret-key scan did not cover all deployed browser code."
