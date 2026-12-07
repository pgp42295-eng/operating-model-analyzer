import { guard, body, fail, callAI, altPrompt, parseJSON } from './_lib.js';

// POST { ctx, findings:[{id,rule,type,title,statement,framework,evidence:[...]}] } -> { recommendations:[{finding, alternatives:[...]}] }
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const { ctx = {}, findings = [] } = body(req);
    const F = findings.filter(f => f && f.id).slice(0, 10);
    if (!F.length) return res.status(200).json({ recommendations: [] });
    const { text, engine } = await callAI({
      system: 'You propose organization-design alternatives for diagnosed problems only. Output JSON only.',
      prompt: altPrompt(ctx, F),
      max_tokens: 10000
    });
    const ids = new Set(F.map(f => f.id));
    const out = parseJSON(text);
    const recs = (Array.isArray(out.recommendations) ? out.recommendations : [])
      .filter(r => r && ids.has(String(r.finding)))
      .map(r => ({ finding: String(r.finding), alternatives: (Array.isArray(r.alternatives) ? r.alternatives : []).filter(a => a && a.change).slice(0, 4)
        .map(a => ({ option: String(a.option || ''), change: String(a.change), benefits: String(a.benefits || ''), risks: String(a.risks || ''), assumptions: String(a.assumptions || '') })) }))
      .filter(r => r.alternatives.length >= 2);
    res.status(200).json({ recommendations: recs, engine });
  } catch (e) { fail(res, e); }
}
