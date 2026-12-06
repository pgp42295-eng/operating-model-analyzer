// Shared server code for the Operating Model Analyzer.
// Files starting with "_" inside /api are not exposed as routes by Vercel.

const API_URL = 'https://api.anthropic.com/v1/messages';
export const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const MAX_SEARCHES = Math.max(1, Math.min(20, parseInt(process.env.MAX_SEARCHES || '8', 10)));

// ---------- request helpers ----------
export function guard(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'Use POST' }); return false; }
  if (!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY) { res.status(500).json({ error: 'Server has no AI key. Add GEMINI_API_KEY (free) in Vercel > Settings > Environment Variables and redeploy.' }); return false; }
  const code = process.env.ACCESS_CODE;
  if (code && req.headers['x-access-code'] !== code) { res.status(401).json({ error: 'Access code required.' }); return false; }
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
export async function callLLM({ system, prompt, max_tokens = 8000 }) {
  if (process.env.GEMINI_API_KEY) {
    // Try the main model, then lighter fallbacks; retry each on overload (503/500) with backoff.
    const models = [...new Set([GEMINI_MODEL, ...(process.env.GEMINI_FALLBACKS || 'gemini-flash-lite-latest').split(',').map(x => x.trim()).filter(Boolean)])];
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    let lastErr = null;
    for (const model of models) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        let r;
        try {
          r = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.2, maxOutputTokens: Math.max(max_tokens, 8192), responseMimeType: 'application/json' }
            })
          });
        } catch (e) { lastErr = e; await sleep(2000 * (attempt + 1)); continue; }
        if (r.ok) {
          const j = await r.json();
          const parts = j.candidates?.[0]?.content?.parts || [];
          const text = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
          if (text) return text;
          lastErr = new Error('Gemini returned no text' + (j.candidates?.[0]?.finishReason ? ' (' + j.candidates[0].finishReason + ')' : '') + '.');
          break; // try next model
        }
        const t = await r.text();
        if (r.status === 503 || r.status === 500 || r.status === 502) { lastErr = Object.assign(new Error('Gemini is overloaded right now (' + r.status + '). Please try again in a minute.'), { status: 503 }); await sleep(2500 * (attempt + 1)); continue; }
        if (r.status === 429) { lastErr = Object.assign(new Error('Gemini free-tier limit reached. Wait a minute (or until the daily reset) and try again.'), { status: 429 }); break; } // next model has its own quota
        if (r.status === 404 || r.status === 400 && /model/i.test(t)) { lastErr = Object.assign(new Error(`Gemini model "${model}" not available: ${t.slice(0, 200)}`), { status: 502 }); break; }
        throw Object.assign(new Error(`Gemini API ${r.status}: ${t.slice(0, 400)}`), { status: 502 });
      }
    }
    throw lastErr || new Error('Gemini request failed.');
  }
  const r = await callClaude({ system, prompt, max_tokens });
  return textOf(r.content);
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
