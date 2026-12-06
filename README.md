# Operating Model Analyzer

How are work, authority and coordination organized, and where are the likely misfits?
An organization-design diagnostic (DWO group project, Group 7, IIM Lucknow) built on three frameworks from Daft & Uppal:

1. **Structure**: structural dimensions (centralization, formalization, specialization, hierarchy) + mechanistic vs. organic, structural form
2. **Technology**: Thompson interdependence (pooled / sequential / reciprocal) + Perrow technology grid
3. **Environment–Strategy**: environmental uncertainty (simple/complex × stable/unstable) + Miles & Snow / Porter

## How it works

Documents only (current setting): the analysis uses only the documents you upload and the links you add (each link is fetched by `/api/fetch-url`, which reads web pages and PDFs). Web search is switched off in the interface; indicators the documents do not cover are shown as "insufficient evidence".

```
Browser                                   Vercel functions (/api)            Free service
read PDF / DOCX / TXT (pdf.js, mammoth)
  └─ docs ───────────────────────────────▶ /api/extract ───────────────────▶ Gemini API (free tier)
  ◀── validated evidence ─────────────────  reject evidence not tied to an uploaded document
fixed scoring rules (in index.html, not AI)
  └─ diagnosis ──────────────────────────▶ /api/recommend ─────────────────▶ Gemini
```

**No background knowledge.** The model is told to use only the uploaded documents. The server enforces it: an evidence item that does not name an uploaded document is rejected; a quote not found verbatim in its document is downgraded to "AI inference"; a rating left without valid evidence is cleared to "insufficient evidence". The results page shows how many items were rejected.

**Deterministic scoring.** Every classification, fit check, status and score is computed by fixed rules in `index.html` (`diagnose()`), listed on the page under *Method and scoring rules*. The same evidence always gives the same score, for any organization.

## Deploy for free (about 10 minutes, no credit card)

1. **Gemini API key (free):** go to https://aistudio.google.com, sign in with a Google account, click *Get API key* → *Create API key*. Do not enable billing.
2. *(Not needed while web search is off.)* `api/research.js` (Tavily search) is kept in the code for later; set `TAVILY_API_KEY` only if search is switched back on.
3. **GitHub:** create a new repository and upload all files in this folder (keep the `api` folder).
4. **Vercel (Hobby plan, free):** sign up at https://vercel.com with GitHub → *Add New → Project* → import the repository → Framework preset **Other** → no build command.
5. **Environment variables** (Project → Settings → Environment Variables):
   - `GEMINI_API_KEY` = your Gemini key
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
