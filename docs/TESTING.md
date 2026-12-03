# Testing and security

## Verification

Run `npm test` for integration and structural-quality checks. The source fixtures run over HTTP in the test process. The suite exercises automatic and configured extraction, pagination, safe redirect handling, import deduplication, queue execution, automatic publication, following and chapter notification, new release discovery, account access, reading-state synchronisation, moderation reports and sitemap inclusion. The test-only allowlist grants loopback access only when an explicit test runtime is supplied.

The opt-in model test calls a real OpenAI-compatible server. It sends two short original Spanish paragraphs and checks the requested content and publication. It is a pipeline test. Test complete representative chapters and established terminology across source languages before enabling automatic publication for a new model. Structural checks catch missing blocks and altered formatting. An editor evaluates sentence-level meaning, stylistic fidelity and ambiguous terms.

For repeatable browser checks, install the Python Playwright package and Chromium, then run `python3 test/browser.py`. Set `CHROMIUM_BINARY` to a compatible system binary if needed and `INKVEIL_QA_DIR` to the screenshot directory. The browser suite starts an isolated in-memory instance with sample fiction. It checks desktop, laptop, tablet and mobile viewports, navigation, suggestions, theme persistence, bookmark state, keyboard navigation and scroll restoration. It records browser errors, failed requests and page overflow. Check physical devices and more than one browser for a public launch.

Run `npm run build` to build the server Worker. For production hosting, verify /healthz, database binding and migrations, issuance of Secure cookies, actual source egress, a paid or self-hosted translation request, background scheduling and snapshot restoration.

## Security design

- Passwords use salted PBKDF2-SHA256 and 256-bit random session tokens. Only token digests are stored. Sign-in and content submissions are rate-limited. Production must use HTTPS. The self-hosted configuration assumes a trusted TLS proxy and a private application port.
- Sessions use HTTP-only cookies, SameSite=Lax and same-origin checks. Protected APIs enforce administrator or account access at the server.
- Admin must record source rights and enable its exact origin. Server configuration supplies another allowlist. Local Node resolves only public addresses at connection time for production imports. Imports disable automatic redirects, impose timeouts, per-origin request limits and response sizes, and do not send visitor cookies. Use trusted public provider endpoints when deploying a Worker.
- SQL parameters are bound, imported content is rendered as escaped text, and a content security policy limits script sources. Inline italics and bold are extracted into fixed markers.
- API credentials remain in the runtime environment. Scoped job leases, idempotent identities and reservations reduce duplicate work. Preserve provider-facing controls because a request interrupted after provider acceptance can still incur a charge.
- Administrators can hide books, remove chapters from circulation, review content requests and disable further imports from a source. Keep a traceable rights record and document the removal response outside this system when required.
- Cover references are displayed from approved metadata URLs. Administrators can also upload files that the browser resizes and encodes to WebP. The server validates size and format, stores the image separately from novel metadata, and serves it with a fixed file type. For a large library of uploaded covers, monitor database storage or use a trusted static media host.

This is an implementation and integration test record. Production security review, content licensing, incident response, quotas and load testing are deployment responsibilities.
