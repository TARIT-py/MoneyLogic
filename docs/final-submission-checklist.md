# Case Study 46 final submission checklist

This checklist follows the seven submission items on the B.Tech CSE 2026–30 case study handout.

| Official submission item | Implemented feature and supporting files | Test or screenshot evidence | Remaining gap |
| --- | --- | --- | --- |
| 1. Working financial literacy prototype | Local dashboard for transactions, budgets, Gemini interaction, and downloadable reports. [Run instructions](../README.md) · [Architecture](architecture.md) | [Final regression](final-validation.md) · [Dashboard](screenshots/final/dashboard.png) | Live Gemini smoke test requires free-tier credentials. |
| 2. Fictional expense dataset and budget summary | Five [Google Sheets-compatible CSVs](../data/fixtures/README.md), budget analysis and [sample monthly report page](screenshots/final/monthly-pdf-page-1.png) | [Budget management](screenshots/final/budget-management.png) · [Calculation verification](calculation-verification.md) | An examiner-facing Google Sheets workbook is pending if the submission requires one. Import and verification steps are documented. |
| 3. Three prompt versions | Versioned initial, improved, and final expense analysis prompts with related role and task prompts. [Prompt library](../prompts/README.md) | [Mocked comparison and live protocol](prompt-engineering-evaluation.md) · [Mocked assistant](screenshots/final/ai-assistant-mocked.png) | Live responses and comparison findings are pending. |
| 4. Independently verified calculation report | Decimal totals, category percentages, budget comparisons, and API checks. [Verification report](calculation-verification.md) | [Automated fixture tests](../tests/budget.test.js) · [Final results](final-validation.md) | Complete for the fictional fixtures. |
| 5. Automated expense categorisation workflow | Keyword rules, reviewable choices, and optional Gemini suggestions for ambiguous expenses. [Rules](../src/categorization.js) · [AI integration](ai-integration.md) | [CSV preview](screenshots/final/csv-import-preview.png) · [Mocked suggestion](screenshots/final/ai-category-mocked.png) | Deterministic workflow verified. Live Gemini suggestions remain unverified. |
| 6. Five test scenarios with validation evidence | Normal, incomplete, duplicate, unusual, and differing-profile inputs. [Fixtures](../data/fixtures/README.md) | [Fixture outcomes](calculation-verification.md) · [Test inventory](final-validation.md) | Complete for all five fixtures. |
| 7. Final demonstration and explanation of responsible financial guidance | [Demonstration guide](demonstration-guide.md) · [Viva preparation](viva-preparation.md) · [Responsible AI audit](security-and-responsible-ai-audit.md) | [PDF preview](screenshots/final/pdf-preview.png) · [Report pages](screenshots/final/monthly-pdf-page-1.png) · [Page 2](screenshots/final/monthly-pdf-page-2.png) | Live presentation to the assessor remains to be delivered. |

[Academic project report](project-report.md)
