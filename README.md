# Operating Model Analyzer

How are work, authority and coordination organized, and where are the likely misfits?
An organization-design diagnostic (DWO group project, Group 7, IIM Lucknow) built on three frameworks from Daft & Uppal:

1. **Structure**: structural dimensions (centralization, formalization, specialization, hierarchy) + mechanistic vs. organic, structural form
2. **Technology**: Thompson interdependence (pooled / sequential / reciprocal) + Perrow technology grid
3. **Environment–Strategy**: environmental uncertainty (simple/complex × stable/unstable) + Miles & Snow / Porter

## How it works (Model 1)

Three prescribed frameworks form the engine:

- **A · Structural Dimensions** SD1–SD7 scored 1–3; Mechanistic–Organic Index = mean of SD1, SD2, SD3, SD5 (≥3 rated): 1.0–1.6 Organic, 1.7–2.3 Mixed, 2.4–3.0 Mechanistic.
- **B · Environmental Uncertainty** EU1–EU6 (complexity, dynamism, financial resources, overall uncertainty 2×2, observed responses, sub-environments per segment).
- **C · Thompson's Interdependence** TI1–TI6 (units, pair type, required vs. observed coordination with gap = TI3 − TI4, grouping alignment, failure signals).

Pipeline:
1. The browser reads uploaded PDFs/Word/text (with page markers) and links (fetched by `/api/fetch-url`). Up to about 240,000 characters are sent in total; when documents are longer, the pages with the most organization-design content (committees, reporting lines, delegation, segments, risks, coordination, sites, strategy) are kept, with their original page numbers.
2. `/api/extract` asks the model for verbatim, page-referenced evidence per indicator. The server rejects evidence that does not cite a supplied source, downgrades non-verbatim quotes to inference, finds the page automatically and builds the **Evidence Register** (E1, E2 …).
3. `engine.js` (plain code, no AI) applies rules **R0–R8** (Appendix C), computes confidence and classifies every finding as Fit, Misfit, Gap, Tension or Evidence needed (Confirmed / Tentative / possible gap).
4. `/api/recommend` writes at least two design alternatives per major finding; problem, evidence, framework and rule come from the diagnosis.

**Confidence:** High = two independent sources incl. Tier 1 or Tier 3; Medium = one credible source; Low = inference or Tier 4 only; missing = Insufficient Evidence. Conflicts are retained and lower confidence one level.

**Rules follow the mid-term report:** Appendix A scales (1–3), MOI bands, Appendix B decision tree (in the extraction prompt), Appendix C rules R0–R8, Appendix D option sets and Section 5 confidence are in the CONFIG section of `engine.js`. Two choices the report leaves open are documented there and on the Method panel: the middle categories of EU1/EU2 sit on the lower side of the 2×2 (`MIDDLE_COUNTS_AS_HIGH`), and how TI6 adjusts confidence.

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

**Free backup AI (recommended):** create a free Mistral key (console.mistral.ai → Experiment plan → API Keys) and add `MISTRAL_API_KEY`. When every Gemini model is out of free quota, the site switches to Mistral automatically. Set `AI_ORDER=mistral,gemini` to use Mistral first. Optional: `MISTRAL_MODEL` (default `mistral-large-latest`).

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
