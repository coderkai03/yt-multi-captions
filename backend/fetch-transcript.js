#!/usr/bin/env node

const { getTranscript } = require('./lib/transcript');

function parseArgs(argv) {
  const args = argv.slice(2);
  let url = null;
  let lang = undefined;
  let json = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--lang' || arg === '-l') {
      lang = args[++i];
      if (!lang) {
        throw new Error('Missing value for --lang');
      }
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--help' || arg === '-h') {
      return { help: true };
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!url) {
      url = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  return { url, lang, json };
}

function printHelp() {
  console.log(`Usage: node fetch-transcript.js <youtube-url> [options]

Options:
  -l, --lang <code>   Preferred caption language (e.g. en)
  --json              Log raw segment objects instead of plain text
  -h, --help          Show this help

Examples:
  node fetch-transcript.js "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  node fetch-transcript.js dQw4w9WgXcQ --lang en
`);
}

async function main() {
  const { url, lang, json, help } = parseArgs(process.argv);

  if (help) {
    printHelp();
    return;
  }

  if (!url) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const { segments, text, segmentCount } = await getTranscript(url, { lang });

  if (json) {
    console.log(JSON.stringify({ url, lang: lang ?? null, segments, text, segmentCount }, null, 2));
    return;
  }

  console.log(text);
  console.error(`\n--- ${segmentCount} segments ---`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
