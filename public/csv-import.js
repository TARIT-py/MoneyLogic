import { showFeedback } from './http.js';
import { populateFields, readFields, transactionRequest, warningText } from './transactions.js';

const maximumBytes = 512 * 1024;

function draftsOf(rows) {
  return rows.map(({ line, included, columnMismatch, extraColumns, values }) => ({
    line, included, columnMismatch, extraColumns, values,
  }));
}

export function initCSVImport(refreshTransactions) {
  const dialog = document.querySelector('#import-dialog');
  const editor = document.querySelector('#import-edit-dialog');
  const uploadForm = document.querySelector('#csv-form');
  const upload = document.querySelector('#csv-file');
  const previewButton = document.querySelector('#preview-file');
  const rowsElement = document.querySelector('#preview-rows');
  const review = document.querySelector('#import-review');
  const summary = document.querySelector('#preview-summary');
  const feedback = document.querySelector('#import-feedback');
  const exclude = document.querySelector('#exclude-invalid');
  const commit = document.querySelector('#commit-import');
  const close = document.querySelector('#close-import');
  const editorForm = document.querySelector('#import-edit-form');
  let preview;
  let editingLine;
  let busy = false;

  function render() {
    review.hidden = !preview;
    previewButton.disabled = busy;
    close.disabled = busy;
    upload.disabled = busy;
    rowsElement.replaceChildren();
    commit.disabled = busy || !preview || !preview.summary.ready || Boolean(preview.summary.invalid);
    if (!preview) return;

    const { ready, invalid, excluded, flagged } = preview.summary;
    summary.textContent = ready + ' ready · ' + invalid + ' invalid selected · ' + excluded + ' excluded · ' + flagged + ' flagged';
    exclude.disabled = busy || !invalid;

    for (const item of preview.rows) {
      const row = rowsElement.insertRow();
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = item.included;
      checkbox.disabled = busy;
      checkbox.setAttribute('aria-label', 'Include CSV line ' + item.line);
      checkbox.addEventListener('change', () => recheck(
        preview.rows.map((candidate) => candidate.line === item.line ? { ...candidate, included: checkbox.checked } : candidate),
        checkbox.getAttribute('aria-label'),
      ));
      row.insertCell().append(checkbox);
      row.insertCell().textContent = String(item.line);

      const transaction = row.insertCell();
      transaction.className = 'transaction-description';
      transaction.textContent = item.values.description || 'Missing description';
      const metadata = document.createElement('small');
      metadata.textContent = [
        item.values.transaction_date || 'Missing date',
        item.values.amount ? 'INR ' + item.values.amount : 'Missing amount',
        item.values.transaction_type.replaceAll('_', ' ') || 'Missing type',
        item.resolved_category ?? (item.values.category || 'Unresolved'),
      ].join(' · ');
      transaction.append(metadata);

      const reviewCell = row.insertCell();
      for (const message of Object.values(item.errors)) {
        const text = document.createElement('small');
        text.className = 'review-tag error-tag';
        text.textContent = message;
        reviewCell.append(text);
      }
      if (item.extraColumns.length) {
        const text = document.createElement('small');
        text.className = 'review-tag error-tag';
        text.textContent = 'Extra fields: ' + item.extraColumns.slice(0, 5).join(' · ').slice(0, 160);
        reviewCell.append(text);
      }
      for (const warning of item.warnings) {
        const text = document.createElement('small');
        text.className = 'review-tag';
        text.textContent = warningText(warning);
        reviewCell.append(text);
      }
      if (!reviewCell.childElementCount) reviewCell.textContent = item.included ? 'Ready' : 'Excluded';

      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'row-button';
      edit.textContent = 'Edit row';
      edit.disabled = busy;
      edit.setAttribute('aria-label', 'Edit CSV line ' + item.line);
      edit.addEventListener('click', () => {
        editingLine = item.line;
        document.querySelector('#import-edit-title').textContent = 'Edit CSV line ' + item.line;
        populateFields(document.querySelector('#import-edit-fields'), item.values);
        editor.showModal();
        editorForm.elements.description.focus();
      });
      row.insertCell().append(edit);
    }
  }

  async function run(message, action, focusLabel) {
    if (busy) return;
    busy = true;
    render();
    showFeedback(feedback, message);
    try {
      await action();
      return true;
    } catch (error) {
      if (error.details?.preview) preview = error.details.preview;
      showFeedback(feedback, error.message, 'error');
      return false;
    } finally {
      busy = false;
      render();
      if (focusLabel) {
        for (const control of rowsElement.querySelectorAll('[aria-label]')) {
          if (control.getAttribute('aria-label') === focusLabel) control.focus({ preventScroll: true });
        }
      }
    }
  }

  function recheck(rows, focusLabel) {
    return run('Checking rows…', async () => {
      preview = await transactionRequest('/import/preview', 'POST', { rows: draftsOf(rows) });
      showFeedback(feedback, '');
    }, focusLabel);
  }

  document.querySelector('#open-import').addEventListener('click', () => {
    uploadForm.reset();
    preview = null;
    render();
    showFeedback(feedback, '');
    dialog.showModal();
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => {
    if (busy) event.preventDefault();
  });

  uploadForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    const file = upload.files[0];
    if (!file) return;
    preview = null;
    run('Reading CSV…', async () => {
      if (file.size > maximumBytes) throw new Error('CSV files can be at most 512 KB.');
      const csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      preview = await transactionRequest('/import/preview', 'POST', { csv });
      showFeedback(feedback, '');
    });
  });

  upload.addEventListener('change', () => {
    preview = null;
    render();
    showFeedback(feedback, '');
  });

  editorForm.addEventListener('submit', (event) => {
    if (event.submitter?.formMethod === 'dialog') return;
    event.preventDefault();
    const values = readFields(editorForm);
    editor.close();
    recheck(preview.rows.map((row) => row.line === editingLine ?
      { ...row, values, columnMismatch: false, extraColumns: [] } : row), 'Edit CSV line ' + editingLine);
  });

  exclude.addEventListener('click', () => recheck(preview.rows.map((row) =>
    Object.keys(row.errors).length ? { ...row, included: false } : row)));

  commit.addEventListener('click', async () => {
    const saved = await run('Saving reviewed transactions…', async () => {
      const result = await transactionRequest('/import/commit', 'POST', {
        rows: draftsOf(preview.rows), reviewToken: preview.reviewToken,
      });
      preview = null;
      const { successful, rejected, flagged, skipped } = result.summary;
      const skippedLines = result.skipped.map(({ line }) => line).join(', ');
      const message = 'Imported: ' + successful + ' · Rejected: ' + rejected + ' · Flagged: ' + flagged + ' · Skipped: ' + skipped +
        (skippedLines ? '. Excluded CSV lines: ' + skippedLines + '.' : '.');
      showFeedback(feedback, message, 'success');
      await refreshTransactions();
    });
    if (saved) close.focus();
  });
}
