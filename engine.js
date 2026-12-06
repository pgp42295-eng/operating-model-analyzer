/* Operating Model Analyzer – fixed diagnostic engine (Model 1)
 *
 * Everything that scores or diagnoses lives here, as plain code. The language model only
 * extracts evidence and writes explanations; it never sees or changes these rules.
 *
 * RULES R0–R8, THRESHOLDS and INDICATOR ANCHORS below are marked PROVISIONAL: they follow
 * Daft & Uppal, Organization Theory and Design (2nd ed.) and must be replaced by the exact
 * wording of Appendix C of the group's mid-term report. Edit only the CONFIG section.
 */
(function (root) {
  'use strict';

  // ======================= CONFIG (replace with Appendix C) =======================
  const PROVISIONAL = true;

  const TH = {
    high: 3,            // a 1–5 rating above this counts as "high" (complex / unstable)
    moiMech: 3.5,       // MOI at or above = mechanistic
    moiOrg: 2.5,        // MOI at or below = organic
    fitGap: 0.75,       // |MOI − expected| ≤ this → Fit
    tensionGap: 1.5,    // ≤ this → Tension, above → Misfit
    coordMajor: 1.5,    // coordination gap above this → Misfit, (0, this] → Gap
    overCoord: -2.5,    // gap at or below this → Tension (over-coordination cost)
    sdRange: 2.5,       // range of SD1/SD2/SD3/SD5 above this → Tension
    respShort: 1,       // EU5 more than this below expected → Gap
    linkageLow: 2,      // SD7 at or below this in a complex environment → Gap
    minMoiInputs: 3     // MOI needs at least this many of SD1, SD2, SD3, SD5
  };
  const CELL = {
    1: { name: 'Simple–stable', unc: 'Low uncertainty', expMoi: 4.5, expResp: 1.5, design: 'Mechanistic structure, few departments, no integrating roles, current-operations orientation' },
    2: { name: 'Complex–stable', unc: 'Low-moderate uncertainty', expMoi: 3.5, expResp: 2.5, design: 'Mechanistic structure, many departments, few integrating roles, some planning' },
    3: { name: 'Simple–unstable', unc: 'High-moderate uncertainty', expMoi: 2.5, expResp: 3.5, design: 'Organic structure, few departments, few integrating roles, planning orientation' },
    4: { name: 'Complex–unstable', unc: 'High uncertainty', expMoi: 1.5, expResp: 4.5, design: 'Organic structure, many departments, many integrating roles, extensive planning and forecasting' }
  };
  const REQ_COORD = { pooled: 1.5, sequential: 3, reciprocal: 4.5 };
  const REQ_MECH = {
    pooled: 'standardization: rules, procedures, shared standards',
    sequential: 'plans, schedules and feedback; clear handoff ownership',
    reciprocal: 'mutual adjustment: cross-functional teams, integrators, co-location'
  };

  const RULES = [
    { id: 'R0', name: 'Evidence gate', fw: 'All', text: 'A rule runs only when its decisive indicators have evidence. Otherwise its result is "Diagnosis Not Possible" (Evidence Needed). Missing evidence is never scored as Low.' },
    { id: 'R1', name: 'Environmental uncertainty classification', fw: 'B', text: 'EU1 complexity and EU2 dynamism above ' + TH.high + ' are "high". Cell 1 simple–stable, 2 complex–stable, 3 simple–unstable, 4 complex–unstable (EU4). EU3 ≥ 4 is flagged as resource dependence.' },
    { id: 'R2', name: 'Structure–environment fit', fw: 'A × B', text: 'Compare the Mechanistic–Organic Index (SD1, SD2, SD3, SD5) with the cell\'s expected index (4.5 / 3.5 / 2.5 / 1.5). |gap| ≤ ' + TH.fitGap + ' Fit, ≤ ' + TH.tensionGap + ' Tension, above Misfit.' },
    { id: 'R3', name: 'Uncertainty responses and integration', fw: 'B × A', text: 'EU5 observed responses more than ' + TH.respShort + ' below the cell\'s expected level (1.5 / 2.5 / 3.5 / 4.5) → Gap. In a complex environment (EU1 high), SD7 linkage ≤ ' + TH.linkageLow + ' → Gap (integration).' },
    { id: 'R4', name: 'Coordination gap', fw: 'C', text: 'For each unit pair, gap = TI3 required (pooled 1.5, sequential 3, reciprocal 4.5) − TI4 observed. Gap ≤ 0 Fit; 0 < gap ≤ ' + TH.coordMajor + ' Gap; above Misfit; gap ≤ ' + TH.overCoord + ' Tension (over-coordination).' },
    { id: 'R5', name: 'Grouping alignment', fw: 'C × A', text: 'Reciprocal pairs should sit in the same grouping (TI5). Not grouped with a positive gap → Misfit; not grouped but gap ≤ 0 → Tension (held together by linkage). External partners: grouping not applicable.' },
    { id: 'R6', name: 'Failure signals', fw: 'C', text: 'Coordination failure signals (TI6) on a pair rated Fit → Tension (evidence conflicts; verify). Signals on a pair with a gap confirm it.' },
    { id: 'R7', name: 'Structural consistency', fw: 'A', text: 'Range of SD1, SD2, SD3, SD5 above ' + TH.sdRange + ' → Tension (dimensions point to different designs), unless a hybrid structure explains it.' },
    { id: 'R8', name: 'Sub-environment differentiation', fw: 'B × A', text: 'If segments (EU6) fall in different cells, the structure should differentiate them (divisional, geographic, matrix or hybrid grouping). A single functional structure → Misfit.' }
  ];

  const INDICATORS = {
    SD1: { fw: 'A', name: 'Formalization', kind: 'rating', a1: 'Few written rules; high discretion', a5: 'Extensive written procedures, manuals, standard processes' },
    SD2: { fw: 'A', name: 'Specialization', kind: 'rating', a1: 'Broad, overlapping roles', a5: 'Narrow, specialized roles and specialist departments' },
    SD3: { fw: 'A', name: 'Hierarchy of authority', kind: 'rating', a1: 'Flat; few levels; wide spans', a5: 'Tall; many levels; layered approvals' },
    SD4: { fw: 'A', name: 'Complexity', kind: 'rating', a1: 'Few units, levels and locations', a5: 'Many departments, levels and locations' },
    SD5: { fw: 'A', name: 'Centralization', kind: 'rating', a1: 'Key decisions delegated to units', a5: 'Key decisions held at the top / HQ' },
    SD6: { fw: 'A', name: 'Grouping', kind: 'cat', values: ['functional', 'divisional', 'geographic', 'matrix', 'horizontal', 'network', 'hybrid'] },
    SD7: { fw: 'A', name: 'Linkage (horizontal)', kind: 'rating', a1: 'Information systems / rules only', a5: 'Permanent cross-functional teams' },
    EU1: { fw: 'B', name: 'Environmental complexity', kind: 'rating', a1: 'Few, similar external elements', a5: 'Many, dissimilar external elements' },
    EU2: { fw: 'B', name: 'Environmental dynamism', kind: 'rating', a1: 'Stable, predictable', a5: 'Rapid, unpredictable change' },
    EU3: { fw: 'B', name: 'Financial resources', kind: 'rating', a1: 'Abundant / self-funded', a5: 'Scarce or highly dependent on outside funders' },
    EU4: { fw: 'B', name: 'Overall uncertainty', kind: 'derived' },
    EU5: { fw: 'B', name: 'Observed responses', kind: 'rating', a1: 'No buffering, boundary spanning or planning', a5: 'Extensive buffering, boundary spanning, integrating roles, forecasting' },
    EU6: { fw: 'B', name: 'Sub-environments', kind: 'list' },
    TI1: { fw: 'C', name: 'Unit mapping', kind: 'list' },
    TI2: { fw: 'C', name: 'Interdependence type', kind: 'pair' },
    TI3: { fw: 'C', name: 'Required coordination', kind: 'derived' },
    TI4: { fw: 'C', name: 'Observed coordination', kind: 'pair', a1: 'Rules / information systems', a5: 'Teams, integrators, co-location' },
    TI5: { fw: 'C', name: 'Grouping alignment', kind: 'pair' },
    TI6: { fw: 'C', name: 'Failure signals', kind: 'pair' }
  };
  const FRAMEWORKS = { A: 'Structural Dimensions', B: 'Environmental Uncertainty', C: "Thompson's Interdependence" };
  // indicators counted for evidence coverage (derived and optional ones excluded)
  const COVERAGE = ['SD1', 'SD2', 'SD3', 'SD4', 'SD5', 'SD6', 'SD7', 'EU1', 'EU2', 'EU3', 'EU5', 'TI1', 'TI2', 'TI4', 'TI5'];

  const SOURCE_TYPES = [
    ['annual_report', 'Annual report', 1], ['governance_report', 'Corporate governance report', 1], ['regulatory_filing', 'Regulatory filing', 1],
    ['investor_presentation', 'Investor presentation', 2], ['earnings_call', 'Earnings-call transcript', 2], ['press_release', 'Press release', 2], ['company_website', 'Company website', 2],
    ['industry_report', 'Industry / analyst report', 3], ['news', 'News article', 3], ['case_study', 'Case study / academic', 3],
    ['employee_reviews', 'Employee reviews', 4], ['other', 'Other', 3]
  ];
  const TIER_NAME = { 1: 'Tier 1 · regulated / audited', 2: 'Tier 2 · company-authored', 3: 'Tier 3 · independent', 4: 'Tier 4 · employee reviews (corroboration only)' };
  // ===================== END CONFIG =====================

  const num = v => typeof v === 'number' && isFinite(v) && v >= 1 && v <= 5;
  const r1 = x => Math.round(x * 10) / 10;
  const LEVELS = ['Insufficient Evidence', 'Low', 'Medium', 'High'];
  const lvlOf = s => Math.max(0, LEVELS.indexOf(s));

  function guessType(name) {
    const n = String(name || '').toLowerCase();
    if (/annual|integrated report|\bar\b|10-?k|20-?f/.test(n)) return 'annual_report';
    if (/governance/.test(n)) return 'governance_report';
    if (/sebi|filing|prospectus|drhp/.test(n)) return 'regulatory_filing';
    if (/investor|presentation|deck/.test(n)) return 'investor_presentation';
    if (/transcript|earnings|concall|con-call/.test(n)) return 'earnings_call';
    if (/press|release|newsroom/.test(n)) return 'press_release';
    if (/glassdoor|ambitionbox|indeed|review/.test(n)) return 'employee_reviews';
    if (/industry|analyst|mckinsey|bcg|deloitte|kpmg|ey\.com|pwc|ibef/.test(n)) return 'industry_report';
    if (/reuters|economictimes|livemint|business-?standard|businesstoday|moneycontrol|bloomberg|ft\.com|news/.test(n)) return 'news';
    return 'other';
  }
  const tierOfType = t => (SOURCE_TYPES.find(x => x[0] === t) || [, , 3])[2];

  // ---------- confidence (as specified) ----------
  // High: ≥2 independent credible sources incl. Tier 1 or Tier 3. Medium: ≥1 credible source.
  // Low: only inference or Tier 4. Insufficient Evidence: nothing. Conflict lowers one level.
  function confidence(evIds, reg, tiers, conflict) {
    const items = (evIds || []).map(id => reg[id]).filter(Boolean);
    if (!items.length) return 'Insufficient Evidence';
    const cred = items.filter(e => e.classification !== 'inference' && e.verbatim !== false && (tiers[e.source] || 3) <= 3);
    const srcs = new Set(cred.map(e => e.source));
    let l = srcs.size >= 2 && cred.some(e => [1, 3].includes(tiers[e.source] || 3)) ? 3 : cred.length ? 2 : 1;
    if (conflict && String(conflict).trim()) l = Math.max(1, l - 1);
    return LEVELS[l];
  }
  const minConf = arr => LEVELS[Math.min(...arr.map(lvlOf))];

  function cellOf(c, d) {
    if (!num(c) || !num(d)) return null;
    const cx = c > TH.high, un = d > TH.high;
    return un ? (cx ? 4 : 3) : (cx ? 2 : 1);
  }

  // ---------- main diagnosis ----------
  function diagnose(pack, sources, ctx) {
    pack = pack || {};
    const reg = {}; (pack.register || []).forEach(e => { reg[e.id] = e; });
    const tiers = {}; (sources || []).forEach(s => { tiers[s.id] = Number(s.tier) || tierOfType(s.type); });
    const ind = pack.ind || {};
    const I = {}; // computed indicator view
    for (const code of Object.keys(INDICATORS)) {
      const x = ind[code];
      if (!x || INDICATORS[code].kind === 'derived' || INDICATORS[code].kind === 'list' || INDICATORS[code].kind === 'pair') continue;
      const has = INDICATORS[code].kind === 'rating' ? num(x.value) : !!(x.value && INDICATORS[code].values.includes(x.value));
      I[code] = { value: has ? x.value : null, ev: x.ev || [], conflict: x.conflict || '', rationale: x.rationale || '', missing: x.missing || '', parts: x.parts || [],
        conf: has ? confidence(x.ev, reg, tiers, x.conflict) : 'Insufficient Evidence' };
    }
    for (const code of Object.keys(INDICATORS)) if (!I[code] && ['rating', 'cat'].includes(INDICATORS[code].kind)) I[code] = { value: null, ev: [], conflict: '', conf: 'Insufficient Evidence', parts: [] };
    const v = c => I[c] && I[c].value !== null ? I[c].value : null;
    const has = c => v(c) !== null;

    // MOI
    const moiIn = ['SD1', 'SD2', 'SD3', 'SD5'].filter(has);
    const moi = moiIn.length >= TH.minMoiInputs ? r1(moiIn.reduce((a, c) => a + v(c), 0) / moiIn.length) : null;
    const moiLabel = moi === null ? 'Not computable' : moi >= TH.moiMech ? 'Mechanistic' : moi <= TH.moiOrg ? 'Organic' : 'Mixed';
    const moiConf = moi === null ? 'Insufficient Evidence' : minConf(moiIn.map(c => I[c].conf));

    // EU4
    const cell = cellOf(v('EU1'), v('EU2'));
    const cellConf = cell ? minConf([I.EU1.conf, I.EU2.conf]) : 'Insufficient Evidence';
    I.EU4 = { value: cell ? CELL[cell].unc : null, cell, conf: cellConf, ev: [...I.EU1.ev, ...I.EU2.ev] };

    // segments (EU6)
    const segments = (pack.segments || []).map(s => {
      const c1 = s.EU1 || {}, c2 = s.EU2 || {};
      const cf1 = num(c1.value) ? confidence(c1.ev, reg, tiers, c1.conflict) : 'Insufficient Evidence';
      const cf2 = num(c2.value) ? confidence(c2.ev, reg, tiers, c2.conflict) : 'Insufficient Evidence';
      const sc = cellOf(c1.value, c2.value);
      return { name: s.name, eu1: num(c1.value) ? c1.value : null, eu2: num(c2.value) ? c2.value : null, cell: sc, conf: sc ? minConf([cf1, cf2]) : 'Insufficient Evidence', ev: [...(c1.ev || []), ...(c2.ev || [])], grouping: s.grouping || '' };
    });

    // units + pairs (TI1–TI6)
    const units = (pack.units || []).filter(u => u && u.name).map(u => ({ name: u.name, kind: u.kind || '', external: !!u.external, ev: u.ev || [] }));
    const extNames = new Set(units.filter(u => u.external).map(u => u.name.toLowerCase()));
    const pairs = (pack.pairs || []).filter(p => p && p.a && p.b).map((p, i) => {
      const type = ['pooled', 'sequential', 'reciprocal'].includes(p.type) ? p.type : null;
      const typeConf = type ? confidence(p.type_ev, reg, tiers, p.conflict) : 'Insufficient Evidence';
      const obs = num(p.observed) ? p.observed : null;
      const obsConf = obs !== null ? confidence(p.observed_ev, reg, tiers, p.conflict) : 'Insufficient Evidence';
      const req = type ? REQ_COORD[type] : null;
      const gap = req !== null && obs !== null ? r1(req - obs) : null;
      const grouped = ['yes', 'no'].includes(p.grouped) ? p.grouped : 'unknown';
      const external = extNames.has(String(p.a).toLowerCase()) || extNames.has(String(p.b).toLowerCase()) || !!p.external;
      return { id: 'P' + (i + 1), a: p.a, b: p.b, type, typeConf, req, obs, obsConf, gap, grouped, groupedEv: p.grouped_ev || [], signals: p.signals_ev || [], mechanisms: p.mechanisms || '', external,
        ev: [...(p.type_ev || []), ...(p.observed_ev || []), ...(p.grouped_ev || []), ...(p.signals_ev || [])], typeEv: p.type_ev || [], obsEv: p.observed_ev || [], conflict: p.conflict || '' };
    });

    // hybrid detection
    const parts = (I.SD6.parts || []).filter(p => p && p.grouping);
    const distinct = new Set(parts.map(p => p.grouping));
    const hybrid = v('SD6') === 'hybrid' || distinct.size >= 2;

    // ---------- rules → findings ----------
    const F = [];
    const add = f => { f.id = 'F' + (F.length + 1); F.push(f); return f; };
    const certainty = (confs, conflict) => confs.some(c => c === 'Insufficient Evidence') ? 'Possible' : (confs.some(c => c === 'Low') || conflict) ? 'Tentative' : 'Confirmed';
    const need = (rule, fw, codes, title, scope) => add({ rule, fw, type: 'Evidence Needed', certainty: 'Diagnosis Not Possible', title, scope: scope || 'Organization',
      statement: 'Decisive indicators missing: ' + codes.join(', ') + '. The rule cannot run without them.', indicators: codes, ev: [], confidence: 'Insufficient Evidence' });

    // R1
    if (!cell) need('R1', 'B', ['EU1', 'EU2'].filter(c => !has(c)), 'Environmental uncertainty cannot be classified');
    if (has('EU3') && v('EU3') >= 4) add({ rule: 'R1', fw: 'B', type: 'Tension', title: 'High dependence on financial resources', scope: 'Organization',
      statement: `EU3 is ${v('EU3')}/5: dependence on outside financial resources raises uncertainty and calls for resource-dependence strategies (partnerships, co-optation, influence).`,
      indicators: ['EU3'], ev: I.EU3.ev, confidence: I.EU3.conf, certainty: certainty([I.EU3.conf], I.EU3.conflict) });

    // R2
    if (moi === null || !cell) need('R2', 'A × B', [...(moi === null ? ['SD1', 'SD2', 'SD3', 'SD5'].filter(c => !has(c)) : []), ...(!cell ? ['EU1', 'EU2'].filter(c => !has(c)) : [])], 'Structure–environment fit cannot be assessed');
    else {
      const e = CELL[cell].expMoi, g = r1(moi - e), a = Math.abs(g);
      const type = a <= TH.fitGap ? 'Fit' : a <= TH.tensionGap ? 'Tension' : 'Misfit';
      const conf = minConf([moiConf, cellConf]);
      add({ rule: 'R2', fw: 'A × B', type, scope: 'Organization', confidence: conf, certainty: certainty([moiConf, cellConf], moiIn.some(c => I[c].conflict) || I.EU1.conflict || I.EU2.conflict),
        title: type === 'Fit' ? 'Structure matches environmental uncertainty' : g > 0 ? 'Structure is more mechanistic than the environment requires' : 'Structure is more organic than the environment requires',
        statement: `Mechanistic–Organic Index ${moi} (${moiLabel}) vs. expected ${e} for a ${CELL[cell].name.toLowerCase()} environment (${CELL[cell].unc.toLowerCase()}): gap ${g > 0 ? '+' : ''}${g}. Expected design: ${CELL[cell].design}.`,
        indicators: [...moiIn, 'EU1', 'EU2', 'EU4'], ev: [...moiIn.flatMap(c => I[c].ev), ...I.EU1.ev, ...I.EU2.ev] });
    }

    // R3
    if (!cell || !has('EU5')) need('R3', 'B × A', [...(!cell ? ['EU1', 'EU2'].filter(c => !has(c)) : []), ...(!has('EU5') ? ['EU5'] : [])], 'Adequacy of uncertainty responses cannot be assessed');
    else {
      const e = CELL[cell].expResp, d = r1(v('EU5') - e);
      const type = d < -TH.respShort ? 'Gap' : 'Fit';
      add({ rule: 'R3', fw: 'B', type, scope: 'Organization', confidence: minConf([I.EU5.conf, cellConf]), certainty: certainty([I.EU5.conf, cellConf], I.EU5.conflict),
        title: type === 'Gap' ? 'Too few responses to environmental uncertainty' : 'Responses to uncertainty are adequate',
        statement: `Observed responses EU5 ${v('EU5')}/5 vs. about ${e} expected in a ${CELL[cell].name.toLowerCase()} environment (difference ${d > 0 ? '+' : ''}${d}).`,
        indicators: ['EU5', 'EU4'], ev: [...I.EU5.ev, ...I.EU4.ev] });
    }
    if (cell && v('EU1') > TH.high) {
      if (!has('SD7')) need('R3', 'B × A', ['SD7'], 'Integration in a complex environment cannot be assessed');
      else add({ rule: 'R3', fw: 'B × A', type: v('SD7') <= TH.linkageLow ? 'Gap' : 'Fit', scope: 'Organization', confidence: minConf([I.SD7.conf, I.EU1.conf]), certainty: certainty([I.SD7.conf, I.EU1.conf], I.SD7.conflict),
        title: v('SD7') <= TH.linkageLow ? 'Weak integration for a complex environment' : 'Integration matches environmental complexity',
        statement: `Environment is complex (EU1 ${v('EU1')}/5), which calls for differentiated units held together by integrating roles; horizontal linkage SD7 is ${v('SD7')}/5.`,
        indicators: ['SD7', 'EU1'], ev: [...I.SD7.ev, ...I.EU1.ev] });
    }

    // R4–R6 per pair
    if (!units.length || !pairs.length) need('R4', 'C', [...(!units.length ? ['TI1'] : []), ...(!pairs.length ? ['TI2'] : [])], 'No unit pairs to assess interdependence');
    const pairFinding = {};
    for (const p of pairs) {
      const scope = `${p.a} ↔ ${p.b}${p.external ? ' (external partner)' : ''}`;
      if (!p.type) { pairFinding[p.id] = need('R4', 'C', ['TI2'], `Interdependence type unknown: ${p.a} ↔ ${p.b}`, scope); continue; }
      if (p.obs === null) {
        pairFinding[p.id] = add({ rule: 'R4', fw: 'C', type: p.type === 'reciprocal' || p.type === 'sequential' ? 'Gap' : 'Evidence Needed', certainty: p.type === 'pooled' ? 'Diagnosis Not Possible' : 'Possible', scope,
          title: `${cap(p.type)} interdependence; observed coordination unknown`, confidence: p.typeConf,
          statement: `${cap(p.type)} interdependence requires ${REQ_MECH[p.type]} (level ${p.req}). No evidence of the coordination actually used (TI4), so a coordination gap is possible but not established.`,
          indicators: ['TI2', 'TI3', 'TI4'], ev: p.typeEv, pair: p.id });
        continue;
      }
      const type = p.gap <= TH.overCoord ? 'Tension' : p.gap <= 0 ? 'Fit' : p.gap <= TH.coordMajor ? 'Gap' : 'Misfit';
      pairFinding[p.id] = add({ rule: 'R4', fw: 'C', type, scope, pair: p.id, confidence: minConf([p.typeConf, p.obsConf]), certainty: certainty([p.typeConf, p.obsConf], p.conflict),
        title: type === 'Fit' ? `Coordination matches ${p.type} interdependence` : type === 'Tension' ? `Heavier coordination than ${p.type} interdependence needs` : `Coordination gap on ${p.type} interdependence`,
        statement: `Required coordination ${p.req} (${REQ_MECH[p.type]}) − observed ${p.obs}${p.mechanisms ? ' (' + p.mechanisms + ')' : ''} = gap ${p.gap > 0 ? '+' : ''}${p.gap}.`,
        indicators: ['TI2', 'TI3', 'TI4'], ev: [...p.typeEv, ...p.obsEv] });
      // R5
      if (p.type === 'reciprocal' && !p.external) {
        if (p.grouped === 'unknown') need('R5', 'C × A', ['TI5'], `Grouping of reciprocal units unknown: ${p.a} ↔ ${p.b}`, scope);
        else if (p.grouped === 'no') add({ rule: 'R5', fw: 'C × A', type: p.gap > 0 ? 'Misfit' : 'Tension', scope, pair: p.id, confidence: minConf([p.typeConf, confidence(p.groupedEv, reg, tiers)]),
          certainty: certainty([p.typeConf, confidence(p.groupedEv, reg, tiers)], p.conflict),
          title: p.gap > 0 ? 'Reciprocal units are grouped apart' : 'Reciprocal units grouped apart, held together by linkage',
          statement: `${p.a} and ${p.b} are reciprocally interdependent but sit in different groupings. Thompson gives reciprocal work first priority when grouping.`,
          indicators: ['TI2', 'TI5', 'SD6'], ev: [...p.typeEv, ...p.groupedEv] });
      }
      // R6
      if (p.signals.length) {
        const sc = confidence(p.signals, reg, tiers);
        if (type === 'Fit') add({ rule: 'R6', fw: 'C', type: 'Tension', scope, pair: p.id, confidence: minConf([sc, p.obsConf]), certainty: 'Tentative',
          title: 'Failure signals despite adequate coordination', statement: `Evidence reports coordination problems between ${p.a} and ${p.b} although rated coordination meets the requirement. Verify how the mechanisms work in practice.`,
          indicators: ['TI6', 'TI4'], ev: p.signals });
        else if (['Gap', 'Misfit'].includes(type)) { const f = pairFinding[p.id]; f.statement += ` Failure signals corroborate the gap (R6).`; f.ev = [...f.ev, ...p.signals]; f.indicators.push('TI6'); f.rules = ['R4', 'R6']; }
      }
    }

    // R7
    if (moiIn.length >= 3) {
      const vals = moiIn.map(v), rg = r1(Math.max(...vals) - Math.min(...vals));
      if (rg > TH.sdRange) add({ rule: 'R7', fw: 'A', type: hybrid ? 'Fit' : 'Tension', scope: 'Organization', confidence: moiConf, certainty: certainty(moiIn.map(c => I[c].conf), false),
        title: hybrid ? 'Mixed structural signals explained by hybrid structure' : 'Structural dimensions point to different designs',
        statement: `Range of SD1, SD2, SD3, SD5 is ${rg} (${moiIn.map(c => c + '=' + v(c)).join(', ')}).${hybrid ? ' A hybrid grouping is present, so different parts may be designed differently.' : ''}`,
        indicators: moiIn, ev: moiIn.flatMap(c => I[c].ev) });
      else add({ rule: 'R7', fw: 'A', type: 'Fit', scope: 'Organization', confidence: moiConf, certainty: certainty(moiIn.map(c => I[c].conf), false), title: 'Structural dimensions are consistent',
        statement: `Range ${rg}: a coherent ${moiLabel.toLowerCase()} profile (MOI ${moi}).`, indicators: moiIn, ev: moiIn.flatMap(c => I[c].ev) });
    } else need('R7', 'A', ['SD1', 'SD2', 'SD3', 'SD5'].filter(c => !has(c)), 'Structural consistency cannot be assessed');

    // R8
    const segRated = segments.filter(s => s.cell);
    if (segRated.length >= 2) {
      const cells = new Set(segRated.map(s => s.cell));
      if (cells.size >= 2) {
        if (!has('SD6')) need('R8', 'B × A', ['SD6'], 'Segments differ but grouping is unknown');
        else {
          const diff = ['divisional', 'geographic', 'matrix', 'hybrid'].includes(v('SD6')) || hybrid;
          add({ rule: 'R8', fw: 'B × A', type: diff ? 'Fit' : 'Misfit', scope: 'Segments', confidence: minConf([...segRated.map(s => s.conf), I.SD6.conf]), certainty: certainty([...segRated.map(s => s.conf), I.SD6.conf], I.SD6.conflict),
            title: diff ? 'Structure differentiates segments with different environments' : 'One structure for segments with different environments',
            statement: `Segments sit in different cells (${segRated.map(s => s.name + ': ' + CELL[s.cell].name).join('; ')}). Grouping is ${v('SD6')}${hybrid ? ' (hybrid)' : ''}.`,
            indicators: ['EU6', 'SD6'], ev: [...segRated.flatMap(s => s.ev), ...I.SD6.ev] });
        }
      }
    }

    // ---------- coverage, flags, priorities ----------
    const covered = {
      TI1: units.length >= 2, TI2: pairs.some(p => p.type), TI4: pairs.some(p => p.obs !== null), TI5: pairs.some(p => p.grouped !== 'unknown')
    };
    const covList = COVERAGE.map(c => ({ code: c, ok: c in covered ? covered[c] : has(c), conf: c in covered ? (covered[c] ? 'Medium' : 'Insufficient Evidence') : I[c].conf }));
    const coverage = covList.filter(x => x.ok).length / COVERAGE.length;
    const confCounts = { High: 0, Medium: 0, Low: 0, 'Insufficient Evidence': 0 };
    for (const c of COVERAGE) if (!(c in covered)) confCounts[I[c].conf]++;

    const flags = [];
    F.filter(f => ['Tentative', 'Possible'].includes(f.certainty)).forEach(f => flags.push({ ref: f.id, text: `${f.id} (${f.rule}) is ${f.certainty.toLowerCase()}: ${f.title}.` }));
    Object.entries(I).filter(([, x]) => x.conflict).forEach(([c, x]) => flags.push({ ref: c, text: `${c} ${INDICATORS[c].name}: sources conflict (${x.conflict}). Both are retained; confidence reduced.` }));
    pairs.filter(p => p.conflict).forEach(p => flags.push({ ref: p.id, text: `${p.a} ↔ ${p.b}: sources conflict (${p.conflict}).` }));
    Object.entries(I).filter(([, x]) => x.conf === 'Low').forEach(([c]) => flags.push({ ref: c, text: `${c} ${INDICATORS[c].name} rests on inference or Tier 4 evidence only.` }));
    if (hybrid) flags.push({ ref: 'SD6', text: 'Hybrid structure detected: confirm which parts use which grouping before acting on organization-wide findings.' });

    const sev = { Misfit: 0, Gap: 1, Tension: 2 }, cer = { Confirmed: 0, Tentative: 1, Possible: 2 };
    const priorities = F.filter(f => f.type in sev).sort((a, b) => sev[a.type] - sev[b.type] || cer[a.certainty] - cer[b.certainty]);
    const counts = {}; F.forEach(f => { counts[f.type] = (counts[f.type] || 0) + 1; });

    return { I, moi, moiLabel, moiIn, moiConf, cell, cellInfo: cell ? CELL[cell] : null, segments, units, pairs, hybrid, parts, findings: F, priorities, counts, coverage, covList, confCounts, flags, reg, tiers };
  }
  function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

  // ---------- validation fixtures (synthetic evidence packs, not real organizations) ----------
  function fx(o) {
    const reg = []; let n = 0;
    const ev = (src, cls) => { const id = 'E' + (++n); reg.push({ id, source: src || 'S1', classification: cls || 'fact', statement: 'synthetic', verbatim: true }); return id; };
    const R = (v, k) => ({ value: v, ev: Array.from({ length: k || 2 }, (_, i) => ev(i ? 'S2' : 'S1')) });
    const ind = {}; for (const [c, val] of Object.entries(o.ind || {})) ind[c] = val === null ? { value: null, ev: [] } : typeof val === 'object' ? { ...val, ev: val.ev || [ev('S1'), ev('S2')] } : R(val);
    const pairs = (o.pairs || []).map(p => ({ ...p, type_ev: [ev('S1'), ev('S2')], observed_ev: p.observed ? [ev('S1'), ev('S2')] : [], grouped_ev: p.grouped ? [ev('S1')] : [], signals_ev: p.signals ? [ev('S2')] : [] }));
    const segments = (o.segments || []).map(s => ({ name: s.name, EU1: R(s.c), EU2: R(s.d) }));
    return { pack: { register: reg, ind, units: o.units || [], pairs, segments }, sources: [{ id: 'S1', tier: 1 }, { id: 'S2', tier: 3 }] };
  }
  const has = (d, rule, type) => d.findings.some(f => f.rule === rule && f.type === type);
  const TESTS = [
    { name: 'Stable environment + mechanistic structure → Fit', run: () => { const d = diagnose(fx({ ind: { SD1: 5, SD2: 4, SD3: 5, SD5: 4, EU1: 2, EU2: 2 } }).pack, fx({}).sources); return [d.cell === 1, d.moiLabel === 'Mechanistic', has(d, 'R2', 'Fit')]; } },
    { name: 'Unstable complex environment + mechanistic structure → Misfit', run: () => { const d = diagnose(fx({ ind: { SD1: 5, SD2: 4, SD3: 5, SD5: 5, EU1: 5, EU2: 5 } }).pack, fx({}).sources); return [d.cell === 4, has(d, 'R2', 'Misfit')]; } },
    { name: 'Organic structure in unstable environment → Fit', run: () => { const d = diagnose(fx({ ind: { SD1: 2, SD2: 2, SD3: 1, SD5: 2, EU1: 4, EU2: 5 } }).pack, fx({}).sources); return [d.moiLabel === 'Organic', has(d, 'R2', 'Fit')]; } },
    { name: 'Pooled pair with rules → Fit', run: () => { const f = fx({ units: [{ name: 'A' }, { name: 'B' }], pairs: [{ a: 'A', b: 'B', type: 'pooled', observed: 2 }] }); const d = diagnose(f.pack, f.sources); return [has(d, 'R4', 'Fit')]; } },
    { name: 'Sequential pair, liaison only → Gap', run: () => { const f = fx({ units: [{ name: 'A' }, { name: 'B' }], pairs: [{ a: 'A', b: 'B', type: 'sequential', observed: 2 }] }); const d = diagnose(f.pack, f.sources); return [has(d, 'R4', 'Gap')]; } },
    { name: 'Reciprocal pair, rules only, grouped apart → Misfit (R4 + R5)', run: () => { const f = fx({ units: [{ name: 'A' }, { name: 'B' }], pairs: [{ a: 'A', b: 'B', type: 'reciprocal', observed: 1, grouped: 'no' }] }); const d = diagnose(f.pack, f.sources); return [has(d, 'R4', 'Misfit'), has(d, 'R5', 'Misfit')]; } },
    { name: 'Contradictory sources → retained, confidence reduced, flagged', run: () => { const f = fx({ ind: { SD5: { value: 5, conflict: 'S1 says HQ decides; S2 says units decide' }, SD1: 4, SD2: 4, SD3: 4, EU1: 2, EU2: 2 } }); const d = diagnose(f.pack, f.sources); return [d.I.SD5.conf === 'Medium', d.flags.some(x => x.ref === 'SD5'), d.findings.find(x => x.rule === 'R2').certainty === 'Tentative']; } },
    { name: 'Missing evidence → Insufficient Evidence and Diagnosis Not Possible, never Low', run: () => { const f = fx({ ind: { SD1: 4, EU1: 3 } }); const d = diagnose(f.pack, f.sources); return [d.I.SD5.conf === 'Insufficient Evidence', d.moi === null, d.findings.some(x => x.rule === 'R2' && x.certainty === 'Diagnosis Not Possible')]; } },
    { name: 'Hybrid organization: segments in different cells + hybrid grouping → Fit', run: () => { const f = fx({ ind: { SD6: { value: 'hybrid', parts: [{ part: 'Core', grouping: 'functional' }, { part: 'Digital', grouping: 'horizontal' }] } }, segments: [{ name: 'Core', c: 2, d: 2 }, { name: 'Digital', c: 4, d: 5 }] }); const d = diagnose(f.pack, f.sources); return [d.hybrid, has(d, 'R8', 'Fit')]; } },
    { name: 'Different segment environments + single functional structure → Misfit', run: () => { const f = fx({ ind: { SD6: 'functional' }, segments: [{ name: 'X', c: 1, d: 1 }, { name: 'Y', c: 5, d: 5 }] }); const d = diagnose(f.pack, f.sources); return [has(d, 'R8', 'Misfit')]; } },
    { name: 'Confidence: two independent sources incl. Tier 1/3 → High; one → Medium; inference only → Low', run: () => {
      const reg = [{ id: 'a', source: 'S1', classification: 'fact' }, { id: 'b', source: 'S2', classification: 'third_party_claim' }, { id: 'c', source: 'S3', classification: 'company_claim' }, { id: 'd', source: 'S1', classification: 'inference' }, { id: 'e', source: 'S4', classification: 'third_party_claim' }];
      const R = {}; reg.forEach(x => R[x.id] = x); const T = { S1: 1, S2: 3, S3: 2, S4: 4 };
      return [confidence(['a', 'b'], R, T) === 'High', confidence(['c'], R, T) === 'Medium', confidence(['d'], R, T) === 'Low', confidence(['e'], R, T) === 'Low', confidence([], R, T) === 'Insufficient Evidence']; } }
  ];
  function runTests() { return TESTS.map(t => { let checks; try { checks = t.run(); } catch (e) { checks = [false]; } return { name: t.name, pass: checks.every(Boolean), checks }; }); }

  const OMA = { PROVISIONAL, TH, CELL, REQ_COORD, REQ_MECH, RULES, INDICATORS, FRAMEWORKS, COVERAGE, SOURCE_TYPES, TIER_NAME, LEVELS, guessType, tierOfType, confidence, cellOf, diagnose, runTests };
  root.OMA = OMA;
  if (typeof module !== 'undefined' && module.exports) module.exports = OMA;
})(typeof window !== 'undefined' ? window : globalThis);
