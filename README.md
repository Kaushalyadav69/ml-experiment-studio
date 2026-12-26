# Experiment Studio

**Main website:** [Open Experiment Studio](https://ml-experiment-studio.vercel.app/)

Record ML experiments, compare recorded metrics and export reports as PDF. The application stores projects, experiments, metrics and reports in PostgreSQL when DATABASE_URL is set. It does not train models or calculate metrics from raw datasets.

## Run locally

1. Install Node.js 24 and run `npm ci` in this folder.
2. Copy `.env.example` to `.env`. Set STUDIO_ADMIN_EMAIL and a unique STUDIO_ADMIN_PASSWORD of at least 16 characters. Add DATABASE_URL for Neon, or leave it empty for a single-process local JSON workspace.
3. Optionally set GEMINI_API_KEY and GEMINI_MODEL for AI reports. The selected experiment data is sent to Google Gemini when you request generation.
4. Run `npm start` and open http://127.0.0.1:3000. Enter the workspace credentials on the sign-in page.

Local JSON is saved in `data/workspace-v2.json`. Use PostgreSQL for shared or hosted use. Local JSON is not safe for multiple server processes. Existing browser-local data and older local JSON files are not automatically imported.

## Use the workspace

Create a project, add experiments with their recorded metrics, and select two to ten runs to compare. Generate a comparison report and download its PDF from Documentation. Comparison reports work without Gemini. Matching dataset names do not establish identical test rows, target units or metric definitions, so verify these before interpreting a comparison.

## Accounts and external API

The configured administrator owns the original shared workspace after migration. New visitors can create an isolated user workspace on the sign-in page. Registration is rate-limited and passwords are hashed. Email ownership is not verified, and password recovery is not configured. The sign-in page uses an HttpOnly, SameSite=Strict session cookie that expires after eight hours. Changing the administrator password invalidates sessions. Administrators can also create accounts with POST /api/users. Each account can create and revoke its own API keys through /api/keys. Keys are displayed once and stored as hashes. Use HTTPS outside localhost. Never put credentials in source control, logs or screenshots.

New user passwords must contain 10 to 256 characters. The configured administrator password remains at least 16 characters because it also protects session signing.

Open /api/docs after signing in for endpoint documentation. The machine-readable specification is at /api/openapi.json. Send external requests with `Authorization: Bearer YOUR_KEY`. Keys can have read, write and ai scopes. Generating a saved AI report requires write and ai. Account and key management require workspace login.

For example, with curl, `--user your-email@example.com` prompts for the password. POST JSON to /api/keys with a label and scopes such as `{"label":"monitor","scopes":["read"]}`. Store the returned key securely. Use a read key with `npm run health` after setting STUDIO_URL and STUDIO_HEALTH_API_KEY in the environment.

Updates to projects and experiments require the version returned by the last read. A 409 means the record changed. Reload before editing again. A 429 indicates a rate limit. A 503 indicates unavailable storage or configuration. Responses include X-Request-Id for troubleshooting. Server logs record failed requests without request bodies or credentials.

## Deploy and migrate existing Neon data

Use a maintenance window to prevent writes to the old shared workspace during migration. Test on a separate Neon branch and Vercel preview first. Set STUDIO_PREVIEW_DATABASE_URL in Vercel Preview to the isolated branch connection string and configure separate Preview admin credentials. Preview intentionally ignores DATABASE_URL. The new application refuses to use nonempty legacy collections until migration is marked complete.

1. In Vercel project settings, configure DATABASE_URL, STUDIO_ADMIN_EMAIL and STUDIO_ADMIN_PASSWORD for the target environment. Set GEMINI_API_KEY if AI is needed. Use secret settings for credentials. Keep STUDIO_AUTH_DISABLED unset.
2. Back up the database before migration. With PostgreSQL client tools installed, set DATABASE_URL securely in the local environment or private .env, then run `npm run backup -- C:\\private\\studio-before.dump`. Choose an existing private directory outside the repository. Verify the dump with `pg_restore --list` and test restoration on a separate database. Backups contain sensitive data.
3. With the same target DATABASE_URL and administrator email, run `npm run migrate:legacy` for a dry run. Review the counts. Then run `npm run migrate:legacy -- --apply --backup C:\\private\\studio-legacy.json` with a new private backup filename. The script copies records to the administrator's workspace, verifies IDs and retains the old tables. Re-running skips already copied IDs.
4. Deploy the new code to the matching Vercel environment. Sign in, check /api/health, inspect projects and reports, and test an edit, PDF download and optional AI generation. Create a read-only key for a scheduled health check.
5. Keep the backup and legacy tables until verification is complete. If deployment fails, restore the previous deployment while keeping writes paused. The previous version cannot see new-schema writes, so reconcile any new changes before resuming.

The database schema is initialized idempotently on first use. Production requires DATABASE_URL and configured login credentials. A fresh database without legacy records needs no import. Browser-only records must be exported or re-entered separately.

## Verification

Run `npm test` for API, authentication, ownership, concurrency, PostgreSQL schema, browser workspace and PDF tests. PostgreSQL SQL is exercised in-process with PGlite; a deployed Neon connection still needs the health check above. Run `npm audit --omit=dev` to check production dependencies.

PDF exports support the original report layout for basic text and embedded Noto Sans for Latin, Greek, Cyrillic and Devanagari text. Other scripts may require additional fonts. Review exported PDFs for your actual languages.
