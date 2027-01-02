---
name: stranger-check-lite
description: The free logged-out check for a web app the user owns. Read-only check of browser code for exposed secret keys and of Supabase tables, storage buckets, admin pages, server functions and AI endpoints for data a logged-out stranger can see, done by Claude with its own tools and no bundled scripts. Writes a short plain-English report. Use when the user asks to run stranger-check-lite, a free pre-launch check, or a logged-out check on their own app.
---

# Stranger Check Lite (directory edition)

The free, read-only check that shows the owner what a logged-out stranger can see in their app. This edition has no scripts. You, Claude, do every check yourself with your own tools, following this file. The output is one file, stranger-check-report/report.md, in the current working folder, or in a folder the user chooses.

## Safety rules (always follow)

1. **Only apps the owner controls.** Before any request to the app, ask: "Is this app yours, or do you have written permission to test it?" Wait for a yes, and stop if it is not given. If the user already confirmed in their request, you do not need to ask again.
2. **Staging or production.** Recommend a staging or preview deployment. For any address that is not localhost, 127.0.0.1, the IPv6 loopback address, or a name ending in .localhost, ask whether it is staging or production. If it is production, explain that the check is read-only but still sends requests to the live app, and wait for agreement before continuing. Record the environment as local, staging or production.
3. **Read-only.** Check only as a logged-out visitor. Never log in, and never create, change or remove data. Use only GET and HEAD requests. The one exception is the POST that Supabase Storage uses to list the files in a bucket, which only reads.
4. **Skip side effects.** Do not call functions that may send messages, charge money, call webhooks or change data, and never call database functions (RPC).
5. **No row values.** Evidence is counts, status codes and column or field names only. Never write row values, storage file names or raw responses to the report or show them in chat.
6. **Mask secrets.** Show a found key only as its type plus the first 4 and last 4 characters (first 2 and last 2 if it is 12 characters or fewer). A private key block is shown as "(private key block)". Never write a full key, or the full public Supabase anon or publishable key, to the report, to chat, or to any file you save.
7. **No guessing.** Check only tables, buckets, routes and functions found in the app's own code, its public files, the Supabase API's own table and bucket lists, or the user's project folder. No wordlists, no rate-limit evasion, no bypassing login, and no extra probes beyond this file.
8. **Gentle load.** Send requests one at a time, at least a quarter of a second apart, and read at most one row per table. Stop if the app returns HTTP 429 or starts refusing connections, and mark the remaining checks Not checked.
9. **Honest results.** Anything not checked is labeled Not checked. A request that failed (no response, timeout, network block, or HTTP 5xx, 407, 408 or 429) is Not checked, never Protected. Never call the app secure or safe. A run that reached nothing is Incomplete, never a pass.

## Tools

Use your web fetch tool for public pages and scripts. If the user allows a terminal, you may use it to make requests, because a terminal can show status codes, redirect targets and response headers, can send the Supabase headers, and can reach local addresses. Choose the request tool yourself, keep every request read-only as in rule 3, and never print full keys. If a check needs something your tools cannot do, such as custom headers, HEAD, the storage listing POST, response headers or a local address, mark it Not checked with the reason. Keep working notes in memory. If you must save fetched responses, keep them outside the user's project and delete them when done, and never save full keys, row values or file names.

## Step 1: Map the app

1. Get the app address if the user did not give one. Add https:// if no scheme is given and drop trailing slashes. Refuse an address that contains a username or password. Do the safety questions in rules 1 and 2, and ask whether to include the app's project source folder if one is available.
2. Fetch the home page. Follow redirects only while they stay on the same site, at most 5 times. If it redirects to another site, stop, note it, and ask the user before checking that address. If the page cannot be fetched, note "Could not fetch the app URL". If it returns 400 or higher, note "App URL returned HTTP" and the status.
3. From the page, collect the same-site JavaScript files it loads: script and link tags pointing to files ending in .js or .mjs, and quoted paths under the usual asset folders (assets, the Next.js static folder, static/js, build/assets). Fetch them one at a time, and in each one also collect same-site chunk files it references by name or by dynamic import. Stop after 40 files, and note it if more remain. A file that fails or does not return 200 is not scanned.
4. If the user included a project folder, read its source files: JavaScript, TypeScript, Vue, Svelte, Astro, HTML and JSON files, plus environment files, and for the secret scan also source maps and plain text or YAML or TOML configuration files. Skip third-party library folders, version-control folders, build output, caches, vendor folders and earlier Stranger Check reports. Also note API routes and Supabase functions from their usual folders (the Supabase functions folder, the Netlify functions folder, and the api folders used by Next.js and similar frameworks). Do not print the contents of environment files.

## Step 2: Find the backend, tables, buckets, routes and functions

Search the page, the fetched scripts and any project files for:

- **Supabase address:** a web address on a supabase.co or supabase.in host. For a local or self-hosted backend, a quoted address passed to the Supabase client constructor or assigned to the Supabase URL value, including a localhost address. A backend address the user gives wins, after confirming they may test it too.
- **Supabase key:** a token in the three-part JWT form starting with eyJ whose decoded middle part says it was issued by Supabase or has a ref or role field, and whose role is anon; or a publishable key starting with sb_publishable_. Decode the middle part from base64url to read the role.
- **Firebase:** mentions of firebaseapp.com, firebaseio.com, firestore.googleapis.com, the Firebase initialize call, or the Firebase app module.
- **Tables:** names passed to the Supabase client's from call, except when it follows storage (that is a bucket) or follows Array, Buffer, a typed array or Object. Also names after /rest/v1/ in addresses, except rpc.
- **Storage buckets:** names passed to storage.from, and bucket names in storage object addresses (public or signed).
- **Database functions:** names passed to the rpc call. Record them, but never call them.
- **Supabase edge functions:** names passed to functions.invoke (keep the part before the first slash), and names after /functions/v1/.
- **API routes:** quoted paths starting with /api/.
- **App routes:** paths starting with a slash in route path definitions, in link targets, and in navigation calls. Ignore static asset paths and protocol-relative links, and drop query strings and fragments.

A route is an **admin route** if one of its path segments, ignoring capitalization, is admin, administrator, dashboard, manage, management, backoffice, back-office, internal, staff, console, settings, users, report or reports.

A function or API route is an **AI endpoint** if a part of its name, split on hyphens, underscores or slashes, is ai, openai, anthropic, claude, gpt, llm, chat, completion, completions, generate, gemini or assistant, or starts with summar or embedding.

The **backend** is supabase if both a Supabase address and a Supabase key were found; otherwise firebase if Firebase was detected; otherwise custom-api if any API routes were found; otherwise unknown.

If the backend is supabase, ask the Supabase REST root for its table list, sending the public key in both the apikey header and the Authorization Bearer header, and asking for the OpenAPI format. Add each top-level table path it lists, skipping rpc paths. If it does not return a list, note "Supabase REST root did not return a table list" with the status; a 401 is common with publishable keys. Then ask the storage bucket list endpoint, with the same headers, and add each bucket name it returns.

If the backend is firebase, note that table and storage checks are Not checked. If unknown, note that no Supabase or Firebase backend was detected. If custom-api, note that API routes are checked logged out with GET only.

## Step 3: Scan for secret keys

Scan the page and each fetched script (browser code), and the project files if included (local files, marked "env file" for environment files and "source" otherwise). Look for these key types:

| Key type | How to recognize it | Severity |
|---|---|---|
| Stripe live secret key | starts with sk_live_, then at least 16 letters or digits | Critical |
| Stripe live restricted key | starts with rk_live_, then at least 16 letters or digits | Critical |
| Stripe test secret key | starts with sk_test_ or rk_test_, then at least 16 letters or digits | High |
| Anthropic API key | starts with sk-ant-, then at least 20 letters, digits, hyphens or underscores | Critical |
| OpenAI API key | starts with sk-, optionally followed by proj-, svcacct- or None-, and contains the marker T3BlbkFJ; or starts with sk-proj- followed by at least 40 characters | Critical |
| OpenAI-style secret key | starts with sk-, then at least 32 letters or digits | High |
| AWS access key id | starts with AKIA or ASIA, then 16 uppercase letters or digits | Critical |
| Google API key | starts with AIza, then 35 letters, digits, underscores or hyphens | Low |
| GitHub token | starts with ghp_, gho_, ghu_, ghs_ or ghr_, then at least 36 letters or digits; or starts with github_pat_ followed by at least 30 letters, digits or underscores | Critical |
| Slack token | starts with xox, then b, a, p, r or s, then a hyphen, then at least 10 letters, digits or hyphens | High |
| SendGrid API key | starts with SG., then at least 16 characters, a dot, and at least 16 more | Critical |
| Resend API key | starts with re_, then 8 letters or digits, an underscore, and at least 16 more | High |
| Package registry access token | starts with the three-letter registry name in lowercase, then an underscore and exactly 36 letters or digits | High |
| Supabase secret key | starts with sb_secret_, then at least 10 characters | Critical |
| Private key | a BEGIN line naming a PRIVATE KEY, optionally with RSA, EC, DSA, OPENSSH, ENCRYPTED or PGP before it | Critical |
| Database connection string with password | a postgres, postgresql, mysql, mongodb, mongodb+srv, redis, rediss, amqp or amqps address that contains a username, a colon, a password and an at sign | Critical |
| Supabase JWT | a three-part token starting with eyJ; see below | depends on role |
| Stripe publishable key | starts with pk_live_ or pk_test_, then at least 16 letters or digits | Info, public by design |
| Supabase publishable key | starts with sb_publishable_, then at least 10 characters | Info, public by design |

Classification:

- **Supabase JWT:** decode the middle part. Ignore it unless it is a Supabase token. Role service_role is a "Supabase service_role key", Critical. Role anon is a "Supabase anon key", Info, public by design. Ignore any other role.
- **Google API key:** if the 400 characters before or after mention firebase, authDomain or firebaseapp, it is a "Firebase web API key", Info, public by design. Otherwise it stays Low, with the note "Google API keys are only safe in the browser if restricted to specific APIs and referrers."
- **OpenAI-style secret key:** skip a value that starts with sk-ant, sk-live, sk-test or sk-proj, because a more specific type covers it.
- **Placeholders:** a value is a placeholder if it contains your or your followed by an underscore or hyphen, three or more x letters, example, placeholder, changeme, dummy, angle-bracket text, a template substitution, or a reference to an environment value. A placeholder gets severity Info unless it is public by design.
- Count the same type, value and file once, and record the line number. Search in a way that does not print full values, and write down only the masked form.
- Real secrets (not public by design, not placeholders) are findings. Public-by-design keys and placeholders go under "For information".

Record what was scanned. If neither the page nor any script could be read, the browser scan is Not checked, with "Deployed browser code was NOT scanned". Otherwise say how many pages and scripts were scanned, and add "Some browser code was NOT scanned" if any script was missed or the 40-file limit was hit. The browser result is Exposed if a real secret was found there, Not checked if the page could not be read or some browser code was missed, and otherwise Protected. If local files were included, report them separately as Exposed, Protected, or Not checked if none were read.

## Step 4: Logged-out checks

Send every request as a logged-out visitor, without cookies or login tokens, with the public Supabase key in the apikey and Authorization Bearer headers for Supabase requests.

**Tables (Supabase only).** Otherwise each table is Not checked, "logged-out table checks support Supabase only". For each table, sorted by name, send a GET to the table's REST path asking for all columns and at most one row.

- 200 or 206 with at least one row: **Exposed**. Record the first row's column names, sorted, and which of them look sensitive: names containing email, mail, phone, mobile, address, ssn, dob, birth, password, token, secret, card, iban, salary, medical or note. Record no values.
- 200 or 206 with an empty list: **Protected**, "Logged-out read returned no rows (table may be empty, or row level security hides rows)."
- 200 or 206 with a body that is not a list: **Needs review**, "Unexpected response shape."
- 401 or 403: **Protected**, "Logged-out read was refused."
- 404: **Not checked**, "Table not found through the REST API."
- Anything else: **Not checked**.

If the result is Exposed or Protected, send a HEAD request for the table asking for an exact count and a range of the first row only. Read the total after the slash in the content-range header, unless it is a star. If this request failed, the table becomes Not checked unless it was Exposed.

**Storage buckets (Supabase only).** Otherwise each bucket is Not checked. For each bucket, GET the bucket's details, then send the read-only listing POST to the bucket's object list path with a JSON body asking for an empty prefix, a limit of 100 and an offset of 0. Send no other POST.

- If the details say the bucket is public, record that.
- Listing returns items: **Exposed**, "A logged-out visitor can list" and the number of items, or "100+" if 100 came back. Record no names.
- Listing returns an empty list: **Protected**, "Logged-out listing returned no files (bucket may be empty, or listing is blocked)."
- Listing refused with 401 or 403, or 400 mentioning row-level security, unauthorized, access denied or forbidden: **Protected**.
- Listing 404, or a body saying not found: **Not checked**, "Storage bucket or listing endpoint was not found."
- Anything else, or a failed request: **Not checked**, unless the listing already showed an exposure.
- If the bucket is public and the result is not Exposed, note that anyone with a file link can open that file, and that listing is what was tested.

**Admin pages.** Fetch the home page again and keep it if it returns 200. For each admin route, GET the app address plus the route without following redirects.

- Redirect (301, 302, 303, 307, 308): **Protected** if the redirect target mentions login, sign-in, signin, auth or log-in; otherwise **Needs review**, "Redirects elsewhere; check where that leads in a private browsing session."
- 401 or 403: **Protected**. 404: **Not checked**, "it may still exist as a client-side route."
- 200 and the same content as the home page apart from spacing: **Needs review**, "Returned the same page shell as the homepage." Single-page apps draw admin screens in the browser, so suggest checking the tables and functions the page uses.
- 200 with a password input: **Protected**, "Logged-out visitors get a login form."
- 200 otherwise: in the visible text, ignoring script and style blocks, count email-like strings (not file names), phone-like strings such as a three-digit area code followed by seven digits, and data rows if there is a table with at least two rows. If any are found: **Exposed**, listing only the counts. Otherwise **Needs review**, "Page loads logged out with content different from the homepage."
- Other status: **Needs review**.

**Server functions and AI endpoints.** For each Supabase function and API route:

1. Skip it if its name, ignoring capitalization, contains send, mail, email, charge, pay, checkout, webhook, hook, delete, remove, invite, sms, notify, refund, cancel, subscribe, billing, stripe, reset, signup, sign-up, register, cron, seed, migrate, import, upload, create, update, write or insert. **Not checked**, "Name suggests it may change data, send messages or charge money; not called. Review its auth in code." If the name contains admin, say instead "Name suggests an admin function; not called, to avoid triggering admin actions."
2. Skip a route with square brackets in its name. **Not checked**, "Dynamic route; not called."
3. Otherwise send one GET: a Supabase function at its functions path with the Supabase headers, or an API route on the app with no extra headers.

- 401 or 403: **Protected**. 404: **Not checked**, "it may only answer POST." 405: **Not checked**, "not probed further to avoid side effects."
- 2xx, and an API route that returned an HTML page: **Not checked**, "likely the app shell."
- 2xx, an AI endpoint: **Needs review**, and a Medium finding.
- 2xx, JSON that is a non-empty list or an object with at least one key: **Needs review**, and a High finding. Record field names only, up to 30.
- 2xx otherwise: **Not checked**, "without obvious data."
- Other status or failure: **Not checked**.

**Database functions.** Never call them. Record each as Not checked, "database functions are not called by this version."

## Step 5: Write the report

Write stranger-check-report/report.md. If that folder already holds a report that is not a Stranger Check Lite report, use another folder and say so. Before and after writing, check that it has no full key, private key block or full Supabase key, no row values, file names or raw responses, and that every email address is replaced with "[email hidden]". In table cells, escape any vertical bar, and avoid raw angle brackets in cell text.

### What was tested rows

In this order: secret keys in browser code; secret keys in local files (only if a project folder was included); each table, sorted; each bucket, sorted; each admin route; each function, labeled "AI endpoint" or "Server function"; each database function, Not checked; and, if no tables were found at all, one row "Tables, Database tables, Not checked". "Checks ran" counts rows that are not Not checked; "not run" counts the rest.

### Verdict

Decide in this order:

1. **Incomplete** if no request in the run got an HTTP response. Warn: "Could not reach the app or its database. Nothing on the network was checked. Check network access and rerun."
2. **Incomplete** if a core check could not run: the app page could not be reached or returned 5xx, 407, 408 or 429; no table checks ran or none could be completed; a table, bucket, admin page or server function check had a failed request; or the browser secret scan failed because of a network error. Warn: "Core checks could not all run." and give up to 4 reasons.
3. **Incomplete** if no tables were found, even if nothing else failed.
4. **Problems found** if there is at least one finding.
5. **Incomplete** if coverage was partial: the app page returned a 4xx such as 401, 403 or 404, redirected to another site, a browser script could not be scanned, or a local file could not be read. Warn: "Some checks could not run. This report is incomplete; see the skipped checks below."
6. **No checks could be completed** if no row ran.
7. Otherwise **No problems found in what was checked**, followed by "This only covers the checks listed below. See the section on what this free version did not check."

Whenever no tables were found, also add in bold: "No tables could be found, so table checks didn't run; rerun with the path to your app's source folder, or publish the app and use the published URL."

### Findings

Order by severity: Critical, High, Medium, Low, and number them F1, F2 and so on. Use "A" or "An" before the key type as English requires.

- **Secret in browser code:** severity from the key type. Title "A [type] is exposed in your browser code". Evidence: the type, the masked key, and where it was found with the line number (browser). Why: "Anyone who opens your app can copy this key and use it as if they were you, which can expose data or run up charges." Direction: "Revoke this key with its provider, create a new one and keep the new one only on the server."
- **Secret in local files:** title "A [type] was found in your local project files", marked source or env file. Why: "If this file is shared, committed or shipped to the browser, others can use this key as if they were you." Direction for source: "Revoke this key if it has ever been shared or published, and keep the replacement in a server-only environment variable." For an environment file: "Make sure this environment file is never shared or committed, and revoke the key if it may have leaked."
- **Table Exposed:** Critical. Title "Anyone can read the [table] table without logging in". Evidence: status, rows visible while logged out (or "At least one row was returned."), and columns. Why: "Anyone can collect the records in this table without an account.", or if sensitive columns exist, "Anyone can collect private information from this table without an account, including" those columns. Direction: "Unless this data is meant to be public, turn on row level security for this table so logged-out visitors can't read it and each signed-in user reads only their own rows, after you confirm in the database schema which column records the owner", adding the possible owner columns among user_id, owner_id, profile_id and created_by, or "rather than assuming it is the row key" if none appear.
- **Admin page Exposed:** High. Title "Anyone can open the [route] page and see what looks like user data". Evidence: HTTP 200 and the signs found. Why: "Strangers may see private information or a page meant only for administrators." Direction: "Make the server require an administrator to be logged in before returning this page or its data."
- **Function returns data:** High. Title "The [name] server function returns data without logging in". Evidence: status and response fields. Why: "Strangers may read private data, although no change is needed if this data is intentionally public." Direction: "Require visitors to log in on the server before this function returns anything that is not meant to be public."
- **Bucket Exposed:** Medium. Title "Anyone can list the files in the [bucket] storage bucket without logging in". Evidence: status, items listed, and whether the bucket is marked public. Why: "Strangers can see which files exist, and file names themselves can reveal private information." Direction: "Restrict listing of this storage bucket to the users who are allowed to see its files."
- **AI endpoint reachable:** Medium. Title "The [name] AI endpoint may be usable without logging in". Evidence: status, "The endpoint answered a logged-out request." Why: "If strangers can use this endpoint, they can run up charges on your AI account." Direction: "Check this endpoint and require visitors to log in, with usage limits, before it calls the AI service."

A Needs review result that is not a finding goes under "Needs a manual look".

### Report template

Use these headings in this order, leaving out optional parts that do not apply.

- Title: "# Stranger Check Lite report"
- "## Verdict": the verdict in bold; the warning line in bold if any; the no-tables line in bold if any; "Findings:" with the counts by severity if there are findings; "[ran] checks ran; [not run] not run." plus how many items need a manual look; and, only for "No problems found in what was checked", "This only covers the checks listed below. See the section on what this free version did not check."
- "## What was tested": a two-column table with App URL, Time (local time with zone, then the UTC time), Backend, Environment and Visitor ("Logged out, read-only"). Then a table with columns Area, Target and Result, one row per check. Then: "A Protected result means the logged-out request was refused or returned no data. An empty table or bucket can look the same."
- "## Findings": if none, "No problems were found in the checks that ran.", or if the verdict is Incomplete, "The check is incomplete. No findings were recorded in the parts that ran; this is not a pass." Each finding is "### F1. [Severity]: [Title]" followed by three bullets: Evidence, Why it matters, Direction.
- "## Needs a manual look" (optional): one bullet per item, "[Area] [target]: [reason]".
- "## For information" (optional): public-by-design keys with the masked value and "(public by design; access rules still need to protect your data)", placeholders with "(looks like a placeholder)", and public buckets that were not Exposed, "anyone who has a file link can open that file".
- "## What this free version did not check":
  - "**Cross-user access was not tested:** this run did not check whether one user can read, change, create or delete another user's data."
  - "**Builder-specific fix prompts are not included:** this report gives only a general direction for each finding."
  - "**Other limitations:** only a limited sample was read, and server functions that do not answer a simple read request were not tested further."
  - "### Skipped or incomplete in this run": each skipped item with its reason, without duplicates: the secret scan notes, mapping notes, each Not checked table, bucket, admin page or function, each database function, the no-tables, no-buckets, no-admin-pages and no-functions notes, and each coverage problem. If nothing was skipped: "No additional checks were skipped in this run."
- "## Upgrade": "The full Stranger Check (19 dollars) adds cross-user read, edit, create and delete tests, paste-ready fix prompts for Lovable, Bolt and Cursor, and a full report. The 49 dollar option adds Dan's personal review." Then the link [Get the full Stranger Check](https://paperplatesoftware.com/stranger-check).

## Finish

Summarize in plain English: the verdict, how many checks ran, the findings with the most serious first, and where the report is. Say whether the deployed browser code, local files, or both were scanned, and say so explicitly if the deployed browser code was not scanned. If the verdict is Incomplete, say plainly that the check is incomplete and which checks could not run; never describe it as a pass.

At the end, give the list from "What this free version did not check", and in that same closing part mention the full version once, factually, with the link https://paperplatesoftware.com/stranger-check. Do not repeat it or mention it earlier.
