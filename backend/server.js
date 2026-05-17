const express = require('express');
const { getTranscript, listLanguages } = require('./lib/transcript');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', 'https://www.youtube.com');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

async function handleTranscript(req, res) {
  const url = req.query.url ?? req.body?.url;
  const lang = req.query.lang ?? req.body?.lang;

  try {
    const result = await getTranscript(url, { lang });
    res.json({
      url,
      lang: lang ?? null,
      ...result,
    });
  } catch (err) {
    const status = err.statusCode ?? 500;
    res.status(status).json({
      error: err.message || 'Failed to fetch transcript',
    });
  }
}

async function handleTranscriptLanguages(req, res) {
  const url = req.query.url ?? req.body?.url;

  try {
    const result = await listLanguages(url);
    res.json({ url, ...result });
  } catch (err) {
    const status = err.statusCode ?? 500;
    res.status(status).json({
      error: err.message || 'Failed to list transcript languages',
    });
  }
}

app.get('/transcript', handleTranscript);
app.post('/transcript', handleTranscript);
app.get('/transcript/languages', handleTranscriptLanguages);

app.listen(PORT, () => {
  console.log(`Transcript API listening on http://localhost:${PORT}`);
});
