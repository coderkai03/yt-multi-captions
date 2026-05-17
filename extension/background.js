const API_BASE = 'http://localhost:3000';

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== 'API_GET') {
    return false;
  }

  const { path, params = {} } = message;
  const query = new URLSearchParams(params).toString();
  const url = `${API_BASE}${path}${query ? `?${query}` : ''}`;

  fetch(url)
    .then(async (res) => {
      let body = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      sendResponse({ ok: res.ok, status: res.status, body });
    })
    .catch((err) => {
      sendResponse({ ok: false, status: 0, error: err.message });
    });

  return true;
});
