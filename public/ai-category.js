import { jsonRequest, showFeedback } from './http.js';

export function initCategorySuggestion(form, dialog) {
  const panel = document.querySelector('#category-suggestion');
  const requestButton = document.querySelector('#request-category');
  const feedback = document.querySelector('#category-feedback');
  const actions = document.querySelector('#category-actions');
  const accept = document.querySelector('#accept-category');
  const reject = document.querySelector('#reject-category');
  const categoryIsBlank = (field) => ['', '__unresolved__'].includes(field?.value);
  let current;
  let pending;
  let suggestion;

  function reset() {
    pending?.abort();
    pending = undefined;
    suggestion = undefined;
    actions.hidden = true;
    showFeedback(feedback, '');
    panel.hidden = current?.category != null || form.elements.transaction_type?.value !== 'expense' ||
      !categoryIsBlank(form.elements.category);
    requestButton.disabled = !form.elements.description?.value.trim();
  }

  for (const type of ['input', 'change']) {
    form.addEventListener(type, (event) => {
      if (['description', 'transaction_type', 'category'].includes(event.target.name)) reset();
    });
  }
  dialog.addEventListener('close', () => {
    pending?.abort();
    pending = undefined;
  });

  requestButton.addEventListener('click', async () => {
    if (pending || panel.hidden || requestButton.disabled) return;
    const request = new AbortController();
    pending = request;
    requestButton.disabled = true;
    actions.hidden = true;
    suggestion = undefined;
    showFeedback(feedback, 'Checking the description…');
    try {
      const { suggestion: result } = await jsonRequest('/api/ai/category', 'POST', {
        transaction_id: current?.id,
        description: form.elements.description.value,
        transaction_type: form.elements.transaction_type.value,
      }, request.signal);
      if (request.signal.aborted) return;
      suggestion = result.category;
      if (suggestion) {
        const source = result.source === 'rule' ? 'Rules' : 'Gemini';
        showFeedback(feedback, source + ' suggests ' + suggestion + ' · ' + result.confidence + ' confidence. ' + result.reason);
        actions.hidden = false;
        accept.focus();
      } else {
        showFeedback(feedback, 'Gemini was uncertain. The category can stay unresolved. ' + result.reason);
      }
    } catch (error) {
      if (!request.signal.aborted) showFeedback(feedback, error.message, 'error');
    } finally {
      if (pending === request) {
        pending = undefined;
        requestButton.disabled = false;
      }
    }
  });

  accept.addEventListener('click', () => {
    if (!suggestion || !categoryIsBlank(form.elements.category)) return;
    form.elements.category.value = suggestion;
    form.elements.category.dispatchEvent(new Event('input', { bubbles: true }));
    form.elements.category.focus();
  });
  reject.addEventListener('click', () => {
    suggestion = undefined;
    actions.hidden = true;
    showFeedback(feedback, 'Suggestion rejected. You can choose a category or leave it unresolved.');
    requestButton.focus();
  });

  return (transaction) => {
    current = transaction;
    reset();
  };
}
