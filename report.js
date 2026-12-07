/* Operating Model Analyzer – downloadable PDF report (jsPDF + jsPDF-AutoTable)
 * OMA_PDF(jsPDF, last, OMA) → jsPDF document. Everything comes from the diagnosis on screen:
 * the evidence pack, the fixed-rule findings, the final classifications and the AI-written alternatives.
 */
(function (root) {
  'use strict';
  const INK = [20, 18, 17], MUTE = [93, 89, 85], ACC = [255, 74, 28], PANEL = [246, 245, 242], RULE = [222, 218, 212];
  const COL = { Fit: [29, 122, 68], Misfit: [196, 22, 28], Gap: [168, 110, 0], Tension: [107, 63, 160], 'Partial fit': [168, 110, 0], 'Evidence needed': [138, 135, 131], 'Insufficient evidence': [138, 135, 131] };
  const colOf = t => COL[t] || COL['Evidence needed'];
  // Standard PDF fonts use WinAnsi: map the symbols the app uses, drop anything else they cannot draw.
  const san = s => String(s ?? '').replace(/↔/g, '<->').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/×/g, 'x').replace(/≈/g, '~').replace(/≠/g, '!=').replace(/₹/g, 'Rs ').replace(/[→⟶]/g, '->').replace(/−/g, '-')
    .replace(/[ -​ ]/g, ' ').replace(/[^\x09\x0A\x0D\x20-\x7E¡-ÿ–—‘’“”•…€]/g, '');
  const trunc = (s, n) => { s = san(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  function OMA_PDF(jsPDF, L, O) {
    const { c, pack, dg } = L;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 48, CW = W - 2 * M, BOTTOM = H - 56;
    const when = L.when || new Date().toLocaleString();
    let y = M;
    const newPage = () => { doc.addPage(); y = M; };
    const ensure = h => { if (y + h > BOTTOM) newPage(); };
    const font = (size, style, color) => { doc.setFont('helvetica', style || 'normal'); doc.setFontSize(size); doc.setTextColor(...(color || INK)); };
    const para = (text, o) => {
      o = o || {}; const size = o.size || 10, lh = size * 1.38, x = M + (o.indent || 0);
      font(size, o.style, o.color);
      const lines = doc.splitTextToSize(san(text), CW - (o.indent || 0));
      for (const ln of lines) { ensure(lh); doc.text(ln, x, y + size); y += lh; }
      y += o.after ?? 6;
    };
    const bullets = (items, o) => { for (const it of items) { ensure(14); font(10, 'normal'); doc.text('•', M + 2, y + 10); para(it, Object.assign({ indent: 14, after: 3 }, o)); } y += 4; };
    const h1 = (num, text) => {
      if (y > M + 10) { ensure(120); } font(18, 'bold'); doc.setFillColor(...ACC); doc.rect(M, y, 4, 22, 'F');
      doc.text(san((num ? num + '  ' : '') + text), M + 14, y + 17); y += 34;
    };
    const h2 = text => { ensure(40); font(12.5, 'bold'); doc.text(san(text), M, y + 12); y += 20; };
    const label = (t, x, yy, color, w) => { font(8.5, 'bold', [255, 255, 255]); const tw = w || doc.getTextWidth(san(t)) + 12; doc.setFillColor(...color); doc.roundedRect(x, yy, tw, 15, 3, 3, 'F'); doc.text(san(t), x + 6, yy + 10.5); return tw; };
    const table = (head, body, o) => {
      o = o || {};
      doc.autoTable(Object.assign({
        startY: y, head: [head.map(san)], body: body.map(r => r.map(v => san(v))), margin: { left: M, right: M, bottom: 60 }, theme: 'grid',
        styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 4, overflow: 'linebreak', textColor: INK, lineColor: RULE, lineWidth: 0.5, valign: 'top' },
        headStyles: { fillColor: INK, textColor: 255, fontStyle: 'bold' }, alternateRowStyles: { fillColor: PANEL },
        didParseCell: d => { if (d.section === 'body' && o.statusCol !== undefined && d.column.index === o.statusCol) { const t = String(d.cell.raw).split(' (')[0]; if (COL[t]) { d.cell.styles.textColor = COL[t]; d.cell.styles.fontStyle = 'bold'; } } }
      }, o.at || {}));
      y = doc.lastAutoTable.finalY + 14;
    };
    const rat = (code, v) => v === null || v === undefined ? 'Insufficient evidence' : O.SCALE[code] ? O.SCALE[code][v - 1] : String(v);
    const fnd = rules => dg.findings.filter(f => rules.some(r => String(f.rule).split('/').includes(r)));
    const findingLines = list => list.map(f => `${f.id} [${f.type}${f.type === 'Evidence needed' ? '' : ' · ' + f.status + ' · ' + f.confidence + ' confidence'} · ${f.rule}] ${f.title}. ${f.statement}`);
    const srcName = id => { const s = L.sources.find(x => x.id === id); return s ? s.name : id; };
    const recOf = {}; (L.recs || []).forEach(r => { recOf[r.finding] = r; });

    // ---------------- cover ----------------
    doc.setFillColor(...ACC); doc.rect(0, 0, W, 10, 'F');
    font(11, 'bold', MUTE); doc.text('OPERATING MODEL DIAGNOSTIC', M, 90);
    font(34, 'bold'); const tl = doc.splitTextToSize(san(c.org), CW); doc.text(tl, M, 130); y = 130 + tl.length * 36;
    font(13, 'normal', MUTE); doc.text(san([c.ind, c.geo].filter(Boolean).join(' · ')), M, y); y += 18;
    font(10, 'normal', MUTE); doc.text(san(`Report generated ${when} · Evidence period: ${pack.as_of || 'not stated'} · ${L.sources.length} sources, ${pack.register.length} evidence entries`), M, y); y += 34;
    // overall verdict panel
    const ov = dg.overall;
    doc.setDrawColor(...INK); doc.setLineWidth(1.5); doc.rect(M, y, CW, 86);
    font(9.5, 'bold', MUTE); doc.text('OVERALL OPERATING MODEL', M + 16, y + 22);
    font(24, 'bold', colOf(ov.verdict)); doc.text(san(ov.verdict), M + 16, y + 52);
    font(10, 'normal'); doc.text(doc.splitTextToSize(san(ov.text + (ov.confidence && ov.verdict !== 'Insufficient evidence' ? ` Lowest confidence among the deciding findings: ${ov.confidence}.` : '')), CW - 220), M + 200, y + 36);
    y += 104;
    // three framework boxes
    const bw = (CW - 24) / 3;
    ['A', 'B', 'C'].forEach((k, i) => {
      const v = dg.verdicts[k], x = M + i * (bw + 12);
      doc.setDrawColor(...RULE); doc.setLineWidth(0.8); doc.setFillColor(...PANEL); doc.rect(x, y, bw, 150, 'FD');
      font(8.5, 'bold', MUTE); doc.text(san(`FRAMEWORK ${k}`), x + 12, y + 18);
      font(10, 'bold', MUTE); doc.text(doc.splitTextToSize(san(v.framework), bw - 24), x + 12, y + 32);
      font(15, 'bold'); const cl = doc.splitTextToSize(san(v.category), bw - 24); doc.text(cl, x + 12, y + 58);
      font(8.5, 'normal', MUTE); doc.text(doc.splitTextToSize(san(v.detail), bw - 24).slice(0, 4), x + 12, y + 62 + cl.length * 16);
      label(v.fit, x + 12, y + 122, colOf(v.fit));
      font(8, 'normal', MUTE); doc.text(san(v.confidence + (v.confidence === 'Insufficient evidence' ? '' : ' confidence')), x + 12 + doc.getTextWidth(san(v.fit)) + 22, y + 133);
    });
    y += 172;
    if (dg.priorities.length) {
      font(11, 'bold'); doc.text('Priority problems', M, y + 10); y += 20;
      dg.priorities.slice(0, 4).forEach((f, i) => { para(`${i + 1}. ${f.title} (${f.type}, ${f.status.toLowerCase()}, rule ${f.rule})`, { size: 10, after: 2 }); });
    }
    font(8, 'normal', MUTE);
    doc.text(doc.splitTextToSize('Prepared with the Operating Model Analyzer (DWO group project, Group 7, IIM Lucknow). Based only on the public / secondary sources listed in this report. Ratings are transparent diagnostic indices for consulting discussion, not validated measurements; the AI extracted and quoted evidence, and fixed rules (mid-term report, Appendix C) produced every finding.', CW), M, H - 92);

    // ---------------- 1 company ----------------
    newPage(); h1('1', 'Company overview');
    if (pack.company_overview) para(pack.company_overview, { size: 10.5 });
    const ctx = [['Organization', c.org], ['Industry', c.ind], ['Revenue band', c.revenue], ['Employee band', c.employees], ['Countries / geography', c.geo], ['Ownership structure', c.ownership], ['Business model', c.model], ['Life-cycle stage', c.lifecycle], ['Stated strategy', c.strategy], ['Main organizational concern', c.concern]].filter(r => r[1]);
    table(['Company context (user-provided; not used as evidence)', ''], ctx, { at: { columnStyles: { 0: { cellWidth: 150, fontStyle: 'bold' } } } });
    h2('Evidence base');
    table(['ID', 'Source', 'Type', 'Tier', 'Publisher · date', 'Pages used', 'Entries'], L.sources.map(s => { const m = (pack.source_meta || {})[s.id] || {}; return [s.id, trunc(s.name, 70), (O.SOURCE_TYPES.find(t => t[0] === s.type) || [, 'Other'])[1], 'T' + (dg.tiers[s.id] || 3), [m.publisher, m.date].filter(Boolean).join(' · ') || '–', s.picked ? `${s.picked.kept} of ${s.picked.total} (most relevant)` : 'All', String(pack.register.filter(e => e.source === s.id).length)]; }),
      { at: { columnStyles: { 0: { cellWidth: 26 }, 3: { cellWidth: 30 }, 6: { cellWidth: 42, halign: 'right' } } } });
    para(`Evidence coverage: ${Math.round(dg.coverage * 100)}% of scored indicators rated. Context modifiers: ${dg.compliance ? 'regulated / safety-critical sector' : 'not a regulated sector'}${dg.service ? '; service firm' : ''}.${pack.engine ? ' Evidence extracted by ' + pack.engine + '.' : ''}${L.recEngine ? ' Alternatives written by ' + L.recEngine + '.' : ''}`, { size: 9.5, color: MUTE });

    // ---------------- 2 final classification ----------------
    h1('2', 'Final classification');
    para('One decision per framework. The category describes the organization; the fit verdict summarizes the Appendix C rules that test it (worst outcome first: Misfit, Gap, Tension, Fit). Confidence is the lowest among those findings.', { size: 9.5, color: MUTE });
    table(['Framework', 'Category', 'Basis', 'Fit verdict', 'Confidence', 'Rules'], [
      ...['A', 'B', 'C'].map(k => { const v = dg.verdicts[k]; return [`${k} · ${v.framework}`, v.category, v.detail, v.fit, v.confidence, v.rules]; }),
      ['Overall operating model', ov.verdict, ov.text, ov.verdict, ov.confidence || '–', 'All']
    ], { statusCol: 3, at: { columnStyles: { 0: { cellWidth: 95, fontStyle: 'bold' }, 1: { cellWidth: 92, fontStyle: 'bold' }, 3: { cellWidth: 62 }, 4: { cellWidth: 62 }, 5: { cellWidth: 48 } } } });

    // ---------------- 3 Framework A ----------------
    h1('3', 'Framework A · Structural Dimensions');
    para('Structural dimensions describe how work and authority are organized. SD1, SD2, SD3 and SD5 form the Mechanistic–Organic Index (1.0–1.6 Organic, 1.7–2.3 Mixed, 2.4–3.0 Mechanistic; at least three must be rated).', { size: 9.5, color: MUTE });
    table(['Code', 'Indicator', 'Rating (1–3)', 'Confidence', 'Basis'], ['SD1', 'SD2', 'SD3', 'SD4', 'SD5', 'SD6', 'SD7'].map(k => { const x = dg.I[k]; return [k, O.INDICATORS[k].name, k === 'SD6' ? (x.value || 'Insufficient evidence') + (x.parts && x.parts.length ? ' (' + x.parts.map(p => p.part + ': ' + p.grouping).join('; ') + ')' : '') : rat(k, x.value), x.conf, trunc(x.derivedFrom ? x.derivedFrom + '. ' + (x.rationale || '') : x.rationale || x.missing || '', 220)]; }),
      { at: { columnStyles: { 0: { cellWidth: 32, fontStyle: 'bold' }, 1: { cellWidth: 90 }, 2: { cellWidth: 95 }, 3: { cellWidth: 70 } } } });
    if (dg.I.SD5.decisions && dg.I.SD5.decisions.length) table(['Decision type (SD5)', 'Market-facing', 'Where decided', 'Confidence'], dg.I.SD5.decisions.map(d => [d.decision, d.market ? 'Yes' : 'No', rat('SD5', d.value), d.conf]));
    h2('Analysis');
    para(`Mechanistic–Organic Index: ${dg.moi ?? 'not computable'} (${dg.moiLabel}; ${dg.moiConf} confidence). Grouping: ${dg.I.SD6.value || 'not established'}${dg.hybrid ? ', hybrid' : ''}.${dg.sd1Compliance ? ' SD1 High is treated as compliance-driven (regulated sector) and excluded when testing R1.' : ''}`);
    bullets(findingLines(fnd(['R1', 'R2', 'R6'])).concat(fnd(['R1', 'R2', 'R6']).length ? [] : ['No structural rule could be run.']));
    para(`Decision: ${dg.verdicts.A.category}; fit verdict ${dg.verdicts.A.fit} (${dg.verdicts.A.confidence}).`, { style: 'bold' });

    // ---------------- 4 Framework B ----------------
    h1('4', 'Framework B · Environmental Uncertainty');
    para('Complexity (EU1) and dynamism (EU2) place the organization in the uncertainty 2×2 (EU4); scarce financial resources (EU3) raise EU4 one notch. EU5 records responses observed; EU6 whether segments face different environments.', { size: 9.5, color: MUTE });
    table(['Code', 'Indicator', 'Rating', 'Confidence', 'Basis'], ['EU1', 'EU2', 'EU3', 'EU5', 'EU6'].map(k => { const x = dg.I[k]; return [k, O.INDICATORS[k].name, k === 'EU6' ? (x.value || 'Insufficient evidence') : rat(k, x.value), x.conf, trunc([x.derivedFrom, k === 'EU1' && x.sectors ? 'Sectors: ' + x.sectors.map(s => s.sector).join(', ') : '', k === 'EU5' && x.responses && x.responses.length ? 'Responses: ' + x.responses.join('; ') : '', x.rationale || (x.value === null ? x.missing : '')].filter(Boolean).join('. '), 240)]; }),
      { at: { columnStyles: { 0: { cellWidth: 32, fontStyle: 'bold' }, 1: { cellWidth: 95 }, 2: { cellWidth: 95 }, 3: { cellWidth: 70 } } } });
    // mini 2x2
    ensure(150); { const s = 62, x0 = M + 70, y0 = y + 6; const pos = { 'Low-moderate': [0, 0], 'High': [1, 0], 'Low': [0, 1], 'High-moderate': [1, 1] };
      Object.entries(pos).forEach(([k, [cx, cy]]) => { const on = dg.eu4 === k; doc.setFillColor(...(on ? [255, 228, 218] : PANEL)); doc.setDrawColor(...RULE); doc.rect(x0 + cx * s * 2, y0 + cy * s, s * 2, s, 'FD');
        font(8.5, on ? 'bold' : 'normal', on ? INK : MUTE); doc.text(san(O.CELL[k].name), x0 + cx * s * 2 + 8, y0 + cy * s + 18); doc.text(san(k + ' uncertainty'), x0 + cx * s * 2 + 8, y0 + cy * s + 31); });
      font(8, 'normal', MUTE); doc.text('Complex', M, y0 + 22); doc.text('Simple', M, y0 + s + 22); doc.text('Stable', x0 + 8, y0 + 2 * s + 14); doc.text('Unstable', x0 + 2 * s + 8, y0 + 2 * s + 14);
      const tx = x0 + 4 * s + 20; font(10, 'bold'); doc.text(san(dg.eu4 ? `EU4: ${dg.eu4} uncertainty` : 'EU4 not determined'), tx, y0 + 16);
      font(9, 'normal'); doc.text(doc.splitTextToSize(san(dg.eu4 ? `${O.CELL[dg.eu4].name}${dg.I.EU4.notched ? ' (raised one notch: EU3 Scarce)' : ''}. Prescribed response: ${O.CELL[dg.eu4].design}.` : 'EU1 and EU2 both need evidence.'), W - M - tx), tx, y0 + 32);
      y = y0 + 2 * s + 28; }
    if (dg.segments.length) table(['Segment (EU6)', 'EU1', 'EU2', 'EU4', 'Confidence'], dg.segments.map(s => [s.name, rat('EU1', s.eu1), rat('EU2', s.eu2), s.cell || '–', s.conf]));
    h2('Analysis');
    bullets(findingLines(fnd(['R1', 'R2', 'R5', 'R8'])).concat(fnd(['R1', 'R2', 'R5', 'R8']).length ? [] : ['No environmental rule could be run.']));
    para(`Decision: ${dg.verdicts.B.category}; fit verdict ${dg.verdicts.B.fit} (${dg.verdicts.B.confidence}).`, { style: 'bold' });

    // ---------------- 5 Framework C ----------------
    h1('5', "Framework C · Thompson's Interdependence");
    para('For each key pair of units, TI2 (pooled, sequential, reciprocal) sets the required coordination TI3 (1 standardization, 2 planning, 3 mutual adjustment). Gap = TI3 − TI4 observed: +1 or more is under-coordination, −1 or less possible over-coordination. TI5 checks whether reciprocal units share a grouping; TI6 failure signals only adjust confidence.', { size: 9.5, color: MUTE });
    if (dg.units.length) para('Units (TI1): ' + dg.units.map(u => u.name + (u.external ? ' (external partner)' : '')).join('; ') + '.', { size: 9.5 });
    if (dg.pairs.length) table(['Pair', 'TI2 type', 'TI3', 'TI4', 'Gap', 'TI5', 'TI6', 'Mechanisms'], dg.pairs.map(p => [`${p.a} <-> ${p.b}${p.external ? ' (partner)' : ''}`, p.type ? `${p.type} (${p.typeConf})` : 'Insufficient evidence', p.ti3 ?? '–', p.ti4 ?? '–', p.gap === null ? '–' : (p.gap > 0 ? '+' : '') + p.gap, p.external ? 'n/a' : p.ti5 || '–', p.ti6 || '–', trunc(p.mechanisms, 90)].map(String)),
      { at: { columnStyles: { 2: { cellWidth: 28, halign: 'right' }, 3: { cellWidth: 28, halign: 'right' }, 4: { cellWidth: 30, halign: 'right' } } } });
    else para('No key unit pairs were identified in the sources.', { color: MUTE });
    h2('Analysis');
    bullets(findingLines(fnd(['R3', 'R4', 'R7'])).concat(fnd(['R3', 'R4', 'R7']).length ? [] : ['No interdependence rule could be run.']));
    para(`Decision: ${dg.verdicts.C.category}; ${dg.verdicts.C.detail.split(';')[0].toLowerCase()}; fit verdict ${dg.verdicts.C.fit} (${dg.verdicts.C.confidence}).`, { style: 'bold' });

    // ---------------- 6 integrated diagnosis ----------------
    h1('6', 'Integrated diagnosis');
    const order = { Misfit: 0, Gap: 1, Tension: 2, Fit: 3, 'Evidence needed': 4 };
    table(['ID', 'Rule', 'Outcome', 'Status', 'Confidence', 'Finding'], [...dg.findings].sort((a, b) => order[a.type] - order[b.type]).map(f => [f.id, f.rule, f.type, f.status, f.confidence, trunc(f.title + '. ' + f.statement, 330)]),
      { statusCol: 2, at: { columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 40 }, 2: { cellWidth: 58 }, 3: { cellWidth: 62 }, 4: { cellWidth: 62 } } } });

    // ---------------- 7 recommendations ----------------
    h1('7', 'Recommendations to improve the operating model');
    if (!dg.priorities.length) para('No Misfit, Gap or Tension was found, so no redesign is recommended. Keep monitoring the indicators marked Insufficient evidence.');
    else if (!L.recs) para('Design alternatives were not generated in this run' + (L.recErr ? ': ' + L.recErr : '.') + ' Run the diagnostic again to include them.', { color: MUTE });
    dg.priorities.slice(0, 8).forEach(f => {
      ensure(90); h2(`${f.id} · ${f.title}`);
      para(`Problem (${f.type}, ${f.status.toLowerCase()}, ${f.confidence} confidence, rule ${f.rule}, framework ${f.fw}): ${f.statement}`, { size: 9.5 });
      const ev = f.ev.slice(0, 2).map(id => dg.reg[id]).filter(Boolean);
      if (ev.length) para('Evidence: ' + ev.map(e => `${e.id} (${e.source}, ${e.location}): "${trunc(e.statement, 160)}"`).join(' '), { size: 9, color: MUTE });
      const r = recOf[f.id];
      if (r && r.alternatives.length) table(['#', 'Proposed change', 'Expected benefits', 'Risks and trade-offs', 'Assumptions / information needed'], r.alternatives.map((a, i) => [String(i + 1), (a.option ? a.option + ': ' : '') + a.change, a.benefits, a.risks, a.assumptions]), { at: { columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 140, fontStyle: 'bold' } } } });
      else para('Option set (Appendix D): ' + (f.options || []).join('; ') + '.', { size: 9 });
    });

    // ---------------- 8 priorities ----------------
    h1('8', 'What management should prioritize next');
    const conf = dg.priorities.filter(f => f.status === 'Confirmed'), tent = dg.priorities.filter(f => f.status !== 'Confirmed');
    const first = f => { const r = recOf[f.id]; return r && r.alternatives[0] ? `${r.alternatives[0].change}` : (f.options || [])[0] || 'see option set'; };
    h2('Immediate: act on confirmed misfits and gaps');
    bullets(conf.filter(f => f.type !== 'Tension').map(f => `${f.title}: ${first(f)}`).concat(conf.filter(f => f.type !== 'Tension').length ? [] : ['No confirmed misfit or gap.']));
    h2('Medium term: structural changes to test and plan');
    bullets(tent.filter(f => f.type !== 'Tension').map(f => `${f.title} (tentative): verify internally, then ${first(f).charAt(0).toLowerCase() + first(f).slice(1)}`).concat(dg.priorities.filter(f => f.type === 'Tension').map(f => `${f.title}: ${first(f)}`)).concat(tent.length || dg.priorities.some(f => f.type === 'Tension') ? [] : ['None identified.']));
    h2('Long term: governance');
    bullets(['Re-run the diagnostic after each reorganization or major environmental change, using the latest annual report and governance report.', 'Track the indicators behind each finding (decision rights, coordination mechanisms for key pairs, integrating roles) as the operating model changes.']);
    const need = dg.findings.filter(f => f.type === 'Evidence needed');
    if (need.length || (pack.evidence_gaps || []).length) { h2('Evidence to collect'); bullets(need.map(f => f.statement).concat(pack.evidence_gaps || []).slice(0, 12)); }

    // ---------------- 9 verification ----------------
    h1('9', 'Confidence and human verification');
    bullets(dg.flags.map(f => f.text).concat(dg.flags.length ? [] : ['No specific flags in this run.']));
    para('Secondary data cannot show informal power, undocumented workarounds, communication quality or employee perceptions. Internal evidence (delegation matrices, process maps, meeting cadences, decision logs) is needed before acting on tentative findings.', { size: 9.5, color: MUTE });

    // ---------------- 10 evidence register ----------------
    h1('10', 'Evidence register');
    const CLS = { fact: 'Fact', company_claim: 'Company claim', third_party_claim: 'Third-party claim', inference: 'Inference' };
    table(['Entry', 'Source', 'Page', 'Statement', 'Indicators', 'Tag'], pack.register.map(e => [e.id, e.source + ' (T' + (dg.tiers[e.source] || 3) + ')', e.location, trunc(e.statement, 260), e.indicators.join(', '), CLS[e.classification] || e.classification]),
      { at: { styles: { fontSize: 7.5, cellPadding: 3, font: 'helvetica', overflow: 'linebreak', textColor: INK, lineColor: RULE, lineWidth: 0.5 }, columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 42 }, 2: { cellWidth: 40 }, 4: { cellWidth: 60 }, 5: { cellWidth: 56 } } } });
    para('Sources: ' + L.sources.map(s => `${s.id} ${trunc(s.name, 90)}${s.url ? ' (' + s.url + ')' : ''}`).join('; '), { size: 8.5, color: MUTE });

    // ---------------- 11 method ----------------
    h1('11', 'Method');
    table(['Rule', 'Condition (Appendix C)', 'Output'], O.RULES.map(r => [r.id, r.cond, r.out]), { at: { columnStyles: { 0: { cellWidth: 30, fontStyle: 'bold' } } } });
    para('Confidence (Section 5): High needs two or more independent sources, at least one from Tier 1 or 3; Medium one credible source or consistent company claims; Low inference or Tier 4 only; missing evidence is Insufficient evidence, never Low. Conflicting sources are both kept and lower confidence one level. The AI extracted verbatim, page-referenced evidence only from the listed sources; evidence not tied to a source was rejected. Fixed code applied the rules; the AI wrote only the design alternatives. The final classification per framework summarizes these rule outputs and adds no new rule.', { size: 9 });

    // ---------------- footer ----------------
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i); doc.setDrawColor(...RULE); doc.setLineWidth(0.5); doc.line(M, H - 40, W - M, H - 40);
      font(8, 'normal', MUTE); doc.text(san(`Operating Model Analyzer · ${c.org}`), M, H - 26); doc.text(`Page ${i} of ${n}`, W - M, H - 26, { align: 'right' });
    }
    return doc;
  }
  root.OMA_PDF = OMA_PDF;
})(typeof window !== 'undefined' ? window : globalThis);
