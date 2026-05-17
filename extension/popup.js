const API_BASE = 'http://localhost:3000';
const WATCH_URL_PATTERN = /^https:\/\/(www\.)?youtube\.com\/watch/;

const statusEl = document.getElementById('status');
const languageListEl = document.getElementById('language-list');

let activeTabId = null;
let activeTabUrl = null;
let checkboxes = [];

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle('error', isError);
}

function getSelectedLanguages() {
  return checkboxes
    .filter((cb) => cb.checked)
    .map((cb) => cb.dataset.lang);
}

function applyCheckboxState(languages) {
  const active = new Set(languages || []);
  for (const cb of checkboxes) {
    cb.checked = active.has(cb.dataset.lang);
  }
}

function sendToContent(message) {
  return new Promise((resolve, reject) => {
    if (!activeTabId) {
      reject(new Error('No active tab'));
      return;
    }

    chrome.tabs.sendMessage(activeTabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

function formatLanguageLabel(lang) {
  let suffix = '';
  if (lang.isTranslation) {
    suffix = ' · translation';
  } else if (lang.isGenerated) {
    suffix = ' · auto-generated';
  }

  return `${lang.name} (${lang.code})${suffix}`;
}

function renderLanguageOptions(languages) {
  languageListEl.textContent = '';

  if (!languages.length) {
    languageListEl.textContent = 'No captions available for this video.';
    checkboxes = [];
    return;
  }

  const fragment = document.createDocumentFragment();

  for (const lang of languages) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.lang = lang.code;

    const text = document.createElement('span');
    text.textContent = formatLanguageLabel(lang);

    label.appendChild(input);
    label.appendChild(text);
    fragment.appendChild(label);
  }

  languageListEl.appendChild(fragment);
  checkboxes = [...languageListEl.querySelectorAll('input[data-lang]')];

  for (const cb of checkboxes) {
    cb.addEventListener('change', () => {
      syncLanguagesToContent();
    });
  }
}

async function fetchAvailableLanguages(pageUrl) {
  const res = await fetch(
    `${API_BASE}/transcript/languages?url=${encodeURIComponent(pageUrl)}`,
  );

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Failed to load languages (HTTP ${res.status})`);
  }

  return res.json();
}

async function syncLanguagesToContent() {
  if (!activeTabId || !WATCH_URL_PATTERN.test(activeTabUrl || '')) {
    return;
  }

  try {
    await sendToContent({
      type: 'SET_LANGUAGES',
      languages: getSelectedLanguages(),
      pageUrl: activeTabUrl,
    });
    setStatus('Languages updated.');
  } catch (err) {
    setStatus(err.message || 'Could not reach content script.', true);
  }
}

async function restoreStateFromContent() {
  try {
    const state = await sendToContent({ type: 'GET_STATE' });
    if (state?.activeLanguages) {
      applyCheckboxState(state.activeLanguages);
    }
  } catch {
    // content script may not be ready yet
  }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab?.id) {
    setStatus('No active tab found.', true);
    return;
  }

  activeTabId = tab.id;
  activeTabUrl = tab.url || '';

  if (!WATCH_URL_PATTERN.test(activeTabUrl)) {
    setStatus('Open a YouTube watch page to use captions.', true);
    return;
  }

  setStatus('Loading available caption languages…');

  try {
    const data = await fetchAvailableLanguages(activeTabUrl);
    renderLanguageOptions(data.languages || []);
    await restoreStateFromContent();
    setStatus(
      data.languages?.length
        ? 'Ready. Toggle languages to show captions.'
        : 'No captions found for this video.',
    );
  } catch (err) {
    renderLanguageOptions([]);
    setStatus(err.message || 'Could not load languages. Is the API running?', true);
  }
}

document.addEventListener('DOMContentLoaded', init);
