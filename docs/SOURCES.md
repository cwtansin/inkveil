# Importing novel URLs

Paste a public HTTP or HTTPS novel page or chapter directory into **Admin → Import**. Automatic detection uses page metadata, chapter links and common chapter text layouts. It can follow a linked chapter directory and up to eight directory pages per preview. Recognised JSON manifests are detected automatically as well. Inkveil saves the source when a preview succeeds. Source notes are optional.

The chapter list is saved before translation begins. If a chapter's site provides an encoded font or asks for additional access, use the novel under **Saved novels** and open the chapter. **Open original chapter** takes you to the source. **Add chapter text** accepts a readable original or an English translation by paste or UTF-8 `.txt` file. Original non-English text can be translated after connecting a provider. An English draft can be reviewed and published directly.

Choose **Admin → Sources** to change an individual website's adapter, set optional notes, or pause importing from it. Inkveil requests public pages, checks redirects, and keeps chapter and directory requests on the source website. A chapter page must provide its prose in the HTML or JSON response. For a page that loads chapters with JavaScript, use a public chapter directory or a JSON manifest if the source provides one.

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

HTML pages must expose their directory and content in the response. For formats with a separate API or unusual identities, add an adapter in `src/sources.mjs` with `accepts`, `catalogue(raw, url, config)` and `chapter(raw, url, config)`. The shared fetch and normalisation functions continue to enforce website, size and chapter identity.

Missing ordinals, duplicate entries and changed identities are surfaced for review. Sync only adds new chapters. If a published source chapter is corrected, use chapter regeneration to create an editable revision. The original text is kept for editorial review.
