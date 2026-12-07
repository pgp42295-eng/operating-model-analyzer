import { guard, body, fail, callAI, packPrompt, buildPack, parseJSON } from './_lib.js';

// POST { ctx, sources:[{id,name,type,typeLabel,kind,text}] } -> evidence pack (register, indicators, units, pairs, segments)
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const { ctx, sources = [] } = body(req);
    if (!ctx?.org || !ctx?.ind) return res.status(400).json({ error: 'Organization name and industry are required.' });
    const S = sources.filter(s => s && s.id && s.text).slice(0, 12).map(s => ({ id: String(s.id).toUpperCase(), name: String(s.name || s.id).slice(0, 140), type: String(s.type || ''), typeLabel: String(s.typeLabel || ''), kind: s.kind === 'web' ? 'web' : 'doc', text: String(s.text).slice(0, 250000) }));
    if (!S.length) return res.status(400).json({ error: 'No sources to extract from.' });
    const { text, engine } = await callAI({
      system: 'You extract organization-design evidence strictly from supplied sources, quoting verbatim with page numbers. Never use background knowledge. Output JSON only.',
      prompt: packPrompt(ctx, S),
      max_tokens: 24000
    });
    res.status(200).json({ ...buildPack(parseJSON(text), S), engine });
  } catch (e) { fail(res, e); }
}
