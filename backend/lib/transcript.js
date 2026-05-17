let kitPromise;
const listCache = new Map();

async function getKit() {
  if (!kitPromise) {
    kitPromise = import('yt-caption-kit').then(({ YtCaptionKit }) => new YtCaptionKit());
  }
  return kitPromise;
}

function extractVideoId(url) {
  if (!url || typeof url !== 'string') {
    const err = new Error('url is required');
    err.statusCode = 400;
    throw err;
  }

  const trimmed = url.trim();

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname === 'youtu.be') {
      const id = parsed.pathname.replace(/^\//, '').split('/')[0];
      if (id) {
        return id;
      }
    }
    const fromQuery = parsed.searchParams.get('v');
    if (fromQuery) {
      return fromQuery;
    }
  } catch {
    // fall through for bare video ids
  }

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  const err = new Error('Invalid YouTube URL or video id');
  err.statusCode = 400;
  throw err;
}

function mapError(err) {
  const name = err?.name ?? '';
  if (name === 'InvalidVideoId') {
    const e = new Error(err.message || 'Invalid YouTube URL');
    e.statusCode = 400;
    return e;
  }
  if (name === 'NoTranscriptFound' || name === 'TranscriptsDisabled') {
    const e = new Error(err.message || 'No transcript available for this language');
    e.statusCode = 404;
    return e;
  }
  if (name === 'VideoUnavailable' || name === 'VideoUnplayable') {
    const e = new Error(err.message || 'Video unavailable');
    e.statusCode = 404;
    return e;
  }
  if (name === 'IpBlocked' || name === 'RequestBlocked') {
    const e = new Error('YouTube rate-limited this request. Wait a moment and try again.');
    e.statusCode = 429;
    return e;
  }
  return err;
}

function segmentsFromFetched(fetched) {
  return fetched.toRawData().map((snippet) => ({
    text: snippet.text,
    start: snippet.start,
    duration: snippet.duration,
  }));
}

async function getTranscriptList(url) {
  const videoId = extractVideoId(url);
  if (listCache.has(videoId)) {
    return listCache.get(videoId);
  }
  const kit = await getKit();
  const list = await kit.list(videoId);
  listCache.set(videoId, list);
  return list;
}

async function fetchTranscriptForLang(list, lang) {
  try {
    const transcript = list.findTranscript([lang]);
    return segmentsFromFetched(await transcript.fetch());
  } catch (err) {
    if (err?.name !== 'NoTranscriptFound') {
      throw err;
    }
  }

  for (const transcript of list) {
    if (transcript.isTranslatable && transcript.translationLanguagesByCode.has(lang)) {
      return segmentsFromFetched(await transcript.translate(lang).fetch());
    }
  }

  const notFound = new Error(`No transcript available for language "${lang}"`);
  notFound.name = 'NoTranscriptFound';
  throw notFound;
}

async function getTranscript(url, { lang } = {}) {
  try {
    const list = await getTranscriptList(url);
    const segments = lang
      ? await fetchTranscriptForLang(list, lang)
      : await fetchTranscriptForLang(list, 'en');

    const text = segments.map((s) => JSON.stringify(s, null, 2)).join('\n');

    return { segments, text, segmentCount: segments.length };
  } catch (err) {
    throw mapError(err);
  }
}

async function listLanguages(url) {
  try {
    const videoId = extractVideoId(url);
    const list = await getTranscriptList(url);
    const seen = new Set();
    const languages = [];

    for (const transcript of list.manuallyCreatedTranscripts.values()) {
      seen.add(transcript.languageCode);
      languages.push({
        code: transcript.languageCode,
        name: transcript.language,
        isGenerated: false,
        isTranslation: false,
      });
    }

    for (const transcript of list.generatedTranscripts.values()) {
      if (seen.has(transcript.languageCode)) {
        continue;
      }
      seen.add(transcript.languageCode);
      languages.push({
        code: transcript.languageCode,
        name: transcript.language,
        isGenerated: true,
        isTranslation: false,
      });
    }

    for (const translation of list.translationLanguages) {
      if (seen.has(translation.languageCode)) {
        continue;
      }
      seen.add(translation.languageCode);
      languages.push({
        code: translation.languageCode,
        name: translation.language,
        isGenerated: true,
        isTranslation: true,
      });
    }

    languages.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    return { videoId, languages };
  } catch (err) {
    throw mapError(err);
  }
}

module.exports = { getTranscript, listLanguages, extractVideoId };
