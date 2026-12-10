import { initReports } from './reports.js';
import { initAssistant } from './ai.js';
import { initBudget } from './budget.js';
import { initTransactions } from './transactions.js';
import { initCSVImport } from './csv-import.js';

const nav = document.querySelector('#workspace-nav');
const navToggle = document.querySelector('.nav-toggle');
const navigationLinks = [...nav.querySelectorAll('a')];
const locationLabel = document.querySelector('#location');

function updateNavigation() {
  const active = navigationLinks.find((link) => link.hash === window.location.hash) ?? navigationLinks[0];
  for (const link of navigationLinks) {
    link.removeAttribute('aria-current');
  }
  active.setAttribute('aria-current', 'location');
  locationLabel.textContent = active.textContent.trim().replace(active.firstElementChild.textContent, '').trim();
}

function closeMenu() {
  navToggle.setAttribute('aria-expanded', 'false');
}

navToggle.hidden = false;
navToggle.addEventListener('click', () => {
  const isOpen = navToggle.getAttribute('aria-expanded') === 'true';
  navToggle.setAttribute('aria-expanded', String(!isOpen));
});

for (const link of navigationLinks) {
  link.addEventListener('click', closeMenu);
}

for (const button of nav.querySelectorAll('[data-dialog]')) {
  button.addEventListener('click', () => {
    const menuWasOpen = navToggle.getAttribute('aria-expanded') === 'true';
    const dialog = document.getElementById(button.dataset.dialog);
    closeMenu();
    dialog.showModal();
    if (menuWasOpen) {
      dialog.addEventListener('close', () => navToggle.focus(), { once: true });
    }
  });
}

window.addEventListener('hashchange', updateNavigation);
updateNavigation();

async function checkConnection() {
  const connection = document.querySelector('#connection');
  const text = document.querySelector('#connection-text');
  try {
    const response = await fetch('/api/health', { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Health check failed');
    const health = await response.json();
    if (health.status !== 'ok' || health.database !== 'ready') throw new Error('Service unavailable');
    connection.dataset.state = 'ready';
    text.textContent = 'Local workspace online';
  } catch {
    connection.dataset.state = 'unavailable';
    text.textContent = 'Local workspace unavailable';
  }
}

checkConnection();

const budget = initBudget({
  onMonthChange: () => {
    transactions.refreshRecent();
    assistant.syncContext();
    reports.syncMonth();
  },
  onReview: (month) => transactions.reviewMonth(month),
  onDataChange: () => reports.invalidate(),
});
const transactions = initTransactions({
  selectedMonth: budget.selectedMonth,
  onChanged: () => {
    reports.invalidate();
    return budget.refresh();
  },
});
const assistant = initAssistant(budget.selectedMonth);
const reports = initReports(budget.selectedMonth);
initCSVImport(transactions.refreshAfterWrite);
