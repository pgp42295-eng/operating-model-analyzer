# Operating Model Analyzer

How are work, authority and coordination organized, and where are the likely misfits?
An organization-design diagnostic (DWO group project, Group 7, IIM Lucknow) built on three frameworks from Daft & Uppal:

1. **Structure**: structural dimensions (centralization, formalization, specialization, hierarchy) + mechanistic vs. organic, structural form
2. **Technology**: Thompson interdependence (pooled / sequential / reciprocal) + Perrow technology grid
3. **Environment–Strategy**: environmental uncertainty (simple/complex × stable/unstable) + Miles & Snow / Porter

## How it works

```
Browser                                   Vercel functions (/api)            Free services
-------                                   -----------------------            -------------
read PDF / DOCX / TXT (pdf.js, mammoth)
  └─ docs ───────────────────────────────▶ /api/extract  (documents only) ─▶ Gemini API (free tier)
  ◀── indicators + evidence ──────────────  validate sources
gaps = indicators with no documentary evidence
  └─ gaps ───────────────────────────────▶ /api/research ──────────────────▶ Tavily search (free tier)
  ◀── page passages (W1, W2 …) ───────────  real text from retrieved pages
  └─ docs + page passages ───────────────▶ /api/extract  (no background knowledge) ─▶ Gemini
  ◀── validated evidence ─────────────────  reject evidence not tied to a document or retrieved page
fixed scoring rules (in index.html, not AI)
  └─ diagnosis ──────────────────────────▶ /api/recommend ─────────────────▶ Gemini
```

**No background knowledge.** The model is told to use only the uploaded documents and the page passages the search returned. The server enforces it: an evidence item that does not name an uploaded document or a retrieved web page is rejected; a quote not found verbatim in its source is downgraded to "AI inference"; a rating left without valid evidence is cleared to "insufficient evidence". The results page shows how many items were rejected and links every web page used.

**Deterministic scoring.** Every classification, fit check, status and score is computed by fixed rules in `index.html` (`diagnose()`), listed on the page under *Method and scoring rules*. The same evidence always gives the same score, for any organization.

## Deploy for free (about 10 minutes, no credit card)

1. **Gemini API key (free):** go to https://aistudio.google.com, sign in with a Google account, click *Get API key* → *Create API key*. Do not enable billing.
2. **Tavily API key (free, 1,000 credits a month):** sign up at https://app.tavily.com and copy the key. One analysis uses up to 12 credits (about 80 analyses a month).
3. **GitHub:** create a new repository and upload all files in this folder (keep the `api` folder).
4. **Vercel (Hobby plan, free):** sign up at https://vercel.com with GitHub → *Add New → Project* → import the repository → Framework preset **Other** → no build command.
5. **Environment variables** (Project → Settings → Environment Variables):
   - `GEMINI_API_KEY` = your Gemini key
   - `TAVILY_API_KEY` = your Tavily key
   - `ACCESS_CODE` = any word (recommended so strangers cannot use up your free quota)
   - optional `GEMINI_MODEL` (default `gemini-flash-latest`; copy another model ID from AI Studio if you want)
6. **Deploy** (or *Redeploy* after adding variables). Your site is at `https://<project>.vercel.app`.

Free-tier notes: the Gemini free tier has per-minute and per-day request limits; if you see "free-tier limit reached", wait a minute. Google may use free-tier inputs to improve its products, which is another reason to upload public documents only (the project brief requires that anyway).

Optional paid alternative: set `ANTHROPIC_API_KEY` instead of `GEMINI_API_KEY` (and leave `TAVILY_API_KEY` unset to use Claude's built-in web search).

### Run locally
```
npm i -g vercel
cp .env.example .env.local   # fill in the keys
vercel dev
```

## Files
- `index.html`: the whole front end and the scoring engine (`/*ENGINE-START*/ … /*ENGINE-END*/`)
- `api/extract.js`, `api/research.js`, `api/recommend.js`: serverless routes
- `api/_lib.js`: prompts, Gemini / Anthropic calls, Tavily research, source validation

## Limits
Secondary data only: the tool cannot see informal power, undocumented workarounds, communication quality or employee perceptions. Scores are transparent diagnostic indices for consulting discussion, not validated measurements.
