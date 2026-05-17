(function () {
  'use strict';

  const SEEK_THRESHOLD_SEC = 1;
  const ROOT_ID = 'multi-lang-captions-root';
  const STYLE_ID = 'multi-lang-captions-style';

  window.loadedTranscripts = {};

  function langLabel(code) {
    return String(code || '').toUpperCase();
  }

  function apiGet(path, params) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: 'API_GET', path, params }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response?.ok) {
          const msg =
            response?.body?.error ||
            response?.error ||
            `Request failed (HTTP ${response?.status || 'unknown'})`;
          reject(new Error(msg));
          return;
        }
        resolve(response.body);
      });
    });
  }

  let activeLanguages = [];
  const pointers = {};
  const pendingFetches = new Set();

  let lastTime = 0;
  let lastRenderedText = '';
  let rafId = 0;
  let currentVideoId = null;
  let captionRoot = null;
  let boundVideo = null;

  function getVideoId() {
    return new URLSearchParams(location.search).get('v');
  }

  function normalizeSegments(raw) {
    const list = Array.isArray(raw) ? raw : raw?.segments;
    if (!Array.isArray(list)) {
      return [];
    }

    const segments = list
      .map((seg) => {
        const rawStart = seg.start ?? seg.offset ?? 0;
        const rawDur = seg.duration ?? 0;
        const offsetOnly = seg.start === undefined && seg.offset !== undefined;
        const scale = offsetOnly && rawStart > 500 ? 1000 : 1;

        return {
          text: String(seg.text ?? '').trim(),
          start: rawStart / scale,
          duration: rawDur / scale,
        };
      })
      .filter((seg) => seg.text.length > 0)
      .sort((a, b) => a.start - b.start);

    return segments;
  }

  function findIndexByTime(segments, time) {
    if (!segments.length) {
      return 0;
    }

    let lo = 0;
    let hi = segments.length - 1;
    let result = 0;

    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (segments[mid].start <= time) {
        result = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    return result;
  }

  function stepPointer(segments, index, time) {
    if (!segments.length) {
      return 0;
    }

    let i = Math.max(0, Math.min(index, segments.length - 1));

    while (i + 1 < segments.length && segments[i + 1].start <= time) {
      i += 1;
    }

    while (i > 0 && segments[i].start > time) {
      i -= 1;
    }

    return i;
  }

  function getPlayerVideo() {
    const player = document.querySelector('#movie_player');
    if (player) {
      const video = player.querySelector('video');
      if (video) {
        return video;
      }
    }

    const flexy = document.querySelector('ytd-watch-flexy');
    if (flexy) {
      const video = flexy.querySelector('video');
      if (video) {
        return video;
      }
    }

    return (
      document.querySelector('video.html5-main-video') ||
      document.querySelector('#movie_player video')
    );
  }

  function bindVideo(video) {
    if (!video || boundVideo === video) {
      return;
    }

    if (boundVideo) {
      boundVideo.removeEventListener('timeupdate', onVideoTimeUpdate);
    }

    boundVideo = video;
    boundVideo.addEventListener('timeupdate', onVideoTimeUpdate);
  }

  function unbindVideo() {
    if (boundVideo) {
      boundVideo.removeEventListener('timeupdate', onVideoTimeUpdate);
      boundVideo = null;
    }
  }

  function syncToTime(time) {
    const seeked = Math.abs(time - lastTime) > SEEK_THRESHOLD_SEC;

    for (const lang of activeLanguages) {
      const segments = window.loadedTranscripts[lang];
      if (!segments?.length) {
        continue;
      }

      if (seeked) {
        pointers[lang] = findIndexByTime(segments, time);
      } else {
        pointers[lang] = stepPointer(segments, pointers[lang] ?? 0, time);
      }
    }

    lastTime = time;
    updateCaptionDom(buildDisplayText());
  }

  function onVideoTimeUpdate() {
    if (!boundVideo || activeLanguages.length === 0) {
      return;
    }
    syncToTime(boundVideo.currentTime);
  }

  function buildDisplayText() {
    const lines = [];

    for (const lang of activeLanguages) {
      const segments = window.loadedTranscripts[lang];
      if (!segments) {
        if (pendingFetches.has(lang)) {
          lines.push(`${langLabel(lang)}: …`);
        }
        continue;
      }

      if (!segments.length) {
        continue;
      }

      const index = pointers[lang] ?? 0;
      const i = Math.max(0, Math.min(index, segments.length - 1));
      const seg = segments[i];
      if (seg?.text) {
        lines.push(`${langLabel(lang)}: ${seg.text}`);
      }
    }

    return lines.join('\n');
  }

  function updateCaptionDom(text) {
    if (!captionRoot) {
      return;
    }

    if (text === lastRenderedText) {
      return;
    }

    lastRenderedText = text;
    captionRoot.textContent = text;
    captionRoot.dataset.loading = pendingFetches.size > 0 ? 'true' : 'false';
  }

  function syncFrame() {
    rafId = 0;

    if (activeLanguages.length === 0) {
      return;
    }

    const video = getPlayerVideo();
    if (!video) {
      rafId = requestAnimationFrame(syncFrame);
      return;
    }

    bindVideo(video);
    syncToTime(video.currentTime);
    rafId = requestAnimationFrame(syncFrame);
  }

  function startSyncLoop() {
    if (rafId) {
      return;
    }

    const video = getPlayerVideo();
    if (video) {
      bindVideo(video);
      lastTime = video.currentTime;
    } else {
      lastTime = 0;
    }

    rafId = requestAnimationFrame(syncFrame);
  }

  function stopSyncLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    unbindVideo();
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${ROOT_ID} {
        box-sizing: border-box;
        width: 100%;
        margin: 12px 0 16px;
        padding: 14px 18px;
        background: #0f0f0f;
        color: #ffffff;
        font-family: "YouTube Noto", Roboto, Arial, sans-serif;
        font-size: 2rem;
        font-weight: 500;
        line-height: 1.45;
        white-space: pre-wrap;
        border-radius: 8px;
        border: 1px solid #272727;
        min-height: 2.5rem;
      }

      #${ROOT_ID}[data-loading="true"] {
        opacity: 0.85;
      }

      #${ROOT_ID}:empty::before {
        content: "Select languages in the extension popup to show captions.";
        color: #888;
        font-size: 1.25rem;
      }
    `;
    document.head.appendChild(style);
  }

  function findMountParent() {
    return (
      document.querySelector('#below') ||
      document.querySelector('#columns') ||
      document.querySelector('#primary') ||
      document.querySelector('#player')
    );
  }

  function ensureCaptionRoot() {
    const existing = document.getElementById(ROOT_ID);
    if (existing) {
      captionRoot = existing;
      return captionRoot;
    }

    const parent = findMountParent();
    if (!parent) {
      return null;
    }

    injectStyles();

    captionRoot = document.createElement('div');
    captionRoot.id = ROOT_ID;
    captionRoot.setAttribute('role', 'region');
    captionRoot.setAttribute('aria-label', 'Multi-language captions');

    if (parent.id === 'below') {
      parent.insertBefore(captionRoot, parent.firstChild);
    } else {
      parent.appendChild(captionRoot);
    }

    return captionRoot;
  }

  function resetUI() {
    stopSyncLoop();
    lastRenderedText = '';

    const root = document.getElementById(ROOT_ID);
    if (root) {
      root.remove();
    }

    const style = document.getElementById(STYLE_ID);
    if (style) {
      style.remove();
    }

    captionRoot = null;
  }

  async function ensureTranscript(lang, pageUrl) {
    if (window.loadedTranscripts[lang]) {
      return window.loadedTranscripts[lang];
    }

    if (pendingFetches.has(lang)) {
      return null;
    }

    pendingFetches.add(lang);
    updateCaptionDom(buildDisplayText());

    try {
      const data = await apiGet('/transcript', { url: pageUrl, lang });
      const segments = normalizeSegments(data);
      if (!segments.length) {
        console.warn(`[multi-lang-captions] Empty transcript for ${lang}`);
        return null;
      }
      window.loadedTranscripts[lang] = segments;
      return segments;
    } catch (err) {
      console.warn(`[multi-lang-captions] Failed to load ${lang}:`, err.message);
      return null;
    } finally {
      pendingFetches.delete(lang);
      updateCaptionDom(buildDisplayText());
    }
  }

  async function setActiveLanguages(langs, pageUrl) {
    const url = pageUrl || location.href;
    const unique = [...new Set(langs)].filter(Boolean);
    const prev = new Set(activeLanguages);
    const next = new Set(unique);

    activeLanguages = unique;

    for (const lang of prev) {
      if (!next.has(lang)) {
        delete pointers[lang];
      }
    }

    if (activeLanguages.length === 0) {
      stopSyncLoop();
      lastRenderedText = '';
      if (captionRoot) {
        captionRoot.textContent = '';
      }
      return;
    }

    ensureCaptionRoot();

    const fetchPromises = [];

    for (const lang of activeLanguages) {
      if (!(lang in pointers)) {
        pointers[lang] = 0;
      }

      if (!window.loadedTranscripts[lang]) {
        fetchPromises.push(
          ensureTranscript(lang, url).then((segments) => {
            if (segments?.length) {
              const video = getPlayerVideo();
              if (video) {
                bindVideo(video);
                const t = video.currentTime;
                pointers[lang] = findIndexByTime(segments, t);
                lastTime = t;
              }
            }
          }),
        );
      }
    }

    await Promise.all(fetchPromises);

    startSyncLoop();

    const video = getPlayerVideo();
    if (video) {
      syncToTime(video.currentTime);
    }
  }

  function handleNavigation() {
    const videoId = getVideoId();
    if (videoId === currentVideoId) {
      return;
    }

    currentVideoId = videoId;

    stopSyncLoop();
    window.loadedTranscripts = {};
    Object.keys(pointers).forEach((key) => delete pointers[key]);
    lastTime = 0;
    lastRenderedText = '';
    pendingFetches.clear();

    resetUI();

    const savedLanguages = [...activeLanguages];

    requestAnimationFrame(() => {
      ensureCaptionRoot();

      if (savedLanguages.length > 0) {
        setActiveLanguages(savedLanguages, location.href);
      }
    });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'GET_STATE') {
      sendResponse({
        activeLanguages: [...activeLanguages],
        videoId: getVideoId(),
      });
      return false;
    }

    if (msg.type === 'SET_LANGUAGES') {
      setActiveLanguages(msg.languages || [], msg.pageUrl || location.href)
        .then(() => sendResponse({ ok: true }))
        .catch((err) => {
          console.warn('[multi-lang-captions] setActiveLanguages failed:', err);
          sendResponse({ ok: false });
        });
      return true;
    }

    return false;
  });

  function boot() {
    currentVideoId = getVideoId();

    const tryMount = () => {
      if (ensureCaptionRoot()) {
        return;
      }
      requestAnimationFrame(tryMount);
    };

    tryMount();

    document.addEventListener('yt-navigate-finish', handleNavigation);
  }

  boot();
})();
