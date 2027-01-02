# Stranger Check Lite

Stranger Check Lite is a free, read-only check that shows what a visitor can see in your web app without logging in. It looks through your home page and same-site browser scripts for secret keys. On Supabase apps, it also checks whether a logged-out visitor can read database tables or list files in storage buckets, and it checks the admin pages, server functions and API endpoints it finds. On Firebase and other backends, it runs the secret scan and checks pages and endpoints, but not the database or storage.

This is the directory edition. It is installed from the Claude plugin directory. It contains only written instructions, with no scripts or dependencies, and Claude does each check itself with its own tools.

Lite doesn't test access between signed-in users. It skips functions whose names suggest they send messages, charge money or change data, and it doesn't call database functions. Anything it didn't check is marked Not checked, so a report with no findings only covers what ran. A run that couldn't reach the app is reported as Incomplete, never as a pass.

## Example prompts

- `Run stranger-check-lite on https://yourapp.com and tell me what a logged-out visitor can see.`
- `Run stranger-check-lite on my local app at http://localhost:3000 and include this project's source.`

Before sending any requests, Claude asks you to confirm that you own the app or have written permission to test it. For anything other than a local app, it also asks whether the address is staging or production, and waits for your agreement before checking production.

## What Lite reads, sends and saves

Claude reads the app's home page, the same-site JavaScript it loads, and the admin pages and API endpoints it finds. If it finds a Supabase backend and its public anon or publishable key, it uses that key to check tables, storage buckets and edge functions. If you give it your project's source folder, it also reads that project's source and configuration files, including environment files.

Lite doesn't log in or change your app's data. Requests go out one at a time, at least a quarter of a second apart, and are read-only, except for the read-only request Supabase uses to list files in a storage bucket.

Responses can contain personal data if your app exposes it. Claude saves only a summary in stranger-check-report/report.md in the current folder. The report doesn't contain database row values, storage file names or full secret keys. A rerun in the same folder replaces the report; otherwise it stays on your computer until you delete it.

Lite has no telemetry and doesn't send your code or reports to Paper Plate Software. What Claude reads is part of your Claude session and is handled under Anthropic's terms and your settings.

## Paid version

**Heads-up: Lite promotes the paid version.** At the end of each run, Lite adds one line about the paid Stranger Check, with a link to it, to the report it writes (in an "Upgrade" section) and to Claude's closing summary. It appears once per run, after the results, and nowhere else.

The [paid Stranger Check](https://paperplatesoftware.com/stranger-check) (19 dollars, or 49 dollars with my written review) adds tests between signed-in users and fix prompts for Lovable, Bolt and Cursor.

## Privacy and support

- Privacy policy: [paperplatesoftware.com/privacy](https://paperplatesoftware.com/privacy)
- Support: dan@paperplatesoftware.com or [GitHub issues](https://github.com/danbuilt/stranger-check-lite/issues)

## License

[MIT](LICENSE)
