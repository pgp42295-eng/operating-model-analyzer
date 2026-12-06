import { body, fail } from './_lib.js';
import { extractText, getDocumentProxy } from 'unpdf';

// POST { url } -> { url, title, text, type }
// Fetches a public web page or PDF the user named and returns its readable text.
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_CHARS = 150000;

function blockedHost(h) {
  h = h.toLowerCase();
  return h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === '0.0.0.0' || h === '[::1]' ||
    /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
}
const decode = s => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
export function htmlToText(html) {
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim());
  let t = html.replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  t = decode(t).replace(/[ \t\f\v]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  return { title, text: t };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  try {
    const { url } = body(req);
    let u;
    try { u = new URL(String(url || '')); } catch { return res.status(400).json({ error: 'That is not a valid link.' }); }
    if (!/^https?:$/.test(u.protocol) || blockedHost(u.hostname)) return res.status(400).json({ error: 'Only public http(s) links are allowed.' });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    let r;
    try {
      r = await fetch(u, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (compatible; OperatingModelAnalyzer/1.0; student project)', accept: 'text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5' } });
    } catch (e) {
      return res.status(502).json({ error: e.name === 'AbortError' ? 'The site took too long to respond.' : 'Could not reach that site.' });
    } finally { clearTimeout(timer); }
    if (!r.ok) return res.status(502).json({ error: `The site answered ${r.status}. It may block automated access; download the file and upload it instead.` });
    const len = +r.headers.get('content-length') || 0;
    if (len > MAX_BYTES) return res.status(413).json({ error: 'File is larger than 25 MB. Download it and upload the relevant pages instead.' });
    const type = (r.headers.get('content-type') || '').toLowerCase();
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'File is larger than 25 MB. Download it and upload the relevant pages instead.' });
    const isPdf = type.includes('pdf') || (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46);
    let title = '', text = '';
    if (isPdf) {
      const pdf = await getDocumentProxy(buf);
      const out = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(out.text) ? out.text : [String(out.text || '')];
      text = pages.map((t, i) => `[page ${i + 1}] ${t}`).join('\n');
      title = decodeURIComponent(u.pathname.split('/').pop() || '') || 'PDF';
    } else if (type.includes('html') || type.includes('xml') || type === '') {
      ({ title, text } = htmlToText(new TextDecoder('utf-8').decode(buf)));
    } else if (type.startsWith('text/')) {
      text = new TextDecoder('utf-8').decode(buf);
    } else {
      return res.status(415).json({ error: `Unsupported content type (${type}). Use a web page or PDF link.` });
    }
    text = text.replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS);
    if (text.length < 50) return res.status(422).json({ error: 'No readable text found (the page may need JavaScript, or the PDF is scanned). Upload the document instead.' });
    res.status(200).json({ url: r.url || u.href, title, text, type: isPdf ? 'pdf' : 'html' });
  } catch (e) { fail(res, e); }
}
