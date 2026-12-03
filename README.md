# Inkveil

Inkveil is an English-language web-fiction library and publishing workspace. It imports from authorised sources, translates foreign-language chapters through an OpenAI-compatible model, and publishes through a versioned editorial workflow. The original sample catalogue works locally without paid services.

## Quick start

Requires Node.js 24 and npm.

```sh
npm ci
cp .env.example .env
npm run admin
npm run dev
```

Open http://localhost:3000. Sign in with the administrator account created by the interactive command and use the Admin link in the sidebar. Readers can browse and read as guests. Register to sync reading state and subscribe to new chapter notifications.

For an owner-private ChatGPT Site with owner access configured, open `/admin` while signed into the ChatGPT account that owns the Site. [Hosted administrator setup](docs/OPERATIONS.md#chatgpt-sites-administrator)

For an empty production catalogue, set `DEMO_DATA=0` before starting a new database. To hide samples from a database already seeded, use **Admin → Translation settings**.

## Import a novel

1. Obtain permission for automated retrieval, English translation and republication. Add the exact HTTPS origin to `ALLOWED_SOURCE_ORIGINS` and restart.
2. Under **Admin → Sources**, add the origin, document the licence or permission, and choose JSON manifest or HTML selectors. See [source adapters](docs/SOURCES.md).
3. Under **Import**, paste the canonical novel URL, preview the metadata and chapter directory, and confirm the English title and publication policy.
4. The queue picks up chapters automatically. A clean result can be published automatically if enabled. Otherwise, open a chapter under **Catalogue**, review the source and version, then publish or schedule the approved version.
5. While source checks are enabled, new chapter entries are discovered on the selected interval. Followers receive an in-app notification when a chapter first publishes.

## Translation setup

Set `TRANSLATION_API_URL` to a full chat completions endpoint, `TRANSLATION_MODEL` to the model ID, and `TRANSLATION_API_KEY` in the server environment if required. Configure current token prices for paid models. `TRANSLATION_JSON_MODE=schema` uses strict structured output. Use `1` for object mode or `0` for providers that accept prompt-only JSON.

A local OpenAI-compatible Ollama endpoint can use `http://127.0.0.1:11434/v1/chat/completions`. Pull an instruction model that supports the source language, choose that model ID and set mode to `0` if the server declines schema or object mode. For higher literary quality, compare several representative chapters and preserve reviewed terms in the glossary. API keys and extra named provider configurations are environment secrets. Provider choice, prompt, model override and spending limits are editable in Admin.

## Build and test

```sh
npm test
npm run build
```

The default tests run an authorised fixture publisher via real HTTP and check the complete English-source workflow, account synchronisation, new-chapter discovery and quality validation. The opt-in model test uses an actual endpoint.

```sh
TEST_REAL_TRANSLATION_URL=http://127.0.0.1:19091/v1/chat/completions \
TEST_REAL_TRANSLATION_MODEL=qwen npm test
```

Run this with a local llama.cpp server serving an instruction model with structured output. The test sends two original Spanish paragraphs for translation. See [testing and security](docs/TESTING.md) for test scope and browser checks.

## Operations

- [Architecture](docs/ARCHITECTURE.md)
- [Source adapter contract](docs/SOURCES.md)
- [Deployment, maintenance and recovery](docs/OPERATIONS.md)
- [Cost estimates](docs/COSTS.md)
- [Testing and security](docs/TESTING.md)
