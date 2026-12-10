# Fictional CSV datasets

All records are fictional. Expected previews below assume an empty database. Existing matching records can add duplicate warnings.

| File | Scenario | Expected preview |
| --- | --- | --- |
| 01-normal.csv | A regular allowance, food, travel, education, shopping, and savings | 6 ready, 0 invalid, 0 flagged. Blank expense categories use matching rules. |
| 02-incomplete.csv | Missing amount, description, and date | 2 ready, 3 invalid. Edit lines 3–5 or exclude them to keep the two complete records. |
| 03-duplicates.csv | Repeated travel expenses and near matches | 4 ready, 2 flagged. Lines 2 and 3 match after normalisation. Different dates and amounts remain distinct. |
| 04-unusual.csv | A large expense, an ambiguous expense, and an uncategorised expense | 5 ready, 3 flagged. The larger savings transfer stays separate from expenses. |
| 05-spending-patterns.csv | Fictional student in October and young professional in November | 12 ready, 0 flagged. The month filter separates the profiles and notes identify them on each row. |

To prepare these scenarios in Google Sheets, place each CSV in a separate sheet tab and set the date and amount columns to plain text before editing. Export the active tab as a CSV for local import. The files here are ready to upload and use as worksheet templates.
