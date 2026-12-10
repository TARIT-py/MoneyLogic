import { initCategorySuggestion } from './ai-category.js';
import { jsonRequest, showFeedback } from './http.js';

const endpoint = '/api/transactions';
const typeNames = { income: 'Income', expense: 'Expense', savings_transfer: 'Savings transfer' };
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function transactionRequest(path = '', method = 'GET', data, signal) {
  return jsonRequest(endpoint + path, method, data, signal);
}

export function populateFields(container, values = {}) {
  container.replaceChildren(document.querySelector('#transaction-fields').content.cloneNode(true));
  for (const field of container.querySelectorAll('[name]')) {
    let value = values[field.name] ?? '';
    if (field.name === 'category' && values.category === null) value = '__unresolved__';
    if (field instanceof HTMLSelectElement && ![...field.options].some((option) => option.value === value)) {
      field.add(new Option('Invalid value: ' + value, value));
    }
    field.value = value;
  }
}

export function readFields(form) {
  const fields = Object.fromEntries(new FormData(form));
  if (fields.category === '__unresolved__') fields.category = null;
  if ('confirm_duplicate' in fields) fields.confirm_duplicate = true;
  return fields;
}

export function warningText(warning) {
  if (warning.code === 'potential_duplicate') {
    const matches = [];
    if (warning.transactionIds.length) matches.push('existing record ' + warning.transactionIds.map((id) => '#' + id).join(', '));
    if (warning.lines.length) matches.push('CSV line ' + warning.lines.join(', '));
    return 'Potential duplicate · ' + matches.join(' and ') + (warning.reviewed ? ' · Kept after review' : '');
  }
  if (warning.code === 'large_expense') return 'Large expense · ₹50,000 or more';
  return 'Unresolved expense category';
}

function setTableMessage(tableBody, columns, message) {
  tableBody.replaceChildren();
  const cell = tableBody.insertRow().insertCell();
  cell.colSpan = columns;
  cell.className = 'table-state';
  cell.textContent = message;
}

function addCell(row, value, className) {
  const cell = row.insertCell();
  cell.textContent = value;
  if (className) cell.className = className;
  return cell;
}

function fieldErrors(form, errors = {}) {
  for (const field of form.querySelectorAll('.form-fields [name]')) {
    const message = errors[field.name];
    field.toggleAttribute('aria-invalid', Boolean(message));
    if (message) field.setAttribute('aria-invalid', 'true');
  }
}

export function initTransactions({ selectedMonth, onChanged }) {
  const filters = document.querySelector('#transaction-filters');
  const rows = document.querySelector('#transaction-rows');
  const recentRows = document.querySelector('#recent-rows');
  const feedback = document.querySelector('#transaction-feedback');
  const count = document.querySelector('#transaction-count');
  const recordDialog = document.querySelector('#record-dialog');
  const form = document.querySelector('#record-form');
  const recordError = document.querySelector('#record-error');
  const duplicateConfirmation = document.querySelector('#confirm-duplicate');
  const save = document.querySelector('#save-record');
  const resetSuggestion = initCategorySuggestion(form, recordDialog);
  const deleteDialog = document.querySelector('#delete-dialog');
  const deleteError = document.querySelector('#delete-error');
  const deleteButton = document.querySelector('#delete-record');
  let recordId;
  let deleteId;
  let listController;
  let recentController;
  let searchDelay;

  function openEditor(transaction) {
    recordId = transaction?.id;
    document.querySelector('#record-title').textContent = recordId ? 'Edit transaction' : 'Add transaction';
    form.reset();
    duplicateConfirmation.hidden = true;
    showFeedback(recordError, '');
    const values = transaction ? {
      ...transaction, amount: (transaction.amount_paise / 100).toFixed(2),
    } : { transaction_type: 'expense' };
    populateFields(document.querySelector('#record-fields'), values);
    resetSuggestion(transaction);
    recordDialog.showModal();
    form.elements.description.focus();
  }

  function confirmDelete(transaction) {
    deleteId = transaction.id;
    document.querySelector('#delete-description').textContent =
      'Delete “' + transaction.description + '” (' + currency.format(transaction.amount_paise / 100) + ')?';
    showFeedback(deleteError, '');
    deleteDialog.showModal();
  }

  function renderTransactions(transactions) {
    rows.replaceChildren();
    count.textContent = transactions.length === 1 ? '1 transaction' : transactions.length + ' transactions';
    if (!transactions.length) {
      const filtered = [...new FormData(filters)].some(([key, value]) => key !== 'sort' && value);
      setTableMessage(rows, 6, filtered ? 'No transactions match these filters.' : 'No transactions yet. Add a record or import a CSV.');
      return;
    }

    for (const transaction of transactions) {
      const row = rows.insertRow();
      const description = addCell(row, transaction.description, 'transaction-description');
      const meta = document.createElement('small');
      meta.textContent = '#' + transaction.id + ' · ' + (transaction.source === 'csv' ? 'CSV import' : 'Manual');
      description.append(meta);
      for (const warning of transaction.warnings) {
        const pill = document.createElement('small');
        pill.className = 'review-tag';
        pill.textContent = warningText(warning);
        description.append(pill);
      }

      addCell(row, transaction.transaction_date);
      addCell(row, typeNames[transaction.transaction_type]);
      addCell(row, transaction.category ?? 'Unresolved');
      addCell(row, currency.format(transaction.amount_paise / 100), 'number-cell');
      const actions = addCell(row, '');
      const group = document.createElement('div');
      group.className = 'row-actions';
      for (const [label, action] of [['Edit', openEditor], ['Delete', confirmDelete]]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'row-button';
        button.textContent = label;
        button.setAttribute('aria-label', label + ' ' + transaction.description + ' (#' + transaction.id + ')');
        button.addEventListener('click', () => action(transaction));
        group.append(button);
      }
      actions.append(group);
    }
  }

  async function refreshList() {
    clearTimeout(searchDelay);
    listController?.abort();
    const controller = new AbortController();
    listController = controller;
    const params = new URLSearchParams([...new FormData(filters)].filter(([, value]) => value));
    rows.setAttribute('aria-busy', 'true');
    setTableMessage(rows, 6, 'Loading transactions…');
    count.textContent = '';
    try {
      const { transactions } = await transactionRequest('?' + params, 'GET', undefined, controller.signal);
      if (!controller.signal.aborted) renderTransactions(transactions);
    } catch (error) {
      if (!controller.signal.aborted) setTableMessage(rows, 6, 'Could not load transactions. ' + error.message);
    } finally {
      if (!controller.signal.aborted) rows.removeAttribute('aria-busy');
    }
  }

  async function refreshRecent() {
    recentController?.abort();
    const controller = new AbortController();
    recentController = controller;
    try {
      const query = new URLSearchParams({ limit: '5', month: selectedMonth() });
      setTableMessage(recentRows, 4, 'Loading transactions…');
      const { transactions } = await transactionRequest('?' + query, 'GET', undefined, controller.signal);
      if (controller.signal.aborted) return;
      recentRows.replaceChildren();
      if (!transactions.length) setTableMessage(recentRows, 4, 'No transactions available.');
      for (const transaction of transactions) {
        const row = recentRows.insertRow();
        addCell(row, transaction.description, 'transaction-description');
        addCell(row, transaction.transaction_date);
        addCell(row, transaction.category ?? 'Unresolved');
        addCell(row, currency.format(transaction.amount_paise / 100), 'number-cell');
      }
    } catch {
      if (!controller.signal.aborted) setTableMessage(recentRows, 4, 'Could not load recent transactions.');
    }
  }

  function refresh() {
    return Promise.all([refreshList(), refreshRecent()]);
  }

  async function refreshAfterWrite() {
    await Promise.all([refresh(), onChanged()]);
  }

  document.querySelector('#add-transaction').addEventListener('click', () => openEditor());
  filters.addEventListener('submit', (event) => {
    event.preventDefault();
    refreshList();
  });
  filters.addEventListener('change', refreshList);
  filters.addEventListener('input', (event) => {
    if (event.target.name !== 'search') return;
    clearTimeout(searchDelay);
    searchDelay = setTimeout(refreshList, 240);
  });
  filters.addEventListener('reset', () => setTimeout(refreshList, 0));

  form.addEventListener('input', (event) => {
    if (event.target.name === 'confirm_duplicate') return;
    duplicateConfirmation.hidden = true;
    form.elements.confirm_duplicate.checked = false;
    fieldErrors(form);
    showFeedback(recordError, '');
  });

  form.addEventListener('submit', async (event) => {
    if (event.submitter?.formMethod === 'dialog') return;
    event.preventDefault();
    if (save.disabled) return;
    save.disabled = true;
    const data = readFields(form);
    fieldErrors(form);
    showFeedback(recordError, '');
    try {
      await transactionRequest(recordId ? '/' + recordId : '', recordId ? 'PUT' : 'POST', data);
      recordDialog.close();
      showFeedback(feedback, recordId ? 'Transaction updated.' : 'Transaction added.', 'success');
      await refreshAfterWrite();
    } catch (error) {
      const errors = error.details?.fields ?? {};
      fieldErrors(form, errors);
      const duplicate = error.details?.warnings?.find(({ code }) => code === 'potential_duplicate');
      duplicateConfirmation.hidden = !duplicate;
      showFeedback(recordError, duplicate ? warningText(duplicate) : [error.message, ...Object.values(errors)].join(' '), 'error');
      if (duplicate) form.elements.confirm_duplicate.focus();
      else if (Object.keys(errors).length) form.elements[Object.keys(errors)[0]]?.focus();
    } finally {
      save.disabled = false;
    }
  });

  document.querySelector('#delete-form').addEventListener('submit', async (event) => {
    if (event.submitter?.formMethod === 'dialog') return;
    event.preventDefault();
    if (deleteButton.disabled) return;
    deleteButton.disabled = true;
    showFeedback(deleteError, '');
    try {
      await transactionRequest('/' + deleteId, 'DELETE');
      deleteDialog.close();
      rows.closest('[role="region"]').focus({ preventScroll: true });
      showFeedback(feedback, 'Transaction deleted.', 'success');
      await refreshAfterWrite();
    } catch (error) {
      showFeedback(deleteError, error.message, 'error');
    } finally {
      deleteButton.disabled = false;
    }
  });

  for (const [dialog, button] of [[recordDialog, save], [deleteDialog, deleteButton]]) {
    dialog.addEventListener('cancel', (event) => {
      if (button.disabled) event.preventDefault();
    });
    dialog.querySelector('[formmethod="dialog"]').addEventListener('click', (event) => {
      if (button.disabled) event.preventDefault();
    });
  }

  refresh();
  return {
    refreshRecent,
    refreshAfterWrite,
    reviewMonth(month) {
      filters.reset();
      clearTimeout(searchDelay);
      filters.elements.month.value = month;
    },
  };
}
