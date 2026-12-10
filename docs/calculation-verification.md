# Milestone 3 calculation verification

Expected values were calculated separately from the application with Python's CSV reader and Decimal arithmetic. Each row was assigned to an income, expense, or savings tally using the fixture's transaction type. Blank categories were classified by inspecting their descriptions. The verification excluded incomplete CSV lines 3–5 and kept both matching records in the duplicate scenario after review. Budget allocations were fixed test inputs.

The HTTP integration tests imported the same fixtures into separate temporary SQLite files, applied the allocations below, and compared the API responses with the independent expectations. All five fixtures passed, including both months in the spending-patterns fixture. Amounts below are INR. A tuple is **income / consumption expenses / savings transfers / spendable balance**.

| Dataset and month | Independently expected | Actual application result | Result |
| --- | --- | --- | --- |
| Normal · Dec 2026 | 15,000.00 / 2,950.50 / 2,000.00 / 10,049.50 | 15,000.00 / 2,950.50 / 2,000.00 / 10,049.50 | Pass |
| Incomplete · Dec 2026 | 180.00 / 450.00 / 0.00 / −270.00 | 180.00 / 450.00 / 0.00 / −270.00 | Pass |
| Duplicates kept · Dec 2026 | 0.00 / 380.00 / 0.00 / −380.00 | 0.00 / 380.00 / 0.00 / −380.00 | Pass |
| Unusual · Dec 2026 | 8,750.00 / 69,140.00 / 51,000.00 / −111,390.00 | 8,750.00 / 69,140.00 / 51,000.00 / −111,390.00 | Pass |
| Spending patterns · Oct 2026 student | 14,000.00 / 8,650.00 / 500.00 / 4,850.00 | 14,000.00 / 8,650.00 / 500.00 / 4,850.00 | Pass |
| Spending patterns · Nov 2026 young professional | 45,000.00 / 8,800.00 / 8,000.00 / 28,200.00 | 45,000.00 / 8,800.00 / 8,000.00 / 28,200.00 | Pass |

## Category expenditure and ratios

Both calculation paths produced the values below. Percentages are displayed to two decimals. Rounding can make the displayed shares sum to slightly less than or more than 100%.

| Scenario | Nonzero category amounts and shares | Expense ratio | Savings transfer rate |
| --- | --- | ---: | ---: |
| Normal | Food 800.50 (27.13%), Travel 150.00 (5.08%), Education 900.00 (30.50%), Shopping 1,100.00 (37.28%) | 19.67% | 13.33% |
| Incomplete | Travel 450.00 (100.00%) | 250.00% | 0.00% |
| Duplicates kept | Travel 380.00 (100.00%) | Unavailable | Unavailable |
| Unusual | Shopping 62,990.00 (91.11%), Uncategorised 6,150.00 (8.89%) | 790.17% | 582.86% |
| Student | Food 950.00 (10.98%), Travel 700.00 (8.09%), Education 7,000.00 (80.92%) | 61.79% | 3.57% |
| Young professional | Food 4,100.00 (46.59%), Travel 2,400.00 (27.27%), Shopping 1,700.00 (19.32%), Entertainment 600.00 (6.82%) | 19.56% | 17.78% |

## Budget calculations

Both calculation paths produced the values below using the default 80% approaching threshold. Every other category in each scenario was unbudgeted and returned no budget remainder or utilisation.

| Scenario | Category | Planned | Actual | Remaining | Utilisation | Status |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Normal | Food | 1,000.00 | 800.50 | 199.50 | 80.05% | Approaching |
| Normal | Travel | 200.00 | 150.00 | 50.00 | 75.00% | On track |
| Incomplete | Travel | 400.00 | 450.00 | −50.00 | 112.50% | Over budget |
| Duplicates kept | Travel | 380.00 | 380.00 | 0.00 | 100.00% | At limit |
| Unusual | Shopping | 60,000.00 | 62,990.00 | −2,990.00 | 104.98% | Over budget |
| Student | Education | 8,000.00 | 7,000.00 | 1,000.00 | 87.50% | Approaching |
| Young professional | Food | 4,000.00 | 4,100.00 | −100.00 | 102.50% | Over budget |
| Young professional | Entertainment | 750.00 | 600.00 | 150.00 | 80.00% | Approaching |

| Scenario | Total planned | Unbudgeted spending |
| --- | ---: | ---: |
| Normal | 1,200.00 | 2,000.00 |
| Incomplete | 400.00 | 0.00 |
| Duplicates kept | 380.00 | 0.00 |
| Unusual | 60,000.00 | 6,150.00 |
| Student | 8,000.00 | 1,650.00 |
| Young professional | 4,750.00 | 4,100.00 |

## Review results

- **Incomplete dataset.** Invalid selected rows blocked the import. After explicit exclusion of the three incomplete lines, the two valid records produced the totals above.
- **Duplicate dataset.** Both matched transactions stayed visible with a duplicate warning. Confirming the import recorded the decision to keep both. A separate migration test verified that legacy matches without such a decision make totals provisional until reviewed.
- **Unusual dataset.** The two unresolved expenses were included in consumption and unbudgeted spending. The large shopping expense was flagged. The large savings transfer stayed separate. The unresolved expenses made the month provisional.
- **Other coverage.** Tests exercised zero denominators, inclusive month boundaries, paise accuracy beyond the JavaScript safe-integer range, one-paise differences at large values, exact threshold comparisons, and data persistence after server restart.

Run npm test from the project root to reproduce the application checks. See the budget tests for the input allocations and independent expected values.

## Final milestone rerun

Repeated the independent Decimal calculation from all five fixture CSVs and reran the fixture assertions. The expected and actual totals, category figures and budget results above still match for all six reporting periods. The downloaded report pipeline was checked separately against its authoritative SQLite snapshot. [Final validation and screenshots](final-validation.md)
