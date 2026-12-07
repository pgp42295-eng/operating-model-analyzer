// Shared server code for the Operating Model Analyzer.
// Files starting with "_" inside /api are not exposed as routes by Vercel.

const API_URL = 'https://api.anthropic.com/v1/messages';
export const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const MAX_SEARCHES = Math.max(1, Math.min(20, parseInt(process.env.MAX_SEARCHES || '8', 10)));

// ---------- request helpers ----------
export function guard(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'Use POST' }); return false; }
  if (!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY) { res.status(500).json({ error: 'Server has no AI key. Add GEMINI_API_KEY (free) in Vercel > Settings > Environment Variables and redeploy.' }); return false; }
  return true;
}
export function body(req) {
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return req.body || {};
}
export function fail(res, e) {
  const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 500;
  res.status(status).json({ error: e.message || String(e) });
}

// ---------- Anthropic call, continuing paused turns ----------
export async function callClaude({ system, prompt, tools, max_tokens = 8000 }) {
  let messages = [{ role: 'user', content: prompt }];
  const all = [];
  for (let i = 0; i < 5; i++) {
    const r = await fetch(API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens, system, messages, ...(tools ? { tools } : {}) })
    });
    if (!r.ok) {
      const t = await r.text();
      const err = new Error(`Anthropic API ${r.status}: ${t.slice(0, 400)}`);
      err.status = r.status === 429 ? 429 : 502;
      throw err;
    }
    const j = await r.json();
    all.push(...(j.content || []));
    if (j.stop_reason === 'pause_turn') { messages = [...messages, { role: 'assistant', content: j.content }]; continue; }
    return { content: all, stop: j.stop_reason };
  }
  return { content: all, stop: 'pause_limit' };
}
// ---------- provider-neutral text generation ----------
// Free path: Google Gemini API free tier (GEMINI_API_KEY). Paid alternative: Anthropic (ANTHROPIC_API_KEY).
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
// Providers are tried in AI_ORDER (default "gemini,mistral"); the next one is used only when the
// previous one is out of quota, overloaded or not configured. Returns { text, engine }.
export async function callAI({ system, prompt, max_tokens = 8000 }) {
  const order = (process.env.AI_ORDER || 'gemini,mistral').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  const have = { gemini: !!process.env.GEMINI_API_KEY, mistral: !!process.env.MISTRAL_API_KEY, anthropic: !!process.env.ANTHROPIC_API_KEY };
  const list = [...order.filter(p => have[p]), ...['gemini', 'mistral', 'anthropic'].filter(p => have[p] && !order.includes(p))];
  if (!list.length) throw Object.assign(new Error('Server has no AI key. Add GEMINI_API_KEY or MISTRAL_API_KEY in Vercel > Settings > Environment Variables and redeploy.'), { status: 500 });
  const errs = [];
  for (const p of list) {
    try {
      if (p === 'gemini') { const r = await callGemini({ system, prompt, max_tokens }); return { text: r.text, engine: 'Gemini (' + r.model + ')' }; }
      if (p === 'mistral') { const r = await callMistral({ system, prompt, max_tokens }); return { text: r.text, engine: 'Mistral (' + r.model + ')' }; }
      const r = await callClaude({ system, prompt, max_tokens }); return { text: textOf(r.content), engine: 'Claude (' + MODEL + ')' };
    } catch (e) {
      errs.push(e);
      if (!(e.status === 429 || e.status === 503 || e.status === 502 || e.retryable)) throw e; // a real error: report it
    }
  }
  const e = errs[errs.length - 1];
  throw Object.assign(new Error(errs.map(x => x.message).join(' | ')), { status: e?.status || 503 });
}
export async function callLLM(opts) { return (await callAI(opts)).text; }

// ---------- Mistral (free "Experiment" plan works; 1 request per second) ----------
async function callMistral({ system, prompt, max_tokens }) {
  const key = process.env.MISTRAL_API_KEY;
  const models = [...new Set([process.env.MISTRAL_MODEL || 'mistral-large-latest', 'mistral-medium-latest', 'mistral-small-latest'])];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const start = Date.now(); const hit = [];
  for (const model of models) {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (Date.now() - start > 230000) break;
      let r;
      try {
        r = await fetch('https://api.mistral.ai/v1/chat/completions', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
          body: JSON.stringify({ model, temperature: 0.2, max_tokens: Math.min(Math.max(max_tokens, 8000), 32000), response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] })
        });
      } catch { await sleep(2000); continue; }
      if (r.ok) {
        const j = await r.json();
        const c = j.choices?.[0]?.message?.content;
        const text = Array.isArray(c) ? c.map(x => x.text || '').join('') : String(c || '');
        if (text.trim()) return { text, model };
        hit.push(model + ': empty answer'); break;
      }
      const t = await r.text();
      if (r.status === 429) { if (attempt < 3) { await sleep(2500 * (attempt + 1)); continue; } hit.push(model + ': rate limit'); break; }
      if (r.status >= 500) { if (attempt < 2) { await sleep(3000); continue; } hit.push(model + ': overloaded'); break; }
      if (r.status === 401) throw Object.assign(new Error('Mistral rejected the API key (401). Check MISTRAL_API_KEY in Vercel.'), { status: 500 });
      if (r.status === 400 || r.status === 404) { hit.push(model + ': ' + t.slice(0, 120)); break; } // e.g. prompt too long or model not on plan → next model
      throw Object.assign(new Error(`Mistral API ${r.status}: ${t.slice(0, 300)}`), { status: 502 });
    }
  }
  throw Object.assign(new Error('Mistral: ' + (hit.join('; ') || 'request failed') + '.'), { status: 503 });
}

// ---------- Gemini with free-tier resilience ----------
// Each model has its own free quota (requests per minute, input tokens per minute, requests per day).
// So: try the configured model, then every other text "flash" model the key can use; wait and retry once
// on a short per-minute limit; skip models whose daily quota is spent; report clearly what was hit.
const GBASE = 'https://generativelanguage.googleapis.com/v1beta';
let modelCache = { at: 0, list: [] };
async function discoverModels(key) {
  if (Date.now() - modelCache.at < 10 * 60 * 1000 && modelCache.list.length) return modelCache.list;
  try {
    const r = await fetch(`${GBASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    if (!r.ok) return [];
    const j = await r.json();
    const ver = n => { const m = n.match(/(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; };
    const list = (j.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => String(m.name || '').replace(/^models\//, ''))
      .filter(n => /flash/i.test(n) && !/image|tts|audio|live|embed|vision|thinking|native|computer|robotics|lyria|veo|imagen|8b/i.test(n))
      .sort((a, b) => (/latest/.test(b) - /latest/.test(a)) || (/preview|exp/.test(a) - /preview|exp/.test(b)) || (ver(b) - ver(a)) || (/lite/.test(a) - /lite/.test(b)));
    modelCache = { at: Date.now(), list };
    return list;
  } catch { return []; }
}
function quotaInfo(bodyText) {
  let j = null; try { j = JSON.parse(bodyText); } catch { }
  const det = j?.error?.details || [];
  const ids = det.flatMap(d => (d.violations || []).map(v => String(v.quotaId || v.quotaMetric || ''))).join(' ');
  const retry = det.map(d => d.retryDelay).find(Boolean);
  const secs = retry ? parseFloat(String(retry)) : null;
  const daily = /PerDay|per_day|Daily/i.test(ids) || /per day/i.test(j?.error?.message || '');
  return { daily, secs, ids };
}
async function callGemini({ system, prompt, max_tokens }) {
  const key = process.env.GEMINI_API_KEY;
  const start = Date.now(), BUDGET_MS = 230000;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const primary = [GEMINI_MODEL, ...(process.env.GEMINI_FALLBACKS || 'gemini-flash-lite-latest').split(',').map(x => x.trim()).filter(Boolean)];
  const models = [...new Set([...primary, ...(await discoverModels(key))])].slice(0, 8);
  const hit = { daily: [], minute: [], busy: [], missing: [] };
  let waited = false;
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Date.now() - start > BUDGET_MS) break;
      let r;
      try {
        r = await fetch(`${GBASE}/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: Math.max(max_tokens, 8192), responseMimeType: 'application/json' }
          })
        });
      } catch { await sleep(2000); continue; }
      if (r.ok) {
        const j = await r.json();
        const parts = j.candidates?.[0]?.content?.parts || [];
        const text = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
        if (text) return { text, model };
        hit.busy.push(model); break;
      }
      const t = await r.text();
      if (r.status === 429) {
        const q = quotaInfo(t);
        if (q.daily) { hit.daily.push(model); break; }
        const wait = q.secs ?? 30;
        if (!waited && wait <= 50 && Date.now() - start + wait * 1000 < BUDGET_MS) { waited = true; await sleep((wait + 1) * 1000); continue; }
        hit.minute.push(model); break;
      }
      if (r.status >= 500) { if (attempt < 2) { await sleep(2500 * (attempt + 1)); continue; } hit.busy.push(model); break; }
      if (r.status === 404 || r.status === 400 && /model|not found|not supported/i.test(t)) { hit.missing.push(model); break; }
      throw Object.assign(new Error(`Gemini API ${r.status}: ${t.slice(0, 300)}`), { status: 502 });
    }
  }
  const parts = [];
  if (hit.daily.length) parts.push(`daily free quota used up on ${hit.daily.length} model${hit.daily.length > 1 ? 's' : ''} (resets at midnight US Pacific time, 1:30 pm IST)`);
  if (hit.minute.length) parts.push(`per-minute limit on ${hit.minute.length} model${hit.minute.length > 1 ? 's' : ''} (wait 1–2 minutes)`);
  if (hit.busy.length) parts.push(`${hit.busy.length} model${hit.busy.length > 1 ? 's' : ''} overloaded`);
  const msg = parts.length ? `Gemini free tier: ${parts.join('; ')}. Try again later, use fewer or shorter documents, or enable billing on the Gemini key (a few rupees per run).` : 'Gemini request failed. Please try again.';
  throw Object.assign(new Error(msg), { status: hit.daily.length || hit.minute.length ? 429 : 503 });
}

// ---------- free web research: Tavily search API ----------
const QUERY_GROUPS = [
  { keys: ['structural_form', 'hierarchy', 'centralization'], q: (o) => `${o} organisation structure business units leadership reporting lines` },
  { keys: ['centralization', 'coordination'], q: (o) => `${o} decentralisation decision making local autonomy shared services operating model` },
  { keys: ['coordination', 'interdependence', 'specialization'], q: (o) => `${o} cross-functional teams integration supply chain functions` },
  { keys: ['formalization', 'analyzability', 'variety'], q: (o) => `${o} standard processes operations innovation digital transformation` },
  { keys: ['miles_snow', 'porter'], q: (o) => `${o} strategy competitive advantage annual report` },
  { keys: ['complexity', 'dynamism'], q: (o, ind) => `${o} ${ind} industry competition regulation market changes` }
];
export async function tavilyResearch(c, gaps) {
  const groups = QUERY_GROUPS.filter(g => g.keys.some(k => gaps.includes(k)));
  const queries = groups.map(g => g.q(c.org, c.ind || ''));
  const results = await Promise.all(queries.map(async query => {
    const r = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.TAVILY_API_KEY },
      body: JSON.stringify({ query, search_depth: 'advanced', chunks_per_source: 3, max_results: 5, include_answer: false, include_raw_content: false })
    });
    if (!r.ok) { const t = await r.text(); const err = new Error(`Tavily ${r.status}: ${t.slice(0, 300)}`); err.status = r.status === 429 || r.status === 432 ? 429 : 502; throw err; }
    return (await r.json()).results || [];
  }));
  const byUrl = new Map();
  for (const list of results) for (const x of list) {
    if (!x?.url || !/^https?:\/\//i.test(x.url) || !x.content) continue;
    const s = byUrl.get(x.url) || { url: x.url, title: x.title || '', page_age: x.published_date || '', quotes: [] };
    for (const chunk of String(x.content).split(/\[\.\.\.\]|\u2026\s*\u2026/)) {
      const q = chunk.replace(/\s+/g, ' ').trim().slice(0, 700);
      if (q.length > 40 && !s.quotes.includes(q) && s.quotes.length < 4) s.quotes.push(q);
    }
    if (s.quotes.length) byUrl.set(x.url, s);
  }
  const sources = [...byUrl.values()].slice(0, 25).map((s, i) => ({ id: 'W' + (i + 1), ...s }));
  return { sources, queries, resultsSeen: results.reduce((a, l) => a + l.length, 0) };
}

export const textOf = content => content.filter(b => b.type === 'text').map(b => b.text).join('');
export function parseJSON(t) {
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('The model did not return JSON.');
  return JSON.parse(t.slice(a, b + 1));
}

// ---------- indicator definitions (Daft & Uppal anchors) ----------
export const INDICATOR_TEXT = `INDICATORS. Ratings 1-5 describe DEGREE, not quality.
centralization: 1 = most decisions delegated to units/front line; 3 = mixed; 5 = key decisions (strategy, budgets, pricing, hiring, brands) held at the top / HQ.
formalization: 1 = few written rules, high discretion; 5 = extensive SOPs, manuals, standardized processes.
specialization: 1 = broad, overlapping roles; 5 = narrow, highly specialized roles and departments.
hierarchy: 1 = flat, few levels, wide spans; 5 = tall, many levels, multiple approval layers.
coordination (Daft ladder of horizontal linkage): 1 = information systems / rules only; 2 = liaison roles; 3 = task forces; 4 = full-time integrators (brand, project or category managers); 5 = permanent cross-functional teams / relational coordination.
variety (Perrow, core work): 1 = few exceptions, repetitive; 5 = frequent novel problems.
analyzability (Perrow): 1 = work cannot be reduced to procedures, needs judgment and experience; 5 = clear, known steps.
complexity (environment): 1 = few, similar external elements; 5 = many dissimilar elements (markets, regulators, competitors, technologies).
dynamism (environment): 1 = stable, predictable; 5 = rapid, unpredictable change.
CATEGORICAL (use exactly these values, or null):
structural_form: functional | divisional | geographic | matrix | horizontal | network | hybrid
interdependence (Thompson, dominant pattern among the key units): pooled | sequential | reciprocal. Name the units in "units".
miles_snow: prospector | analyzer | defender | reactor
porter: differentiation | cost_leadership | focused_differentiation | focused_cost`;

export const RESEARCH_HINTS = {
  centralization: 'who makes key decisions (HQ vs business units/regions), delegation, approval rules, shared services / GBS',
  formalization: 'standard processes, SOPs, policies, ERP/standardization programmes, compliance procedures',
  specialization: 'functional specialist departments, centres of excellence, role design',
  hierarchy: 'management layers, de-layering, reporting lines, leadership structure',
  structural_form: 'organization structure: business units, divisions, regions, categories, matrix reporting',
  interdependence: 'how units depend on each other: shared supply chain, platforms, handoffs between functions',
  coordination: 'cross-functional teams, integrator roles, category/brand managers, councils, task forces',
  variety: 'nature of core work: customization, innovation, exceptions vs standard repetitive operations',
  analyzability: 'whether core work follows defined processes or relies on expert judgment',
  complexity: 'number and diversity of markets, products, regulators, competitors',
  dynamism: 'pace of change in markets, technology, regulation, competition, disruption',
  miles_snow: 'strategic posture: innovation and new markets vs efficiency in a stable core',
  porter: 'basis of competition: premium/differentiated brands vs lowest cost'
};

// ---------- prompts ----------
export function researchPrompt(c, gaps) {
  const list = gaps.map(k => `- ${k}: ${RESEARCH_HINTS[k] || k}`).join('\n');
  return `You are the public-evidence research stage of an organization-design diagnostic.

ORGANIZATION: ${c.org}
INDUSTRY: ${c.ind}${c.hq ? `\nHQ: ${c.hq}` : ''}${c.focus ? `\nFOCUS: ${c.focus}` : ''}

Use the web_search tool to find credible PUBLIC evidence about this organization's CURRENT operating model for these indicators:
${list}

Prefer: annual reports and integrated reports, investor presentations and earnings-call coverage, official press releases and leadership/organization announcements, the company website, regulatory filings, reputable business news, published case studies, job postings. Prefer the last three years.

Rules:
- Write short factual sentences grouped under each indicator name. EVERY sentence must be supported by a search result citation.
- Do not state anything from memory. If a search finds nothing usable for an indicator, write "No public evidence found for <indicator>."
- Do not give ratings or opinions. Report what sources say.`;
}

export function extractPrompt(c, docs, web) {
  const docPart = docs.map(d => `=== SOURCE "${d.name}" (uploaded document) ===\n${d.text}`).join('\n\n');
  const webPart = web.map(w => `=== SOURCE "${w.id}" (web page: ${w.title || 'untitled'} | ${w.url}${w.page_age ? ' | ' + w.page_age : ''}) ===\n${w.quotes.map(q => '"' + q + '"').join('\n')}`).join('\n\n');
  const names = [...docs.map(d => `"${d.name}"`), ...web.map(w => `"${w.id}"`)].join(', ');
  return `You are the evidence-extraction stage of the "Operating Model Analyzer", an organization-design diagnostic grounded in Daft & Uppal, Organization Theory and Design. Your ONLY job is to extract evidence from the SOURCES below and rate indicators. Do not compute fit and do not give recommendations.

ORGANIZATION: ${c.org}
INDUSTRY: ${c.ind}${c.hq ? `\nHQ: ${c.hq}` : ''}${c.focus ? `\nFOCUS QUESTION: ${c.focus}` : ''}

SOURCES (the ONLY permitted evidence):
${docPart}${docPart && webPart ? '\n\n' : ''}${webPart}

STRICT EVIDENCE RULES
1. Use ONLY the sources above. Do NOT use your own background knowledge about this organization, even if you believe it is true. If the sources do not support a rating, the rating is null.
2. Every evidence item must quote the source verbatim (max 30 words; for web sources quote from the quoted lines) and set "source" to exactly one of: ${names}.
3. Category of every evidence item: "fact" (verifiable public fact: filing, reported org change, numbers), "company" (the organization's own claim: annual report narrative, press release), "third_party" (news, analyst, case claim), "inference" (your interpretation linking evidence to the indicator).
4. If evidence is absent or too weak, set rating or value to null and say in "missing" what public evidence would settle it. Absence of evidence is not evidence of absence.
5. If sources conflict, describe it in "contradiction" (name both sources and dates), then rate on the better-supported side or set null.
6. Rate the organization's current operating model (or the unit named in the focus question). State the unit of analysis and the period the evidence describes.

${INDICATOR_TEXT}

Return ONLY valid JSON, no prose, in this shape (every key present; max 3 evidence items per item):
{"org_summary":"2-3 sentences based only on the sources","unit_of_analysis":"...","as_of":"period the evidence describes","items":{
"centralization":{"rating":4,"rationale":"one or two sentences linking evidence to the anchor","evidence":[{"text":"verbatim quote","source":"exact source name","category":"company"}],"contradiction":"","missing":""},
"formalization":{...},"specialization":{...},"hierarchy":{...},"coordination":{...},"variety":{...},"analyzability":{...},"complexity":{...},"dynamism":{...},
"structural_form":{"value":"hybrid","rationale":"...","evidence":[...],"contradiction":"","missing":""},
"interdependence":{"value":"reciprocal","units":"...","rationale":"...","evidence":[...],"contradiction":"","missing":""},
"miles_snow":{"value":"analyzer",...},"porter":{"value":"differentiation",...}},
"evidence_gaps":["what could not be determined and which public source would help"]}`;
}

export function recommendPrompt(brief) {
  return `You are the recommendation stage of the "Operating Model Analyzer" (organization design, Daft & Uppal). The diagnosis below was computed by fixed rules from evidence in uploaded documents and retrieved public web sources. Do not change any rating or status and do not add new facts about the organization from your own knowledge; where a recommendation relies on something not in the diagnosis, state it as an assumption.

DIAGNOSIS:
${JSON.stringify(brief)}

Write:
1. For each framework (structure, technology, environment), 2-3 design recommendations that address its FAIL / PARTIAL checks (or protect PASS ones). Use course concepts: decision rights and delegation, centralization vs. decentralization, formalization, spans and layers, structural forms, horizontal linkage ladder (liaison, task force, integrator, teams), Thompson coordination by interdependence, Perrow's design per technology, uncertainty responses (buffering, boundary spanning, differentiation and integration), Miles & Snow and Porter design implications.
2. Three alternative operating-model options (for example more centralized, more decentralized, hybrid / federated), each with when it fits, benefits and risks.
3. Up to four specific kinds of public source that would most strengthen the weakest evidence.

Return ONLY JSON:
{"frameworks":{"structure":[{"action":"short imperative","why":"cite the check and theory","benefit":"...","risk":"trade-off","assumption":"..."}],"technology":[...],"environment":[...]},
"options":[{"name":"...","description":"...","fits_when":"...","benefits":"...","risks":"..."}],
"next_evidence":["..."]}`;
}

export const searchTool = () => [{ type: 'web_search_20250305', name: 'web_search', max_uses: MAX_SEARCHES }];

// ---------- turn web_search output into verifiable sources ----------
export function collectSources(content) {
  const meta = new Map();
  const queries = [];
  for (const b of content) {
    if (b.type === 'server_tool_use' && b.name === 'web_search' && b.input?.query) queries.push(b.input.query);
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      for (const r of b.content) if (r.type === 'web_search_result' && r.url) meta.set(r.url, { title: r.title || '', page_age: r.page_age || '' });
    }
  }
  const byUrl = new Map();
  for (const b of content) {
    if (b.type !== 'text' || !Array.isArray(b.citations)) continue;
    for (const ci of b.citations) {
      if (ci.type !== 'web_search_result_location' || !ci.url || !ci.cited_text) continue;
      if (!/^https?:\/\//i.test(ci.url)) continue;
      const s = byUrl.get(ci.url) || { url: ci.url, title: ci.title || meta.get(ci.url)?.title || '', page_age: meta.get(ci.url)?.page_age || '', quotes: [] };
      const q = String(ci.cited_text).replace(/\s+/g, ' ').trim();
      if (q && !s.quotes.includes(q) && s.quotes.length < 6) s.quotes.push(q);
      byUrl.set(ci.url, s);
    }
  }
  const sources = [...byUrl.values()].slice(0, 30).map((s, i) => ({ id: 'W' + (i + 1), ...s }));
  return { sources, queries, resultsSeen: meta.size };
}

// ---------- enforce "no background knowledge" ----------
const norm = s => String(s || '').toLowerCase().replace(/[‘’“”"'`]/g, '').replace(/[^\p{L}\p{N}%.\s]/gu, ' ').replace(/\s+/g, ' ').trim();
function isVerbatim(quote, hay) {
  const q = norm(quote).replace(/\.\.\.|…/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return false;
  if (hay.includes(q)) return true;
  const w = q.split(' ');
  if (w.length < 6) return false;
  let hit = 0, tot = 0;
  for (let i = 0; i + 6 <= w.length; i++) { tot++; if (hay.includes(w.slice(i, i + 6).join(' '))) hit++; }
  return tot > 0 && hit / tot >= 0.6;
}
export function validateExtraction(ext, docs, web) {
  const allowed = new Map();
  for (const d of docs) allowed.set(d.name.toLowerCase(), { label: d.name, kind: 'doc', hay: norm(d.text) });
  for (const w of web) allowed.set(w.id.toLowerCase(), { label: w.id, kind: 'web', hay: norm(w.quotes.join(' \n ')), url: w.url, title: w.title });
  const audit = { kept: 0, rejected: 0, paraphrased: 0, cleared: [] };
  const items = ext.items && typeof ext.items === 'object' ? ext.items : {};
  for (const [k, it] of Object.entries(items)) {
    if (!it || typeof it !== 'object') { items[k] = { rating: null, value: null, evidence: [] }; continue; }
    const ev = Array.isArray(it.evidence) ? it.evidence : [];
    const keep = [];
    for (const e of ev) {
      const raw = String(e?.source || '').trim();
      let a = allowed.get(raw.toLowerCase());
      if (!a) { const m = raw.match(/\bW\d+\b/i); if (m) a = allowed.get(m[0].toLowerCase()); }
      if (!a) { for (const [key, v] of allowed) if (v.kind === 'doc' && raw.toLowerCase().includes(key)) { a = v; break; } }
      if (!a) { audit.rejected++; continue; }
      const out = { text: String(e.text || ''), source: a.label, category: ['fact', 'company', 'third_party', 'inference'].includes(e.category) ? e.category : 'inference' };
      if (a.kind === 'web') { out.url = a.url; out.title = a.title; }
      if (!isVerbatim(out.text, a.hay)) { out.category = 'inference'; out.paraphrase = true; audit.paraphrased++; }
      keep.push(out); audit.kept++;
    }
    it.evidence = keep;
    const had = (typeof it.rating === 'number') || (it.value && it.value !== 'unknown');
    if (!keep.length && had) {
      it.rating = null; it.value = null;
      it.missing = it.missing || 'No evidence in the uploaded documents or retrieved public sources.';
      audit.cleared.push(k);
    }
  }
  ext.items = items;
  ext.audit = audit;
  return ext;
}

// =====================================================================
// MODEL 1: evidence-pack extraction (mid-term report, Appendices A and B)
// =====================================================================
const EV = '{"source":"S1","location":"p. 12","statement":"verbatim quote, max 40 words","classification":"fact|company_claim|third_party_claim|inference"}';
export function packPrompt(ctx, sources) {
  const C = ctx || {};
  const ctxLines = [
    ['Organization', C.org], ['Industry', C.ind], ['Revenue band', C.revenue], ['Employee band', C.employees], ['Countries / geographic presence', C.geo],
    ['Ownership structure', C.ownership], ['Business model', C.model], ['Life-cycle stage', C.lifecycle], ['Stated strategy', C.strategy], ['Main organizational concern', C.concern]
  ].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
  const src = sources.map(s => `=== SOURCE ${s.id} | ${s.typeLabel || s.type || 'document'} | "${s.name}" ===\n${s.text}`).join('\n\n');
  return `You are the evidence-extraction stage of the "Operating Model Analyzer". Extract evidence from the SOURCES and rate indicators on the fixed scales below. Fixed rules outside your control do all diagnosis: do not judge fit and do not recommend anything.

COMPANY CONTEXT (from the user's Company Context Form; context only, NOT evidence):
${ctxLines}

SOURCES (the ONLY permitted evidence; "[page N]" marks PDF pages):
${src}

STRICT RULES
1. Use ONLY the sources. Never use background knowledge. If the sources do not support a rating, the value is null ("Insufficient evidence") and "missing" says what public evidence would settle it. Never score missing evidence as Low.
2. Every evidence item: "source" = a source ID (S1, S2…); "location" = page from the nearest preceding [page N] marker ("p. N") or a section; "statement" = a VERBATIM quote; "classification": fact (verifiable from a regulated, audited or independent source, e.g. segment structure, figures), company_claim (the firm's own description or intention, e.g. "we empower local teams"), third_party_claim (an independent observer's characterization), inference (a conclusion drawn by applying theory; use sparingly).
3. If sources conflict, keep BOTH quotes and describe the conflict in "conflict" (sources, dates). Prefer the higher-tier, more recent, more specific source.
4. Absence is not evidence: no mention of a role does not mean it is absent; leave it null.
5. Max 4 evidence items per indicator.

SCALES (value 1, 2 or 3; Appendix A)
SD1 Formalization: 1 few written rules beyond legal minimum, broad role descriptions | 2 core processes documented, some certified systems | 3 most activities governed by written procedures, manuals, certified systems.
SD2 Specialization: 1 broad, multi-role jobs, team-based titles | 2 mix of broad and narrow roles | 3 narrow, single-task roles, many distinct functions.
SD3 Hierarchy: count visible management layers below the CEO in "layers" (number) if possible; 1 ≤3 layers | 2 4–5 | 3 ≥6.
SD4 Complexity: 1 few units, one country, few sites | 2 several units or regions | 3 many units, many countries and sites.
SD5 Centralization (rate overall AND per decision type in "decisions": pricing, capital expenditure, hiring, portfolio, marketing…; mark market_facing true for pricing, portfolio, marketing, local product decisions): 1 decided at unit or local level | 2 shared or tiered approval | 3 reserved for headquarters or board.
SD6 Grouping: functional | divisional | geographic | matrix | virtual network | holacracy | hybrid (list the parts and their grouping in "parts").
SD7 Linkage (highest rung present): 1 none or information systems only | 2 liaison roles or task forces | 3 integrators, cross-functional teams or relational coordination.
EU1 Environmental complexity: list each material external sector evidenced in "sectors", choosing from: industry, raw materials, market, human resources, international, government, natural, sociocultural, economic conditions, technology, financial resources. Value: 1 ≤3 similar sectors | 2 4–5 sectors | 3 ≥6 dissimilar sectors.
EU2 Dynamism: 1 change slow and predictable | 2 periodic or partially predictable | 3 frequent, unpredictable change.
EU3 Financial resources: 1 abundant | 2 adequate | 3 scarce.
EU5 Responses observed (boundary spanning, buffering, integrating roles, planning and forecasting units; list them in "responses"): 1 none evidenced | 2 few | 3 many.
EU6 Sub-environment variation: "uniform" or "varied". If varied, list segments with their own EU1 and EU2 values.
STRAT Stated strategy of local responsiveness in the sources: true | false | null.
TI1 Units: main units and shared-service centres; external partners or outsourcers with external: true.
TI2 For each KEY pair of units, classify with this decision tree (Appendix B): (1) Does work, material or information pass from X to Y as an input? No → "pooled" (they share only resources, brand or capital). Yes → (2) Does Y's output also return to X and change X's work in the same task cycle (joint design, iterative planning, shared customer solution)? Yes → "reciprocal", No → "sequential". (3) If evidence supports two types, record the higher one and classify its evidence as inference.
TI4 Observed coordination per pair (highest rung): 1 rules / standardization | 2 plans, schedules, scheduled meetings, task forces | 3 mutual adjustment: integrators, teams, relational coordination.
TI5 Grouping alignment per pair: "aligned" (share a reporting line, leadership forum or location) | "partially aligned" | "split".
TI6 Failure signals per pair: "none" | "some" | "repeated" (delays, duplicated effort, launch failures, restructurings citing silos or handover problems), with quotes.

Return ONLY JSON:
{"company_overview":"2-3 sentences from the sources only","as_of":"period the evidence describes",
"source_meta":[{"source":"S1","publisher":"…","date":"YYYY or YYYY-MM"}],
"ind":{"SD1":{"value":2,"rationale":"…","evidence":[${EV}],"conflict":"","missing":""},
 "SD2":{…},"SD3":{"value":2,"layers":4,…},"SD4":{…},
 "SD5":{"value":3,"decisions":[{"decision":"Pricing","value":3,"market_facing":true,"evidence":[…]}],"rationale":"…","evidence":[…],"conflict":"","missing":""},
 "SD6":{"value":"hybrid","parts":[{"part":"…","grouping":"geographic"}],…},"SD7":{…},
 "EU1":{"value":3,"sectors":[{"sector":"market","evidence":[…]}],…},"EU2":{…},"EU3":{…},
 "EU5":{"value":2,"responses":["…"],…},"EU6":{"value":"varied",…},"STRAT":{"value":true,"evidence":[…]}},
"segments":[{"name":"…","EU1":{"value":3,"evidence":[…]},"EU2":{"value":2,"evidence":[…]}}],
"units":[{"name":"…","kind":"business unit|department|shared services|region|external partner","external":false,"evidence":[…]}],
"pairs":[{"a":"unit","b":"unit","type":"reciprocal","type_evidence":[…],"observed":1,"mechanisms":"…","observed_evidence":[…],"grouped":"split","grouped_evidence":[…],"signals":"some","failure_signals":[…],"conflict":""}],
"evidence_gaps":["…"]}`;
}

// Flatten, verify and number every evidence item; find page numbers from the source text.
export function buildPack(raw, sources) {
  const S = new Map(sources.map(s => [s.id.toLowerCase(), s]));
  const pagesOf = new Map();
  for (const s of sources) {
    const parts = String(s.text || '').split(/\[page (\d+)\]/i);
    const pages = [];
    if (parts.length > 1) { if (parts[0].trim()) pages.push({ page: null, hay: norm(parts[0]) }); for (let i = 1; i < parts.length; i += 2) pages.push({ page: +parts[i], hay: norm(parts[i + 1] || '') }); }
    else pages.push({ page: null, hay: norm(s.text) });
    pagesOf.set(s.id, pages);
  }
  const register = []; const key = new Map();
  const audit = { kept: 0, rejected: 0, paraphrased: 0, cleared: [] };
  const take = (list, code, scope) => {
    const ids = [];
    for (const e of Array.isArray(list) ? list : []) {
      if (!e || !(e.statement || e.text)) continue;
      const rawS = String(e.source || '').trim(); const m = rawS.match(/\bS\d+\b/i);
      const s = S.get((m ? m[0] : rawS).toLowerCase());
      if (!s) { audit.rejected++; continue; }
      const statement = String(e.statement || e.text).trim().slice(0, 600);
      const k = s.id + '|' + norm(statement);
      if (key.has(k)) { const ex = register[key.get(k)]; if (code && !ex.indicators.includes(code)) ex.indicators.push(code); ids.push(ex.id); continue; }
      let page = null, verbatim = false;
      for (const p of pagesOf.get(s.id)) if (isVerbatim(statement, p.hay)) { verbatim = true; page = p.page; break; }
      const cls = ['fact', 'company_claim', 'third_party_claim', 'inference'].includes(e.classification) ? e.classification : 'inference';
      const loc = page ? 'p. ' + page : (String(e.location || '').slice(0, 40) || (s.kind === 'web' ? 'web page' : 'document')) + (verbatim ? '' : ' (reported)');
      const item = { id: 'E' + String(register.length + 1).padStart(2, '0'), source: s.id, location: loc, statement, classification: verbatim ? cls : 'inference', verbatim, indicators: code ? [code] : [], scope: scope || 'Organization' };
      if (!verbatim) audit.paraphrased++;
      key.set(k, register.length); register.push(item); ids.push(item.id); audit.kept++;
    }
    return ids;
  };
  const r = raw || {}; const RI = r.ind || {}; const ind = {};
  // Accept 1/2/3 as numbers, numeric strings ("2", "2 (4–5 layers)") or the scale words of Appendix A.
  const n3 = v => {
    if (typeof v === 'number') return v === 1 || v === 2 || v === 3 ? v : null;
    if (v === null || v === undefined) return null;
    const t = String(v).toLowerCase().trim();
    if (!t || /^(null|n\/?a|unknown|insufficient)/.test(t)) return null;
    const d = t.match(/^\s*([123])(\b|\.|\s|$)/); if (d) return +d[1];
    const W = [[/moderately|medium|moderate|mixed|tiered|shared|adequate|\bfew\b|rung\s*2|planning|partial|several/, 2],
      [/decentrali|\bflat\b|\blow\b|simple|abundant|\bnone\b|rung\s*1|standardi|local level/, 1],
      [/unstable|centrali|\btall\b|\bhigh\b|complex|scarce|\bmany\b|rung\s*3|mutual|headquarters|board/, 3],
      [/\bstable\b/, 1]];
    for (const [rx, n] of W) if (rx.test(t)) return n;
    return null;
  };
  const num = v => { if (typeof v === 'number' && v > 0) return v; const m = String(v ?? '').match(/\d+/); return m ? +m[0] : null; };
  for (const code of ['SD1', 'SD2', 'SD3', 'SD4', 'SD5', 'SD7', 'EU1', 'EU2', 'EU3', 'EU5']) {
    const x = RI[code] || {}; const ev = take(x.evidence, code); let value = n3(x.value);
    if (value !== null && !ev.length) { value = null; audit.cleared.push(code); }
    const o = { value, ev, rationale: String(x.rationale || ''), conflict: String(x.conflict || ''), missing: String(x.missing || (value === null ? 'No evidence found in the sources.' : '')) };
    if (code === 'SD3' && ev.length) { const L = num(x.layers) || (/layer/i.test(String(x.value ?? '')) ? num(x.value) : null); if (L) { o.layers = L; if (o.value === null) o.value = L >= 6 ? 3 : L >= 4 ? 2 : 1; } }
    if (o.value === null && ev.length) o.missing = String(x.missing || 'Evidence was found but no rating could be read from it; review the entries and rate manually.');
    if (code === 'SD5') o.decisions = (Array.isArray(x.decisions) ? x.decisions : []).slice(0, 8).map(d => ({ decision: String(d?.decision || 'Decision'), value: n3(d?.value), market_facing: !!d?.market_facing, ev: take(d?.evidence, 'SD5', 'Decision: ' + (d?.decision || '')), conflict: String(d?.conflict || '') })).filter(d => d.value && d.ev.length);
    if (code === 'EU1') o.sectors = (Array.isArray(x.sectors) ? x.sectors : []).slice(0, 11).map(t => ({ sector: String(t?.sector || ''), ev: take(t?.evidence, 'EU1', 'Sector: ' + (t?.sector || '')) })).filter(t => t.sector && t.ev.length);
    if (code === 'EU5') o.responses = Array.isArray(x.responses) ? x.responses.map(String).slice(0, 8) : [];
    ind[code] = o;
  }
  { const x = RI.SD6 || {}; const ev = take(x.evidence, 'SD6'); let v = typeof x.value === 'string' ? x.value.toLowerCase().trim() : null;
    if (v === 'network') v = 'virtual network';
    if (!['functional', 'divisional', 'geographic', 'matrix', 'virtual network', 'holacracy', 'hybrid'].includes(v)) v = null;
    if (v && !ev.length) { v = null; audit.cleared.push('SD6'); }
    ind.SD6 = { value: v, ev, parts: (Array.isArray(x.parts) ? x.parts : []).filter(p => p && p.part).map(p => ({ part: String(p.part), grouping: String(p.grouping || '').toLowerCase() })), rationale: String(x.rationale || ''), conflict: String(x.conflict || ''), missing: String(x.missing || '') }; }
  { const x = RI.EU6 || {}; const ev = take(x.evidence, 'EU6'); let v = ['uniform', 'varied'].includes(String(x.value).toLowerCase()) ? String(x.value).toLowerCase() : null; if (v && !ev.length) v = null;
    ind.EU6 = { value: v, ev, rationale: String(x.rationale || ''), conflict: String(x.conflict || ''), missing: String(x.missing || '') }; }
  { const x = RI.STRAT || {}; const ev = take(x.evidence, 'STRAT'); let v = typeof x.value === 'boolean' ? x.value : null; if (v !== null && !ev.length) v = null;
    ind.STRAT = { value: v, ev, rationale: String(x.rationale || ''), conflict: String(x.conflict || '') }; }
  const segments = (Array.isArray(r.segments) ? r.segments : []).slice(0, 8).filter(sg => sg && sg.name).map(sg => {
    const f = c => { const x = sg[c] || {}; const ev = take(x.evidence, 'EU6', 'Segment: ' + sg.name); let v = n3(x.value); if (v !== null && !ev.length) v = null; return { value: v, ev, conflict: String(x.conflict || '') }; };
    return { name: String(sg.name), EU1: f('EU1'), EU2: f('EU2') };
  });
  const units = (Array.isArray(r.units) ? r.units : []).slice(0, 20).filter(u => u && u.name).map(u => ({ name: String(u.name), kind: String(u.kind || ''), external: !!u.external || /partner|outsourc|vendor|contract/i.test(String(u.kind || '')), ev: take(u.evidence, 'TI1', 'Unit: ' + u.name) }));
  const pairs = (Array.isArray(r.pairs) ? r.pairs : []).slice(0, 20).filter(p => p && p.a && p.b).map(p => {
    const sc = 'Pair: ' + p.a + ' ↔ ' + p.b;
    const type_ev = take(p.type_evidence, 'TI2', sc), observed_ev = take(p.observed_evidence, 'TI4', sc), grouped_ev = take(p.grouped_evidence, 'TI5', sc), signals_ev = take(p.failure_signals, 'TI6', sc);
    let type = ['pooled', 'sequential', 'reciprocal'].includes(String(p.type).toLowerCase()) ? String(p.type).toLowerCase() : null; if (type && !type_ev.length) type = null;
    let observed = n3(p.observed); if (observed !== null && !observed_ev.length) observed = null;
    let grouped = ['aligned', 'partially aligned', 'split'].includes(String(p.grouped).toLowerCase()) ? String(p.grouped).toLowerCase() : null; if (grouped && !grouped_ev.length) grouped = null;
    let signals = ['none', 'some', 'repeated'].includes(String(p.signals).toLowerCase()) ? String(p.signals).toLowerCase() : null; if ((signals === 'some' || signals === 'repeated') && !signals_ev.length) signals = null;
    return { a: String(p.a), b: String(p.b), type, type_ev, observed, observed_ev, mechanisms: String(p.mechanisms || ''), grouped, grouped_ev, signals, signals_ev, conflict: String(p.conflict || '') };
  });
  const meta = {}; for (const m of Array.isArray(r.source_meta) ? r.source_meta : []) { const id = String(m?.source || '').toUpperCase(); if (S.has(id.toLowerCase())) meta[id] = { publisher: String(m.publisher || ''), date: String(m.date || '') }; }
  return { company_overview: String(r.company_overview || ''), as_of: String(r.as_of || ''), source_meta: meta, register, ind, segments, units, pairs, evidence_gaps: Array.isArray(r.evidence_gaps) ? r.evidence_gaps.map(String).slice(0, 12) : [], audit };
}

export function altPrompt(ctx, findings) {
  return `You are the recommendation stage of the "Operating Model Analyzer" (organization design, Daft & Uppal). Fixed rules (Appendix C) produced the findings below. For EACH finding, give at least TWO design alternatives, drawn from that finding's "options" (the rule's option set, Appendix D) and made specific to THIS company's context. Never recommend one universal structure. Never add facts about the company that are not in the findings or context. Where the finding is tentative or a possible gap, say what internal evidence should be checked first.

COMPANY CONTEXT: ${JSON.stringify(ctx)}
FINDINGS: ${JSON.stringify(findings)}

Return ONLY JSON:
{"recommendations":[{"finding":"F3","alternatives":[{"option":"the option-set item used","change":"the specific organizational change for this company","benefits":"expected benefits","risks":"risks and trade-offs","assumptions":"assumptions and further information needed"},{…}]}]}`;
}
