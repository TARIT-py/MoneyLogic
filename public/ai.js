import { jsonRequest, showFeedback } from './http.js';

const find = (id) => document.getElementById(id);
const monthFormat = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const valueLabels = {
  amount: 'Amount', share: 'Share', categories: 'Categories', amount_per_category: 'Amount per category',
  share_of_expenses: 'Share of expenses', planned: 'Planned', recorded_actual: 'Recorded actual',
  remaining: 'Remaining', utilisation: 'Utilisation', matched_transactions: 'Matched transactions',
  awaiting_review: 'Awaiting review', transaction_count: 'Transactions', excluded_from_totals: 'Excluded from totals',
  historical_rejected_count: 'Historical rejected count',
};

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function list(title, entries) {
  const group = document.createElement('section');
  group.append(node('h4', title));
  const items = document.createElement('ul');
  for (const entry of entries) items.append(node('li', entry));
  group.append(items);
  return group;
}

function evidenceCard(fact) {
  const card = document.createElement('div');
  card.className = 'assistant-evidence';
  card.append(node('strong', fact.label));
  const values = document.createElement('dl');
  for (const [key, value] of Object.entries(fact.values)) {
    const pair = document.createElement('div');
    pair.append(node('dt', valueLabels[key] ?? key), node('dd', String(value)));
    values.append(pair);
  }
  if (fact.budget_status) {
    const status = document.createElement('div');
    status.append(node('dt', 'Status'), node('dd', fact.budget_status.replaceAll('_', ' ')));
    values.append(status);
  }
  card.append(values);
  return card;
}

function renderAnalysis(analysis) {
  const message = node('article', '', 'assistant-message assistant-answer');
  message.append(node('p', 'Gemini interpretation', 'assistant-speaker'), node('h3', analysis.summary));

  const facts = analysis.verified_evidence;
  const groups = [
    ['Key observations', analysis.key_observations], ['Spending patterns', analysis.spending_patterns],
    ['Budget concerns', analysis.budget_concerns],
  ];
  const seen = new Set();
  for (const [title, ids] of groups) {
    const labels = ids.filter((id) => !seen.has(id)).map((id) => {
      seen.add(id);
      return facts[id].label;
    });
    if (labels.length) message.append(list(title, labels));
  }

  for (const { term, explanation } of analysis.concepts) {
    message.append(node('h4', term), node('p', explanation));
  }

  if (analysis.recommendations.length) {
    message.append(list('Educational suggestions', analysis.recommendations.map(({ text, evidence_ref }) => text +
      ' (Evidence: ' + facts[evidence_ref].label + ')')));
  }
  if (analysis.assumptions.length) message.append(list('Assumptions', analysis.assumptions));
  if (analysis.limitations.length) message.append(list('Limitations', analysis.limitations));

  if (analysis.evidence_references.length) {
    const details = document.createElement('details');
    details.open = true;
    details.append(node('summary', 'Verified figures from the calculation engine'));
    for (const id of analysis.evidence_references) details.append(evidenceCard(facts[id]));
    message.append(details);
  }
  return message;
}

export function initAssistant(selectedMonth) {
  const form = find('assistant-form');
  const profile = find('assistant-profile');
  const questionInput = find('assistant-question');
  const send = find('assistant-send');
  const retry = find('assistant-retry');
  const fresh = find('assistant-refresh');
  const status = find('assistant-config');
  const feedback = find('assistant-feedback');
  const log = find('assistant-log');
  const suggestions = [...document.querySelectorAll('[data-ai-question]')];
  const sessions = new Map();
  let enabled = false;
  let pending;
  let currentKey;

  function render(scroll = false) {
    const session = sessions.get(currentKey);
    log.replaceChildren();
    for (const { question, analysis } of session.turns) {
      const prompt = node('article', '', 'assistant-message assistant-user');
      prompt.append(node('p', 'You', 'assistant-speaker'), node('p', question));
      log.append(prompt);
      if (analysis) log.append(renderAnalysis(analysis));
    }
    log.hidden = !log.children.length;
    if (scroll && log.lastElementChild) {
      log.scrollTop += log.lastElementChild.getBoundingClientRect().top - log.getBoundingClientRect().top - 7;
    }

    for (const control of [questionInput, send, fresh, ...suggestions]) control.disabled = !enabled || Boolean(pending);
    retry.hidden = !session.retry;
    retry.disabled = !enabled || Boolean(pending);
    showFeedback(feedback, pending ? 'Gemini is preparing an answer…' : session.error, session.error ? 'error' : 'info');
  }

  function syncContext() {
    const month = selectedMonth();
    find('assistant-month').textContent = monthFormat.format(new Date(month + '-01T00:00:00.000Z'));
    const nextKey = month + '/' + profile.value;
    if (nextKey === currentKey) return;
    pending?.abort();
    pending = undefined;
    currentKey = nextKey;
    if (!sessions.has(currentKey)) sessions.set(currentKey, { turns: [], error: '', retry: null });
    questionInput.value = '';
    render();
  }

  async function ask(question, mode, freshAnalysis = false, retrying = false) {
    if (!enabled || pending || !question.trim()) return;
    const session = sessions.get(currentKey);
    const input = {
      month: selectedMonth(), profile: profile.value, mode, question: question.trim(),
      previous_questions: freshAnalysis ? [] : session.turns.filter(({ analysis }) => analysis).slice(-2).map((turn) => turn.question),
    };
    let turn = retrying ? session.turns.at(-1) : null;
    if (!turn) {
      turn = { question: input.question };
      session.turns.push(turn);
      if (session.turns.length > 12) session.turns.shift();
    }
    session.retry = null;
    session.error = '';
    const request = new AbortController();
    pending = request;
    render(true);
    try {
      const { analysis } = await jsonRequest('/api/ai/assistant', 'POST', input, request.signal);
      if (!request.signal.aborted) turn.analysis = analysis;
    } catch (error) {
      if (!request.signal.aborted) {
        session.error = error.message;
        if (!['gemini_not_configured', 'gemini_configuration'].includes(error.details?.code) &&
            (error.details?.code || !error.details)) {
          session.retry = { question, mode, freshAnalysis };
        }
      }
    } finally {
      if (pending === request) {
        pending = undefined;
        render(true);
      }
    }
  }

  profile.addEventListener('change', syncContext);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    ask(questionInput.value, 'question');
    questionInput.value = '';
  });
  fresh.addEventListener('click', () => ask('Give me a fresh analysis of the selected month.', 'analysis', true));
  retry.addEventListener('click', () => {
    const request = sessions.get(currentKey).retry;
    if (request) ask(request.question, request.mode, request.freshAnalysis, true);
  });
  for (const button of suggestions) {
    button.addEventListener('click', () => ask(button.dataset.aiQuestion, button.dataset.aiMode));
  }

  syncContext();
  (async () => {
    showFeedback(status, 'Checking Gemini configuration…');
    try {
      const settings = await jsonRequest('/api/ai/status');
      enabled = settings.configured;
      showFeedback(status, enabled ? '' : settings.message, 'info');
    } catch {
      showFeedback(status, 'The AI service is unavailable. You can continue using the dashboard.', 'error');
    }
    render();
  })();

  return { syncContext };
}
