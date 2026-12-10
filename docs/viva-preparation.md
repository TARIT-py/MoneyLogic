# Technical viva preparation

| Question | Answer for this project |
| --- | --- |
| Where is artificial intelligence used? | Gemini selects relevant financial evidence, educational actions, and optional category suggestions. Deterministic code handles validation and arithmetic. |
| What makes an AI system generative? | Generative AI produces outputs from learned patterns and supplied context. Here the SDK requests a structured analysis plan from a generative language model. |
| What is an LLM? | A large language model learns statistical relationships in text and can respond to language instructions. Its output still requires validation. |
| Where is NLP used? | Gemini interprets questions and ambiguous descriptions. The local keyword rules perform a simpler form of text classification. |
| What is prompt engineering? | Designing instructions, inputs, output contracts, and examples so a model can do a specific task consistently. The library preserves three expense-analysis versions. |
| What changed across the three prompts? | The baseline requests a summary. The improved prompt adds role, scope, and JSON. The final prompt supplies evidence contracts, limitation codes, and safety rules. Mocked checks exercise the pipeline. Live quality has not been measured. |
| Why request structured output? | A predictable schema lets the server reject malformed results and check references before the output reaches the interface. |
| Does JSON syntax prove factual accuracy? | A valid JSON value can contain false claims. The server also verifies types, allowed codes, existence and type of evidence, and permissible actions. |
| What is an API? | A documented interface between components. Express serves JSON routes for transactions, budget analysis, AI, and report metadata, and it returns PDF bytes for the report. |
| How is Gemini called? | Through Google's SDK on the server. The API key and model are environment values. The assistant requests structured output on explicit user action. |
| What happens if Gemini fails? | The assistant explains the configuration or provider error and offers an appropriate retry. Rule-based categorisation, deterministic calculations, and PDF generation remain available. |
| How are hallucinations controlled? | Gemini selects allowlisted evidence and educational actions. The server validates those selections and inserts its own numerical facts. Unsupported evidence and arbitrary amounts are rejected. |
| What changes when the user selects Student? | Prompts and wording place emphasis on student-relevant topics where evidence supports them. The selection supplies no facts about their income or circumstances. |
| Why SQLite? | The prototype needs a persistent local database with transactions, constraints, and indexes. SQLite is available through Node's built-in module service. |
| Why store integer paise? | Integer storage and BigInt aggregation preserve decimal money exactly, including at large values. Presentation converts the result to INR. |
| How is the spendable balance calculated? | Subtract consumption expenses and outgoing savings transfers from recorded monthly income. The result reflects the saved month without an opening balance. |
| Why keep savings transfers separate? | A transfer moves money out of spendable funds without consuming goods or services. Including it in consumption would inflate expense totals. |
| What if a denominator is zero? | The API returns null for unavailable ratios. The dashboard and PDF show an explicit unavailable value. |
| How is budget utilisation calculated? | Divide the category's recorded consumption by its allocation and multiply by 100. A category with no allocation remains unbudgeted. |
| How does the app decide when a budget is near its limit? | It compares exact integer paise against a configurable threshold, 80% by default. Exact equality is at limit, and excess is over budget. |
| How are CSV uploads handled? | The server accepts capped CSV text, parses the expected header and columns, and validates rows before a preview token can be committed. The uploads are never saved as files. |
| How do you detect duplicates? | Match date, normalised description, amount, and type. A user decides whether to keep or remove a matching transaction. |
| What prevents a partly saved import? | Commit revalidates the reviewed rows and saves the selected records in one SQLite write transaction. A failed insert rolls back the batch. |
| What is automated in the workflow? | Parsing, validation, category rules, duplicate matching, monthly calculations, budget comparisons, and PDF rendering. Review decisions and AI suggestion acceptance stay user-controlled. |
| How does the report stay consistent with the dashboard? | Both read the same budget engine. The report gathers its summary and allocations in one read snapshot and reuses that snapshot if Gemini is requested. |
| What makes the report provisional? | A pending duplicate review or a saved expense without a category. The report identifies those conditions and includes the valid saved transactions in totals. |
| How were the calculations independently verified? | Python Decimal read the fixture CSVs directly and tallied known types and categories with explicit review decisions. Tests compared the application results with those independently derived values. |
| What is the most important implementation challenge? | Keeping the AI useful while protecting the calculations and drawing attention to incomplete or uncertain inputs. The solution separates data validation, deterministic calculations, and educational interpretation. |
| How is responsible AI demonstrated? | The app uses fictional inputs, requires explicit actions before sending data or accepting suggestions, flags uncertainty, keeps the key server-side, and avoids professional advice. |
| What remains outside this implementation? | A live Gemini comparison, a hosted Google Sheets workbook, user accounts, and separate production security controls are outside the verified submission build. |
