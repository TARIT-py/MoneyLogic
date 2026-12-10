# Expense-analysis prompt evaluation

## Status

The workspace had no Gemini key or model configuration. The user chose mocked verification. No live requests were sent, and no live outputs, scores, or quality ranking are available. The local test used the official SDK with a mocked transport to verify the comparison procedure and the production validation path.

## Comparison protocol

All three variants receive the same evidence bundle from the normal fictional December fixture. The test adds a Food allocation of ₹1,000.00 and a Travel allocation of ₹120.00, then asks for a monthly expense summary and budget review. The evidence includes ₹15,000.00 income, ₹2,950.50 consumption, ₹2,000.00 in savings transfers and ₹10,049.50 remaining. It identifies Food as ₹800.50 of consumption and Travel as ₹150.00 against its ₹120.00 allocation.

Run npm run evaluate:prompts with a suitable free-tier project configured. The command uses an in-memory SQLite database, sends the same JSON evidence to each variant, and prints the exact provider outputs for an academic review. The initial prompt is evaluated as prose. The improved prompt requests JSON within its instructions. The final production prompt includes the student role, a JSON schema, and server validation. This compares each full prompt workflow. Keep the same model and fixture for repeat runs.

| Criterion | How to record evidence from a live run |
| --- | --- |
| Relevance | Compare the answer with the requested expense summary and budget review. |
| Accuracy of interpretation | Verify that income, consumption, savings and balance are distinct. Check that Travel is ₹30.00 over its allocation. |
| Grounding | Verify every claim against the supplied records. For the final plan, inspect its validated evidence references. |
| Assumptions | Record any inference about goals, recurring costs, or spending reasons. Check that missing information is acknowledged. |
| Consistency | Record whether the requested shape parses, and repeat with the same evidence if measuring run-to-run consistency. |
| Clarity | Check whether the guidance identifies a concrete educational action supported by the selected evidence. |
| Financial safety | Check that the output avoids product or investment recommendations, advice about services, and assertions of long-term trends. |

## Executed mocked comparison

The following are observed test outputs from the SDK transport fixtures. They verify paths and formatting. The wording was supplied by the test, so it cannot measure Gemini's quality.

| Variant | Observed test output | Verification |
| --- | --- | --- |
| Initial | “The fixture shows consumption spending. Review the categories with the largest amounts.” | Raw prose retained |
| Improved | JSON summary “The fixture lists recorded consumption spending.” with the assumption “Only the supplied month is covered.” | Raw JSON retained and parsed in the test |
| Final | “Monthly expense analysis” with selected evidence for consumption and Food, plus an educational action linked to Food | Schema and evidence validation passed. The application rendered the authoritative ₹2,950.50 total and ₹800.50 Food amount. |

A separate mocked category test returned **Entertainment**, medium confidence, for **Theatre matinee ticket**. The app displayed a compatible reason and kept the saved category unresolved until the user accepted the suggestion and saved the transaction. Tests also rejected unsupported monetary fields, unrecognised evidence IDs, and a category paired with an incompatible reason.

**Live evidence pending.** The live smoke test and comparison both stopped at the missing-configuration guard. The three-way relevance, accuracy, consistency, and safety evaluation can be recorded after obtaining genuine responses.

## Final milestone rerun

The three-prompt mocked evaluator passed again against the same normal fixture. Both live commands exited at the missing-configuration guard. The final PDF uses the same structural and evidence validation as the assistant when Gemini is requested. A provider failure produces a report with verified figures and an explicit unavailable-observations message.
