# Operating Model Analyzer

How are work, authority and coordination organized, and where are the likely misfits?
An organization-design diagnostic (DWO group project, Group 7, IIM Lucknow) built on three frameworks from Daft & Uppal:

1. **Structure**: structural dimensions (centralization, formalization, specialization, hierarchy) + mechanistic vs. organic, structural form
2. **Technology**: Thompson interdependence (pooled / sequential / reciprocal) + Perrow technology grid
3. **Environment–Strategy**: environmental uncertainty (simple/complex × stable/unstable) + Miles & Snow / Porter

## How it works

```
Browser                                   Vercel functions (/api)                 Anthropic API
-------                                   -----------------------                 -------------
read PDF / DOCX / TXT (pdf.js, mammoth)
  └─ docs ───────────────────────────────▶ /api/extract  (documents only) ──────▶ Claude
  ◀── indicators + evidence ──────────────  validate sources
gaps = indicators with no documentary evidence
  └─ gaps ───────────────────────────────▶ /api/research (web_search tool) ─────▶ Claude + live web search
  ◀── cited public passages (W1, W2 …) ───  keep only text the search cited
  └─ docs + cited passages ──────────────▶ /api/extract  (no background knowledge)
  ◀── validated evidence ─────────────────  reject evidence not tied to a document or retrieved page
fixed scoring rules (in index.html, not AI)
  └─ diagnosis ──────────────────────────▶ /api/recommend ───────────────────────▶ Claude
```

**No background knowledge.** The model is told to use only the uploaded documents and the passages the web search cited. The server then enforces it: an evidence item that does not name an uploaded document or a retrieved web page is rejected; a quote not found verbatim in its source is downgraded to "AI inference"; a rating left without valid evidence is cleared to "insufficient evidence". The results page shows how many items were rejected.

**Deterministic scoring.** Ratings come from the evidence, but every classification, fit check, status and score is computed by fixed rules in `index.html` (`diagnose()`), listed on the page under *Method and scoring rules*. The same evidence always gives the same score, for any organization.

## Deploy on Vercel (about 5 minutes)

1. Get an API key at https://console.anthropic.com (add a little credit; web search costs about $0.01 per search plus tokens; one analysis is typically a few cents to ~$0.30).
2. Put this folder in a GitHub repository (or run `npx vercel` inside it).
3. In Vercel: **Add New → Project → Import** the repository. Framework preset: **Other**. No build command, no output directory.
4. **Settings → Environment Variables**:
   - `ANTHROPIC_API_KEY` = your key (required)
   - `ACCESS_CODE` = any word (recommended, so strangers can't spend your credit; share it with your group)
   - optional: `ANTHROPIC_MODEL` (default `claude-sonnet-5-5`), `MAX_SEARCHES` (default 8)
5. Deploy (redeploy after changing variables).

`vercel.json` allows each function up to 300 s. If your Vercel plan rejects that, lower `maxDuration` to `60`; very long documents may then time out, so upload shorter extracts.

### Run locally
```
npm i -g vercel
cp .env.example .env.local   # fill in ANTHROPIC_API_KEY
vercel dev
```

## Files
- `index.html`: the whole front end and the scoring engine (`/*ENGINE-START*/ … /*ENGINE-END*/`)
- `api/extract.js`, `api/research.js`, `api/recommend.js`: serverless routes
- `api/_lib.js`: prompts, Anthropic call (continues paused search turns), citation collection, source validation

## Limits
Secondary data only: the tool cannot see informal power, undocumented workarounds, communication quality or employee perceptions. Scores are transparent diagnostic indices for consulting discussion, not validated measurements.
