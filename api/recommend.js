import { guard, body, fail, callClaude, recommendPrompt, parseJSON, textOf } from './_lib.js';

// POST { brief } -> { frameworks, options, next_evidence }
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const { brief } = body(req);
    if (!brief) return res.status(400).json({ error: 'brief is required' });
    const r = await callClaude({
      system: 'You write organization-design recommendations from a supplied diagnosis only. Output JSON only.',
      prompt: recommendPrompt(brief),
      max_tokens: 6000
    });
    res.status(200).json(parseJSON(textOf(r.content)));
  } catch (e) { fail(res, e); }
}
