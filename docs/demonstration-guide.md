# Demonstration guide

## 1. Open a clean workspace

Run npm ci with Node.js 24. For a fresh demonstration on macOS or Linux, launch from the project folder with an isolated database.

    DB_PATH="$(mktemp -d)/demo.sqlite" PORT=3001 npm start

Open http://127.0.0.1:3001. Confirm that the status shows the local workspace is online. The isolated file keeps demonstration imports separate from your ordinary workspace.

## 2. Import fictional transactions

Select **Transactions**, then **Import CSV**. Choose [the normal scenario](../data/fixtures/01-normal.csv), select **Preview CSV**, and confirm the six ready rows. To demonstrate validation, preview [the incomplete CSV](../data/fixtures/02-incomplete.csv) separately. Show the invalid rows and confirm that import is blocked until they are corrected or excluded. Use [the duplicates CSV](../data/fixtures/03-duplicates.csv) to show the keep-or-exclude decision.

For a Google Sheets demonstration, import a fixture into a worksheet named after the scenario. Keep the dates in YYYY-MM-DD and amounts ungrouped. Export the active tab as CSV and use the same app import procedure. [Fixture guide](../data/fixtures/README.md)

## 3. Review and categorise expenses

Show that the normal groceries, textbook, and clothing records received categories from rules. Import [the unusual scenario](../data/fixtures/04-unusual.csv) into an isolated workspace if you need a separate example. Locate the uncategorised expenses and choose **Edit** to assign a category. The high expense warning is a review cue. Matching duplicate rows are retained unless explicitly excluded or deleted.

## 4. View financial calculations

Select December 2026 in the overview with only the normal fixture loaded. Read income of INR 15,000.00, consumption of INR 2,950.50, transfers of INR 2,000.00, and spendable balance of INR 10,049.50. Explain that expense ratios use income as the denominator and spending-category shares use consumption. Navigate to an empty month to show unavailable ratios and empty states.

## 5. Create a monthly budget

Select **Budget Planning** for December 2026. Set Food to INR 1,000.00 and Travel to INR 120.00. Food has INR 800.50 actual, INR 199.50 remaining and 80.05% utilisation. Travel has INR 150.00 actual, 125% utilisation, and an INR 30.00 overrun. Show **Edit** and **Delete** on an allocation, and switch months to show independent limits.

## 6. Use the AI assistant

With free-tier Gemini configured, select **AI Financial Assistant** and choose a profile. Ask for a fresh monthly analysis, a budget review, or the difference between savings transfers and spendable balance. Point to **Verified figures from the calculation engine** and the separate interpretation and assumptions. Try **Suggest category** on an ambiguous fictional expense and show that acceptance fills the form before saving.

Without a key, show the configuration message and the still-working calculations. Use the [labelled mocked assistant](screenshots/final/ai-assistant-mocked.png) and [mocked category review](screenshots/final/ai-category-mocked.png) as test evidence. Describe them as mocked examples, with live comparison pending.

## 7. Generate a PDF

Open **Monthly Reports**, choose the month, and select **Generate PDF**. Gemini observations are opt-in when configured. Show the actual PDF preview, download it, and open it in a PDF reader. Point to both pages, the period and generation date, the charts, the warnings, and the educational disclaimer. With the unusual dataset loaded, the preview prominently marks the figures provisional. [Preview](screenshots/final/pdf-preview.png) · [Example report pages](final-validation.md#browser-and-pdf-evidence)

## 8. Explain independent calculation verification

Open the [calculation verification](calculation-verification.md) and compare the normal fixture values with the dashboard. The verification used Python Decimal to total the raw data independently. If demonstrating a spreadsheet cross-check, import the normal fixture, assign its known blank categories independently in the verification copy, then use the following formulas. Keep the header on row 1 and six records on rows 2–7.

| Check | Formula |
| --- | --- |
| Income | =SUMIF(D2:D7,"income",C2:C7) |
| Consumption | =SUMIF(D2:D7,"expense",C2:C7) |
| Savings transfers | =SUMIF(D2:D7,"savings_transfer",C2:C7) |
| Food | =SUMIFS(C2:C7,D2:D7,"expense",E2:E7,"Food") |

Subtract consumption and transfers from income. Show that the expense and savings transfer rates use income and that category percentages use consumption. The five independent test scenarios remain separate from the combined screenshot dataset.

## 9. Demonstrate responsible AI

Show manual duplicate review, uncategorised warnings, and incomplete exclusion. Explain that profiles affect explanation style. Show the two kinds of content, calculation-engine facts and AI interpretation. Point out that the key is configured on the server, no credentials are needed to run the core app, and findings from one month cannot establish a long-term trend.
