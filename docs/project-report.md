# AI-Based Financial Literacy & Budget Planning Assistant

B.Tech CSE · AI Tools & Prompt Engineering · Case Study 46

## Abstract

This project implements a local financial literacy workspace for students and young professionals using fictional records. The application transforms Google Sheets-compatible CSVs and manually entered transactions into monthly summaries, spending charts, budget comparisons, and downloadable PDFs. It validates records before saving them and exposes unresolved categories and duplicate matches for review. An optional Gemini assistant selects evidence and educational guidance from figures already calculated by the application. Five independent fixture checks and regression tests verify the prototype. The Gemini integration was tested through mocked transport, with live-provider evaluation pending credentials.

## Introduction

A transaction log is useful only when users can see what each expense contributes to monthly spending. Category breakdowns and allocation comparisons expose that relationship. Conversational explanations can teach the concepts behind those figures, while software calculations keep the numerical results reproducible.

## Problem statement

Generic budgeting suggestions may overlook spending patterns and missing information. Case Study 46 asks for a working AI-assisted prototype using fictional data, reproducible categorisation and budgeting, independent verification, and a demonstration of responsible financial guidance.

## Project objectives

- Accept, validate, categorise, and review fictional monthly transactions.
- Calculate income, consumption expenses, outgoing savings transfers, spendable balance, ratios, and category shares.
- Compare actual category spending with monthly allocations and identify overruns.
- Explain recorded figures with evidence-linked, profile-appropriate educational guidance.
- Produce a monthly PDF and support repeatable verification on normal, incomplete, duplicate, unusual, and differing-profile datasets.

## Proposed solution

The user imports a fictional CSV or enters transactions manually, reviews invalid and duplicate entries, and selects a month. The application calculates the monthly figures from saved rows. It displays those figures in the overview and budget planner. The optional Gemini assistant interprets selected evidence, and the monthly report combines the verified figures, chart tables, review warnings, and any requested validated observations.

## Technology stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Interface | HTML, CSS, browser JavaScript | Responsive dashboard, import review, chat, and PDF preview |
| Application | Node.js 24, Express 5 | Backend validation and same-origin APIs |
| Storage | Node's built-in SQLite | Local transactions, allocations, and duplicate-review decisions |
| Preparation | Google Sheets-compatible CSV | Fictional fixture authoring and exchange |
| Model | Google Gen AI SDK and configured Gemini model | Optional evidence selection, guidance, and category suggestions |
| Reporting | PDFKit | Local PDF tables, vector bars, and pagination |
| Verification | Node test runner, Chrome, Python Decimal, macOS PDFKit | Automated regression, browser flows, independent calculations, and PDF inspection |

## System architecture

The browser calls Express JSON APIs. The backend commits validated user choices to SQLite. The budget engine reads stored records and allocations within a database snapshot. The report engine passes that snapshot to the local PDF renderer. When the user requests Gemini, the backend supplies labelled aggregate evidence and checks the model's typed response before displaying it. The browser never receives the API credential. [Architecture and endpoints](architecture.md)

## Database design

The STRICT transactions table stores dates, normalised description keys, positive integer paise amounts, types, categories, notes, and provenance. The budgets table stores a unique allocation per month and category. The duplicate_reviews table records explicit decisions to keep matching pairs. References are removed when their transaction is deleted. Migrations are versioned. PDF generation requires no schema change.

## Implementation methodology

The project was developed incrementally. The scaffold established local storage and dashboard navigation. Transaction management then added validation, staged CSV imports, and duplicate review. The next stage introduced exact calculations and the monthly budget dashboard. The AI stage added server-only Gemini, typed outputs, profiles, and a validated category suggestion flow. The final stage generated PDFs from the existing calculation engine and tested the integrated workflow.

Incoming transaction fields are validated before saving. Money is aggregated as integer paise. The report presents an absent denominator as N/A and an unallocated category as unbudgeted. Report generation leaves the underlying records unchanged.

## AI integration

The optional assistant accepts a selected month, profile, task, and question. It sends facts assembled by the calculation engine, such as monthly totals, category shares, allocation status, and review indicators. Concept-only mode sends no financial evidence. Raw transaction descriptions are used only when the user asks for help categorising an ambiguous expense. Responses select authorised evidence IDs and educational actions. The backend validates them and attaches its own verified figures. Model access, quotas, timeouts, and malformed replies have controlled failure states. [AI configuration](ai-integration.md)

## Prompt engineering methodology

The initial expense prompt is preserved as a baseline. The improved version adds scope, category definitions, calculation restrictions, and a requested JSON structure. The final version adds evidence constraints, a schema, limitation codes, and responsible guidance. Separate prompts target budgeting, terminology, student and young-professional contexts, and categorisation. The comparison harness supplies the same fictional evidence to all three expense versions and captures the outputs. Mocked results exercise the harness and validator. Live performance remains unmeasured. [Prompt library](../prompts/README.md) · [Comparison protocol](prompt-engineering-evaluation.md)

## Automation workflow

1. Prepare a fictional CSV or use a supplied fixture.
2. Preview rows, correct or exclude invalid entries, and confirm duplicate decisions.
3. Apply keyword categorisation and save admitted rows atomically. Review ambiguous expenses manually or request a Gemini suggestion.
4. Select the reporting month and record category allocations.
5. Read the calculated dashboard and review any warnings.
6. Generate and download a monthly PDF. Gemini observations are optional.

## Testing methodology

Automated tests use isolated SQLite databases and a mock around the official Gemini SDK transport. Independent expected totals were computed from the source CSVs with decimal arithmetic and explicit inclusion decisions, then compared with API results. Chrome checks covered transaction changes, CSV preview, budgets, chat, reporting, and widths from 320 to 1440 px. The downloaded PDF was opened separately for text and visual inspection.

## Results and observations

All 42 automated tests passed. All five datasets matched independent calculations, including both months in the profiles dataset. In the normal December fixture, INR 15,000.00 income, INR 2,950.50 consumption, and INR 2,000.00 outgoing savings transfers leave INR 10,049.50 spendable. The unusual fixture produces a negative spendable balance and shows uncategorised consumption as provisional. The browser exercise combines several fictional inputs in one month and produces a two-page PDF with a provisional banner, category bars, budget utilisation, and review notes. [Validation](final-validation.md) · [Example PDF preview](screenshots/final/pdf-preview.png)

## Limitations

The prototype runs as a local single-user application. It does not model opening balances, financial history beyond saved records, or historical counts of rejected imports. Rule-based categories depend on description matches, and model guidance is limited to supported evidence and concepts. PDF embedding depends on the viewer. The file can always be downloaded in the tested browser workflow. The CSV bundle can be imported into Google Sheets, and the hosted workbook and live Gemini comparison remain separate submission steps.

## Responsible AI considerations

The project uses fictional data and keeps keys on the server. It transmits monthly aggregates for analysis and a description for categorisation only on request. Invalid outputs and unsupported evidence are rejected. Category suggestions require user action. Confirmed duplicate matches remain visible, and provisional reports disclose the records needing review. The assistant and reports provide financial education and exclude professional advice and financial product recommendations. [Security review](security-and-responsible-ai-audit.md)

## Future enhancements

Future work could add dated, user-controlled import audit records, accessible tagged PDF output, a verified Google Sheets workbook, and a controlled live evaluation of Gemini across the fictional scenarios. A shared or hosted version would require separate identity, authorisation, and privacy design.

## Conclusion

The prototype demonstrates how fictional transactions become validated monthly figures, category budgets, educational explanations, and a transparent financial report. Its numerical and reporting workflow is verified. The remaining empirical AI deliverable is the live prompt comparison under a configured free-tier Gemini project.
