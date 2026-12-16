# MindMirror — Development Tracker

Status legend: ✅ done · ⚠️ done with a known limitation · ⏳ not started

Test baseline before this work: 8 suites / 33 tests. **Now: 14 suites / 125 tests, all passing** (`cd backend/backend && npm run test:unit`). Frontend: `npm run build` passes.

---

## Phase A — DayFrame (handwritten journal) ✅
See `DAYFRAME.md`. 68 tests in `backend/backend/tests/unit/dayframe/`.

---

## Phase B — Advanced Memory Intelligence

### 1. Audit of existing memory infrastructure ✅
| Finding | File | Action |
|---|---|---|
| `$vectorSearch` took the global top-K, then filtered by user → the user's own entries crowded out | `utils/vectorSearch.js` | **Fixed**: `filter: { user }` inside `$vectorSearch` (index already declares the filter field) |
| `aggregate()` / `.lean()` returned **ciphertext** to the Companion, Letter From MindMirror, Life Report and journal trend context | `utils/vectorSearch.js`, `controllers/chatController.js`, `letterFromMirrorController.js`, `lifeReportController.js`, `journalController.js` | **Fixed**: decrypt on read (`decryptEntryFields`, getters) |
| Safety Mode showed the Future Self message as ciphertext | `journalController.js`, `chatController.js` | **Fixed** |
| `middleware/validate.js` crashed on Zod v4 (`err.errors` → `err.issues`) — why it was never used | `middleware/validate.js` | **Fixed** and now used by `/api/memory` |
| `services/retrievalService.js` is an ES module inside a CommonJS backend and only ranks Anchor items | — | Left untouched (not memory retrieval; would crash if required) |
| `utils/pastSelfRetrieval.js` (video "past self") | — | Reused as-is; video memories now also flow through the unified index |
| **Mind Dump does not exist** in the codebase | — | Cannot be integrated; voice journals are saved as journal entries, so they are included |

### 2. Unified memory integration + Temporal Memory Engine ✅
- **New** `models/MemoryIndex.js` — one row per memory: `user`, `sourceType` (journal · dayframe · video · studio), `sourceId` (+ `refId` for DayFrame), date, encrypted title, categories/topics, regex signals (goals, achievements, activities, self-set mood), `verification`, `embedding`, `contentHash`, timestamps. Stores **references, not copies**; text is read from the source on demand (`hydrate`).
- Unique index `{user, sourceType, sourceId}` + `contentHash` → **no duplicate processing**; existing embeddings are reused, missing ones are generated (budgeted per sync).
- **New** `services/memoryService.js` (sources, sync, hydrate, open URLs, consent gate), `services/temporalMemoryService.js` (connections, threads via mutual-kNN + strong-neighbour attachment, recurring topics, optional Gemini check that can *veto* links).
- Unverified DayFrame drafts and Journal Studio demo pages are never indexed.

### 3. Talk to Your Past ✅ (agentic)
- **New** `services/memoryAgentService.js`: Gemini **function calling** loop (≤ 4 steps) with tools `search_memories`, `get_memories_in_period`, `open_memory`, `list_recurring_topics`, `list_chapters`.
- Guarantees enforced in code: only tool-returned memories get refs; invented citations stripped; uncited answers become "not enough information"; zero memories → no model call; no API key → retrieval-only list.
- UI: `src/memory/AskPast.jsx` — numbered citations, source cards with dates, "How I looked this up" trace, open original.

### 4. Memory Connections ✅
- `GET /api/memory/items/:type/:id/connections[?explain=1]` — related entries, shared topics, recurring themes, goal→progress, earlier/later with gap, short reason for every link.
- UI: `MemoryConnections` in the memory viewer, **Journal page** ("Related memories" per entry), **DayFrame entry view**.

### 5. Reflection Studio ✅
- **New** `models/MemoryReflection.js`, `services/reflectionStudioService.js` — day/week/month/year. Deterministic facts (counts, topics, activities, self-reported feelings and their change vs the previous period) + optional AI narrative where **every bullet must cite entries** (uncited bullets dropped, count shown). Cached by a hash of the source memories → regenerated only when entries change; shows "stale" otherwise.

### 6. Life Chapters ✅
- **New** `models/LifeChapter.js` — create / rename / recolour / delete, add / remove memories (only the user's own), chronological view with pagination. Suggestions from semantic threads and long-running topics; nothing saved until accepted; everything editable.

### 7. Memory Graph ✅
- `services/memoryInsightsService.js#buildGraph` + `src/memory/MemoryGraph.jsx` (**@xyflow/react**). Nodes: entries (goal / milestone kinds), topics, activities, chapters. Topic/activity nodes need ≥ 2 memories; memory↔memory edges only at cosine ≥ 0.80, max 2 each. Layout: month columns (timeline), topics above, activities below, chapters on top. Zoom, pan, select, filter by date / topic / source, open originals.
- ⚠️ "Events" are not modelled as separate nodes (no event entity exists); chapters play that role.

### 8. Life in Numbers ✅
- `GET /api/memory/numbers` + `src/memory/LifeInNumbers.jsx`, shown on the Memory page **and at the top of Analytics**. Totals per source, handwritten pages preserved, words, active days, streaks, entries/week, top topics, activities, goals, 12-month activity by source, self-reported mood (journal slider, DayFrame day rating, Studio moods — AI distress scores excluded).
- ⚠️ "Goals completed" uses Next Steps; the existing app never generates Next Step text (`utils/nextStep.js` is unused), so this shows an honest note instead of a number until that feature is wired.
- ⚠️ The Journal mood slider defaults to 5 when not moved (`journalController.createEntry`), so some "5"s may not be deliberate.

### 9. Integration testing ✅
- `backend/backend/tests/unit/memory/memory.test.js` — 24 tests through the real router: indexing all sources, idempotent re-sync, embedding reuse, deletions, DayFrame mapping, the Jan→Feb→Mar programming journey (linked; unrelated cooking/dance excluded), AI veto, threads, cross-user isolation, agent tool loop + citation stripping + insufficient-info + no-AI fallback, input validation, reflections (citation enforcement, caching, staleness), chapters CRUD + ownership, graph caps/filters, numbers.
- Browser run (Playwright + Chrome, real routes, in-memory DB, stubbed Gemini): every tab + Journal "Related memories" — **no console errors, no failed API calls**.

### 10. UI/UX review ✅
- Fixed during review: graph was unreadable (one long row) → month-column layout with readable zoom; journeys could drop the first entry of a dense cluster → orphan attachment.
- Shared design primitives with DayFrame (`src/dayframe/components/ui.jsx`), theme variables only, loading + empty states everywhere, keyboard-accessible tabs/dialogs.

## New API (all behind `requireAuth`, scoped by `req.userId`, Zod-validated)
`POST /api/memory/sync` · `GET /api/memory/items` (paginated) · `GET /api/memory/items/:type/:id` · `GET …/connections` · `GET /api/memory/threads` · `POST /api/memory/ask` (40/10 min) · `GET /api/memory/reflections` · `POST /api/memory/reflections/generate` (40/10 min) · `GET|POST /api/memory/chapters` · `GET /api/memory/chapters/suggestions` · `GET|PUT|DELETE /api/memory/chapters/:id` · `POST /api/memory/chapters/:id/memories` · `GET /api/memory/graph` · `GET /api/memory/numbers`

## Known limitations / next
- Real Gemini quality (agent tool choice, link explanations) and real Atlas behaviour not exercised in the sandbox — validate on your environment.
- Embedding thresholds (`MEMORY_LINK_THRESHOLD`, `MEMORY_THREAD_THRESHOLD`) are env-tunable; calibrate on real data.
- Sync is on-demand (throttled per user). For very large accounts, move it to the existing BullMQ queue.
- Remaining audit items not in this scope (Google auth, JWT fallback, public `/uploads`, change-password route) are still open — see the audit report.

---

# Future You & Thought Parking — Development Tracker

Status: **built and tested in the sandbox** (24 unit tests + a full browser walkthrough). Real MongoDB/Atlas not exercised here.

## What it does
A user who feels stuck in the past while a goal is near opens **Future You** (sidebar → Future You, or `/future-you`). The card shows two ways today can go, real proof from their own entries, their Future Self message, and two actions: start a focus session or park the thought first. Parked thoughts come back when the user chose; the bell tells them.

## Decisions (from the design review)
- **Opened by the user, never pushed.** Nothing infers emotions. The old "Notice when I'm stuck" idea was dropped.
- **Fixed copy per tone** (Gentle / Direct / Blunt), chosen by the user. No AI writes text that could be mistaken for the user's words. Blunt talks about the plan, never about the person.
- **Crisis check before parking.** If the text matches crisis language, it is not scheduled; helplines (`utils/crisisResources.js`) and Companion are shown first. The user can continue ("I'm safe — park it anyway"). This is a keyword screen, not a diagnosis.
- **Proof needs consent.** A before→after pair from the user's own entries is found, but its words are only shown after the user taps "Show them". Any entry can be hidden for good and un-hidden in Settings. The win must name the goal; the earlier entry can match by words or by meaning (stored embeddings, same 0.75 bar as Memory connections).
- **No plain text in the browser.** If saving fails, the text stays on screen (React state only); it is never written to localStorage.
- **Bell never shows the thought's text.**
- **Quiet hours** (default 23:00–07:00, user's timezone) push return times to the morning.

## Backend (new)
- `models/ParkedThought.js`, `models/FocusSession.js`, `models/FutureYouSettings.js` — user-owned, encrypted text fields, indexes on `{user, status, returnAt}` etc.
- `services/futureYouService.js` — card, copy, distress screen, quiet hours, proof pairs, parked CRUD, sessions + check-in, notifications, export/delete.
- `controllers/futureYouController.js`, `routes/futureYouRoutes.js` — `/api/future-you`, Zod-validated, `requireAuth`, every query scoped by `req.userId`.
- `tests/unit/futureyou/futureyou.test.js` — 24 tests.

## Backend (changed)
- `server.js` — registers `/api/future-you`.
- `controllers/userController.js` — account deletion removes Future You data; data export includes it.

## Frontend (new)
- `src/pages/FutureYou.jsx` — tabs: I'm stuck · Focus · Parked thoughts · Settings.
- `src/futureyou/FutureYouCard.jsx`, `ParkSheet.jsx`, `FocusSession.jsx` (setup → timer → check-in), `ParkedThoughts.jsx` (list, edit, reschedule, let go, delete with confirm), `FutureYouSettings.jsx`, `NotificationBell.jsx`, `shared.jsx`.

## Frontend (changed)
- `src/App.jsx` — `/future-you/*` route.
- `src/components/Layout.jsx` — "Future You" nav item; header bell now shows real notifications (falls back to the rotating quote when empty).
- `src/lib/api.js` — `futureYouApi`.

## API
`GET /card` · `POST /choice` · `GET|PUT /settings` · `GET /proof` · `POST /proof/approve` · `POST /proof/hide` · `GET /proof/hidden` · `DELETE /proof/hidden/:memoryId` · `GET|POST /parked` · `GET|PATCH|DELETE /parked/:id` · `POST /parked/:id/release` · `POST /sessions` · `GET /sessions/active` · `POST /sessions/:id/end` · `POST /sessions/:id/checkin` · `GET /notifications` · `POST /notifications/seen` (all under `/api/future-you`)

## Known limitations
- Notifications are in-app only (polled every 60 s). No push / email.
- The crisis screen is keyword-based (English + a few Hinglish phrases). It will miss some messages and over-trigger on others.
- Proof quality depends on how entries are written; with few entries, the card honestly says it found nothing.
- Not tested against a real MongoDB / Atlas or real embeddings in this sandbox.

---

# Restructure — Development Tracker
Branch `new-structure`. Plan: `docs/MindMirror-restructure-prompt.md`. Inventory sheet decides what moves:
**anything not marked stays where it is.**

## Done (Delivery 1, additive only — no page removed, hidden or renamed)
| Step | Commit | What |
|---|---|---|
| 1a | `acb366b` | Desktop sidebar grouped under Write / Companion / Future You / Memory / Insights; all 18 items kept, same labels. Logo → Home. Mobile bar unchanged. |
| 1b | `1b056e9` | `/write/daily` (DayFrame), `/write/journal` (`?mode=styled` = Journal Studio), `/write/record` (Videos). Old URLs redirect keeping query + hash. Internal links and `memoryService` OPEN_URL updated. |
| 1c | `b2fb4a4` | `/write` overview: Daily Journal (today's progress, *Counted*), Journal, Record. Sidebar "Write" heading links to it. |
| 1d | `fa6a268` | `/write/entries` Past Entries in the Timeline style: all sources from `MemoryIndex`, date + source filters in the URL, Load more. Moods only as the user recorded them (*You recorded*); no AI score/summary/themes; Markdown stripped. Write page shows the latest 4. Backend: `GET /api/memory/items?noAi=1` syncs the index without AI (embeddings left `missing` for the next normal sync). |
| 1e | `e791a28` | Past Entries mood filter: DayFrame day rating (`?rating=1-5`) or Journal Studio mood word (`?mood=`), never both; matched on `signals.selfMood` only. |
| 1f | `b151cc0` | Plain / Styled switch above `/write/journal`. Journal and Journal Studio pages unchanged. |
| 2a | `9b89866` | `/insights?view=week|month|year`: Reflection Studio in an optional Insights mode — facts via `GET /api/memory/reflections?noAi=1` (no AI on load), AI reflection only on click (cached, cited, labelled). Hides the Journal mood-slider average (includes default 5s); Topics marked as including AI-tagged themes. Month → Letter from Mirror, Year → Life Report; Analytics / Patterns / Growth unchanged and linked. Sidebar Insights heading links here. |
| 3a | `fdaeaf8` | Companion tabs **Chat · Tools · Games** in the top bar on Companion pages (chat layout untouched; top bar +2px). New `/companion/tools` (cards; `?tool=thought-ladder` / `?tool=anchor` show the existing pages) and `/companion/games` (existing Mind Games, `?game=` deep links work). Old URLs and sidebar items unchanged; sidebar highlights the right item on the new URLs. |
| 3b | `954f3f1` | Future You → **Letters** tab (`/future-you/letters`, existing Future Letters page + a pointer to the Future Self message in Settings). Memory → **Timeline** tab (`/memory?tab=timeline`, existing Timeline page; doesn't wait for the memory sync). Old `/letters` and `/timeline` unchanged; sidebar highlights the right item. Tab labels are hard-coded English, like the rest of those two pages. |

## Delivery 2 (owner's decisions of 2026-12-15, recorded in CLAUDE.md)
| Step | Commit | What |
|---|---|---|
| 4a | `90e2b2e` | Memory no longer syncs on open; an **Update memories** button runs the sync. Memory reads default to no AI (`ensureSynced(..., { embed: false })`); asking a question, generating a reflection and POST `/sync` still embed. |
| 4b | `74f2d77` | Journal: optional mood slider ("Add how intense it feels", 1 calm … 10 very distressed). Off by default → no mood sent (backend still saves its default 5 — not changed). |
| 5a | `19fcb49` | **Shrunk menus.** Sidebar = Write · Companion · Future You · Memory · Insights (logo → Home, profile → Settings; Appearance / Settings / Log out stay at the bottom). The section you are in lists its pages under it, so every page is 2 clicks away. Mobile bar = Home + 5 sections (fits 375px without scrolling) plus a strip of the current section's pages above the page. Redirects: `/timeline`, `/thought-ladder`, `/anchor`, `/mind-games`, `/letters` (query kept). Analytics / Patterns / Growth / Life Report / Letter from Mirror keep their URLs and are listed under Insights. |
| 5b | `7562eaf` | **Settings categories** Account · Appearance (`/settings`, `/settings/appearance`; both pages unchanged). `/appearance` redirects; "Personalize Space" in the sidebar points there. **Message to Future Self** moved unchanged from Settings into Future You → Letters (`futureyou/FutureSelfMessageCard.jsx`, same API, same single message); Settings keeps a one-line pointer. Support & Grounding Preferences stay in Settings. |
| 5c | `b44be3e` | Old Dashboard parts placed in their new homes (`src/home/DashboardParts.jsx`, markup unchanged): **Insights → Week** weekly mood chart + "progress, not perfection" bars, now labelled *AI-estimated* (they use the AI's `mood_score` where there is one); **Insights → Month** Smart Mood Calendar (its AI reflection still only on click); **Companion → Tools** quick resets (Breathe, Gratitude Garden, Write, Mind Games), "a thought to carry", mindfulness videos. |
| 5d | (this commit) | **Home trimmed to 4 cards**: Quick Write (greeting, affirmation, writing bar, mood check-in, latest insight — now labelled *AI-written*), today's Daily Journal progress (*Counted*), running Focus session or Future You entry, one Insights line (streak, total entries, moments resolved → Insights). Personalisation banner kept. A line points to where the moved parts went. Recent reflections → Write's Past entries. No AI call on Home. |

## Route map (live)
| Old | New |
|---|---|
| `/dayframe` (incl. `?entry=`) | `/write/daily` |
| `/journal` | `/write/journal` |
| `/journal-studio` | `/write/journal?mode=styled` |
| `/videos` | `/write/record` |
| `/timeline` | `/memory?tab=timeline` |
| `/thought-ladder` | `/companion/tools?tool=thought-ladder` |
| `/anchor` | `/companion/tools?tool=anchor` |
| `/mind-games` (incl. `?game=`) | `/companion/games` |
| `/letters` | `/future-you/letters` |
| `/appearance` | `/settings/appearance` |
All other routes unchanged.

## Tests
- Backend unit: 185 / 185 pass (14 new in `tests/unit/memory/memory.test.js`: no-AI listing, mood filter, no-AI reflection read, other-user isolation). `auth.test.js` (integration) skipped — needs a live MongoDB.
- `vite build` passes (pre-existing large-chunk warning).
- Headless browser checks (fake user + fake API, nothing sent to the backend): every old→new redirect, sidebar/mobile active state, Write page, Past Entries filters / Load more / moods / 390px width, Plain/Styled switch, Insights (no AI on load, tabs ↔ URL, labels, generate only on click, 390px) — all pass.

## Translations
New keys `home.*`, `companionTabs.quickResets`, `settings.category*`, `nav.section*`, `write.*`, `pastEntries.*`, `insights.*` in all 10 locales; English text is a placeholder outside `en.json`.

## Still to do (approved 2026-12-15)
- Nothing left from the 2026-12-15 decisions.

## Not approved — stays as it is
- Dropping Analytics / Patterns / Growth (kept, listed under Insights).
- Landing page: remove Mind Dump / Memory Map claims.
- Backend default mood 5; Timeline's unlabelled AI content (see CLAUDE.md Known issues).
- Still AI on tab open (pre-existing): Memory → Journeys thread labels, chapter suggestions.

# Security fixes — branch `security-fixes` (started from `new-structure` at `64e5520`)
| Commit | Fix | Tests |
|---|---|---|
| `18f86a1` | Google sign-in: ID token verified against `GOOGLE_CLIENT_ID` only (removed the tokeninfo fallback that skipped the audience); access tokens must be issued to our client ID; unverified Google emails refused before any account lookup; 503 if `GOOGLE_CLIENT_ID` is unset. | `googleAuth.test.js` +6 |
| `a2784c2` | No hard-coded JWT secret: production refuses to start without `JWT_SECRET`; development uses a random per-run secret and warns. | `jwtConfig.test.js` (3) |
| `29931ee` | Change Password calls `PUT /api/auth/change-password` (was a non-existent URL). Google-only accounts get a clear 400. | `accountSecurity.test.js` |
| `e05dbb1` | Account deletion: nothing is deleted unless the password matches (Google-only accounts type their email). Failures are audit-logged. | `accountSecurity.test.js` (5 total) |

Not fixed yet: `/uploads` is served publicly (video and Future Self media). Needs a decision — see CLAUDE.md.
