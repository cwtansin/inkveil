# Source adapters and rights records

Use one source origin per configuration. An operator adds the exact HTTPS origin to `ALLOWED_SOURCE_ORIGINS`. An administrator then records the source's written permission or applicable licence. All chapter fetches are constrained to the registered origin. Access denied, redirects and paywalls must be resolved with the source owner. Register the final canonical URL.

## JSON manifest

Serve UTF-8 JSON at the novel URL. Use a stable chapter key, a positive integer ordinal and a canonical same-origin URL. Keep historical chapters in the manifest when adding new entries. The optional language field accepts a language code such as `zh`, `ja` or `es`. Inkveil detects language from content when the publisher omits it. The original and alternative titles remain available for display and search.

```json
{
  "title": "The Rain Archive",
  "original": "El archivo de la lluvia",
  "aliases": ["The Rain Records"],
  "author": "Example Author",
  "summary": "A city stores its memories in glass lanterns.",
  "language": "es",
  "cover": "/art/rain-archive.webp",
  "genres": ["Fantasy"],
  "tags": ["Mystery"],
  "status": "Ongoing",
  "chapters": [
    {"key": "rain-archive-1", "ordinal": 1, "title": "La primera luz", "url": "/chapters/rain-archive-1"}
  ]
}
```

Each chapter URL provides a title and paragraph blocks.

```json
{
  "title": "La primera luz",
  "language": "es",
  "blocks": [
    {"kind": "p", "text": "Lucía vio la primera luz al amanecer."},
    {"kind": "break", "text": ""},
    {"kind": "quote", "text": "Todavía es temprano."}
  ]
}
```

Valid block types are `p`, `quote`, `heading` and `break`. A plain `content` string with paragraphs separated by blank lines is also supported. Keep the full chapter in the single response.

## HTML adapters

Set the adapter to HTML and supply selectors for the catalogue and chapter templates. Match actual chapter-list anchors. Supply stable numeric `data-chapter` attributes when available. When unavailable, directory order must be oldest first with new entries appended. Optional aliases, genres and tags can match multiple elements. The chapter content selector should select only the story. The importer preserves paragraph, heading, quote and scene-break boundaries and extracts basic bold and italic markers.

```json
{
  "title": "h1",
  "original": ".original-title",
  "aliases": ".alternate-title",
  "author": ".author-name",
  "summary": ".synopsis",
  "cover": ".book-cover img",
  "coverAttribute": "src",
  "genres": ".genre",
  "tags": ".tag",
  "status": ".publication-status",
  "chapters": ".chapter-directory a",
  "chapterTitle": "h1",
  "content": ".chapter-body"
}
```

HTML pages must expose their directory and content in the server-rendered response. An authorised source with pagination, a separate API or a different identity scheme needs its own module. Register that module in `src/sources.mjs` with `accepts`, `catalogue(raw, url, config)` and `chapter(raw, url, config)`. The shared fetch and normalisation functions continue to enforce origin, size and chapter identity.

Missing ordinals, duplicate entries and changed identities are surfaced for review. Sync only adds new chapters. If a published source chapter is corrected, use chapter regeneration to create an editable revision. The authorised original is kept for editorial review.
