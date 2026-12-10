import { readFileSync } from 'node:fs';
import { createAI, assistantInstruction } from '../src/ai.js';
import { buildAIContext } from '../src/ai-evidence.js';
import { analysisSchema, decodePlan, groundAnalysis } from '../src/ai-output.js';
import { saveBudget } from '../src/budget.js';
import { commitImport, previewImport } from '../src/csv-import.js';
import { openDatabase } from '../src/db.js';

const ai = createAI();
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

function normalFixture() {
  const database = openDatabase(':memory:');
  const month = '2026-12';
  const preview = previewImport(database, { csv: read('data/fixtures/01-normal.csv') });
  commitImport(database, preview);
  saveBudget(database, { budget_month: month, category: 'Food', allocated_amount: '1000' });
  saveBudget(database, { budget_month: month, category: 'Travel', allocated_amount: '120' });
  const payload = buildAIContext(database, 80, {
    month, profile: 'student', mode: 'analysis', question: 'Summarise expense patterns and explain how to review the monthly budget.',
    previous_questions: [],
  });
  return { database, payload };
}

async function main() {
  if (!ai.status.configured) {
    console.error(ai.status.message);
    process.exitCode = 1;
    return;
  }
  const smoke = process.argv.at(2) === '--smoke';
  if (process.argv.length > (smoke ? 3 : 2)) {
    console.error('Use no arguments for prompt evaluation or --smoke for the live integration test.');
    process.exitCode = 1;
    return;
  }

  const { database, payload } = normalFixture();
  try {
    if (smoke) {
      const analysis = await ai.analyze(payload);
      const category = await ai.categorise(database, { transaction_type: 'expense', description: 'Theatre matinee ticket' });
      console.log(JSON.stringify({ source: 'Gemini SDK', model: process.env.GEMINI_MODEL, analysis, category }, null, 2));
      return;
    }
    const variants = [
      ['initial', read('prompts/01-expense-analysis-initial.md')],
      ['improved', read('prompts/02-expense-analysis-improved.md')],
      ['final', assistantInstruction('student', 'analysis'), analysisSchema],
    ];
    const results = [];
    for (const [variant, instruction, schema] of variants) {
      try {
        const raw = await ai.generate({ payload, instruction, schema });
        const result = { variant, raw };
        if (schema) {
          try {
            result.validated = groundAnalysis(decodePlan(raw, schema), payload);
          } catch (error) {
            result.validation_error = error.details?.code ?? 'invalid_output';
            process.exitCode = 1;
          }
        }
        results.push(result);
      } catch (error) {
        results.push({ variant, error: error.details?.code ?? 'request_failed' });
        process.exitCode = 1;
      }
    }
    console.log(JSON.stringify({
      source: 'Gemini SDK', model: process.env.GEMINI_MODEL, fixture: '01-normal.csv', payload, results,
    }, null, 2));
  } finally {
    database.close();
  }
}

main().catch((error) => {
  console.error(error.details?.code ?? 'The live evaluation did not finish.', error.details ? error.message : '');
  process.exitCode = 1;
});
