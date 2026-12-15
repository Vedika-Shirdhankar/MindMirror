# DayFrame — Handwritten Daily Journal

Write your day by hand (tablet stylus or pen and paper). DayFrame extracts the handwriting, lets you verify it, stores the original page privately, and connects the verified text to MindMirror's existing AI, calendar, timeline and search.

## Flow

```
Tablet canvas ─┐                          ┌─ consent? ─ Gemini Vision ─┐
               ├─ POST /api/dayframe/upload ┤                            ├─ Verification screen ─ PUT verify:true ─┐
Paper upload ──┘   (encrypted, GridFS)     └─ "I'll type it myself" ───┘                                         │
 (rotate / crop / enhance, PDF→pages)                                                                            ▼
                     linked JournalEntry (source:'dayframe') → Journal · Timeline · Smart Calendar · /journal/search · Companion · Life Report
                     DistilBERT (mlService) · Gemini analysis (aiAnalysis) · embeddings · DayFrame daily reflection
```

Nothing is analysed until the user confirms the text (`userVerified`).

## Files

| Layer | File |
|---|---|
| Model | `backend/backend/models/DayFrameEntry.js` |
| Routes / controller | `backend/backend/routes/dayframeRoutes.js`, `backend/backend/controllers/dayframeController.js` |
| Private image storage | `backend/backend/services/dayframeStorageService.js`, `backend/backend/utils/fileEncryption.js` |
| Handwriting recognition | `backend/backend/services/dayframeExtractionService.js` (reuses `utils/geminiHelper.js`) |
| AI integration | `backend/backend/services/dayframeAnalysisService.js` (reuses `mlService`, `aiAnalysis`, `embeddings`, `actionExtractor`) |
| Template + query parsing | `backend/backend/utils/dayframeTemplate.js`, `backend/backend/utils/dayframeQuery.js` |
| Page | `src/pages/DayFrame.jsx` (route `/dayframe`, deep links `?entry=<id>`, `?new=tablet|upload`) |
| Components | `src/dayframe/components/*` — `HandwritingCanvas`, `PaperUpload`, `VerificationScreen`, `EntryDetail`, `HomeSections`, `ui` |
| Shared template (PDF + canvas) | `src/dayframe/template.js` |
| Tests | `backend/backend/tests/unit/dayframe/*` (68 tests) |

## API

| Method | Path | Purpose |
|---|---|---|
| GET/PUT | `/api/dayframe/settings` | AI consent (`dayFrameExtraction`, `dayFrameAnalysis`) |
| POST | `/api/dayframe/upload` | multipart `pages[]` (≤6, ≤10 MB each, JPG/PNG/WEBP/PDF, magic-byte checked), `inputMethod`, `journalDate` → draft entry |
| POST | `/api/dayframe/extract` | `{ entryId, acknowledgeAiProcessing }` → 428 `AI_CONSENT_REQUIRED` until accepted; 30/hour/user |
| GET | `/api/dayframe/entries` | list (`from`, `to`, `status=verified|draft`) |
| GET/PUT/DELETE | `/api/dayframe/entries/:id` | read · save corrections (`verify:true` to confirm) · delete entry + images + mirrored journal entry |
| GET | `/api/dayframe/entries/:id/pages/:index` | authenticated, owner-checked image stream (`no-store`) |
| POST | `/api/dayframe/entries/:id/analyze` | retry AI insights |
| GET | `/api/dayframe/calendar?year&month` | entries by day |
| GET | `/api/dayframe/analytics?period=week|month&date&narrative=1` | aggregates (self-reported only) + optional Gemini overview |
| POST | `/api/dayframe/search` | `{ query, timezone }` natural-language, date- and section-aware search |

`POST /api/dayframe/entries` from the original brief is folded into `/upload` (an entry always starts from its pages).

## Design decisions

- **Private storage.** Existing `/uploads` is public (`express.static`) and Cloudinary URLs are public, so pages go to a GridFS bucket (`dayframe_pages`) in the same MongoDB, AES-256-GCM encrypted with `ENCRYPTION_KEY`.
- **Integration via a linked `JournalEntry`** (`source: 'dayframe'`, `dayFrameEntry`) instead of patching each feature: calendar, timeline, journal list, `/journal/search`, Companion memory and Life Report pick it up automatically. Additive schema fields only.
- **Your words vs AI.** `structuredContent` / `originalExtraction` / `extractedText` hold the user's words; `aiAnalysis`, `mlPrediction`, `categories` hold interpretations.
- **Self-reported feelings only.** Mood insights use words from the emotional check-in; blank check-ins are counted as "not reported", never negative. No numeric mood is written on the linked entry.
- **Journal Studio** is a TipTap rich-text editor, not a freehand canvas, so the stylus canvas is new (`perfect-freehand`); it reuses Journal Studio's fonts (Fraunces, Caveat, Figtree) and palette.

## Environment

`GEMINI_VISION_MODEL` (optional; defaults to `GEMINI_MODEL`). `ENCRYPTION_KEY` must be set in production; page images become unreadable if it changes.

New frontend dependencies: `perfect-freehand`, `jspdf`, `pdfjs-dist@4`.
