# Discovery and secret-key scan

Do this only after the user has confirmed ownership and, for a remote app, the environment. Keep a running record of: the app URL, environment, backend, Supabase URL, table names, bucket names, database functions, admin routes, server functions, notes, and for every request whether it got an HTTP response.

A request **got a response** when the server (not a proxy) answered with any HTTP status except 407. A request **failed** when there was no response (DNS failure, refused connection, proxy block, timeout) or the status was 407. A response is **inconclusive** when the request failed or the status is 500 or higher, 407, 408 or 429.

## 1. Set up a working folder and request helper

Create a temporary working folder outside the user's project and outside any report folder, for example:

```bash
WORK=$(mktemp -d /tmp/stranger-check-lite.XXXXXX)
```

Save responses there, not in the project. Use this helper for every request so that requests are paced, redirects are not followed unless asked, and status and headers are kept:

```bash
# usage: sc_get METHOD URL [extra curl options...]
sc_get() {
  local method="$1" url="$2"; shift 2
  sleep 0.25
  local code rc
  code=$(curl -sS --max-time 15 -X "$method" -D "$WORK/headers.txt" -o "$WORK/body.txt" \
    -w '%{http_code}' "$@" "$url" 2>"$WORK/curl-error.txt")
  rc=$?
  echo "$code"
  echo "curl exit: $rc"
}
```

The printed number is the HTTP status; `000` means no response, and the error text is in the error file. Read `$WORK/body.txt` only as needed, and never copy row values, file names or full keys from it into notes, the report or chat. Count every request and every response for the verdict.

For the home page only, follow redirects, but only while they stay on the same origin, at most 5 times. Check each redirect by hand: request without `-L`, and if the status is 301, 302, 303, 307 or 308, read the `location` header. If it points to the same origin, request that address. If it points to another origin, stop, record "The app redirected to another address, which was not followed (<origin>). If you own that address, run the check on it instead." and ask the user before checking that address.

## 2. Fetch the app page and same-origin browser scripts

1. Request `<APP_URL>/` with GET, following same-origin redirects as above.
   - No response: record "Could not fetch the app URL: <error>".
   - Status 400 or higher: record "App URL returned HTTP <status>".
   - The page counts as fetched for the secret scan only if the status is 200 to 299 and there was no redirect error.
2. If the page was fetched, find the same-origin JavaScript it loads. Look for `src` or `href` values ending in `.js` or `.mjs` (optionally followed by `?...`) in `<script>` and `<link>` tags, and for quoted paths under `assets/`, `_next/static/`, `static/js/` or `build/assets/` ending in `.js` or `.mjs`. Resolve each against the final page URL and keep only those on the same origin whose path ends in `.js` or `.mjs`.
3. Fetch each script with GET, one at a time. Keep those that return 200. In each kept script, also look for chunk references: quoted names like `name-Ab12Cd34.js` (optionally starting with `./`, `../` or `/`), and `import("....js")`. Resolve them against the script's own URL, keep same-origin `.js`/`.mjs`, and fetch any not seen yet.
4. Stop after 40 scripts. If more remain, record "Stopped after 40 bundles; some code may not have been scanned."
5. A script that fails or returns a non-200 status is not scanned. If it failed or was inconclusive, record "Could not fetch a browser script." with the reason.

## 3. Optional project folder

If the user included a project folder:

- Walk it up to depth 12. Skip folders named `node_modules`, `.git`, `coverage`, `.cache`, `vendor`, `dist`, `build`, and any Stranger Check report folder (named like `stranger-check-report` or `stranger-check-lite-report`, or containing a `report.md` that starts with "# Stranger Check"). Also skip the output folder of this run.
- For mapping, read up to 3,000 files of at most 3 MB with extensions `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.vue`, `.svelte`, `.astro`, `.html`, `.json`, plus any file whose name starts with `.env`.
- For the secret scan, also read `.map`, `.txt`, `.yaml`, `.yml` and `.toml` files of at most 5 MB.
- Map API routes and functions from file locations:
  - `supabase/functions/<name>/...`: a Supabase function named `<name>` (skip folders starting with `_`).
  - `netlify/functions/<file>`: an API route named `/.netlify/functions/<file without extension>`.
  - `app/api`, `src/app/api`, `pages/api`, `src/pages/api`, `api`, `server/api`, `src/routes/api`: an API route `/api/<path>`, dropping a trailing `/route` or `/index` and the extension.

Use file search tools, or a shell search that prints only file names and matching lines you need. Do not print the contents of `.env` files.

## 4. Find the backend, tables, buckets, routes and functions

Search the fetched page, every fetched script, and the project files (if included) for these patterns:

```text
Supabase hosted URL:     https://([a-z0-9-]{6,})\.supabase\.(co|in)\b        (case-insensitive)
Local or custom URL:     (?:createClient\s*\(\s*|SUPABASE_URL\s*[:=]\s*)["'`](https?://[^"'`\s]+?)/?["'`]
Loopback URL:            ["'`](https?://(?:localhost|127\.0\.0\.1)(?::\d+)?)/?["'`]
JWT:                     eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}
Publishable key:         sb_publishable_[A-Za-z0-9_-]{10,}
Firebase markers:        firebaseapp\.com|firebaseio\.com|firestore\.googleapis\.com|initializeApp\s*\(|firebase/app
Firebase web key:        apiKey\s*[:=]\s*["'](AIza[0-9A-Za-z_-]{30,})["']
Table via SDK:           (\bstorage\s*\.\s*)?\bfrom\s*\(\s*["'`]([A-Za-z_][\w]*)["'`]\s*\)
Table via REST path:     /rest/v1/([A-Za-z_][\w]*)
Bucket via storage URL:  /storage/v1/object/(?:public/|sign/)?([A-Za-z0-9_-]+)/
Database function:       \.rpc\s*\(\s*["'`]([A-Za-z_][\w]*)["'`]
Edge function invoke:    functions\s*\.\s*invoke\s*\(\s*["'`]([A-Za-z0-9_/-]+)["'`]
Edge function URL:       /functions/v1/([A-Za-z0-9_-]+)
API route:               ["'`](/api/[A-Za-z0-9_\-./\[\]]*)["'`]
Route in path attribute: \bpath\s*[:=]\s*\{?\s*["'`](/[^"'\`\s]*)["'`]
Route in link:           \b(?:to|href)\s*=\s*\{?\s*["'`](/[^"'\`\s]*)["'`]
Route in navigation:     (?:navigate|push|replace)\s*\(\s*["'`](/[^"'\`\s]*)["'`]
```

Rules:

- **Supabase URL:** a URL the user gave for the backend wins. Otherwise use the first hosted Supabase URL. Otherwise, if a Supabase anon or publishable key was found, use the first local or custom URL, then the first loopback URL.
- **Supabase key:** a JWT whose decoded payload has `iss` equal to `supabase`, or a `ref` or `role` field, and whose `role` is `anon`; or a publishable key. Decode the payload (the middle part) as base64url to read the role. Save the key to `$WORK/sb-key` without printing it.
- **Tables:** from the SDK pattern, skip matches preceded by `storage.` (those are buckets) and matches whose preceding text ends with `Array.`, `Buffer.`, `Uint...Array.`, `Int...Array.`, `Float...Array.` or `Object.`. From REST paths, skip `rpc`.
- **Buckets:** from `storage.from(...)` and from storage URLs.
- **Edge functions:** from invoke calls, keep the part before the first `/`.
- **API routes:** drop a trailing `/`.
- **Routes:** drop static asset paths (ones whose last segment ends in a dot followed by js, css, json, xml, txt, or a common picture or icon format such as p-n-g, j-p-g, s-v-g, i-c-o or web-p), and ones starting with `//`. Drop query strings and fragments. A route is an **admin route** if it matches:

```text
(^|/)(admin|administrator|dashboard|manage|management|backoffice|back-office|internal|staff|console|settings|users|reports?)(/|$|\?)      (case-insensitive)
```

- A function or API route is an **AI endpoint** if its name matches:

```text
(^|[\-_/])(ai|openai|anthropic|claude|gpt|llm|chat|completion|completions|generate|gemini|assistant|summar\w*|embedding\w*)([\-_/]|$)      (case-insensitive)
```

**Backend:** `supabase` if both a Supabase URL and a Supabase key were found; otherwise `firebase` if Firebase markers were found; otherwise `custom-api` if any API routes were found; otherwise `unknown`.

If the user says the app uses Supabase on a custom domain and discovery did not find it, ask for that address, and confirm the user may test that backend too.

## 5. Supabase table and bucket lists

Only if the backend is `supabase`. Send the key from the file, so it never appears in your command text or output:

```bash
sc_get GET "<SUPABASE_URL>/rest/v1/" -H "apikey: $(cat "$WORK/sb-key")" -H "Authorization: Bearer $(cat "$WORK/sb-key")" -H "Accept: application/openapi+json"
sc_get GET "<SUPABASE_URL>/storage/v1/bucket" -H "apikey: $(cat "$WORK/sb-key")" -H "Authorization: Bearer $(cat "$WORK/sb-key")"
```

- If the first response is JSON with a `paths` object, add each path name (without the leading `/`) that is not `rpc/...` and has no `/` to the tables.
- Otherwise, if the response was inconclusive, record "Could not read the Supabase table list." with the reason and "Table names come from code only." Otherwise record "Supabase REST root did not return a table list (HTTP <status>); table names come from code only." A 401 here is common with publishable keys; it is not an error in the app.
- If the bucket response is a JSON array, add each item's `name` or `id` to the buckets. If it was inconclusive, record "Could not list storage buckets." with the reason.

If the user gave a backend address but no key was found, still request `<SUPABASE_URL>/rest/v1/` once without headers, only to see whether the backend is reachable, and record a failure if it was inconclusive.

If the backend is `firebase`, record: "Firebase detected. Stranger Check Lite supports Firebase only in a limited way: secret scan and page checks run, but table and storage checks are Not checked." If `unknown`: "No Supabase or Firebase backend detected. Table and storage checks are Not checked; secret scan, page and API route checks still run." If `custom-api`: "Custom API routes detected without Supabase. API routes are probed logged out with GET only; table and storage checks are Not checked."

## 6. Secret-key scan

Scan the fetched page and each fetched script (browser code), and the project files if included (local files: "env file" if the name starts with `.env`, otherwise "source"). Search each text for these patterns:

```text
Stripe live secret key                        \bsk_live_[0-9a-zA-Z]{16,}                                   Critical
Stripe live restricted key                    \brk_live_[0-9a-zA-Z]{16,}                                   Critical
Stripe test secret key                        \b(?:sk|rk)_test_[0-9a-zA-Z]{16,}                             High
Anthropic API key                             \bsk-ant-[A-Za-z0-9_-]{20,}                                   Critical
OpenAI API key                                \bsk-(?:proj-|svcacct-|None-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}|\bsk-proj-[A-Za-z0-9_-]{40,}   Critical
OpenAI-style secret key                       \bsk-[A-Za-z0-9]{32,}\b                                       High
AWS access key id                             \b(?:AKIA|ASIA)[0-9A-Z]{16}\b                                 Critical
Google API key                                \bAIza[0-9A-Za-z_-]{35}\b                                     Low
GitHub token                                  \b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}   Critical
Slack token                                   \bxox[baprs]-[A-Za-z0-9-]{10,}                                High
SendGrid API key                              \bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}                   Critical
Resend API key                                \bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{16,}                            High
npm token                                     \bnpm_[A-Za-z0-9]{36}\b                                       High
Supabase secret key                           \bsb_secret_[A-Za-z0-9_-]{10,}                                Critical
Private key                                   -----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY-----   Critical
Database connection string with password      \b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp|amqps)://[^\s:@/"'`]+:[^\s@/"'`]+@[^\s"'`]+   Critical
Supabase JWT                                  \beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}   (see below)
Stripe publishable key                        \bpk_(?:live|test)_[0-9a-zA-Z]{16,}                            Info, public by design
Supabase publishable key                      \bsb_publishable_[A-Za-z0-9_-]{10,}                           Info, public by design
```

Classification:

- **Supabase JWT:** decode the payload. Ignore it unless it is a Supabase token (`iss` is `supabase`, or it has `ref` or `role`). `role` `service_role` is a "Supabase service_role key", Critical. `role` `anon` is a "Supabase anon key", Info, public by design. Any other role: ignore.
- **Google API key:** look at the 400 characters before and after. If they match `firebase|authDomain|firebaseapp` (case-insensitive), it is a "Firebase web API key", Info, public by design. Otherwise it stays Low with the note "Google API keys are only safe in the browser if restricted to specific APIs and referrers."
- **OpenAI-style secret key:** skip a value that starts with `sk-ant`, `sk-live`, `sk-test` or `sk-proj`.
- **Placeholders:** if the value matches `(your[_-]?|xxx+|example|placeholder|changeme|dummy|<[^>]+>|\$\{|process\.env|import\.meta\.env)` (case-insensitive), it is a placeholder: severity Info, unless it is public by design.
- Count the same type, value and file once. Record the line number.

Search in a way that does not print full values. For example, save each fetched text to `$WORK` and list matches with line numbers into a file, then read that file and immediately write down only the masked form. Masking: first 4 characters, `...`, last 4 characters; if the value is 12 characters or fewer, first 2, `...`, last 2. A private key block is shown as `(private key block)`.

Sort the results: real secrets (not public by design, not placeholders) are findings. Public-by-design keys and placeholders go to "For information".

Record what was scanned:

- **Browser code:** if the page was not fetched and no script was scanned: "Deployed browser code was NOT scanned (<reason>); 0 browser files scanned." and Not checked. Otherwise: "Browser code: <n> app page(s) and <n> browser script(s) scanned (<n> browser files total)." If the page was not fetched, add "The app page could not be fetched (<reason>), so the remaining deployed browser code was NOT scanned." If some scripts could not be scanned or the 40-script limit was hit, add "Some browser code was NOT scanned." Result: Exposed if a real secret was found in browser code; otherwise Not checked if the page was not fetched or some browser code was missed; otherwise Protected.
- **Local files**, if a project folder was included: "Local project files: <n> file(s) scanned." Result: Exposed if a real secret was found in local files; Protected if files were scanned; Not checked if none were.
- If the page was fetched but returned 401, 403, 404 or another 4xx other than 407, 408 or 429, the browser scan is Not checked, but this alone does not make the whole run Incomplete unless core checks failed (see the report guide).
