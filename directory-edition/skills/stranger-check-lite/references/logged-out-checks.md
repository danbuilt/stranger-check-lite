# Logged-out checks

Run these as a logged-out visitor, one request at a time, using the request helper and working folder from the discovery guide. Never send cookies or login tokens. Use the Supabase key only by reading it from `$WORK/sb-key`, as shown below.

If a request failed or was inconclusive (no response, or HTTP 5xx, 407, 408 or 429), the check is **Not checked** with the reason "Request failed: <error>." or "Request could not be completed (HTTP <status>).", unless another response already proved an exposure. Mark such a check as a failed request, because it affects the verdict.

## 1. Tables (Supabase only)

If the backend is not `supabase`, every discovered table is Not checked with "Backend is <backend>; logged-out table checks support Supabase only." If the backend is `supabase` but no table names were found, record "No table names were found, so no table reads were tried."

For each table, sorted by name:

```bash
sc_get GET "<SUPABASE_URL>/rest/v1/<TABLE>?select=*&limit=1" -H "apikey: $(cat "$WORK/sb-key")" -H "Authorization: Bearer $(cat "$WORK/sb-key")"
```

- 200 or 206, body is a JSON array with at least one row: **Exposed**. Record the column names of the first row, sorted, and which of them look sensitive: names matching `(e?mail|phone|mobile|address|ssn|dob|birth|password|token|secret|card|iban|salary|medical|notes?)` (case-insensitive). Do not record any value.
- 200 or 206, empty array: **Protected**, "Logged-out read returned no rows (table may be empty, or row level security hides rows)."
- 200 or 206, body is not an array: **Needs review**, "Unexpected response shape."
- 401 or 403: **Protected**, "Logged-out read was refused (HTTP <status>)."
- 404: **Not checked**, "Table not found through the REST API (HTTP 404)."
- Other status: **Not checked**, "Unexpected HTTP <status>."

If the result is Exposed or Protected, get the row count:

```bash
sc_get HEAD "<SUPABASE_URL>/rest/v1/<TABLE>?select=*" -H "apikey: $(cat "$WORK/sb-key")" -H "Authorization: Bearer $(cat "$WORK/sb-key")" -H "Prefer: count=exact" -H "Range: 0-0"
```

If this returns 200 or 206, read the `content-range` header; the number after `/` is the total, unless it is `*`. If this request failed or was inconclusive, the table check becomes Not checked (unless it was Exposed).

## 2. Storage buckets (Supabase only)

If the backend is not `supabase`, discovered buckets are Not checked with "Backend is <backend>; storage checks support Supabase only." If none were found, record "No storage buckets were found."

For each bucket:

```bash
sc_get GET "<SUPABASE_URL>/storage/v1/bucket/<BUCKET>" -H "apikey: $(cat "$WORK/sb-key")" -H "Authorization: Bearer $(cat "$WORK/sb-key")"
sc_get POST "<SUPABASE_URL>/storage/v1/object/list/<BUCKET>" -H "apikey: $(cat "$WORK/sb-key")" -H "Authorization: Bearer $(cat "$WORK/sb-key")" -H "Content-Type: application/json" --data '{"prefix":"","limit":100,"offset":0}'
```

The POST is the read-only listing call. Do not send any other POST.

- From the first response, if it is 200 and JSON with a boolean `public`, record that flag.
- Listing 200 and a JSON array with items: **Exposed**, "A logged-out visitor can list <n> item(s) in this bucket." Write "100+" if 100 came back. Do not record file or folder names.
- Listing 200 and an empty array: **Protected**, "Logged-out listing returned no files (bucket may be empty, or listing is blocked)."
- Listing 400, 401, 403 or 404: if 401 or 403, or the body mentions row-level security, Unauthorized, Access denied or forbidden: **Protected**, "Logged-out listing was refused (HTTP <status>)." Else if 404 or the body says not found: **Not checked**, "Storage bucket or listing endpoint was not found (HTTP <status>)." Else **Not checked**, "Unexpected HTTP <status> from storage."
- Other status: **Not checked**, "Unexpected HTTP <status>."

If either request failed or was inconclusive, the check is Not checked unless it was Exposed. If the first response has a status other than 200, 0, 400, 401, 403 or 404 and was not inconclusive, and the result is Protected, change it to Not checked: "Storage bucket details could not be checked (HTTP <status>)." If the bucket is marked public and the result is not Exposed, note: "Bucket is marked public: anyone with a file URL can download that file. Listing is what was tested here."

## 3. Admin pages

First request `<APP_URL>/` again with GET, following same-origin redirects, and keep its body if the status is 200, as the home page. If no admin routes were found, record "No admin or dashboard routes were found in the app code."

For each admin route, request `<APP_URL><ROUTE>` with GET and **without** following redirects:

- Redirect (301, 302, 303, 307, 308): if `location` mentions login, sign-in, signin, auth or log-in: **Protected**, "Redirects logged-out visitors to a login page." Otherwise **Needs review**, "Redirects elsewhere; check where that leads in a private window."
- 401 or 403: **Protected**, "Server refused the logged-out request (HTTP <status>)."
- 404: **Not checked**, "Route returned 404 on the server (it may still exist as a client-side route)."
- Other status besides 200: **Needs review**, "Unexpected HTTP <status>."
- 200, and the body equals the home page after collapsing whitespace: **Needs review**, "Returned the same page shell as the homepage. Single-page apps render admin screens in the browser, so the HTML alone cannot show whether data is exposed. Check the tables and functions this page uses, and open it in a private window."
- 200, and the HTML has an `<input>` with `type="password"`: **Protected**, "Logged-out visitors get a login form."
- 200 otherwise: look in the visible text (without `<script>` and `<style>` blocks) for signs of user data, counting only: email-like strings (not image or script file names), phone-like strings such as `(555) 123-4567`, and, if there is a `<table>` with 2 or more `<tr>`, "a table with <rows minus 1> data row(s)". If any sign is found: **Exposed**, "Page loads logged out (HTTP 200) and its HTML visibly contains what looks like user data (<signs>). Values are not recorded." Otherwise **Needs review**, "Page loads logged out (HTTP 200) with content different from the homepage. Open it in a private window to see whether it shows protected data."

If the home page request failed or was inconclusive, each admin page check is also marked as a failed request.

## 4. Server functions and AI endpoints

For each discovered Supabase function and API route:

1. If the name matches this pattern, do not call it. **Not checked**.

```text
(send|e?mail|charge|pay|checkout|webhook|hook|delete|remove|invite|sms|notify|refund|cancel|subscribe|billing|stripe|reset|signup|sign-up|register|cron|seed|migrate|import|upload|create|update|write|insert)      (case-insensitive)
```

   Reason: if the name contains "admin", "Name suggests an admin function; not called, to avoid triggering admin actions. Review its auth in code." Otherwise "Name suggests it may change data, send messages or charge money; not called. Review its auth in code."
2. If the name contains `[` or `]`: **Not checked**, "Dynamic route; not called."
3. Otherwise send one GET:
   - Supabase function: `<SUPABASE_URL>/functions/v1/<NAME>` with the `apikey` and `Authorization: Bearer` headers read from `$WORK/sb-key`. If there is no Supabase URL or key: **Not checked**, "Supabase function found but no Supabase URL/key."
   - API route: `<APP_URL><ROUTE>`, no extra headers.

Classify the response:

- 401 or 403: **Protected**, "Logged-out request refused (HTTP <status>)."
- 404: **Not checked**, "Not found with a GET request (HTTP 404); it may only answer POST."
- 405: **Not checked**, "Exists but does not answer GET (HTTP 405); not probed further to avoid side effects."
- 2xx:
  - An API route whose `content-type` is `text/html`: **Not checked**, "Returned an HTML page rather than API data; likely the app shell."
  - Otherwise, an AI endpoint: **Needs review**, "AI endpoint answered a logged-out GET (HTTP <status>). If it runs without login it can spend your AI budget. Confirm in code that it requires visitors to log in." It becomes a Medium finding.
  - Otherwise, JSON that is a non-empty array, or an object with at least one key: **Needs review**, "Returned data to a logged-out GET (HTTP <status>). Check whether that data should be public." Record the field names only (of the first item for an array, up to 30 keys for an object). It becomes a High finding.
  - Otherwise: **Not checked**, "Answered logged out (HTTP <status>) without obvious data."
- Other status: **Not checked**, "HTTP <status>."

## 5. Database functions

Never call a discovered `.rpc(...)` function. Record each as a Database function, **Not checked**, "database functions are not called by this version."

## 6. Stop conditions

If the app returns HTTP 429 or starts refusing connections, stop sending requests, mark the remaining checks Not checked with that reason, and say so in the report.
