# Deployment, maintenance and recovery

## Self-hosted deployment

A small Linux VM with persistent disk is enough for the web app, database and queue when the model runs elsewhere. Node 24 runs both the HTTP server and a background worker. Use a process supervisor or a restart-on-failure container policy.

```sh
docker build -t inkveil:1 .
docker volume create inkveil-data
docker run -d --name inkveil --restart unless-stopped \
  --env-file .env --mount source=inkveil-data,target=/app/data \
  -p 127.0.0.1:3000:3000 inkveil:1
```

On the host, configure a TLS proxy such as Caddy. For example:

```caddyfile
inkveil.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

In production set `PUBLIC_URL` to the public HTTPS origin, `FORCE_HTTPS=1` and `TRUST_PROXY=1` behind your trusted proxy. Keep the Node port private. Set `DEMO_DATA=0` for a new production database. Create the first administrator through the interactive CLI or bootstrap secrets. Remove the bootstrap password when the first administrator exists. Restrict account creation with `OPEN_REGISTRATION=0` for closed installations.

Separate the translation runtime from the public application. For an on-machine llama.cpp or Ollama service, bind the inference server to a private interface. For an external provider, use a full HTTPS endpoint and a scoped key. Use your secret store or a protected service environment file. Keep regular backups in separate, encrypted storage with restricted access.

## Cloudflare deployment

`npm run build` emits the Worker and SQL migrations. The Worker needs a D1 binding named `DB`. Use the bundled Sites integration where available or deploy the build to your own Cloudflare project. A Sites archive must include `dist/.openai/drizzle` with the SQL and its journal so hosting can apply the schema before serving traffic. When adding a SQL migration, add its tag and a new timestamp to `migrations/meta/_journal.json`, then run `npm run test:sites` to check the packaged schema against an empty database.

For a separate Cloudflare project, create a D1 database, then create a local `wrangler.jsonc` with `name`, `main: "dist/server/index.js"`, `compatibility_date`, a `d1_databases` entry with `binding: "DB"`, your database ID and `migrations_dir: "migrations"`. Add `triggers: { "crons": ["*/2 * * * *"] }` to run publication and discovery every two minutes. Set plain runtime variables in the dashboard and secrets through the account's secret management. Apply schema with `npx wrangler d1 migrations apply DB --remote`, then deploy with `npx wrangler deploy`.

For an owner-private managed Site where worker cron configuration is unavailable, the queue can be run manually in Admin. If your deployment can expose an authenticated machine endpoint, the operator may invoke `POST /api/ops/tick?limit=1` from their scheduler with `Authorization: Bearer <WORKER_SECRET>`. The scheduler's identity must also have access through any hosting access policy. A Core Node deployment handles scheduling internally. Long translations can exceed free Worker runtime quotas, in which case use the Node service or a runtime with suitable limits.

D1's managed backups and point-in-time restore are controlled by the database provider. Review its retention before onboarding live content.

### ChatGPT Sites administrator

On an owner-private ChatGPT Site, set `SITES_OWNER_EMAIL` in the Site's runtime settings to the email of the verified owner, then redeploy. Open `/admin` while signed in with that ChatGPT account. The first visit creates a passwordless Inkveil administrator linked to the Site's verified identity. Administrators can manage separate Inkveil accounts under **Admin → Users**. Manage owner access in ChatGPT Sites.

## Connect Google Gemini

1. In [Google AI Studio](https://aistudio.google.com/apikey), sign in, choose **Create API key**, then select or create a Google project and copy the key.
2. Open Inkveil and go to **Admin → Translation settings → Google Gemini**. Paste the key and select **Check & connect Google**. Inkveil confirms that Google recognises the key and model, stores the key encrypted and selects Google Gemini.
3. Open a saved chapter. If its source text is inaccessible or encoded, use **Add chapter text** to paste your readable original or upload a UTF-8 `.txt` and save it. Select **Translate this chapter**, then review and publish the English draft.

Administrators who manage hosting can set a Gemini key as the server secret `GEMINI_API_KEY` and select **Google Gemini** in Translation settings. Set `TRANSLATION_PROVIDER=google-gemini` to use Google when there is no saved provider selection. To enable in-app key entry, set the server secret `TRANSLATION_CREDENTIAL_SECRET` to the 64 hex characters from `openssl rand -hex 32`, then restart or redeploy. Back up this secret separately from the database. If it is replaced, enter the Gemini key again. The environment key takes precedence.

The default model is Gemini 3.5 Flash-Lite. Inkveil estimates spending using Google's standard paid rates and applies your configured daily and monthly limits. Free-tier eligibility, quotas and actual billing depend on your Google project. Set the provider prices manually when using another model. See [Google's Gemini API pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite).

For self-hosted installations, run `npm run admin` with the production database path and choose the administrator's email, name and password. Use the normal Inkveil sign-in page for that account.

## Backups and upgrades

The Node server takes online SQLite snapshots every 24 hours by default and keeps the latest 14. Change these values with `BACKUP_HOURS` and `BACKUP_KEEP`. Create a snapshot from **Admin → Activity & costs**, or run `npm run backup` in the same environment. Copy snapshots off the host securely and test restoring before accepting live submissions.

To restore, stop every app and worker process, preserve the current database and WAL files for rollback, and verify the selected snapshot with SQLite's `PRAGMA integrity_check`. Restore the snapshot to the configured data path with file mode 600 and the app's owner. Start the app, check `/healthz`, and review queue state and publication. Database snapshots contain personal data and original text where imported.

Before an upgrade, take a snapshot and validate pending migrations in a separate copy. Startup applies migrations in order and records them. Never edit a migration after it has been applied. Rebuild the Worker when assets change.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Source rejected | Verify exact HTTPS origin, canonical path, rights record, enabled state and server egress. |
| Missing chapters | Open the import preview and source health. Check stable ordinals, duplicate links, and whether the directory is paginated. |
| Queue stalls | Check worker enablement or the cron trigger, source enablement, queue status and last activity. Expired claims are recovered automatically up to the retry cap. |
| Provider errors | Verify endpoint, model, key and output mode. Inspect 429s, context limits and spend before retrying. |
| Budget blocked | Confirm the correct USD-per-million-token rates and UTC daily/monthly cap. Update the cap or wait until the next accounting period, then requeue. |
| Output remains in review | Open chapter checks and compare the English with the original. Resolve omissions or glossary problems, then publish a version. |
| Notification missing | Confirm the reader follows the novel and the revision is its first publication. Delivery is in-app. |
| Public URL fails | Check HTTPS, proxy headers and `PUBLIC_URL`. Review process logs and query `/healthz`. |

Stay with one Node queue host and a persistent SQLite disk initially. Use jobs priority to limit the active backlist and check queue age and API spend. For sustained multiple-write-server demands, move to a managed relational database or Worker/D1 and benchmark a production-shaped dataset. Read caching, a search index and partitioning are further scaling options after measuring the workload.
