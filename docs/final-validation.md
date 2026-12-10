# Final validation

Validation used Node.js 24 and isolated SQLite files. Chrome drove the browser workflow against temporary servers. No fixture records were loaded into the normal workspace database.

| Check | Executed result |
| --- | --- |
| Complete automated suite | **42 passed.** Tests covered server startup, transaction creation, editing, deletion and persistence, CSV preview and atomic commit, category rules, duplicate review, and saved-budget behaviour. |
| Accounting regressions | All five fixture datasets matched the independent Decimal calculation, with both months in the separate spending-patterns fixture. Additional tests exercised month boundaries, zero denominators, savings transfers, paise precision, and missing allocations. |
| AI regression | Official SDK with mocked transport. Verified missing configuration, quota, timeout and network errors, both profiles, schema and evidence checks, invalid output, read-only categorisation and manual precedence. |
| Reporting regression | Verified an independently calculated report snapshot, PDF response and filename, extractable text, page structure, allocations and overruns, provisional status, incomplete warning, optional validated AI, and PDF fallback on provider failure. |
| Chrome desktop | Verified dashboard figures, transaction validation and CRUD, CSV preview and exclusion, duplicates, budget warnings, mocked chat and category acceptance, report month change, preview and actual download. |
| Chrome responsive | Verified report controls and preview at 1024, 768, 390, and 320 px, with an actual download at 390 px. No unexpected console errors, CSP violations, HTTP failures or horizontal page overflow. |
| Downloaded PDF | Opened independently with macOS PDFKit. Both A4 pages had extractable text. The rendered pages were checked for charts, visible labels, and readable tables. |
| Live Gemini | Both live commands stopped at the configuration guard. No provider call or live quality comparison was made. |

## Fixture reconfirmation

Independently recalculated totals and observed API values agree for the six reporting periods below. The complete category totals, independently expected and actual amounts, and allocation calculations are preserved in the [calculation verification](calculation-verification.md).

| Fixture | Period | Income | Consumption | Savings transfers | Spendable balance | Result |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Normal | Dec 2026 | 15,000.00 | 2,950.50 | 2,000.00 | 10,049.50 | Pass |
| Incomplete, invalid rows excluded | Dec 2026 | 180.00 | 450.00 | 0.00 | −270.00 | Pass |
| Duplicate pair kept | Dec 2026 | 0.00 | 380.00 | 0.00 | −380.00 | Pass |
| Unusual | Dec 2026 | 8,750.00 | 69,140.00 | 51,000.00 | −111,390.00 | Pass |
| Spending patterns, student | Oct 2026 | 14,000.00 | 8,650.00 | 500.00 | 4,850.00 | Pass |
| Spending patterns, young professional | Nov 2026 | 45,000.00 | 8,800.00 | 8,000.00 | 28,200.00 | Pass |

The [downloaded sample shown in the screenshots](screenshots/final/monthly-pdf-page-1.png) is a different, combined browser scenario. It contains INR 23,930.00 income, INR 72,920.50 consumption, INR 53,000.00 outgoing transfers, and a provisional balance of INR −1,01,990.50. It demonstrates included duplicate matches, excluded incomplete records, uncategorised spending, and unavailable Gemini.

## Browser and PDF evidence

- [Main dashboard](screenshots/final/dashboard.png)
- [Transaction management](screenshots/final/transaction-management.png)
- [CSV preview](screenshots/final/csv-import-preview.png)
- [Budget management](screenshots/final/budget-management.png)
- [AI assistant, mocked transport](screenshots/final/ai-assistant-mocked.png)
- [AI category suggestion, mocked transport](screenshots/final/ai-category-mocked.png)
- [Monthly reporting controls](screenshots/final/monthly-report-controls.png)
- [In-dashboard PDF preview](screenshots/final/pdf-preview.png)
- [Downloaded PDF page 1](screenshots/final/monthly-pdf-page-1.png) and [page 2](screenshots/final/monthly-pdf-page-2.png)
