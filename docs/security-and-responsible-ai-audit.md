# Security and responsible AI review

The review covered the local application's source, API validation, SQLite access, import workflow, report generation, model data flow, and runtime dependencies. It used fictional cases and a mocked Gemini transport.

| Area | Findings and controls |
| --- | --- |
| Secrets and deployment | The source scan found no matching Google API key or private-key marker. The example has an empty key. .env and SQLite are excluded by the project ignore rules and live outside the public document root. HTTP checks confirmed that the app does not serve them. The working directory has no Git history to scan. |
| Browser exposure | APIs now use Cache-Control no-store. Responses add a Content Security Policy, MIME-sniffing protection, and a no-referrer policy. The default loopback binding rejects non-loopback Host values. Requests marked cross-site or same-site by browser fetch metadata are denied at the API. These controls are scoped to local single-user use. |
| Request validation | Backend validators enforce months, transaction dates, positive integer paise bounds, allowed categories and profiles, supported report input types, and bounded request bodies. User data uses bound SQLite parameters. Tests cover invalid inputs and database rollback. |
| CSV handling | The browser reads selected CSVs into text. Backend parsing enforces headers, fields, and file size. Preview performs no writes. Commit revalidates reviewed rows under one write transaction. Filenames and file contents are not stored by the server as uploaded files. Templates use browser text nodes for displayed content. |
| Report integrity and file delivery | The report retrieves its financial values from one SQLite read snapshot and ignores client-supplied calculations. PDFKit renders report-owned text and supported values. The filename uses a server-validated month, and the browser discards its temporary preview URL when the preview closes. |
| Gemini data minimisation | Calls require an explicit request. Monthly analysis uses aggregate evidence and no raw transaction records or SQLite credentials. The optional classifier sends only a fictional description and allowed categories. Common credential patterns are rejected, but the input check cannot reliably identify all personal data. The user must keep inputs fictional. |
| Unsupported claims and financial advice | The model selects typed evidence, rationale, limitations and actions. The server rejects unknown references and actions, then attaches verified totals itself. Users must confirm suggestions separately. The dashboard and report identify educational scope, unresolved records and unknown denominators. |
| Dependency review | npm audit --omit=dev reported **0 known vulnerabilities** for the installed runtime dependencies during final validation. |

Remaining limitations include single-user access, no encryption of the local SQLite file, unavailable historical rejected-row totals, and unverified live-provider behaviour. Keep the workspace local. An internet-facing application would require separate authentication, authorisation, abuse controls, and privacy review.
