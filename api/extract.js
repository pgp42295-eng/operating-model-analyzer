import { guard, body, fail, callClaude, extractPrompt, parseJSON, textOf, validateExtraction } from './_lib.js';

// POST { ctx, docs:[{name,text}], web:[{id,url,title,page_age,quotes}] } -> validated extraction JSON
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const { ctx, docs = [], web = [] } = body(req);
    if (!ctx?.org || !ctx?.ind) return res.status(400).json({ error: 'ctx.org and ctx.ind are required' });
    const D = docs.filter(d => d && d.name && d.text).map(d => ({ name: String(d.name).slice(0, 120), text: String(d.text).slice(0, 120000) }));
    const W = web.filter(w => w && w.id && Array.isArray(w.quotes) && w.quotes.length);
    if (!D.length && !W.length) return res.status(400).json({ error: 'No sources to extract from.' });
    const r = await callClaude({
      system: 'You extract organization-design evidence strictly from supplied sources. Never use background knowledge. Output JSON only.',
      prompt: extractPrompt(ctx, D, W),
      max_tokens: 10000
    });
    const ext = validateExtraction(parseJSON(textOf(r.content)), D, W);
    res.status(200).json(ext);
  } catch (e) { fail(res, e); }
}
