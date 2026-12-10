import { readFileSync } from 'node:fs';
import { GoogleGenAI } from '@google/genai';
import { isRecord, RequestError, expenseCategories } from './transactions.js';
import { suggestCategory } from './categorization.js';
import { requireMonth } from './budget.js';
import { analysisSchema, categorisationSchema, decodePlan, groundAnalysis, invalidOutput, validateCategory } from './ai-output.js';

const readPrompt = (file) => readFileSync(new URL('../prompts/' + file + '.md', import.meta.url), 'utf8').trim();
const finalPrompt = readPrompt('03-expense-analysis-final');
const budgetPrompt = readPrompt('04-budget-planning');
const explanationPrompt = readPrompt('05-financial-explanations');
const categoryPrompt = readPrompt('08-expense-category-suggestion');
const profiles = {
  student: readPrompt('06-profile-student'),
  young_professional: readPrompt('07-profile-young-professional'),
};
const modes = new Set(['analysis', 'budget', 'explain', 'question']);
const privateText = /(?:\b(?:password|passcode|cvv|pin|otp|api[_ -]?key|account number|card number)\s*(?:[:=]|\bis\b)|\bAIza[\w-]{20,}|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|(?:\p{Nd}[ -]?){9,})/iu;

function checkPrivateText(text) {
  if (privateText.test(text)) throw new RequestError(400, 'Remove credentials, contact details, and account or card identifiers before using Gemini.');
  return text;
}

export function assistantInput(input) {
  if (!isRecord(input)) throw new RequestError(400, 'Provide a question and its context.');
  const { month, profile, mode = 'question', question, previous_questions: previous = [] } = input;
  requireMonth(month);
  if (typeof profile !== 'string' || !Object.hasOwn(profiles, profile) || !modes.has(mode)) throw new RequestError(400, 'Choose a supported profile and question type.');
  const questionIsValid = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 500;

  if (!questionIsValid(question) || !Array.isArray(previous) || previous.length > 2 || !previous.every(questionIsValid)) {
    throw new RequestError(400, 'Use a question of 1 to 500 characters and at most two earlier questions.');
  }
  return {
    month,
    profile,
    mode,
    question: checkPrivateText(question.trim()),
    previous_questions: mode === 'explain' ? [] : previous.map((value) => checkPrivateText(value.trim())),
  };
}

export function assistantInstruction(profile, mode) {
  const task = mode === 'budget' ? budgetPrompt : mode === 'explain' ? explanationPrompt : '';
  return [finalPrompt, task, profiles[profile]].filter(Boolean).join('\n\n');
}

function providerError(error, timedOut) {
  const status = Number(error?.status ?? error?.code);
  if (timedOut || status === 408 || status === 504 || error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return new RequestError(504, 'Gemini did not respond in time. You can retry.', { code: 'gemini_timeout' });
  }
  if (status === 429) return new RequestError(429, 'Gemini quota is unavailable. Retry later or check your AI Studio quota.', { code: 'gemini_quota' });
  if ([400, 401, 403, 404].includes(status)) {
    return new RequestError(503, 'Gemini could not use the configured key or model. Check the server settings and model access.', { code: 'gemini_configuration' });
  }
  return new RequestError(503, 'Gemini is temporarily unavailable. Your transactions and budgets are still available.', { code: 'gemini_unavailable' });
}

export function createAI({ env = process.env, fetch: transport } = {}) {
  const apiKey = env.GEMINI_API_KEY?.trim();
  const model = env.GEMINI_MODEL?.trim();
  const timeoutText = env.GEMINI_TIMEOUT_MS ?? '20000';
  const timeout = Number(timeoutText);
  const timeoutValid = /^\d+$/.test(timeoutText) && timeout >= 100 && timeout <= 60000;
  let message = '';
  if (!apiKey || !model) message = 'Set GEMINI_API_KEY and GEMINI_MODEL on the server to enable Gemini.';
  else if (!/^(?:models\/)?gemini-[a-z0-9][a-z0-9.-]{0,95}$/i.test(model)) message = 'Set GEMINI_MODEL to a Gemini model identifier.';
  else if (!timeoutValid) message = 'Set GEMINI_TIMEOUT_MS to an integer from 100 to 60000.';
  const status = Object.freeze({ configured: !message, message: message || 'Gemini is configured. Requests are sent when you ask.' });
  const client = status.configured ? new GoogleGenAI({
    apiKey,
    vertexai: false,
    httpOptions: { apiVersion: 'v1beta', timeout, retryOptions: { attempts: 1 }, ...(transport ? { fetch: transport } : {}) },
  }) : null;

  async function generate({ instruction, payload, schema, signal }) {
    if (!client) throw new RequestError(503, message, { code: 'gemini_not_configured' });
    const timer = AbortSignal.timeout(timeout);
    const abortSignal = signal ? AbortSignal.any([timer, signal]) : timer;
    let reply;
    try {
      reply = await client.models.generateContent({
        model,
        contents: JSON.stringify(payload),
        config: {
          systemInstruction: instruction,
          abortSignal,
          maxOutputTokens: 4096,
          ...(schema ? { responseMimeType: 'application/json', responseJsonSchema: schema } : {}),
        },
      });
    } catch (error) {
      throw providerError(error, abortSignal.aborted);
    }
    const candidate = reply.candidates?.[0];
    if (reply.promptFeedback?.blockReason || (candidate?.finishReason && candidate.finishReason !== 'STOP')) {
      throw invalidOutput();
    }
    const text = reply.text;
    if (typeof text !== 'string' || !text.trim()) throw invalidOutput();
    return text;
  }

  return {
    status, generate,
    async analyze(context, signal) {
      const text = await generate({
        instruction: assistantInstruction(context.profile, context.mode), payload: context, schema: analysisSchema, signal,
      });
      return groundAnalysis(decodePlan(text, analysisSchema), context);
    },
    async categorise(database, input, signal) {
      if (!isRecord(input)) throw new RequestError(400, 'Provide an expense description.');
      const { transaction_id: id, description, transaction_type: type, category } = input;
      if (id !== undefined) {
        if (!Number.isSafeInteger(id) || id < 1) throw new RequestError(400, 'Invalid transaction ID.');
        const record = database.prepare('SELECT transaction_type, category FROM transactions WHERE id = ?').get(id);
        if (!record) throw new RequestError(404, 'Transaction not found.');
        if (record.category !== null || record.transaction_type !== 'expense') {
          throw new RequestError(409, 'This transaction already has a category. Change it manually if needed.');
        }
      }
      if (type !== 'expense') throw new RequestError(422, 'Only consumption expenses can use category suggestions.');
      if (category !== null && category !== undefined && category !== '') {
        throw new RequestError(409, 'This expense already has a category.');
      }
      if (typeof description !== 'string' || !description.trim() || description.length > 160 || /[\x00-\x1f]/.test(description.trim())) {
        throw new RequestError(422, 'Enter a fictional description of 1 to 160 characters.');
      }
      const deterministic = suggestCategory(description);
      if (deterministic) return { source: 'rule', category: deterministic, confidence: 'high', reason: 'The existing keyword rules matched a single category.' };

      const text = await generate({
        instruction: categoryPrompt,
        payload: { description: checkPrivateText(description.trim()), allowed_categories: expenseCategories },
        schema: categorisationSchema,
        signal,
      });
      return { source: 'gemini', ...validateCategory(text) };
    },
  };
}
