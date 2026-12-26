# Panna

Read a page in any script. Explain it back in your own tongue. See what stuck.

Built for the Sarvam Year-End Hackathon (Track 1: Read More Books).

Live demo: https://panna-nw8u.onrender.com

## What Panna does

1. **Read or scan a page:** Pick one of 6 built-in public-domain Indian classics (English, Hindi, Tamil, and Bengali), paste any paragraph, or upload a photo/PDF of a printed book page parsed via Sarvam Document AI (`sarvam-vision-v1`).
2. **Prepare blind recall:** Sarvam 105B (`sarvam-105b-conversations` on `/v2/chat/completions` with `reasoning_effort: "low"`) extracts 3 to 5 key points with verbatim evidence quotes and writes one open recall prompt. Key points stay hidden while you speak.
3. **Explain out loud in your own language:** Record up to 30 seconds in English, Hindi, Hinglish, or regional speech. Saaras v4 (`saaras:v4`) transcribes in `codemix` mode biased with passage-specific `keyterms` extracted across Latin and all 9 Indic Unicode blocks.
4. **See your Recall Mirror:** Sarvam Prism (`sarvam-prism` on `/v2/systemone`, System-1) grades every key point in a single batched call with 3-level probability bars (`missed`, `partial`, `recalled`), float expected score, and raw `topProb`. Any line with `topProb < 0.65` is escalated to `sarvam-105b-conversations` (System-2) for a targeted re-grade of just that line, and the Recall Mirror marks it with a small `105B re-grade` badge. `/api/recall/score` reports `router: "hybrid"`, `escalatedCount`, and per-item `gradedBy: "prism" | "105b-escalated"`. The source passage re-opens with sentences highlighted green, amber, or red.
5. **Hear only what you missed (10s):** One tap plays a concise missed-point recap via Bulbul v4 Flash (`bulbul:v4-flash`) in any of 10 Indian languages plus English (12 verified persona voices, including Hinglish).
6. **Keep a reading shelf:** Sessions and spaced rechecks (1d -> 3d -> 7d+) persist locally in browser `localStorage`, with a labeled 3-day sample shelf option for quick inspection.

## Six Sarvam AI products used

| Step | Product / model ID | Endpoint | Role in Panna |
|---|---|---|---|
| 1 | `sarvam-vision-v1` | `POST /doc-ai/v1/job/parse` | Async PDF/photo OCR to Markdown (serverless-safe submit + 5s poll) |
| 2 | `sarvam-105b-conversations` | `POST /v2/chat/completions` | Key-point extraction with verbatim quotes + Socratic follow-up |
| 3 | `saaras:v4` | `POST /speech-to-text` | Code-mixed spoken recall STT with Indic + Latin `keyterms` |
| 4 | `sarvam-prism` | `POST /v2/systemone` | Batched calibrated recall scoring (raw `topProb`, Rs 0 output tokens) |
| 5 | `bulbul:v4-flash` | `POST /text-to-speech` | Summaries, prompts, and 10s missed-point clips across 11 languages |
| 6 | `mayura:v1` | `POST /translate` | Translates summaries, prompts, and feedback (chunked <= 950 chars) |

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

## Local setup

Requires Node.js >= 20 (zero external runtime dependencies).

```bash
cp .env.example .env
# Add SARVAM_API_KEY from https://indus.sarvam.ai/key-management
npm test
npm run check
npm start
# Open http://127.0.0.1:3456
```

Environment safeguards:
- `PANNA_RATE_LIMIT_PER_MIN` (default `30`): sliding-window per-IP limit on live API calls.
- `PANNA_DAILY_LIVE_CALL_LIMIT` (default `300`): daily live-call circuit-breaker.
- `PANNA_DAILY_BUDGET_INR` (default `250`): daily estimated INR spend guard. Cached samples keep working if the guard triggers.

Other scripts:
- `npm run smoke:sarvam`: live 12-voice Bulbul v4 Flash + `/v2/chat/completions` + `mayura:v1` Odia + Prism check.
- `npm run eval:prism`: re-runs the 30-item Prism vs 105B vs hybrid benchmark live. Add `-- --reuse` to keep stored rows and call live only for items not yet measured.

## Privacy and honest limits

- **No accounts or database:** Shelf, reading streak, and 1d/3d/7d queue live only in browser `localStorage`.
- **Document AI retention:** Sarvam Document AI retains uploaded files on its servers for 8 days. Upload public or non-sensitive book pages only.
- **Eval sample size:** 30 labelled items is a small diagnostic set, not a full benchmark across all 22 Indian languages.
- **Credit conversion:** INR cost estimates use published pay-as-you-go rates from Sarvam API docs (Rs 4/1M input on Prism, Rs 10/1M in and Rs 25/1M out on 105B, Rs 2/1,000 chars on Bulbul v4 Flash and Mayura v1).

## Public-domain sources

- Rabindranath Tagore, *Gitanjali* Verse 35 (1912)
- Thiruvalluvar, *Tirukkural*, Chapter 1 *Kadavul Vazhthu*, couplets 1 to 6 (Tamil, ancient)
- Rabindranath Tagore, *Chitto Jetha Bhoyshunyo* (Bengali original of Gitanjali verse 35, *Naivedya*, 1901)
- Munshi Premchand, *Idgah* excerpt (1933)
- Sant Kabir, selected *Dohas* (15th century)
- Traditional *Panchatantra* fable, *The Lion and the Clever Hare* (summary retelling)

## License

MIT.
