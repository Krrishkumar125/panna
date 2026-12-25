# Yaad

**Read a page, say what you remember, and hear exactly what you missed.**

Yaad is a spoken recall coach for readers, built for Track 1 (Read More Books) of the Sarvam Year-End Hackathon. Most reading apps stop at highlights and summaries. Yaad covers the harder half: active recall out loud, in English, Hindi, or Hinglish, scored point by point with calibrated probabilities.

## How it works in 15 seconds

1. Pick one of 6 built-in public-domain passages (3 English, 3 Hindi), paste any chapter text, or upload a book page photo or PDF.
2. Yaad uses **Sarvam 105B** to extract 3 to 5 key points (kept hidden until after you speak) and write one open recall prompt.
3. Listen to the summary and prompt read aloud by **Bulbul v4 Flash**.
4. Explain what you remember out loud using the built-in 16 kHz WAV recorder (or type directly). **Saaras v4** transcribes in `codemix` mode using passage-specific `keyterms`.
5. **Sarvam Prism** scores each key point as `recalled`, `partial`, or `missed` with calibrated probabilities and zero generated text to parse.
6. Read the verbatim supporting quote for each point, hear missed points read back by Bulbul, answer a Socratic follow-up question, or switch languages using **Mayura v1**. Spaced-repetition cards are saved only in browser `localStorage`.

## Sarvam AI products used

All 6 Sarvam integrations run server-side in `src/sarvam.mjs` so no API key ever reaches the browser.

| Product | Model / Endpoint | Role in Yaad |
| --- | --- | --- |
| Document AI Parse | `sarvam-vision-v1` (`POST /doc-ai/v1/job/parse`, `GET /doc-ai/v1/job/{id}/status`, `GET /doc-ai/v1/job/{id}/download-url`) | Extracts Markdown from uploaded book page photos and PDF scans |
| Sarvam 105B | `sarvam-105b-conversations` (`POST /v1/chat/completions`) | Extracts key points with verbatim quotes, recall prompt, keyterms, and Socratic follow-ups |
| Bulbul | `bulbul:v4-flash` (`POST /text-to-speech`, speakers `roopa_hi_narration`, `shubh_en_audiobook`) | Speaks summaries, prompts, and missed-point feedback |
| Saaras | `saaras:v4` (`POST /speech-to-text`, `mode: "codemix"`, JSON `keyterms`) | Transcribes spoken English, Hindi, and Hinglish recall answers |
| Sarvam Prism | `sarvam-prism` (`POST /v2/systemone`, typed `score` questions) | Produces calibrated probability bars for `missed`, `partial`, and `recalled` |
| Mayura | `mayura:v1` (`POST /translate`) | Translates summaries, prompts, and recall cards between English and Hindi |

Why `sarvam-105b-conversations` instead of `sarvam-105b`? During live testing on Hindi Devanagari text, `sarvam-105b` spent 1,841 reasoning tokens (8,722 ms) before outputting JSON. `sarvam-105b-conversations` returned valid Devanagari JSON in 1,604 ms with 0 reasoning tokens, cutting latency by more than 5x and conserving credits.

## Verified results (Fri Dec 25, 2026)

### Live end-to-end smoke test (`npm run smoke:sarvam`)

Tested through the local Yaad HTTP server against Premchand's *Idgah* (`hi-IN`):

| Step | Endpoint | Model | Result | Latency |
| --- | --- | --- | --- | --- |
| Health | `GET /health` | server | `ok: true`, 6 passages loaded | <5 ms |
| UI | `GET /` | static | HTTP 200 (17,106 bytes) | <5 ms |
| Analyze | `POST /api/analyze` | `sarvam-105b-conversations` | 4 key points, 24 keyterms | 3,040 ms |
| Speech out | `POST /api/tts` | `bulbul:v4-flash` (`roopa_hi_narration`) | 235,260-byte base64 WAV | 1,685 ms |
| Speech in | `POST /api/transcribe` | `saaras:v4` | Verbatim Hindi round-trip match | 1,002 ms |
| Score | `POST /api/recall/score` | `sarvam-prism` + follow-up | 46% (`R:1 / P:1 / M:2`), Socratic follow-up generated | 369 ms (Prism) |
| Translate | `POST /api/translate` | `mayura:v1` | Hindi prompt translated to natural English | 1,235 ms |

Separately verified Document AI Parse (`POST /doc-ai/v1/job/parse`) on a 1-page English PDF: submitted HTTP 201, completed in ~1 second, downloaded output ZIP containing `page.pdf/page.md`, `page.pdf/metadata/page_001.json`, and `manifest.json`.

### Small labelled Prism benchmark (`npm run eval:prism`)

Evaluated 9 authored recall answers (English, Hindi, and Hinglish) across *Idgah*, *Gitanjali*, *Self-Reliance*, and *Panchatantra*:

- Agreement with gold labels: **9 / 9 (100.0%)**, Cohen's kappa **1.0**
- Latency: **360 ms median**, **1,055 ms p90**
- Caveat: n=9 is an initial smoke benchmark written by the author, not a study of independent readers. Next step before final submission is testing with 3 to 5 volunteer readers and reporting honest results.

### Automated test suite (`npm test`)

- **17 / 17 tests passing** in ~450 ms using Node's built-in `node:test` runner.
- Covers pure-JS ZIP extraction (stored, deflated, metadata fallback, path traversal rejection), keyterm extraction, Prism score normalization, SM-2-style spaced repetition scheduling, Cohen's kappa math, JSON parsing, API key redaction, HTTP 429 retry, async Document AI polling, disk caching, and all HTTP routes.

## Quick start

Requires Node.js 20+ (no external npm dependencies).

```bash
cp .env.example .env
# Add your key from https://indus.sarvam.ai/key-management to SARVAM_API_KEY
npm start
```

Open `http://127.0.0.1:3456`.

Other commands:

```bash
npm test            # Run 17 deterministic unit and HTTP integration tests
npm run check       # Hygiene check (no dashes, placeholders, or leaked secrets)
npm run smoke:sarvam  # Live end-to-end smoke test against Sarvam APIs
npm run eval:prism  # Run the 9-case labelled Sarvam Prism recall benchmark
npm run seed:cache  # Pre-warm disk cache for all 6 public-domain passages
```

## Judge path (under 2 minutes, no login)

1. Click **ईदगाह (अंश)** or **Gitanjali, Verse 35**.
2. Click **Extract Key Points**, then play the **Bulbul** summary or prompt audio.
3. Click **Ready to Explain Out Loud**. Record your voice (up to 30 s) or click **Try sample partial answer**.
4. Click **Check My Recall (Prism)** to inspect calibrated probability bars, verbatim evidence quotes, Socratic follow-up, and the **EN / हिन्दी** toggle.
5. Open **Review Deck** to see spaced-repetition cards stored locally in your browser.

## Public-domain passage sources

| Passage | Author | Source & public-domain basis |
| --- | --- | --- |
| Gitanjali, Verse 35 | Rabindranath Tagore (1912) | India Society edition, London. Author died 1941; public domain. |
| Self-Reliance (excerpt) | Ralph Waldo Emerson (1841) | Essays: First Series. Author died 1882; public domain. |
| Meditations, Book IV.3 | Marcus Aurelius, trans. George Long (1862) | George Long English translation. Public domain. |
| Idgah (excerpt) | Munshi Premchand (1933) | Author died 1936; public domain in India since 1997. |
| Kabir ke Dohe (selection) | Sant Kabir (15th century) | Traditional Dohas. Public domain. |
| Panchatantra: Chatur Khargosh | Traditional fable | Ancient Sanskrit/Hindi fable retelling. Public domain. |

## Architecture & privacy

- **Zero external npm dependencies**: pure Node.js 22 HTTP server, native `fetch` / `FormData`, built-in `node:zlib` ZIP reader for Document AI output, and `node:test` test suite.
- **Key safety**: `SARVAM_API_KEY` stays strictly server-side and is redacted from error messages.
- **Disk caching**: responses for `/api/analyze` and `/api/tts` are SHA-256 cached in `data/cache/` (git-ignored) to reduce credit burn and keep demos fast.
- **No accounts or personal data stored**: reading history and spaced-repetition cards live only in browser `localStorage`.
- **Known limits**: REST speech-to-text answers are capped at 30 seconds per recording; live hosting and the narrated demo video are separate steps before the Dec 30, 2026 submission close.

## License

MIT. See [LICENSE](LICENSE).
