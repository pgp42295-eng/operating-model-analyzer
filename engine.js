/* Operating Model Analyzer – fixed diagnostic engine (Model 1)
 *
 * Implements the group's mid-term report: Appendix A (indicator criteria, 3-level scales),
 * Appendix B (TI2 decision tree, applied during extraction), Appendix C (rules R0–R8),
 * Appendix D (option sets) and Section 5 (source tiers and confidence).
 * The language model only extracts and quotes evidence and writes explanations; everything
 * that scores or diagnoses is plain code in this file.
 */
(function (root) {
  'use strict';

  // ======================= CONFIG (mid-term report) =======================
  const SCALE = {
    SD1: ['Low', 'Medium', 'High'],
    SD2: ['Low', 'Medium', 'High'],
    SD3: ['Flat (≤3 layers)', 'Moderate (4–5 layers)', 'Tall (≥6 layers)'],
    SD4: ['Low', 'Medium', 'High'],
    SD5: ['Decentralized', 'Mixed / tiered', 'Centralized'],
    SD7: ['Rung 1: none / information systems', 'Rung 2: liaison roles / task forces', 'Rung 3: integrators / teams / relational'],
    EU1: ['Simple (≤3 sectors)', 'Moderate (4–5 sectors)', 'Complex (≥6 dissimilar sectors)'],
    EU2: ['Stable', 'Moderately unstable', 'Unstable'],
    EU3: ['Abundant', 'Adequate', 'Scarce'],
    EU5: ['None', 'Few', 'Many'],
    TI4: ['Standardization (1)', 'Planning (2)', 'Mutual adjustment (3)']
  };
  const ANCHORS = { // Appendix A
    SD1: ['Few written rules beyond legal minimum; broad role descriptions', 'Core processes documented; some certified systems', 'Most activities governed by written procedures, manuals and certified systems'],
    SD2: ['Broad, multi-role jobs; team-based titles', 'Mix of broad and narrow roles', 'Narrow, single-task roles; many distinct functions'],
    SD3: ['≤3 visible management layers below CEO', '4–5 layers', '≥6 layers'],
    SD4: ['Few units, one country, few sites', 'Several units or regions', 'Many units, many countries and sites'],
    SD5: ['Decided at unit or local level', 'Shared or tiered approval', 'Reserved for headquarters or board'],
    SD7: ['None or information systems only (rung 1)', 'Liaison roles or task forces (rung 2)', 'Integrators, cross-functional teams or relational coordination (rung 3)'],
    EU1: ['≤3 similar material sectors', '4–5 sectors or moderate dissimilarity', '≥6 dissimilar sectors'],
    EU2: ['Change slow and predictable', 'Periodic or partially predictable change', 'Frequent, unpredictable change'],
    EU3: ['Abundant', 'Adequate', 'Scarce (raises EU4 by one notch)'],
    EU5: ['None evidenced', 'Few boundary-spanning, integrating or planning units', 'Many'],
    TI4: ['Rules, standardization (level 1)', 'Plans, schedules, scheduled meetings, task forces (level 2)', 'Mutual adjustment: integrators, teams, relational coordination (level 3)']
  };
  // MOI bands (Appendix A): 1.0–1.6 Organic; 1.7–2.3 Mixed; 2.4–3.0 Mechanistic. Needs ≥3 of SD1, SD2, SD3, SD5.
  const MOI = { organicMax: 1.6, mechMin: 2.4, minInputs: 3 };
  // 2×2 placement of the middle category. The report's 2×2 is Simple/Complex × Stable/Unstable; it does not
  // say where "Moderate" / "Moderately unstable" falls. Default: with the lower side, flagged for human judgement.
  const MIDDLE_COUNTS_AS_HIGH = false;
  const UNC = ['Low', 'Low-moderate', 'High-moderate', 'High']; // order used by EU3's "one notch"
  const CELL = {
    'Low': { name: 'Simple–stable', design: 'Mechanistic design, few departments, no integrators' },
    'Low-moderate': { name: 'Complex–stable', design: 'Mechanistic design, many departments, some boundary spanning' },
    'High-moderate': { name: 'Simple–unstable', design: 'Organic, decentralized design with much boundary spanning and fast response' },
    'High': { name: 'Complex–unstable', design: 'Organic design with many differentiated departments, many integrating roles and extensive planning' }
  };
  const TI3_OF = { pooled: 1, sequential: 2, reciprocal: 3 }; // slide 29 table
  const TI3_NAME = { 1: 'Standardization', 2: 'Planning', 3: 'Mutual adjustment' };
  const ENV_SECTORS = ['industry', 'raw materials', 'market', 'human resources', 'international', 'government', 'natural', 'sociocultural', 'economic conditions', 'technology', 'financial resources'];

  const RULES = [ // Appendix C
    { id: 'R0', cond: 'Any decisive indicator Insufficient evidence', out: 'Rule not run; "Additional evidence needed"' },
    { id: 'R1', cond: 'EU4 High or High–moderate AND Mechanistic–Organic Index Mechanistic (outside compliance-driven activities)', out: 'Misfit: structure–environment' },
    { id: 'R2', cond: 'EU4 Low AND Index Organic', out: 'Tension: possible efficiency loss (flag, not misfit)' },
    { id: 'R3', cond: 'Coordination gap (TI3 − TI4) ≥ +1 for a key pair', out: 'Gap: under-coordination (Misfit if gap = +2 at Medium or higher confidence)' },
    { id: 'R4', cond: 'Coordination gap ≤ −1', out: 'Possible over-coordination' },
    { id: 'R5', cond: 'EU1 Complex AND SD4 High AND (EU5 or SD7) shows few or no integrating roles', out: 'Gap: differentiation–integration' },
    { id: 'R6', cond: 'SD5 Centralized for market-facing decisions AND SD6 geographic or divisional AND stated strategy of local responsiveness', out: 'Misfit: authority–grouping' },
    { id: 'R7', cond: 'TI5 Split for a reciprocal pair', out: 'Misfit: grouping–interdependence' },
    { id: 'R8', cond: 'EU6 Varied, OR compliance-driven formalization co-exists with High dynamism', out: 'Tension: competing design requirements' }
  ];
  const OPTION_SETS = { // Appendix D
    R1: ['Push selected decisions down via delegation thresholds', 'Reduce formalization for adaptive activities only', 'Add boundary-spanning and planning or forecasting roles', 'Separate exploratory units from reliable core (Session 8)'],
    R2: ['Standardize stable processes', 'Add rules and shared services', 'Consolidate duplicated functions'],
    R3: ['Climb the ladder: task forces → full-time integrators → cross-functional teams → relational coordination', 'Regroup reciprocal units under one line', 'Selective matrix'],
    R4: ['Remove redundant forums', 'Replace teams with rules for pooled units'],
    R5: ['Integrator roles', 'Cross-unit councils', 'Shared incentives'],
    R6: ['Decision-rights charter', 'Tiered approval', 'Move market-facing decisions to divisions'],
    R8: ['Hybrid design by segment', 'Ambidextrous separation with senior-team integration']
  };
  OPTION_SETS.R7 = OPTION_SETS.R3;
  const RULE_FW = { R0: 'All', R1: 'A × B', R2: 'A × B', R3: 'C', R4: 'C', R5: 'B × A', R6: 'A', R7: 'C × A', R8: 'B × A' };

  const INDICATORS = {
    SD1: { fw: 'A', name: 'Formalization' }, SD2: { fw: 'A', name: 'Specialization' }, SD3: { fw: 'A', name: 'Hierarchy of authority' },
    SD4: { fw: 'A', name: 'Complexity' }, SD5: { fw: 'A', name: 'Centralization' }, SD6: { fw: 'A', name: 'Departmental grouping' }, SD7: { fw: 'A', name: 'Vertical and horizontal linkage' },
    EU1: { fw: 'B', name: 'Environmental complexity' }, EU2: { fw: 'B', name: 'Environmental dynamism' }, EU3: { fw: 'B', name: 'Financial-resource conditions' },
    EU4: { fw: 'B', name: 'Uncertainty classification' }, EU5: { fw: 'B', name: 'Organizational responses observed' }, EU6: { fw: 'B', name: 'Sub-environment variation' },
    TI1: { fw: 'C', name: 'Unit map and core workflow' }, TI2: { fw: 'C', name: 'Interdependence type' }, TI3: { fw: 'C', name: 'Required coordination' },
    TI4: { fw: 'C', name: 'Observed coordination' }, TI5: { fw: 'C', name: 'Grouping–interdependence alignment' }, TI6: { fw: 'C', name: 'Coordination-failure signals' },
    STRAT: { fw: 'A', name: 'Stated strategy of local responsiveness' }
  };
  const RATED = ['SD1', 'SD2', 'SD3', 'SD4', 'SD5', 'SD7', 'EU1', 'EU2', 'EU3', 'EU5'];
  const SD6_VALUES = ['functional', 'divisional', 'geographic', 'matrix', 'virtual network', 'holacracy', 'hybrid'];
  const FRAMEWORKS = { A: 'Structural Dimensions', B: 'Environmental Uncertainty', C: "Thompson's Interdependence" };
  const COVERAGE = ['SD1', 'SD2', 'SD3', 'SD4', 'SD5', 'SD6', 'SD7', 'EU1', 'EU2', 'EU3', 'EU5', 'EU6', 'TI1', 'TI2', 'TI4', 'TI5'];

  const SOURCE_TYPES = [ // Section 5 tiers
    ['annual_report', 'Annual report', 1], ['governance_report', 'Corporate governance report', 1], ['regulatory_filing', 'Regulatory filing', 1], ['remuneration_report', 'Remuneration report', 1],
    ['investor_presentation', 'Investor presentation', 2], ['earnings_call', 'Earnings-call transcript', 2], ['press_release', 'Press release', 2], ['company_website', 'Company website / policy', 2], ['esg_report', 'ESG / sustainability report', 2], ['job_posting', 'Job posting', 2],
    ['industry_report', 'Industry / analyst report', 3], ['news', 'Credible news', 3], ['case_study', 'Teaching case / academic', 3], ['interview', 'Published executive interview', 3],
    ['employee_reviews', 'Employee reviews', 4], ['other', 'Other', 3]
  ];
  const TIER_NAME = { 1: 'Tier 1 · regulated or audited disclosure', 2: 'Tier 2 · company-authored, unaudited', 3: 'Tier 3 · independent third party', 4: 'Tier 4 · crowd-sourced (corroboration only)' };
  const REGULATED_RX = /bank|financ|insur|pharma|health|hospital|aviation|airline|aerospace|utilit|energy|power|oil|gas|nuclear|chemical|telecom|defen[cs]e|government|public sector|mining|food safety/i;
  const SERVICE_RX = /service|consult|bank|insur|hospital|health|education|retail|hotel|hospitality|software|it services|telecom|airline|logistics/i;
  const LOCAL_RX = /local|regional|many indias|market[- ]specific|responsive|customi[sz]|glocal|decentrali|country[- ]level/i;
  const STALE_YEARS = 3;
  // ===================== END CONFIG =====================

  const LEVELS = ['Insufficient evidence', 'Low', 'Medium', 'High'];
  const lvl = s => Math.max(0, LEVELS.indexOf(s));
  const minConf = arr => arr.length ? LEVELS[Math.min(...arr.map(lvl))] : 'Insufficient evidence';
  const r1 = x => Math.round(x * 10) / 10;
  const ok3 = v => v === 1 || v === 2 || v === 3;
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

  function guessType(name) {
    const n = String(name || '').toLowerCase();
    if (/governance/.test(n)) return 'governance_report';
    if (/remuneration/.test(n)) return 'remuneration_report';
    if (/annual|integrated report|10-?k|20-?f/.test(n)) return 'annual_report';
    if (/sebi|filing|prospectus|drhp|bse|nse/.test(n)) return 'regulatory_filing';
    if (/transcript|earnings|concall|con-call/.test(n)) return 'earnings_call';
    if (/investor|presentation|deck/.test(n)) return 'investor_presentation';
    if (/sustainab|esg|brsr/.test(n)) return 'esg_report';
    if (/press|release|newsroom/.test(n)) return 'press_release';
    if (/career|job|naukri|linkedin\.com\/jobs/.test(n)) return 'job_posting';
    if (/glassdoor|ambitionbox|indeed|review/.test(n)) return 'employee_reviews';
    if (/case|hbr|harvard|slides|session/.test(n)) return 'case_study';
    if (/industry|analyst|mckinsey|bcg|deloitte|kpmg|pwc|ibef|crisil|icra/.test(n)) return 'industry_report';
    if (/reuters|economictimes|livemint|business-?standard|businesstoday|moneycontrol|bloomberg|ft\.com|thehindu|news/.test(n)) return 'news';
    return 'other';
  }
  const tierOfType = t => (SOURCE_TYPES.find(x => x[0] === t) || [0, 0, 3])[2];

  // ---------- confidence (Section 5) ----------
  // High: two or more independent sources, at least one from Tier 1 or 3. Medium: one credible source, or consistent
  // company claims. Low: inference or Tier 4 only. Missing: Insufficient evidence (never Low).
  // Claims about practices cannot by themselves produce High. Conflict lowers one level.
  function confidence(evIds, reg, tiers, opts) {
    opts = opts || {};
    const items = (evIds || []).map(id => reg[id]).filter(Boolean);
    if (!items.length) return 'Insufficient evidence';
    const t = e => tiers[e.source] || 3;
    const cred = items.filter(e => e.classification !== 'inference' && e.verbatim !== false && t(e) <= 3);
    const srcs = new Set(cred.map(e => e.source));
    let l;
    if (srcs.size >= 2 && cred.some(e => t(e) === 1 || t(e) === 3)) l = 3; else if (cred.length) l = 2; else l = 1;
    if (l === 3 && cred.every(e => e.classification === 'company_claim')) l = 2;           // claims alone never High
    if (opts.capMedium && l === 3 && !cred.some(e => e.classification === 'third_party_claim' || t(e) === 3)) l = 2; // TI2 cap
    if (opts.conflict && String(opts.conflict).trim()) l = Math.max(1, l - 1);
    return LEVELS[l];
  }

  function bandMoi(m) { return m === null ? 'Not computable' : m <= MOI.organicMax ? 'Organic' : m >= MOI.mechMin ? 'Mechanistic' : 'Mixed'; }
  function hiC(v) { return v === 3 || (MIDDLE_COUNTS_AS_HIGH && v === 2); }
  function cellOf(eu1, eu2, eu3) {
    if (!ok3(eu1) || !ok3(eu2)) return null;
    const cx = hiC(eu1), un = hiC(eu2);
    let i = un ? (cx ? 3 : 2) : (cx ? 1 : 0);
    if (eu3 === 3) i = Math.min(3, i + 1); // Scarce raises EU4 one notch
    return UNC[i];
  }
  function sectorBand(n) { return n >= 6 ? 3 : n >= 4 ? 2 : n >= 1 ? 1 : null; }
  function layerBand(n) { return n >= 6 ? 3 : n >= 4 ? 2 : n >= 1 ? 1 : null; }

  // ---------- main diagnosis ----------
  function diagnose(pack, sources, ctx) {
    pack = pack || {}; ctx = ctx || {};
    const reg = {}; (pack.register || []).forEach(e => { reg[e.id] = e; });
    const tiers = {}; (sources || []).forEach(s => { tiers[s.id] = Number(s.tier) || tierOfType(s.type); });
    const C = (ev, conflict, capMedium) => confidence(ev, reg, tiers, { conflict, capMedium });
    const P = pack.ind || {};
    const I = {};
    const mk = (code, value, ev, extra) => { const x = P[code] || {}; const has = value !== null && value !== undefined; I[code] = Object.assign({ value: has ? value : null, ev: ev || [], conflict: x.conflict || '', rationale: x.rationale || '', missing: x.missing || '', conf: has ? C(ev, x.conflict) : 'Insufficient evidence' }, extra || {}); };

    for (const c of RATED) { const x = P[c] || {}; mk(c, ok3(x.value) ? x.value : null, x.ev || []); }
    // EU1 from the 11-sector checklist when sectors are listed (Appendix F.2: "ticked and counted")
    const sectors = (P.EU1 && Array.isArray(P.EU1.sectors)) ? P.EU1.sectors.filter(s => s && s.ev && s.ev.length) : [];
    if (sectors.length) { const b = sectorBand(sectors.length); const ev = [...new Set(sectors.flatMap(s => s.ev))]; mk('EU1', b, ev, { sectors, derivedFrom: `${sectors.length} material sector${sectors.length > 1 ? 's' : ''} evidenced` }); }
    // SD3 from counted layers when given (Appendix A: ≤3 / 4–5 / ≥6)
    if (P.SD3 && typeof P.SD3.layers === 'number' && P.SD3.layers > 0 && (P.SD3.ev || []).length) mk('SD3', layerBand(P.SD3.layers), P.SD3.ev, { derivedFrom: `${P.SD3.layers} layers below CEO` });
    // SD6 category
    { const x = P.SD6 || {}; const v = SD6_VALUES.includes(x.value) ? x.value : null; mk('SD6', v, x.ev || [], { parts: (x.parts || []).filter(p => p && p.part) }); }
    // SD5 per decision type (market-facing flag)
    const decisions = ((P.SD5 && P.SD5.decisions) || []).filter(d => d && ok3(d.value) && (d.ev || []).length).map(d => ({ decision: d.decision, value: d.value, market: !!d.market_facing, ev: d.ev, conf: C(d.ev, d.conflict) }));
    I.SD5.decisions = decisions;
    // EU5 responses list
    I.EU5.responses = (P.EU5 && P.EU5.responses) || [];
    // stated strategy of local responsiveness: extracted evidence, or the user's stated strategy (context form)
    { const x = P.STRAT || {}; let v = typeof x.value === 'boolean' ? x.value : null; let ev = x.ev || []; let from = '';
      if (v === null && ctx.strategy) { v = LOCAL_RX.test(ctx.strategy); from = 'Company Context Form (stated strategy)'; }
      I.STRAT = { value: v, ev, conflict: x.conflict || '', conf: v === null ? 'Insufficient evidence' : ev.length ? C(ev, x.conflict) : 'Medium', from, rationale: x.rationale || '' }; }

    // context modifiers (A.5)
    const compliance = REGULATED_RX.test([ctx.ind, ctx.model].join(' '));
    const service = SERVICE_RX.test([ctx.ind, ctx.model].join(' '));
    const sd1Compliance = compliance && I.SD1.value === 3;

    // MOI
    const moiIn = ['SD1', 'SD2', 'SD3', 'SD5'].filter(c => I[c].value !== null);
    const moi = moiIn.length >= MOI.minInputs ? r1(moiIn.reduce((a, c) => a + I[c].value, 0) / moiIn.length) : null;
    const moiLabel = bandMoi(moi);
    const moiConf = moi === null ? 'Insufficient evidence' : minConf(moiIn.map(c => I[c].conf));
    // MOI outside compliance-driven activities (for R1)
    const moiNc = sd1Compliance ? (() => { const k = ['SD2', 'SD3', 'SD5'].filter(c => I[c].value !== null); return k.length >= MOI.minInputs ? r1(k.reduce((a, c) => a + I[c].value, 0) / k.length) : null; })() : moi;

    // EU4
    const eu4 = cellOf(I.EU1.value, I.EU2.value, I.EU3.value);
    const eu4Conf = eu4 ? minConf([I.EU1.conf, I.EU2.conf, ...(I.EU3.value === 3 ? [I.EU3.conf] : [])]) : 'Insufficient evidence';
    I.EU4 = { value: eu4, conf: eu4Conf, ev: [...I.EU1.ev, ...I.EU2.ev, ...(I.EU3.value === 3 ? I.EU3.ev : [])], notched: I.EU3.value === 3 };

    // EU6
    const segments = (pack.segments || []).map(s => {
      const e1 = s.EU1 || {}, e2 = s.EU2 || {};
      const v1 = ok3(e1.value) ? e1.value : null, v2 = ok3(e2.value) ? e2.value : null;
      const cl = cellOf(v1, v2, null);
      return { name: s.name, eu1: v1, eu2: v2, cell: cl, conf: cl ? minConf([C(e1.ev, e1.conflict), C(e2.ev, e2.conflict)]) : 'Insufficient evidence', ev: [...(e1.ev || []), ...(e2.ev || [])] };
    });
    { const x = P.EU6 || {}; let v = ['uniform', 'varied'].includes(x.value) ? x.value : null; let ev = x.ev || [];
      const rated = segments.filter(s => s.cell); if (rated.length >= 2 && new Set(rated.map(s => s.cell)).size >= 2) { v = 'varied'; ev = [...new Set([...ev, ...rated.flatMap(s => s.ev)])]; }
      I.EU6 = { value: v, ev, conflict: x.conflict || '', conf: v ? C(ev, x.conflict) : 'Insufficient evidence', rationale: x.rationale || '' }; }

    // TI1–TI6
    const units = (pack.units || []).filter(u => u && u.name).map(u => ({ name: u.name, kind: u.kind || '', external: !!u.external, ev: u.ev || [] }));
    const ext = new Set(units.filter(u => u.external).map(u => u.name.toLowerCase()));
    const pairs = (pack.pairs || []).filter(p => p && p.a && p.b).map((p, i) => {
      const type = TI3_OF[p.type] ? p.type : null;
      const typeConf = type ? C(p.type_ev, p.conflict, true) : 'Insufficient evidence';
      const ti4 = ok3(p.observed) ? p.observed : null;
      const ti4Conf = ti4 ? C(p.observed_ev, p.conflict) : 'Insufficient evidence';
      const ti3 = type ? TI3_OF[type] : null;
      const gap = ti3 && ti4 ? ti3 - ti4 : null;
      const ti5 = ['aligned', 'partially aligned', 'split'].includes(p.grouped) ? p.grouped : null;
      const ti6 = ['none', 'some', 'repeated'].includes(p.signals) ? p.signals : (p.signals_ev || []).length ? 'some' : null;
      return { id: 'P' + (i + 1), a: p.a, b: p.b, key: p.key !== false, type, typeConf, ti3, ti4, ti4Conf, gap, ti5, ti5Conf: ti5 ? C(p.grouped_ev) : 'Insufficient evidence', ti6,
        external: ext.has(String(p.a).toLowerCase()) || ext.has(String(p.b).toLowerCase()), mechanisms: p.mechanisms || '', conflict: p.conflict || '',
        typeEv: p.type_ev || [], ti4Ev: p.observed_ev || [], ti5Ev: p.grouped_ev || [], ti6Ev: p.signals_ev || [] };
    });
    const hybrid = I.SD6.value === 'hybrid' || new Set((I.SD6.parts || []).map(p => p.grouping)).size >= 2;

    // ---------- Appendix C rules ----------
    const F = [];
    const add = f => { f.id = 'F' + (F.length + 1); f.fw = f.fw || RULE_FW[f.rule]; f.options = OPTION_SETS[f.rule] || []; F.push(f); return f; };
    const status = (conf, opts) => (opts && opts.possible) ? 'Possible gap; verify internally' : conf === 'Low' || (opts && opts.conflict) ? 'Tentative' : 'Confirmed';
    const r0 = (rule, codes, title, scope, note) => add({ rule, type: 'Evidence needed', status: 'Rule not run', title, scope: scope || 'Organization', indicators: codes,
      statement: `${rule} not run (R0): ${codes.map(c => c + ' ' + (INDICATORS[c] ? INDICATORS[c].name : '')).join(', ')} ${codes.length > 1 ? 'are' : 'is'} Insufficient evidence. Additional evidence needed.${note ? ' ' + note : ''}`, ev: [], confidence: 'Insufficient evidence' });
    const miss = codes => codes.filter(c => !I[c] || I[c].value === null);

    // R1 / R2: structure–environment
    if (!eu4 || moi === null) r0(!eu4 ? 'R1/R2' : (eu4 === 'Low' ? 'R2' : eu4 === 'Low-moderate' ? 'R1/R2' : 'R1'), [...(!eu4 ? miss(['EU1', 'EU2']) : []), ...(moi === null ? miss(['SD1', 'SD2', 'SD3', 'SD5']) : [])], 'Structure–environment fit cannot be tested');
    else if (eu4 === 'High' || eu4 === 'High-moderate') {
      const m = sd1Compliance ? moiNc : moi;
      if (m === null) r0('R1', miss(['SD2', 'SD3', 'SD5']), 'Structure–environment fit outside compliance-driven activities cannot be tested', 'Organization', 'SD1 is High in a regulated sector (compliance-driven), so it is excluded.');
      else {
        const lab = bandMoi(m), conf = minConf([moiConf, eu4Conf]), mis = lab === 'Mechanistic';
        add({ rule: 'R1', type: mis ? 'Misfit' : 'Fit', confidence: conf, status: status(conf, { conflict: moiIn.some(c => I[c].conflict) || I.EU1.conflict || I.EU2.conflict }), scope: 'Organization',
          title: mis ? 'Misfit: structure–environment (mechanistic structure, uncertain environment)' : 'Structure is not mechanistic for an uncertain environment',
          statement: `EU4 is ${eu4} uncertainty${I.EU4.notched ? ' (raised one notch: EU3 Scarce)' : ''}. Mechanistic–Organic Index ${m} (${lab})${sd1Compliance ? ', computed without SD1 because formalization is compliance-driven' : ''}. Prescribed response: ${CELL[eu4].design}.`,
          indicators: [...moiIn, 'EU1', 'EU2', 'EU4'], ev: [...moiIn.flatMap(c => I[c].ev), ...I.EU4.ev] });
      }
    } else if (eu4 === 'Low') {
      const conf = minConf([moiConf, eu4Conf]), t = moiLabel === 'Organic';
      add({ rule: 'R2', type: t ? 'Tension' : 'Fit', confidence: conf, status: status(conf), scope: 'Organization',
        title: t ? 'Tension: possible efficiency loss (organic structure, stable simple environment)' : 'Structure suits a low-uncertainty environment',
        statement: `EU4 is Low uncertainty; Mechanistic–Organic Index ${moi} (${moiLabel}). Prescribed response: ${CELL.Low.design}.${t ? ' Flag, not misfit.' : ''}`,
        indicators: [...moiIn, 'EU1', 'EU2', 'EU4'], ev: [...moiIn.flatMap(c => I[c].ev), ...I.EU4.ev] });
    }

    // R3 / R4 per key pair; R7 split reciprocal pairs
    if (!pairs.length) r0('R3/R4/R7', ['TI1', 'TI2'], 'No unit pairs to test coordination');
    for (const p of pairs) {
      const scope = `${p.a} ↔ ${p.b}${p.external ? ' (external partner)' : ''}`;
      if (!p.type || !p.ti4) {
        r0('R3/R4', [...(!p.type ? ['TI2'] : []), ...(!p.ti4 ? ['TI4'] : [])], `Coordination gap unknown: ${p.a} ↔ ${p.b}`, scope,
          p.type && p.type !== 'pooled' ? `${cap(p.type)} work needs ${TI3_NAME[p.ti3].toLowerCase()} (level ${p.ti3}); no public evidence of the mechanism used. Absence is not evidence: possible gap; verify internally.` : '');
      } else {
        let conf = minConf([p.typeConf, p.ti4Conf]);
        // TI6 raises or lowers confidence only
        const sig = p.ti6 === 'some' || p.ti6 === 'repeated';
        if (p.gap >= 1 && sig) conf = LEVELS[Math.min(3, lvl(conf) + 1)];
        if (p.gap <= 0 && p.ti6 === 'repeated') conf = LEVELS[Math.max(1, lvl(conf) - 1)];
        const base = { confidence: conf, scope, pair: p.id, indicators: ['TI2', 'TI3', 'TI4', ...(p.ti6 ? ['TI6'] : [])], ev: [...p.typeEv, ...p.ti4Ev, ...(sig ? p.ti6Ev : [])] };
        const sigTxt = sig ? ` TI6 failure signals: ${p.ti6} (confidence ${p.gap >= 1 ? 'raised' : 'adjusted'}; signals never establish a gap by themselves).` : '';
        if (p.gap >= 1) {
          const mis = p.gap === 2 && lvl(conf) >= 2;
          add(Object.assign({ rule: 'R3', type: mis ? 'Misfit' : 'Gap', status: status(conf, { conflict: p.conflict }),
            title: `${mis ? 'Misfit' : 'Gap'}: under-coordination of ${p.type} work`,
            statement: `TI3 required ${p.ti3} (${TI3_NAME[p.ti3]}) − TI4 observed ${p.ti4} (${TI3_NAME[p.ti4]}${p.mechanisms ? ': ' + p.mechanisms : ''}) = gap +${p.gap}.${mis ? ' Gap +2 at Medium or higher confidence → Misfit.' : ''}${sigTxt}` }, base));
        } else if (p.gap <= -1) {
          add(Object.assign({ rule: 'R4', type: 'Tension', status: status(conf, { conflict: p.conflict }), title: `Possible over-coordination of ${p.type} work`,
            statement: `TI3 required ${p.ti3} (${TI3_NAME[p.ti3]}) − TI4 observed ${p.ti4} (${TI3_NAME[p.ti4]}${p.mechanisms ? ': ' + p.mechanisms : ''}) = gap ${p.gap}.${sigTxt}` }, base));
        } else {
          add(Object.assign({ rule: 'R3', type: 'Fit', status: status(conf, { conflict: p.conflict }), title: `Coordination matches ${p.type} interdependence`,
            statement: `TI3 required ${p.ti3} = TI4 observed ${p.ti4}${p.mechanisms ? ' (' + p.mechanisms + ')' : ''}; gap 0.${sigTxt}` }, base));
        }
      }
      if (p.type === 'reciprocal' && !p.external) {
        if (!p.ti5) r0('R7', ['TI5'], `Grouping of reciprocal pair unknown: ${p.a} ↔ ${p.b}`, scope);
        else if (p.ti5 === 'split') { const conf = minConf([p.typeConf, p.ti5Conf]); add({ rule: 'R7', type: 'Misfit', confidence: conf, status: status(conf, { conflict: p.conflict }), scope, pair: p.id,
          title: 'Misfit: grouping–interdependence (reciprocal units split)', statement: `${p.a} and ${p.b} are reciprocally interdependent but TI5 is Split: they share no reporting line, leadership forum or location. Reciprocal work gets structural priority (slide 31).`,
          indicators: ['TI2', 'TI5', 'SD6'], ev: [...p.typeEv, ...p.ti5Ev] }); }
        else { const conf = minConf([p.typeConf, p.ti5Conf]); add({ rule: 'R7', type: 'Fit', confidence: conf, status: status(conf), scope, pair: p.id, title: `Reciprocal units ${p.ti5}`, statement: `TI5 is ${cap(p.ti5)} for this reciprocal pair.`, indicators: ['TI2', 'TI5'], ev: [...p.typeEv, ...p.ti5Ev] }); }
      }
    }

    // R5 differentiation–integration
    if (I.EU1.value === null || I.SD4.value === null) r0('R5', miss(['EU1', 'SD4']), 'Differentiation–integration cannot be tested');
    else if (I.EU1.value === 3 && I.SD4.value === 3) {
      const avail = ['EU5', 'SD7'].filter(c => I[c].value !== null);
      if (!avail.length) r0('R5', ['EU5', 'SD7'], 'Integration in a complex, differentiated organization cannot be tested');
      else {
        const few = avail.filter(c => I[c].value <= 2);
        const conf = minConf([I.EU1.conf, I.SD4.conf, ...(few.length ? few : avail).map(c => I[c].conf)]);
        add({ rule: 'R5', type: few.length ? 'Gap' : 'Fit', confidence: conf, status: status(conf), scope: 'Organization',
          title: few.length ? 'Gap: differentiation–integration' : 'Integration matches complexity',
          statement: `EU1 Complex and SD4 High: many differentiated units need integrators. ${avail.map(c => `${c} ${INDICATORS[c].name} = ${SCALE[c][I[c].value - 1]}`).join('; ')}.${few.length ? ' Few or no integrating roles evidenced.' : ''}`,
          indicators: ['EU1', 'SD4', ...avail], ev: [...I.EU1.ev, ...I.SD4.ev, ...avail.flatMap(c => I[c].ev)] });
      }
    }

    // R6 authority–grouping
    if (I.SD6.value === null || I.STRAT.value === null) r0('R6', miss(['SD6', 'STRAT']), 'Authority–grouping fit cannot be tested');
    else if ((I.SD6.value === 'geographic' || I.SD6.value === 'divisional' || (hybrid && (I.SD6.parts || []).some(p => /geograph|division/.test(p.grouping)))) && I.STRAT.value) {
      const mf = decisions.filter(d => d.market);
      const basis = mf.length ? mf : (I.SD5.value !== null ? [{ decision: 'Overall (no per-decision evidence)', value: I.SD5.value, ev: I.SD5.ev, conf: I.SD5.conf }] : []);
      if (!basis.length) r0('R6', ['SD5'], 'Centralization of market-facing decisions unknown');
      else {
        const cen = basis.filter(d => d.value === 3);
        const conf = minConf([...(cen.length ? cen : basis).map(d => d.conf), I.SD6.conf, I.STRAT.conf]);
        add({ rule: 'R6', type: cen.length ? 'Misfit' : 'Fit', confidence: conf, status: status(conf, { conflict: I.SD5.conflict }), scope: 'Organization',
          title: cen.length ? 'Misfit: authority–grouping (market-facing decisions held centrally)' : 'Market-facing authority sits with the divisions',
          statement: `Grouping ${I.SD6.value}${hybrid ? ' (hybrid)' : ''}; stated strategy of local responsiveness${I.STRAT.from ? ' (from the Company Context Form)' : ''}. ${basis.map(d => `${d.decision}: ${SCALE.SD5[d.value - 1]}`).join('; ')}.`,
          indicators: ['SD5', 'SD6', 'STRAT'], ev: [...(cen.length ? cen : basis).flatMap(d => d.ev), ...I.SD6.ev, ...I.STRAT.ev] });
      }
    }

    // R8 competing design requirements
    { const trig = [];
      if (I.EU6.value === 'varied') trig.push({ why: `EU6 Varied: segments face different uncertainty${segments.filter(s => s.cell).length ? ' (' + segments.filter(s => s.cell).map(s => s.name + ': ' + s.cell).join('; ') + ')' : ''}`, codes: ['EU6'], ev: I.EU6.ev, conf: I.EU6.conf });
      if (sd1Compliance && I.EU2.value === 3) trig.push({ why: 'Compliance-driven formalization (SD1 High in a regulated sector) co-exists with High dynamism (EU2 Unstable)', codes: ['SD1', 'EU2'], ev: [...I.SD1.ev, ...I.EU2.ev], conf: minConf([I.SD1.conf, I.EU2.conf]) });
      if (trig.length) trig.forEach(t => add({ rule: 'R8', type: 'Tension', confidence: t.conf, status: status(t.conf), scope: 'Organization', title: 'Tension: competing design requirements', statement: t.why + '.', indicators: t.codes, ev: t.ev }));
      else if (I.EU6.value === null && !(sd1Compliance && I.EU2.value === null)) r0('R8', ['EU6'], 'Sub-environment variation unknown'); }

    // ---------- coverage, flags, priorities ----------
    const covOk = { TI1: units.length >= 2, TI2: pairs.some(p => p.type), TI4: pairs.some(p => p.ti4), TI5: pairs.some(p => p.ti5) };
    const covConf = { TI1: units.length >= 2 ? minConf(units.map(u => C(u.ev))) : 'Insufficient evidence', TI2: pairs.filter(p => p.type).length ? minConf(pairs.filter(p => p.type).map(p => p.typeConf)) : 'Insufficient evidence',
      TI4: pairs.filter(p => p.ti4).length ? minConf(pairs.filter(p => p.ti4).map(p => p.ti4Conf)) : 'Insufficient evidence', TI5: pairs.filter(p => p.ti5).length ? minConf(pairs.filter(p => p.ti5).map(p => p.ti5Conf)) : 'Insufficient evidence' };
    const covList = COVERAGE.map(c => ({ code: c, ok: c in covOk ? covOk[c] : I[c].value !== null, conf: c in covConf ? covConf[c] : I[c].conf }));
    const coverage = covList.filter(x => x.ok).length / COVERAGE.length;

    const flags = [];
    F.filter(f => f.status === 'Tentative' || f.status.startsWith('Possible')).forEach(f => flags.push({ ref: f.id, text: `${f.id} (${f.rule}) is ${f.status.toLowerCase()}: ${f.title}.` }));
    F.filter(f => f.type === 'Evidence needed' && /possible gap/.test(f.statement)).forEach(f => flags.push({ ref: f.id, text: `${f.scope}: possible gap; verify internally (no public evidence of the coordination mechanism).` }));
    Object.entries(I).filter(([, x]) => x.conflict).forEach(([c, x]) => flags.push({ ref: c, text: `${c} ${INDICATORS[c] ? INDICATORS[c].name : ''}: sources conflict (${x.conflict}). Both entries kept; confidence lowered one level.` }));
    pairs.filter(p => p.conflict).forEach(p => flags.push({ ref: p.id, text: `${p.a} ↔ ${p.b}: sources conflict (${p.conflict}).` }));
    Object.entries(I).filter(([, x]) => x.conf === 'Low').forEach(([c]) => flags.push({ ref: c, text: `${c} ${INDICATORS[c] ? INDICATORS[c].name : ''} rests on inference or Tier 4 evidence only.` }));
    if (sd1Compliance) flags.push({ ref: 'SD1', text: 'SD1 High tagged compliance-driven (regulated or safety-critical sector). Judge whether formalization is compliance-driven or a genuine rigidity.' });
    if (service && I.SD5.value !== null && I.SD5.value >= 2) flags.push({ ref: 'SD5', text: 'Service firm with Mixed or Centralized decisions: service firms are expected to be more decentralized (A.5); check centralization.' });
    if ([I.EU1.value, I.EU2.value].includes(2) && !MIDDLE_COUNTS_AS_HIGH) flags.push({ ref: 'EU4', text: 'EU1 or EU2 is in the middle category; the 2×2 places it with the lower side. Borderline rating: confirm the uncertainty cell.' });
    if (hybrid) flags.push({ ref: 'SD6', text: 'Hybrid structure: weigh sub-units separately; the organization-level profile can average away the misfit.' });
    const yearNow = new Date().getFullYear();
    (sources || []).forEach(s => { const m = (pack.source_meta || {})[s.id] || {}; const y = parseInt(String(m.date || '').match(/(19|20)\d{2}/)?.[0] || '', 10); if (y && yearNow - y > STALE_YEARS) flags.push({ ref: s.id, text: `${s.id} is dated ${y}: structural evidence older than three years.` }); });

    const sev = { Misfit: 0, Gap: 1, Tension: 2 }, st = { Confirmed: 0, Tentative: 1 };
    const priorities = F.filter(f => f.type in sev).sort((a, b) => sev[a.type] - sev[b.type] || (st[a.status] ?? 2) - (st[b.status] ?? 2) || lvl(b.confidence) - lvl(a.confidence));
    const counts = {}; F.forEach(f => { counts[f.type] = (counts[f.type] || 0) + 1; });

    // ---------- final classification per framework (summary of the rule outputs above; adds no new rule) ----------
    const byRules = ids => F.filter(f => ids.some(r => String(f.rule).split('/').includes(r)));
    const fitOf = list => { const t = list.map(f => f.type); return t.includes('Misfit') ? 'Misfit' : t.includes('Gap') ? 'Gap' : t.includes('Tension') ? 'Tension' : t.includes('Fit') ? 'Fit' : 'Insufficient evidence'; };
    const confOf = list => { const x = list.filter(f => f.type !== 'Evidence needed'); return x.length ? minConf(x.map(f => f.confidence)) : 'Insufficient evidence'; };
    const fA = byRules(['R1', 'R2', 'R6']), fB = byRules(['R1', 'R2', 'R5', 'R8']), fC = byRules(['R3', 'R4', 'R7']);
    const typed = pairs.filter(p => p.type);
    const dom = typed.some(p => p.type === 'reciprocal') ? 'reciprocal' : typed.some(p => p.type === 'sequential') ? 'sequential' : typed.length ? 'pooled' : null;
    const r3 = F.filter(f => f.rule === 'R3'), r4 = F.filter(f => f.rule === 'R4');
    const coord = r3.some(f => f.type === 'Misfit' || f.type === 'Gap') ? 'Under-coordinated' : r4.length ? 'Over-coordinated' : r3.some(f => f.type === 'Fit') ? 'Adequately coordinated' : 'Coordination not determined';
    const verdicts = {
      A: { framework: 'Structural Dimensions', category: moi === null ? 'Not determined' : moiLabel, detail: `Mechanistic–Organic Index ${moi ?? 'not computable'}${I.SD6.value ? '; grouping ' + I.SD6.value + (hybrid ? ' (hybrid)' : '') : ''}`, fit: fitOf(fA), confidence: confOf(fA), rules: 'R1, R2, R6' },
      B: { framework: 'Environmental Uncertainty', category: eu4 ? eu4 + ' uncertainty' : 'Not determined', detail: eu4 ? `${CELL[eu4].name}${I.EU4.notched ? ', raised one notch (EU3 Scarce)' : ''}${I.EU6.value === 'varied' ? '; segments vary' : ''}` : 'EU1 and EU2 needed', fit: fitOf(fB), confidence: confOf(fB), rules: 'R1, R2, R5, R8' },
      C: { framework: "Thompson's Interdependence", category: dom ? cap(dom) + ' interdependence' : 'Not determined', detail: `${coord}${typed.length ? '; ' + typed.length + ' key pair' + (typed.length > 1 ? 's' : '') + ' classified' : ''}`, fit: fitOf(fC), confidence: confOf(fC), rules: 'R3, R4, R7' }
    };
    const ran = F.filter(f => f.type !== 'Evidence needed');
    const overall = coverage < 0.4 || !ran.length ? { verdict: 'Insufficient evidence', text: 'Too few indicators could be rated for an overall judgement.' }
      : F.some(f => f.type === 'Misfit') ? { verdict: 'Misfit', text: 'At least one rule found the design contradicting what its environment or interdependence requires.' }
      : F.some(f => f.type === 'Gap' || f.type === 'Tension') ? { verdict: 'Partial fit', text: 'No misfit, but gaps or tensions need attention.' }
      : { verdict: 'Fit', text: 'Every rule that could be run found the design consistent with its contingencies.' };
    overall.confidence = confOf(F.filter(f => f.type === overall.verdict || (overall.verdict === 'Partial fit' && (f.type === 'Gap' || f.type === 'Tension')) || overall.verdict === 'Fit'));

    return { verdicts, overall, I, moi, moiLabel, moiIn, moiConf, eu4, cellInfo: eu4 ? CELL[eu4] : null, segments, units, pairs, hybrid, compliance, sd1Compliance, service,
      findings: F, priorities, counts, coverage, covList, flags, reg, tiers };
  }

  // ---------- validation fixtures (synthetic evidence packs; not real organizations) ----------
  function fx(o) {
    const reg = []; let n = 0;
    const ev = (src, cls) => { const id = 'E' + (++n); reg.push({ id, source: src || 'S1', classification: cls || 'fact', verbatim: true }); return id; };
    const two = () => [ev('S1'), ev('S2')];
    const ind = {};
    for (const [c, v] of Object.entries(o.ind || {})) ind[c] = v && typeof v === 'object' ? Object.assign({ ev: two() }, v) : { value: v, ev: two() };
    const pairs = (o.pairs || []).map(p => Object.assign({ type_ev: [ev('S1'), ev('S2', 'third_party_claim')], observed_ev: p.observed ? two() : [], grouped_ev: p.grouped ? two() : [], signals_ev: p.signals ? [ev('S2')] : [] }, p));
    const segments = (o.segments || []).map(s => ({ name: s.name, EU1: { value: s.c, ev: two() }, EU2: { value: s.d, ev: two() } }));
    return { pack: { register: reg, ind, units: o.units || [{ name: 'A' }, { name: 'B' }], pairs, segments }, sources: [{ id: 'S1', tier: 1 }, { id: 'S2', tier: 3 }], ctx: o.ctx || {} };
  }
  const run = o => { const f = fx(o); return diagnose(f.pack, f.sources, f.ctx); };
  const hasF = (d, rule, type) => d.findings.some(f => f.rule === rule && f.type === type);
  const TESTS = [
    { name: 'Stable environment, mechanistic structure: no misfit (R1 not triggered, R2 Fit)', run: () => { const d = run({ ind: { SD1: 3, SD2: 3, SD3: 3, SD5: 3, EU1: 1, EU2: 1 } }); return [d.eu4 === 'Low', d.moiLabel === 'Mechanistic', hasF(d, 'R2', 'Fit'), !hasF(d, 'R1', 'Misfit')]; } },
    { name: 'Unstable environment, mechanistic structure → R1 Misfit', run: () => { const d = run({ ind: { SD1: 3, SD2: 3, SD3: 2, SD5: 3, EU1: 1, EU2: 3 } }); return [d.eu4 === 'High-moderate', hasF(d, 'R1', 'Misfit')]; } },
    { name: 'Stable simple environment, organic structure → R2 Tension', run: () => { const d = run({ ind: { SD1: 1, SD2: 1, SD3: 1, SD5: 2, EU1: 1, EU2: 1 } }); return [d.moiLabel === 'Organic', hasF(d, 'R2', 'Tension')]; } },
    { name: 'MOI bands 1.0–1.6 / 1.7–2.3 / 2.4–3.0 and needs ≥3 inputs', run: () => [bandMoi(1.5) === 'Organic', bandMoi(1.7) === 'Mixed', bandMoi(2.3) === 'Mixed', bandMoi(2.4) === 'Mechanistic', run({ ind: { SD1: 3, SD2: 3 } }).moi === null] },
    { name: 'EU3 Scarce raises EU4 one notch', run: () => [cellOf(1, 1, 3) === 'Low-moderate', cellOf(3, 3, 3) === 'High'] },
    { name: 'Pooled pair coordinated by rules → R3 Fit', run: () => { const d = run({ pairs: [{ a: 'A', b: 'B', type: 'pooled', observed: 1 }] }); return [hasF(d, 'R3', 'Fit')]; } },
    { name: 'Sequential pair coordinated by rules → R3 Gap (+1)', run: () => { const d = run({ pairs: [{ a: 'A', b: 'B', type: 'sequential', observed: 1 }] }); return [hasF(d, 'R3', 'Gap')]; } },
    { name: 'Reciprocal pair coordinated by rules, split → R3 Misfit (+2) and R7 Misfit', run: () => { const d = run({ pairs: [{ a: 'A', b: 'B', type: 'reciprocal', observed: 1, grouped: 'split' }] }); return [hasF(d, 'R3', 'Misfit'), hasF(d, 'R7', 'Misfit')]; } },
    { name: 'Pooled pair with teams → R4 possible over-coordination', run: () => { const d = run({ pairs: [{ a: 'A', b: 'B', type: 'pooled', observed: 3 }] }); return [hasF(d, 'R4', 'Tension')]; } },
    { name: 'Complex environment, high complexity, few integrators → R5 Gap', run: () => { const d = run({ ind: { EU1: 3, SD4: 3, SD7: 2 } }); return [hasF(d, 'R5', 'Gap')]; } },
    { name: 'Centralized market-facing decisions, divisional, local strategy → R6 Misfit', run: () => { const d = run({ ind: { SD6: 'divisional', SD5: { value: 3, decisions: [{ decision: 'Pricing', value: 3, market_facing: true, ev: ['E1'] }] } }, ctx: { strategy: 'Win in many Indias with local responsiveness' } }); return [hasF(d, 'R6', 'Misfit')]; } },
    { name: 'Hybrid organization, varied segments → R8 Tension', run: () => { const d = run({ ind: { SD6: { value: 'hybrid', parts: [{ part: 'Fresh', grouping: 'geographic' }, { part: 'Long-life', grouping: 'divisional' }] } }, segments: [{ name: 'Fresh', c: 1, d: 1 }, { name: 'Long-life', c: 3, d: 3 }] }); return [d.hybrid, d.I.EU6.value === 'varied', hasF(d, 'R8', 'Tension')]; } },
    { name: 'Regulated firm: SD1 High is compliance-driven, excluded from R1; R8 with High dynamism', run: () => { const d = run({ ind: { SD1: 3, SD2: 1, SD3: 2, SD5: 1, EU1: 3, EU2: 3 }, ctx: { ind: 'Banking' } }); return [d.sd1Compliance, !hasF(d, 'R1', 'Misfit'), hasF(d, 'R8', 'Tension')]; } },
    { name: 'Contradictory sources: kept, confidence lowered, finding tentative', run: () => { const d = run({ ind: { SD5: { value: 3, conflict: 'S1: HQ approves pricing; S2: regions set prices' }, SD1: 3, SD2: 3, SD3: 3, EU1: 3, EU2: 3 } }); const f = d.findings.find(x => x.rule === 'R1'); return [d.I.SD5.conf === 'Medium', !!f && f.status === 'Tentative', d.flags.some(x => x.ref === 'SD5')]; } },
    { name: 'Missing evidence → Insufficient evidence and R0 (never Low)', run: () => { const d = run({ ind: { SD1: 3 } }); return [d.I.SD5.conf === 'Insufficient evidence', d.findings.some(f => f.type === 'Evidence needed' && /R1\/R2/.test(f.rule))]; } },
    { name: 'Unknown coordination on reciprocal pair → R0 with "possible gap; verify internally", never Misfit', run: () => { const d = run({ pairs: [{ a: 'A', b: 'B', type: 'reciprocal' }] }); return [d.findings.some(f => f.type === 'Evidence needed' && /possible gap/.test(f.statement)), !hasF(d, 'R3', 'Misfit')]; } },
    { name: 'Confidence rules: High / Medium / Low / claims-only cap / TI2 cap', run: () => {
      const R = {}; [['a', 'S1', 'fact'], ['b', 'S2', 'third_party_claim'], ['c', 'S3', 'company_claim'], ['d', 'S1', 'inference'], ['e', 'S4', 'third_party_claim'], ['f', 'S5', 'company_claim'], ['g', 'S6', 'fact']].forEach(([id, source, classification]) => { R[id] = { id, source, classification }; });
      const T = { S1: 1, S2: 3, S3: 2, S4: 4, S5: 1, S6: 1 };
      return [confidence(['a', 'b'], R, T) === 'High', confidence(['c'], R, T) === 'Medium', confidence(['d'], R, T) === 'Low', confidence(['e'], R, T) === 'Low', confidence([], R, T) === 'Insufficient evidence',
        confidence(['c', 'f'], R, T) === 'Medium', confidence(['a', 'g'], R, T, { capMedium: true }) === 'Medium', confidence(['a', 'b'], R, T, { capMedium: true }) === 'High']; } }
  ];
  function runTests() { return TESTS.map(t => { let checks; try { checks = t.run(); } catch (e) { checks = [false]; } return { name: t.name, pass: checks.every(Boolean), checks }; }); }

  const OMA = { SCALE, ANCHORS, MOI, MIDDLE_COUNTS_AS_HIGH, UNC, CELL, TI3_OF, TI3_NAME, ENV_SECTORS, RULES, OPTION_SETS, RULE_FW, INDICATORS, SD6_VALUES, FRAMEWORKS, COVERAGE,
    SOURCE_TYPES, TIER_NAME, LEVELS, guessType, tierOfType, confidence, cellOf, bandMoi, diagnose, runTests };
  root.OMA = OMA;
  if (typeof module !== 'undefined' && module.exports) module.exports = OMA;
})(typeof window !== 'undefined' ? window : globalThis);
