import { guard, body, fail, callClaude, researchPrompt, searchTool, collectSources, tavilyResearch, RESEARCH_HINTS } from './_lib.js';

// POST { ctx:{org,ind,hq,focus}, gaps:[indicator keys] } -> { sources:[{id,url,title,page_age,quotes}], queries }
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const { ctx, gaps } = body(req);
    if (!ctx?.org || !ctx?.ind) return res.status(400).json({ error: 'ctx.org and ctx.ind are required' });
    const keys = (Array.isArray(gaps) && gaps.length ? gaps : Object.keys(RESEARCH_HINTS)).filter(k => RESEARCH_HINTS[k]);
    if (process.env.TAVILY_API_KEY) {
      const out = await tavilyResearch(ctx, keys);
      return res.status(200).json({ ...out, gaps: keys, engine: 'tavily' });
    }
    if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'Web research needs TAVILY_API_KEY (free at app.tavily.com). Add it in Vercel and redeploy.' });
    const r = await callClaude({
      system: 'You research organizations using web search only. You never state facts from memory; every factual sentence must carry a search citation.',
      prompt: researchPrompt(ctx, keys),
      tools: searchTool(),
      max_tokens: 6000
    });
    const out = collectSources(r.content);
    res.status(200).json({ ...out, gaps: keys });
  } catch (e) { fail(res, e); }
}
