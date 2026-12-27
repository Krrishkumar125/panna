# Panna

What do you remember the day after you finish a chapter? Panna helps you read in one language, explain the ideas in another and return to the lines you found difficult.

[Open Panna](https://panna-nw8u.onrender.com) · [Read More Books, Track 1](https://www.sarvam.ai/year-end-hackathon) · [Demo guide](DEMO.md)

## Try it in one minute

1. Choose **Start reading** on a fresh shelf. In Gitanjali, tap the line about the clear stream of reason. Compare the Hindi reading note with **বাংলা**. The two Tagore texts are paired by theme. Hindi notes are written for this edition. All three work without an API key.
2. **Save for tomorrow** turns a line into a private missing-word question. **Quick check** asks questions about the meaning of the classic. Think first, reveal the evidence and rate your own answer. Finish, then open **My shelf**. Free-text answers from these checks are discarded.
3. Return on the next local day. Open the due questions before rereading. Saved cards use intervals of 1, 3, 7, 14 and 30 days. Early success leaves the due date alone. A miss brings a card back tomorrow. Quick checks are self-rated and kept separate from AI grades.

**Your own chapter.** Paste up to 60,000 characters or review the text of a scan. Longer passages open in short sections. Coaching uses only the current section. Choose **Bookmark on device** to keep one chapter and follow your reading position. Removing that bookmark leaves separately saved reviews intact. Selecting a file still sends the file to Sarvam for OCR.

**Guided example.** Choose **Try a sample**. Read Tagore, check an example retelling, select a highlighted passage, then try **See the second attempt**. This scripted walkthrough works without calling Sarvam. Scores and changes are illustrative and never count toward your streak.

**Live Sarvam coaching.** Pick one of six short readings in four languages or bring a page of your own. Try reading in English and selecting हिन्दी for your voice and feedback. Close the page, speak for up to 30 seconds or type your answer. Edit the transcript before grading. A summary is optional.

**After feedback.** Hear the ideas you missed, answer a targeted question, or explain the whole thing again. Attempts are compared only when they use the same evidence. A recovered idea moved from missed or partial to recalled. An immediate gain is practice, not proof of retention. Come back when the review is due and use **Test from memory** before rereading.

## When to use each mode

| Task | Connectivity | What goes to the provider |
|---|---|---|
| Read, compare the paired poem, answer a quick check or review a saved line | Works offline after initial setup | Nothing |
| Hear or translate a line | Online for a new request | The selected line or reading note |
| Scan a document | Online | The selected file |
| Explain a passage by voice | Online | Audio for transcription, then text for coaching |
| Type an explanation | Online | Passage, key ideas and reader response for grading |

The twelve built-in questions are tied to exact quotes. They have English prompts and an additional language for each edition. Personal passages get locally generated missing-word practice. The eleven voice choices refer to Sarvam features. The whole interface is not localized into eleven languages.

The choice to ask readers to recall before rereading follows [Roediger and Karpicke's experiments with prose](https://pubmed.ncbi.nlm.nih.gov/16507066/). The intervals and interface are product decisions. Panna has not been evaluated for long-term learning outcomes.

## Run locally

Use Node.js 22 or later. The server and guided sample have no runtime package dependencies.

```sh
cp .env.example .env
# Optional for the guided sample. Required for live coaching.
# Set SARVAM_API_KEY in .env, or point SARVAM_API_KEY_FILE to a protected file.
npm start
# http://127.0.0.1:3456
```

Get a key from [Sarvam Indus](https://indus.sarvam.ai/key-management). Use localhost or HTTPS for microphone access. The text path works without microphone permission. For hosting, use `HOST=0.0.0.0`, the platform's `PORT`, and a writable `PANNA_CACHE_DIR`. Check `/health` for configuration and aggregate reservations. Never commit the key.

```sh
npm test                 # Node tests with simulated provider responses
npm run check            # Repository hygiene
npm ci                   # Development only
npx playwright install chromium
npm run test:browser     # Local UI, mocked provider endpoints and synthetic audio
```

On Linux CI use `npx playwright install --with-deps chromium`. Set `CHROMIUM_PATH` for an existing executable. The browser suite runs its own local server with the API key disabled.

## How the feedback works

Sarvam 105B proposes 3 to 5 ideas. Panna keeps only quotes it can locate in the source, including across Unicode normalization and line breaks. With no verified quote, it asks the reader to retry. The mirror uses the corresponding text spans and leaves unrelated text uncolored. A matching quote does not guarantee a correct interpretation.

For each idea, Prism estimates missed, partial and recalled probabilities. The initial percentage is 50 times the expected score on the 0 to 2 scale. Below a top probability of 0.65, a second pass rechecks that idea. A successful recheck supplies a discrete grade worth 0, 50 or 100. The details panel retains the initial probabilities. If the recheck fails, the uncertain Prism estimate remains visible. An incomplete first pass never becomes a saved zero.

## Six Sarvam AI products used

| Step | Product / model ID | Endpoint | Role in Panna |
|---|---|---|---|
| 1 | `sarvam-vision-v1` | `POST /doc-ai/v1/job/parse` | Async PDF/photo OCR to Markdown (serverless-safe submit + 5s poll) |
| 2 | `sarvam-105b-conversations` | `POST /v2/chat/completions` | Key-point extraction with verbatim quotes + Socratic follow-up |
| 3 | `saaras:v4` | `POST /speech-to-text` | Code-mixed spoken recall STT with Indic + Latin `keyterms` |
| 4 | `sarvam-prism` | `POST /v2/systemone` | Batched recall scoring with raw `topProb` |
| 5 | `bulbul:v4-flash` | `POST /text-to-speech` | Summaries, prompts, and missed-point recaps across 11 languages |
| 6 | `mayura:v1` | `POST /translate` | Translates individual lines, summaries, prompts and feedback (chunked <= 950 chars) |

## Verified 11-language Bulbul v4 Flash smoke test (Dec 25, 2026)

Every voice below was smoke-tested live with a short native-script phrase against `bulbul:v4-flash` (12/12 passed, 555 ms to 1,909 ms including cold first call):

| Language | BCP-47 code | Speaker ID | Status | WAV bytes | Latency |
|---|---|---|---|---|---|
| English (Indian) | `en-IN` | `shubh_en_audiobook` | PASS | 60,020 | 1,627 ms |
| Hindi | `hi-IN` | `roopa_hi_narration` | PASS | 81,188 | 1,909 ms |
| Bengali | `bn-IN` | `roopa_bn_conversational` | PASS | 74,132 | 771 ms |
| Tamil | `ta-IN` | `gokul_ta_narration` | PASS | 91,772 | 829 ms |
| Telugu | `te-IN` | `kavitha_te_narration` | PASS | 109,412 | 678 ms |
| Kannada | `kn-IN` | `chaitra_kn_narration` | PASS | 74,132 | 573 ms |
| Malayalam | `ml-IN` | `anagha_ml_companion` | PASS | 81,188 | 591 ms |
| Marathi | `mr-IN` | `mrunal_mr_narration` | PASS | 67,076 | 570 ms |
| Gujarati | `gu-IN` | `pooja_gu_conversational` | PASS | 70,604 | 576 ms |
| Punjabi | `pa-IN` | `harpreet_pa_narration` | PASS | 60,020 | 555 ms |
| Odia | `od-IN` | `debasish_or_narration` | PASS | 84,716 | 620 ms |
| Hinglish | `hi-IN` | `shubh_enhi_companion` | PASS | 102,356 | 639 ms |

Note: Odia uses `target_language_code: "od-IN"` while its speaker persona tag uses `_or_` (`debasish_or_narration`).

## 30-item labelled recall eval: Prism vs 105B vs hybrid

Balanced dataset (10 recalled, 10 partial, 10 missed) across English, Hinglish, and all 10 Indian languages: Hindi, Bengali, Tamil, Telugu, Kannada, Malayalam, Marathi, Gujarati, Punjabi, Odia. Generated with `npm run eval:prism -- --reuse`, which keeps the 24 previously measured rows and calls the APIs live only for the 6 new items (raw data in `eval/results-30.json` and `eval/summary.json`; the earlier run stays in `eval/results-24.json`):

| Grader | Accuracy | Cohen's kappa | Median latency | p90 latency | Escalated | Est. cost (30 items) |
|---|---|---|---|---|---|---|
| System-1: `sarvam-prism` | 90.0% (27/30) | 0.8500 | 349 ms | 358 ms | 0/30 | Rs 0.0210 |
| System-2: `sarvam-105b-conversations` (JSON) | 96.7% (29/30) | 0.9500 | 405 ms | 1,037 ms | 30/30 | Rs 0.0491 |
| Hybrid: Prism, escalate `topProb < 0.65` to 105B | 93.3% (28/30) | 0.9000 | 351 ms | 1,004 ms | 2/30 (6.7%) | Rs 0.0243 |

Key finding: all 6 new items (Telugu (2), Kannada (1), Malayalam (1), Gujarati (1), Punjabi (1)) were graded correctly by both models. Prism stays the cheapest and fastest grader and is perfect on `recalled` (10/10) and `missed` (10/10). Its 3 errors are all on the `partial` boundary. The hybrid router sent only the 2 lines with `topProb < 0.65` to 105B: `hi_02` (Hinglish, `topProb=0.52`) was corrected from `recalled` to `partial`, and `en_08` (Hinglish, `topProb=0.61`) stayed wrong because 105B also said `recalled`. The third Prism error, `hi_14` (gold `partial`, Prism `missed`, `topProb=0.82`), was confident, so the router did not escalate it. Result: the hybrid recovers one error, keeps Prism-level median latency (351 ms), and costs about half of grading every line with 105B (Rs 0.0243 vs Rs 0.0491). 105B on every line is still the most accurate (29/30). p90 latency is pulled up by the first cold call of each run (about 1,000 ms).

Cost note: the 24 reused rows have no per-item token counts, so their cost share is the earlier run's recorded totals split per item. The 6 new rows use recorded token usage.

## Privacy, cost and operation

- In supported browsers over HTTPS or localhost, a service worker saves only the public interface and bundled classics for offline use. After the first online load, wait for installation before testing an offline reload. No API responses, user text or recordings enter the service worker cache. Restart the server after changing public assets and close old tabs to activate the next version.
- The shelf keeps up to 60 quick checks and one optional full chapter, plus recent practice dates. A saved question includes its source line. Clearing the shelf removes all of these records from browser storage. Anyone with access to that browser profile can view them.
- Replaying a line on the same page can reuse audio and translations. This in-memory cache holds at most 16 replies and approximately 4 MB of payloads. Switching pages clears it. Concurrent requests for the same built-in analysis share the pending call. Grading reserves a second call only when Prism needs a recheck.
- Reading history (40 attempts), page snapshots and up to 120 review cards live in this browser. Clearing the shelf removes these local records. Undo is available in memory until another attempt or reload. A sample shelf is a temporary view. No account or cross-device sync.
- Scoring sends text and recall to Sarvam. Recording sends audio for transcription when stopped. Playback is local and discarded on navigation. Speech synthesis and translation send only the relevant text. Avoid sensitive material. [Document AI](https://docs.sarvam.ai/) reports an eight-day retention window. Choosing a file submits it immediately. Closing the dialog stops polling and cannot retract an upload.
- The server writes only analysis of exact built-in editions to its content cache. The cache has six slots and a seven-day freshness limit. The server excludes translations, audio and reader-supplied analysis. Operators upgrading from the old version should remove obsolete analyze, translate and tts cache directories after reviewing their contents.
- The single-process demo reserves usage before upstream work. Defaults are 30 requests per IP per minute, 300 daily call reservations and INR 250 estimated daily spend. Set `PANNA_RATE_LIMIT_PER_MIN`, `PANNA_DAILY_LIVE_CALL_LIMIT` and `PANNA_DAILY_BUDGET_INR`. UTC counters survive restarts **only on persistent storage**. Retries, chunking, failed requests and varying document sizes can differ from estimates. Use provider controls for hard limits. Configure `TRUST_PROXY=1` only behind a proxy that sanitizes forwarding headers.
- The historical evaluation below the API table is a small, labelled grading diagnostic. Hybrid latency combines individual grader times. It excludes OCR, speech, network time in the browser and follow-up generation. It is not a production accuracy or retention study.

## Optional scripts that consume credits

- `npm run seed:cache` prepares the six public passages using the server cache policy.
- `npm run smoke:sarvam` checks the model integrations and voices.
- `npm run eval:prism` runs the labelled evaluation. Add `-- --reuse` to reuse previous measurements.

## Public-domain sources

- Rabindranath Tagore, *Gitanjali* Verse 35 (1912)
- Thiruvalluvar, *Tirukkural*, Chapter 1 *Kadavul Vazhthu*, couplets 1 to 6 (Tamil, ancient)
- Rabindranath Tagore, *Chitto Jetha Bhoyshunyo* (Bengali original of Gitanjali verse 35, *Naivedya*, 1901)
- Munshi Premchand, *Idgah* excerpt (1933)
- Sant Kabir, selected *Dohas* (15th century)
- Traditional *Panchatantra* fable, *The Lion and the Clever Hare* (summary retelling)

## License

MIT.
