# Experiment Studio

A workspace for recording machine learning experiments, comparing results and downloading documentation as PDF.

## Run locally

Install Node.js 20.12 or newer. From this folder run `npm start`, then open http://127.0.0.1:3000. Set the PORT environment variable to use a different port. No package installation is required.

## Workflow

1. Open **Projects** and create a project.
2. Add experiments with a model name, dataset, input features, evaluation setup and metric values.
3. Open **Compare runs**, select two to ten experiments and review their results.
4. Choose **Generate comparison report**. The report is saved under **Documentation**.
5. Select **Download PDF** to get the configuration comparison, metric explanations, interpretation, recorded notes, limitations and next steps.

Comparison reports are calculated from recorded information and work without Gemini. Matching dataset names and evaluation descriptions are only a starting point. Verify that the actual test rows, target units and metric definitions match before making a performance claim. The app does not train models or calculate metrics from raw datasets.

The PDF includes one chart for a shared recorded metric. Two runs use a connected point chart, while larger selections use bars. No chart is drawn if no metric is recorded for every selected run. The connected points compare runs and do not represent a time trend.

## Examples and Gemini

The **Demo library** contains fictional examples and sample rows. Selecting a dataset fills in its name and inputs. Metrics must be entered separately.

Individual AI-generated experiment reports and the legacy suggestions endpoint use Gemini. Copy .env.example to .env and set GEMINI_API_KEY. GEMINI_MODEL is optional. Restart after changing the file. Generation sends the selected experiment data to Google Gemini. Comparison PDFs do not require an API key.

## Storage

Projects, experiments and comparison snapshots are stored in the data folder. Keep backups of this folder. The local JSON store is intended for a single running server instance. Do not run two instances against the same data directory.

For Vercel, the app automatically uses browser-local storage when no hosted database is configured. Projects and reports then remain in that browser and are not shared across devices. PDF downloads send the selected report to the application for rendering. Clearing browser data removes the workspace. Local server data is not automatically transferred.

For Neon PostgreSQL, the application uses DATABASE_URL and creates its collection table on first use. Neon takes precedence over Supabase and Upstash. For Supabase storage, the application uses SUPABASE_URL and SUPABASE_SECRET_KEY. The table definition is in supabase/schema.sql. Set GEMINI_API_KEY in the hosting environment to enable individual AI reports.

The hosted workspace is shared and currently has no user accounts. Anyone using the public application can view and modify its demo records. Do not enter private information. Storage uses whole collections, so simultaneous changes can overwrite one another. Local browser data is not automatically transferred.

Upstash Redis remains an optional alternative using UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.

The hosted application is a prototype. The faculty requirement for authenticated external API access remains outstanding. Review the project requirements before submitting it for assessment.

## API

- GET and POST /api/projects, PUT /api/projects/{id}
- GET and POST /api/experiments, GET, PUT and DELETE /api/experiments/{id}
- POST /api/experiments/{id}/document generates an individual Gemini report
- GET /api/comparisons lists saved reports
- POST /api/comparisons/document accepts an ids array of two to ten experiment IDs
- GET /api/comparisons/{id}/pdf and GET /api/experiments/{id}/pdf download saved reports

Run `npm test` for the automated tests. The tests use a temporary data directory and do not require Gemini.
