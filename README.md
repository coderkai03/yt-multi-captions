# YouTube Multi-Language Captions

A local transcript API plus a Chrome extension (Manifest V3) that shows **synchronized subtitles in multiple languages** directly below the YouTube player on watch pages.

Languages come from each video’s real caption metadata (manual, auto-generated, and translation tracks). Captions update with playback and recover after seeks.

## How it works

```text
┌─────────────────┐     ┌──────────────────────┐     ┌─────────────────┐
│  Chrome popup   │     │  Background worker   │     │  Express API    │
│  (languages UI) │────▶│  (proxies API calls) │────▶│  localhost:3000 │
└─────────────────┘     └──────────────────────┘     └────────┬────────┘
         │                          ▲                           │
         │                          │                           ▼
         ▼                          │                  ┌─────────────────┐
┌─────────────────┐                │                  │  yt-caption-kit │
│  content.js     │────────────────┘                  │  (YouTube)      │
│  sync + overlay │                                     └─────────────────┘
└─────────────────┘
```

The content script cannot call `http://localhost` from an `https://youtube.com` page (mixed content). The background service worker fetches transcripts instead; the content script handles DOM injection and sync.

## Requirements

- **Node.js** 18+
- **Google Chrome** (or Chromium) for the extension

## Quick start

### 1. Install dependencies

```bash
cd backend
npm install
```

Or from the repo root (delegates to `backend/`):

```bash
npm install --prefix backend
```

### 2. Start the API server

From the repo root:

```bash
npm start
```

Or from `backend/`:

```bash
cd backend
npm start
```

The server listens on **http://localhost:3000** by default. Use another port with:

```bash
PORT=3001 npm start
```

If you change the port, update `API_BASE` in `extension/background.js` and `extension/popup.js` to match.

Verify the server:

```bash
curl http://localhost:3000/health
```

### 3. Load the Chrome extension

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select the `extension/` folder in this repo

### 4. Use on YouTube

1. Open any **watch** URL (`https://www.youtube.com/watch?v=...`)
2. Click the extension icon
3. Check one or more languages from the list (loaded from that video’s captions)
4. Captions appear below the player and follow the video timeline

Reload the extension after code changes. Refresh the YouTube tab if the content script was injected before the extension updated.

## Project structure

```text
vh26-yt/
├── backend/
│   ├── server.js              # Express API + CORS for YouTube
│   ├── lib/transcript.js      # Transcript fetch + language listing (yt-caption-kit)
│   ├── fetch-transcript.js    # CLI for testing transcripts
│   └── package.json
├── extension/
│   ├── manifest.json
│   ├── background.js          # API proxy (avoids mixed content)
│   ├── content.js             # Caption UI, sync engine, SPA navigation
│   ├── popup.html
│   └── popup.js
└── package.json               # Root scripts delegate to backend/
```

## API reference

Base URL: `http://localhost:3000`

| Method | Path | Query | Description |
|--------|------|-------|-------------|
| `GET` | `/health` | — | Health check |
| `GET` | `/transcript` | `url`, `lang` | Transcript segments for a language |
| `GET` | `/transcript/languages` | `url` | Available caption languages for a video |

### `GET /transcript`

**Example**

```http
GET /transcript?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ&lang=en
```

**Response**

```json
{
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "lang": "en",
  "segments": [
    { "text": "Never gonna give you up", "start": 21.0, "duration": 2.4 }
  ],
  "text": "...",
  "segmentCount": 61
}
```

`start` and `duration` are in **seconds**.

### `GET /transcript/languages`

**Example**

```http
GET /transcript/languages?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ
```

**Response**

```json
{
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "videoId": "dQw4w9WgXcQ",
  "languages": [
    {
      "code": "en",
      "name": "English",
      "isGenerated": false,
      "isTranslation": false
    },
    {
      "code": "es",
      "name": "Spanish",
      "isGenerated": true,
      "isTranslation": false
    }
  ]
}
```

## CLI

Fetch a transcript from the terminal:

```bash
npm run transcript -- "https://www.youtube.com/watch?v=dQw4w9WgXcQ" --lang en
npm run transcript -- "https://www.youtube.com/watch?v=dQw4w9WgXcQ" --lang en --json
```

## Extension details

- **Sync engine:** Index pointers per language with binary-search repositioning on seeks (>1s jump), plus `timeupdate` and `requestAnimationFrame` driven updates.
- **SPA support:** Listens for `yt-navigate-finish` to reset state when navigating between videos without a full page load.
- **DOM:** Injects `#multi-lang-captions-root` under `#below` when available.

## Troubleshooting

### Server exits immediately or port in use

Another process may be bound to port 3000:

```powershell
netstat -ano | findstr :3000
taskkill /PID <pid> /F
npm start
```

The terminal should stay open with `Transcript API listening on http://localhost:3000`.

### Languages load but captions never appear

- Confirm `npm start` is running and `http://localhost:3000/health` returns `{"ok":true}`.
- Reload the extension and refresh the YouTube tab.
- Open DevTools on the watch page and check for `[multi-lang-captions]` warnings in the console.

### Transcript fetch fails / rate limited

YouTube may block or throttle repeated requests. Wait a minute and try fewer languages at once. The server caches caption track lists per video to reduce duplicate calls.

### Changed API port

Update `API_BASE` in:

- `extension/background.js`
- `extension/popup.js`

## License

ISC
