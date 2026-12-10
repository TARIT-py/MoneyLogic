# Gemini integration

The backend uses Google's official @google/genai SDK. Only the Node process reads the key. It sends no request on startup, on a profile switch, or when changing months. Assistant and category requests are user-initiated. The SDK uses one attempt with a timeout. The browser offers an explicit retry for recoverable assistant failures. [Google Gen AI SDK](https://googleapis.github.io/js-genai/) · [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output)

## Local configuration

Copy .env.example to .env and set GEMINI_API_KEY there, outside source control. Select a Gemini text model available to your free-tier AI Studio project. The example uses gemini-3.5-flash-lite. Availability and limits depend on the account and model. No paid service is required for mocked tests. [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing/)

| Setting | Purpose |
| --- | --- |
| GEMINI_API_KEY | Server-only credential |
| GEMINI_MODEL | Explicit Gemini model identifier |
| GEMINI_TIMEOUT_MS | Provider timeout from 100 to 60000 milliseconds. Defaults to 20000. |

Restart the local server after changing configuration. Open the AI Financial Assistant, select a month and profile, then choose a suggested question, enter your own question, or request a fresh monthly analysis. The base dashboard works with an empty key. Login and customer billing are outside this prototype.

## Evidence and structured responses

1. Express validates the month, profile, task, and limited question history. Inputs with common credential and contact patterns are rejected before transmission. Use fictional data and omit personal information.
2. The assistant reads a snapshot from the existing budget calculation engine. It sends labelled aggregate amounts and ratios, relevant category spending and allocations, budget statuses, duplicate and uncategorised warnings, and a note on excluded incomplete rows. Historical rejected-row counts are unavailable. Concept-only requests send no financial evidence. The assistant receives no transaction notes, row identifiers, or raw descriptions.
3. Gemini selects a response type, evidence IDs, educational actions, assumptions, limitations, and concept codes. The backend validates every field and type, verifies the exact reference set, checks that evidence matches its claim type, and allows recommendations only when the referenced facts support the selected action. The selected profile affects the wording and emphasis without adding financial or identity facts.
4. The browser presents Gemini's interpretation separately from verified amounts. Money, percentages, and numerical facts render only from the calculation engine. Educational wording comes from app-controlled explanations. This approach limits coverage to supported concepts and facts so unsupported claims and free-form financial advice never enter the chat. Conversations stay in the current browser tab and are separated by month and profile. Up to two earlier questions can be supplied for follow-ups.

### Category review

Choose **Suggest category** in a manual transaction or in the editor for a saved unresolved expense. The existing keyword rules run first. Only an ambiguous fictional description and the allowed expense categories are sent to Gemini. The server validates the returned confidence, rationale code, and category compatibility. A low-confidence null result abstains. A suggestion only fills the form after the user accepts it, and the user must save the transaction separately. Users can reject suggestions, leave categories unresolved, or select a category manually. Already categorised transactions and non-expense types bypass Gemini. CSV imports can be reviewed through the transaction editor after import.

### API and failure behaviour

| Method and path | Contract |
| --- | --- |
| GET /api/ai/status | Reports whether the server configuration is present. It does not contact the provider. |
| POST /api/ai/assistant | Takes month, profile, mode, question, and optional previous_questions. Modes are analysis, budget, explain, and question. Returns validated analysis and the selected server-owned evidence. |
| POST /api/ai/category | Takes description, transaction_type, optional category, and optional transaction_id. Returns source, category or null, confidence, and reason. It never writes to the database. |

Malformed or unsupported model output returns 502. Quota errors return 429. A timeout returns 504. Missing configuration, model access errors, and network failures return a user-facing 503. Provider messages and credentials are excluded from the response. Database calculations and manual categorisation still work during these errors.

## Verification

Run npm test for the local suite. The browser checks exercised the missing-key state and a separately labelled mocked transport, profile and month switching, budget questions, concept explanations, retry, and accept/reject and save for suggestions. Tests used temporary databases. The live commands exit with a configuration message before any network request when credentials are missing.

Run npm run test:live to make two genuine provider calls using an isolated fictional fixture. Run npm run evaluate:prompts to record the three comparison responses. Use a project with free-tier quota before running these optional commands. They make real provider requests when configured.

[Evaluation and test outputs](prompt-engineering-evaluation.md) · [Prompt library](../prompts/README.md)
