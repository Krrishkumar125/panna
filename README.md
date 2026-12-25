# Panna

Read a page in any script. Explain it back in your own tongue. See what stuck.

Built for the Sarvam Year-End Hackathon (Track 1: Read More Books).

## What Panna does

1. **Read or scan a page:** Pick one of 6 built-in public-domain classics (English and Hindi), paste any paragraph, or upload a photo/PDF of a printed book page parsed via Sarvam Document AI (`sarvam-vision-v1`).
2. **Prepare blind recall:** Sarvam 105B (`sarvam-105b-conversations` on `/v2/chat/completions` with `reasoning_effort: "low"`) extracts 3 to 5 key points with verbatim evidence quotes and writes one open recall prompt. Key points stay hidden while you speak.
3. **Explain out loud in your own language:** Record up to 30 seconds in English, Hindi, Hinglish, or regional speech. Saaras v4 (`saaras:v4`) transcribes in `codemix` mode biased with passage-specific `keyterms` extracted across Latin and all 9 Indic Unicode blocks.
4. **See your Recall Mirror:** Sarvam Prism (`sarvam-prism` on `/v2/systemone`) grades every key point in a single batched call with 3-level probability bars (`missed`, `partial`, `recalled`), float expected score, raw `topProb`, and an `Uncertain, check this line` flag whenever `topProb < 0.65`. The source passage re-opens with sentences highlighted green, amber, or red.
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

## 24-item labelled recall eval: Prism vs 105B JSON

Balanced dataset (8 recalled, 8 partial, 8 missed) across English, Hindi, Hinglish, Bengali, Tamil, Marathi, and Odia. Generated with `npm run eval:prism` (raw data in `eval/results-24.json` and `eval/summary.json`):

| Model | Accuracy | Cohen's kappa | Median latency | p90 latency | Parse errors | Est. cost (24 calls) |
|---|---|---|---|---|---|---|
| `sarvam-prism` | 87.5% (21/24) | 0.8125 | 351 ms | 357 ms | 0 | Rs 0.0168 |
| `sarvam-105b-conversations` (JSON) | 95.8% (23/24) | 0.9375 | 406 ms | 437 ms | 0 | Rs 0.0393 |

Key finding: Prism is 2.3x cheaper, 14% faster at median (18% at p90), and never returns malformed JSON. On the 3 items where Prism differed from the gold label, 2 were Hinglish boundary cases (`hi_02` `topProb=0.52` and `en_08` `topProb=0.61`) that Panna automatically flagged as `Uncertain, check this line` because `topProb < 0.65`. One Hindi item (`hi_14`, gold `partial`, pred `missed`, `topProb=0.82`) was missed confidently. That is why Panna exposes raw probability bars and keeps the human reader in control rather than hiding uncertainty.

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
- `npm run eval:prism`: re-runs the 24-item Prism vs 105B JSON benchmark.

## Privacy and honest limits

- **No accounts or database:** Shelf, reading streak, and 1d/3d/7d queue live only in browser `localStorage`.
- **Document AI retention:** Sarvam Document AI retains uploaded files on its servers for 8 days. Upload public or non-sensitive book pages only.
- **Eval sample size:** 24 labelled items is a small diagnostic set, not a full benchmark across all 22 Indian languages.
- **Credit conversion:** INR cost estimates use published pay-as-you-go rates from Sarvam API docs (Rs 4/1M input on Prism, Rs 10/1M in and Rs 25/1M out on 105B, Rs 2/1,000 chars on Bulbul v4 Flash and Mayura v1).

## Public-domain sources

- Rabindranath Tagore, *Gitanjali* Verse 35 (1912)
- Ralph Waldo Emerson, *Self-Reliance* excerpt (1841)
- Marcus Aurelius, *Meditations* Book IV.3, trans. George Long (1862)
- Munshi Premchand, *Idgah* excerpt (1933)
- Sant Kabir, selected *Dohas* (15th century)
- Traditional *Panchatantra* fable, *The Lion and the Clever Hare* (summary retelling)

## License

MIT.
