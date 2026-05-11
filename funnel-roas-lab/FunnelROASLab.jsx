import { useState, useMemo, Fragment } from 'react';
import { ArrowRight, RefreshCw, TrendingUp, TrendingDown, Minus, Check, Target as TargetIcon, HelpCircle, Sparkles, Save as SaveIcon, FolderOpen, Trash2, X as XIcon, Lock as LockIcon } from 'lucide-react';

const C = {
  canvas: '#EFE6D6',
  card: '#FBF6EC',
  cardAlt: '#F5EDDD',
  cardMuted: '#E8DFCB',
  border: '#D4C7AB',
  borderStrong: '#B8A988',
  ink: '#1A1410',
  inkMuted: '#7A6F5C',
  inkSubtle: '#A39780',
  green: '#2D6F44',
  red: '#B5331C',
  amber: '#9B6F1E',
  amberSoft: '#F0E4C7',
  // subscription accent (cool dusty blue against warm palette)
  sub: '#3D5A6C',
  subSoft: '#DCE3E9',
  subMid: '#A8B6C0',
  shadow: 'rgba(60, 40, 20, 0.06)',
};

// Levers shown on hover for each metric — operator-language, not jargon
const LEVERS = {
  cpc: [
    'Focus on creative',
    'Focus on congruency between creative and landing page',
    'Is CPM too high?',
  ],
  lpCtr: [
    'Check post purchase surveys to make sure advertorial is congruent',
    'Test new format — quiz, listicle, advertorial, direct to sales page',
    'Test new angle on landing page',
    'Is there a sticky CTA on the landing page?',
  ],
  spCtr: [
    'Watch back heatmap recordings, look for drop-off points',
  ],
  checkoutCvr: [
    'New offer structure — BOGO, remove options, sold out, etc.',
    'Test design elements on checkout page',
    'Test complete new checkout page format',
  ],
  aov: [
    'Test offer on the front end',
    'Test upsell one — new products, new price',
    'Check order bump take rates. If low, test new order bumps',
  ],
};

// Hard caps for ROAS Lab Report — what each metric can realistically be moved to
const CAPS = {
  cpc: { type: 'reduceBy', pct: 20 },        // CPC can be reduced by up to 20%
  lpCtr: { type: 'absoluteMax', value: 33 }, // LP CTR can hit 33%
  spCtr: { type: 'absoluteMax', value: 90 }, // SP CTR can hit 90%
  checkoutCvr: { type: 'absoluteMax', value: 17 }, // Checkout CVR can hit 17%
  aov: { type: 'increaseBy', pct: 15 },      // AOV can be increased by up to 15%
  approvalRate: { type: 'absoluteMax', value: 94 }, // Approval can hit 94%
};

const DEFAULT_STATE = {
  cpc: 1.40,
  clicks: 1000,
  dropoffEnabled: false,
  dropoffPct: 15,
  grossMargin: 60,
  refundPct: 5,
  txnFeePct: 3,
  targetProfitMargin: 20,
  lp: { ctr: 17, unused: false },
  sp: { ctr: 80, unused: false },
  checkout: { cvr: 12, totalAov: 145 },

  // Approval rate — when enabled and "set", moving it scales Checkout CVR proportionally
  approvalEnabled: false,
  approvalRate: 88,         // current value (slider)
  approvalSetAt: null,      // baseline approval % when "Set" was clicked (null until set)
  approvalSetCvr: null,     // checkout CVR at the moment Set was clicked (null until set)

  subEnabled: false,
  sub: {
    captureRate: 30,
    rebillPrice: 89,
    cycleDays: 30,
    churn1: 35,
    churn2: 18,
    churn3: 10,
    subGM: 75,
    timeFrameDays: 90,
  },
};

function calc(s) {
  const cost = s.clicks * s.cpc;
  // Drop-off only applies if toggle is on. Otherwise all clicks land on LP.
  const lpHits = s.dropoffEnabled ? s.clicks * (1 - s.dropoffPct / 100) : s.clicks;

  let visitors = lpHits;
  if (!s.lp.unused) visitors *= s.lp.ctr / 100;
  const afterLp = visitors;
  if (!s.sp.unused) visitors *= s.sp.ctr / 100;
  const afterSp = visitors;

  // Approval rate: when enabled AND Set has been clicked, moving the slider
  // scales the effective checkout CVR. Math: new_CVR = base_CVR × (current_approval / set_approval)
  // because more approved transactions = more conversions of those who reach checkout.
  let effectiveCheckoutCvr = s.checkout.cvr;
  if (s.approvalEnabled && s.approvalSetAt != null && s.approvalSetCvr != null && s.approvalSetAt > 0) {
    effectiveCheckoutCvr = s.approvalSetCvr * (s.approvalRate / s.approvalSetAt);
  }

  const purchases = afterSp * (effectiveCheckoutCvr / 100);
  const revenue = purchases * s.checkout.totalAov;

  // Refunds & txn fees both treated as pure margin drag.
  // Revenue and ROAS stay at gross. Profit takes the full hit:
  //  - refunds: we paid the COGS AND give the money back, so full revenue × refundPct comes out
  //  - txn fees: payment processor takes their cut on every dollar processed
  const grossProfitBeforeDrags = revenue * (s.grossMargin / 100);
  const refundCost = revenue * (s.refundPct / 100);
  const txnFees = revenue * (s.txnFeePct / 100);
  const grossProfit = grossProfitBeforeDrags - refundCost - txnFees;

  const roas = cost > 0 ? revenue / cost : 0;
  const netProfit = grossProfit - cost;
  const profitMargin = revenue > 0 ? (netProfit / revenue) * 100 : 0;
  const totalCvr = lpHits > 0 ? (purchases / lpHits) * 100 : 0;
  const cac = purchases > 0 ? cost / purchases : null;

  // Effective margin after drags — this is what ROAS targets are calculated against
  const effectiveMarginPct = s.grossMargin - s.refundPct - s.txnFeePct;

  let sub = null;
  if (s.subEnabled) {
    const subscribers = purchases * s.sub.captureRate / 100;
    const cycleDays = Math.max(1, s.sub.cycleDays);
    const numRebills = Math.min(3, Math.floor(s.sub.timeFrameDays / cycleDays));
    const churnRates = [s.sub.churn1, s.sub.churn2, s.sub.churn3];

    let surviving = subscribers;
    let cumRebillRev = 0;

    const cohort = [
      {
        stage: 'Initial buyers', count: purchases, revenue,
        cumulative: revenue, day: 0, kind: 'initial',
      },
      {
        stage: 'Subscribers', count: subscribers, revenue: 0,
        cumulative: revenue, day: 0, kind: 'subStart',
        droppedReason: `${(100 - s.sub.captureRate).toFixed(0)}% don't sub`,
      },
    ];

    for (let i = 0; i < numRebills; i++) {
      const churn = churnRates[i] || 0;
      surviving = surviving * (1 - churn / 100);
      const rebillRev = surviving * s.sub.rebillPrice;
      cumRebillRev += rebillRev;
      cohort.push({
        stage: `Rebill ${i + 1}`, count: surviving, revenue: rebillRev,
        cumulative: revenue + cumRebillRev,
        day: (i + 1) * cycleDays,
        kind: 'rebill',
        droppedReason: `${churn}% churn`,
      });
    }

    const subRevenue = cumRebillRev;
    // Same drags apply to subscription rebills:
    //  - txn fees on every rebill charge
    //  - refunds: lower than initial typically, but we use the same input to keep it simple
    //    (subscription buyers are happier; if you need separate, easy to split later)
    const subGrossProfit =
      subRevenue * (s.sub.subGM / 100)
      - subRevenue * (s.refundPct / 100)
      - subRevenue * (s.txnFeePct / 100);
    const blendedRevenue = revenue + subRevenue;
    const blendedGrossProfit = grossProfit + subGrossProfit;
    const blendedNetProfit = blendedGrossProfit - cost;
    const blendedProfitMargin = blendedRevenue > 0 ? (blendedNetProfit / blendedRevenue) * 100 : 0;
    const blendedRoas = cost > 0 ? blendedRevenue / cost : 0;
    const subLtvPerBuyer = purchases > 0 ? subRevenue / purchases : 0;
    const blendedLtvPerBuyer = purchases > 0 ? blendedRevenue / purchases : 0;
    const ltgpPerBuyer = purchases > 0 ? blendedGrossProfit / purchases : 0;
    // Effective GM here = profit ÷ revenue (already includes drags), used for required ROAS
    const effectiveGM = blendedRevenue > 0 ? (blendedGrossProfit / blendedRevenue) * 100 : 0;
    const ltvCacRatio = cac != null && cac > 0 ? blendedLtvPerBuyer / cac : null;

    sub = {
      subscribers, numRebills, survivingFinal: surviving,
      subRevenue, subGrossProfit,
      blendedRevenue, blendedGrossProfit, blendedNetProfit,
      blendedProfitMargin, blendedRoas,
      subLtvPerBuyer, blendedLtvPerBuyer, ltgpPerBuyer,
      effectiveGM, cohort, ltvCacRatio,
    };
  }

  // Required ROAS: 100 / (effective margin - targetPM)
  // In normal mode: effective margin = GM - refund% - txnFee%
  // In sub mode: blended effective GM (already includes drags)
  const effectiveGmForTarget = s.subEnabled && sub ? sub.effectiveGM : effectiveMarginPct;
  let requiredRoas = null;
  if (effectiveGmForTarget > s.targetProfitMargin) {
    requiredRoas = 100 / (effectiveGmForTarget - s.targetProfitMargin);
  }

  // Break-even ROAS — the floor where you stop losing money
  // = 100 / effective margin (i.e. target margin = 0)
  const breakEvenRoas = effectiveGmForTarget > 0 ? 100 / effectiveGmForTarget : null;

  return {
    cost, lpHits, afterLp, afterSp, purchases, revenue, roas,
    grossProfit, netProfit, profitMargin, totalCvr, cac,
    refundCost, txnFees, effectiveMarginPct, effectiveCheckoutCvr,
    sub, requiredRoas, breakEvenRoas, effectiveGmForTarget,
  };
}

// ── ROAS Lab Report ──────────────────────────────────────────
// Find the single lever requiring the smallest change to hit target margin.
// Uses hard caps. If no single lever can hit the target, returns null.

function getCurrentMargin(s) {
  const live = calc(s);
  // In sub mode we look at blended margin at chosen window; otherwise front-end
  return s.subEnabled && live.sub ? live.sub.blendedProfitMargin : live.profitMargin;
}

// Try a single lever change — returns { delta, newValue, hitsTarget, marginAtMax }
function evaluateLever(state, leverKey, applyChange) {
  const target = state.targetProfitMargin;
  const cap = CAPS[leverKey];

  // Search bounds
  const current = getCurrentValue(state, leverKey);
  const maxValue = getMaxValue(state, leverKey);

  // If already at or beyond cap, can't move further
  if (leverKey === 'cpc') {
    if (maxValue >= current) return null; // can't reduce
  } else {
    if (maxValue <= current) return null; // can't increase
  }

  // Margin at max — to know if this lever can ever hit the target
  const stateAtMax = applyChange(state, maxValue);
  const marginAtMax = getCurrentMargin(stateAtMax);

  if (marginAtMax < target) {
    return { delta: null, newValue: maxValue, hitsTarget: false, marginAtMax };
  }

  // Binary search for smallest change that hits target
  let lo = current, hi = maxValue;
  // For CPC: lo > hi (we're reducing). Normalize search direction.
  const reducing = leverKey === 'cpc';
  if (reducing) { lo = maxValue; hi = current; }

  // Find smallest move from current toward maxValue that produces margin >= target
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const testState = applyChange(state, mid);
    const testMargin = getCurrentMargin(testState);
    if (testMargin >= target) {
      // mid works — try smaller change (closer to current)
      if (reducing) lo = mid; else hi = mid;
    } else {
      // mid not enough — need bigger change (closer to max)
      if (reducing) hi = mid; else lo = mid;
    }
  }

  const newValue = reducing ? lo : hi;
  const delta = Math.abs(newValue - current);
  return { delta, newValue, hitsTarget: true, marginAtMax };
}

function getCurrentValue(s, key) {
  switch (key) {
    case 'cpc': return s.cpc;
    case 'lpCtr': return s.lp.ctr;
    case 'spCtr': return s.sp.ctr;
    case 'checkoutCvr': return s.checkout.cvr;
    case 'aov': return s.checkout.totalAov;
    case 'approvalRate': return s.approvalRate;
    default: return null;
  }
}

function getMaxValue(s, key) {
  const cap = CAPS[key];
  if (!cap) return null;
  if (cap.type === 'reduceBy') {
    return getCurrentValue(s, key) * (1 - cap.pct / 100);
  }
  if (cap.type === 'increaseBy') {
    return getCurrentValue(s, key) * (1 + cap.pct / 100);
  }
  if (cap.type === 'absoluteMax') {
    return cap.value;
  }
  return null;
}

const APPLIERS = {
  cpc: (s, v) => ({ ...s, cpc: v }),
  lpCtr: (s, v) => ({ ...s, lp: { ...s.lp, ctr: v } }),
  spCtr: (s, v) => ({ ...s, sp: { ...s.sp, ctr: v } }),
  checkoutCvr: (s, v) => {
    // If approval is set, changing checkout.cvr also re-baselines the approvalSetCvr
    // so the proportional math still works going forward
    const next = { ...s, checkout: { ...s.checkout, cvr: v } };
    if (s.approvalEnabled && s.approvalSetAt != null) {
      next.approvalSetCvr = v;
      next.approvalRate = s.approvalSetAt; // reset slider to baseline
    }
    return next;
  },
  aov: (s, v) => ({ ...s, checkout: { ...s.checkout, totalAov: v } }),
  approvalRate: (s, v) => ({ ...s, approvalRate: v }),
};

function runRoasLabReport(state) {
  // Skip levers that don't apply
  const skipLp = state.lp.unused;
  const skipSp = state.sp.unused;
  const includeApproval = state.approvalEnabled && state.approvalSetAt != null && state.approvalSetCvr != null;

  const candidates = [];
  const leverKeys = ['cpc', 'lpCtr', 'spCtr', 'checkoutCvr', 'aov'];
  if (includeApproval) leverKeys.push('approvalRate');

  for (const key of leverKeys) {
    if (key === 'lpCtr' && skipLp) continue;
    if (key === 'spCtr' && skipSp) continue;

    const result = evaluateLever(state, key, APPLIERS[key]);
    if (result && result.hitsTarget) {
      // Score = relative magnitude of change (smaller = better)
      const current = getCurrentValue(state, key);
      const relativeChange = current > 0 ? result.delta / current : Infinity;
      candidates.push({ key, ...result, current, relativeChange });
    }
  }

  if (candidates.length === 0) {
    return { recommendation: null, achievable: false };
  }

  // Smallest relative change wins
  candidates.sort((a, b) => a.relativeChange - b.relativeChange);
  return { recommendation: candidates[0], achievable: true };
}

const LEVER_LABELS = {
  cpc: { name: 'CPC', format: (v) => `$${fmt(v, 2)}`, direction: 'Reduce' },
  lpCtr: { name: 'LP CTR', format: (v) => `${fmt(v, 1)}%`, direction: 'Increase' },
  spCtr: { name: 'SP CTR', format: (v) => `${fmt(v, 1)}%`, direction: 'Increase' },
  checkoutCvr: { name: 'Checkout CVR', format: (v) => `${fmt(v, 1)}%`, direction: 'Increase' },
  aov: { name: 'Total AOV', format: (v) => `$${fmt(v, 2)}`, direction: 'Increase' },
  approvalRate: { name: 'Approval rate', format: (v) => `${fmt(v, 1)}%`, direction: 'Increase' },
};

function fmt(n, d = 2) {
  if (!isFinite(n) || isNaN(n)) return '—';
  return n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
}

// ── primitives ─────────────────────────────────────────────

function NumberField({ value, onChange, suffix, prefix, step = 0.1, disabled }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center',
      background: disabled ? C.cardMuted : C.canvas,
      border: `1px solid ${C.border}`,
      borderRadius: 6, padding: '6px 10px',
      opacity: disabled ? 0.45 : 1,
      transition: 'all 0.15s',
    }}>
      {prefix && <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, color: C.inkMuted, marginRight: 4 }}>{prefix}</span>}
      <input
        type="number" value={value} step={step} disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
        style={{
          flex: 1, background: 'transparent', border: 'none', outline: 'none',
          fontFamily: 'JetBrains Mono, monospace', fontSize: 14, fontWeight: 500,
          color: C.ink, width: '100%', padding: 0, minWidth: 0,
        }}
      />
      {suffix && <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, color: C.inkMuted, marginLeft: 4 }}>{suffix}</span>}
    </div>
  );
}

function UnusedToggle({ unused, onToggle }) {
  return (
    <button onClick={onToggle} style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '3px 8px',
      background: unused ? C.cardMuted : 'transparent',
      border: `1px solid ${unused ? C.borderStrong : C.border}`,
      borderRadius: 999,
      fontFamily: 'Geist, system-ui, sans-serif', fontSize: 10, fontWeight: 500,
      letterSpacing: '0.06em', textTransform: 'uppercase',
      color: unused ? C.ink : C.inkMuted, cursor: 'pointer',
      transition: 'all 0.15s',
    }}>
      <span style={{ width: 6, height: 6, borderRadius: 999, background: unused ? C.amber : C.inkSubtle }} />
      {unused ? 'Skipped' : 'Active'}
    </button>
  );
}

function Label({ children, sub }) {
  return (
    <div style={{ marginBottom: 4 }}>
      <div style={{
        fontFamily: 'Geist, system-ui, sans-serif',
        fontSize: 10, fontWeight: 600,
        letterSpacing: '0.08em', textTransform: 'uppercase',
        color: C.inkMuted,
      }}>{children}</div>
      {sub && <div style={{ fontSize: 10, color: C.inkSubtle, marginTop: 1 }}>{sub}</div>}
    </div>
  );
}

// LabelWithLevers — combines Label with a hover icon that pops the levers list
function LabelWithLevers({ children, sub, levers, leverTitle }) {
  const [hover, setHover] = useState(false);
  return (
    <div style={{ marginBottom: 4, position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <div style={{
          fontFamily: 'Geist, system-ui, sans-serif',
          fontSize: 10, fontWeight: 600,
          letterSpacing: '0.08em', textTransform: 'uppercase',
          color: C.inkMuted,
        }}>{children}</div>
        <span
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          style={{
            display: 'inline-flex', alignItems: 'center',
            color: hover ? C.amber : C.inkSubtle,
            cursor: 'help',
            transition: 'color 0.15s',
          }}
        >
          <HelpCircle size={12} strokeWidth={2} />
        </span>
      </div>
      {sub && <div style={{ fontSize: 10, color: C.inkSubtle, marginTop: 1 }}>{sub}</div>}
      {hover && (
        <div style={{
          position: 'absolute',
          left: 0, top: '100%', marginTop: 4, zIndex: 100,
          background: C.ink, color: C.canvas,
          border: `1px solid ${C.borderStrong}`,
          borderRadius: 8, padding: 12,
          minWidth: 240, maxWidth: 320,
          boxShadow: '0 4px 12px rgba(60, 40, 20, 0.25)',
          fontFamily: 'Geist, system-ui, sans-serif',
        }}>
          <div style={{
            fontSize: 9, fontWeight: 700,
            letterSpacing: '0.12em', textTransform: 'uppercase',
            color: C.amber, marginBottom: 8,
          }}>
            Biggest levers · {leverTitle}
          </div>
          <ol style={{ margin: 0, paddingLeft: 18, fontSize: 11, lineHeight: 1.5 }}>
            {levers.map((lever, i) => (
              <li key={i} style={{ marginBottom: i < levers.length - 1 ? 6 : 0 }}>{lever}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function Toggle({ on, onChange, accent = C.sub }) {
  return (
    <button onClick={() => onChange(!on)} style={{
      width: 38, height: 22,
      borderRadius: 11, border: 'none',
      background: on ? accent : C.cardMuted,
      position: 'relative', cursor: 'pointer', padding: 0,
      transition: 'all 0.2s', flexShrink: 0,
    }}>
      <div style={{
        position: 'absolute', top: 2,
        left: on ? 18 : 2,
        width: 18, height: 18, borderRadius: '50%',
        background: '#FBF6EC',
        boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
        transition: 'all 0.2s',
      }} />
    </button>
  );
}

function SegmentedControl({ options, value, onChange }) {
  return (
    <div style={{
      display: 'flex',
      background: C.cardMuted,
      border: `1px solid ${C.border}`,
      borderRadius: 6, padding: 2,
    }}>
      {options.map(opt => {
        const active = value === opt.value;
        return (
          <button key={opt.value} onClick={() => onChange(opt.value)} style={{
            flex: 1, padding: '5px 8px',
            background: active ? C.canvas : 'transparent',
            border: 'none', borderRadius: 4,
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 11, fontWeight: active ? 600 : 500,
            color: active ? C.ink : C.inkMuted,
            cursor: 'pointer', transition: 'all 0.15s',
            boxShadow: active ? `0 1px 0 ${C.shadow}` : 'none',
          }}>
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function StepCard({ index, name, kind, children, skipped, onSkipToggle, canSkip, derived }) {
  return (
    <div style={{
      background: skipped ? C.cardMuted : C.card,
      border: `1px solid ${C.border}`,
      borderRadius: 10, padding: 14,
      width: 220, flexShrink: 0,
      opacity: skipped ? 0.7 : 1,
      transition: 'all 0.2s',
      boxShadow: skipped ? 'none' : `0 1px 0 ${C.shadow}`,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
        <div>
          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 9, color: C.inkSubtle, letterSpacing: '0.08em' }}>STEP {index}</div>
          <div style={{ fontFamily: 'Fraunces, serif', fontSize: 16, fontWeight: 500, color: C.ink, lineHeight: 1.1, marginTop: 2 }}>{name}</div>
          <div style={{ fontFamily: 'Geist, system-ui, sans-serif', fontSize: 10, color: C.inkMuted, marginTop: 2, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{kind}</div>
        </div>
        {canSkip && <UnusedToggle unused={skipped} onToggle={onSkipToggle} />}
      </div>
      {children}
      {!skipped && derived && (
        <div style={{
          marginTop: 12, paddingTop: 10,
          borderTop: `1px dashed ${C.border}`,
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 11, color: C.inkMuted, lineHeight: 1.5,
        }}>{derived}</div>
      )}
    </div>
  );
}

function Connector({ dimmed }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', flexShrink: 0,
      color: dimmed ? C.inkSubtle : C.borderStrong,
      opacity: dimmed ? 0.4 : 1,
    }}>
      <ArrowRight size={16} strokeWidth={1.5} />
    </div>
  );
}

function OutputCard({
  label, value, baseline, target, format, deltaUnit = '',
  accent, compact, blue,
}) {
  const hasBaseline = baseline != null;
  const delta = hasBaseline ? value - baseline : 0;
  const deltaPct = hasBaseline && baseline !== 0 ? (delta / baseline) * 100 : null;
  const direction = delta > 0.001 ? 'up' : delta < -0.001 ? 'down' : 'neutral';
  const deltaColor = direction === 'up' ? C.green : direction === 'down' ? C.red : C.inkMuted;

  const hasTarget = target != null;
  const meetsTarget = hasTarget && value >= target - 0.001;
  const targetGap = hasTarget ? target - value : 0;

  return (
    <div style={{
      background: blue ? C.subSoft : C.cardAlt,
      border: `1px solid ${blue ? C.subMid : C.border}`,
      borderRadius: 10,
      padding: compact ? 12 : 16,
    }}>
      <div style={{
        fontFamily: 'Geist, system-ui, sans-serif',
        fontSize: 9, fontWeight: 600,
        letterSpacing: '0.1em', textTransform: 'uppercase',
        color: blue ? C.sub : C.inkMuted,
      }}>{label}</div>
      <div style={{
        fontFamily: 'Fraunces, serif',
        fontSize: compact ? 24 : 36, fontWeight: 500,
        color: accent || C.ink,
        lineHeight: 1.05, marginTop: 4,
        letterSpacing: '-0.02em',
        fontVariationSettings: '"opsz" 144',
      }}>
        {format(value)}
      </div>

      {hasBaseline && (
        <>
          <div style={{
            marginTop: 6, display: 'flex', alignItems: 'center', gap: 6,
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 11, color: deltaColor, fontWeight: 500,
          }}>
            {direction === 'up' && <TrendingUp size={12} strokeWidth={2} />}
            {direction === 'down' && <TrendingDown size={12} strokeWidth={2} />}
            {direction === 'neutral' && <Minus size={12} strokeWidth={2} />}
            <span>
              {direction === 'neutral'
                ? 'no change'
                : `${delta > 0 ? '+' : ''}${fmt(delta, deltaUnit === 'pp' ? 1 : 2)}${deltaUnit}`}
              {deltaPct != null && direction !== 'neutral' && deltaUnit !== 'pp' && (
                <span style={{ color: C.inkSubtle, marginLeft: 6 }}>
                  ({deltaPct > 0 ? '+' : ''}{fmt(deltaPct, 1)}%)
                </span>
              )}
            </span>
          </div>
          <div style={{ marginTop: 4, fontFamily: 'JetBrains Mono, monospace', fontSize: 10, color: C.inkSubtle }}>
            baseline {format(baseline)}
          </div>
        </>
      )}

      {hasTarget && (
        <div style={{
          marginTop: hasBaseline ? 4 : 8,
          paddingTop: hasBaseline ? 6 : 0,
          borderTop: hasBaseline ? `1px dashed ${C.border}` : 'none',
          display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap',
          fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
          color: meetsTarget ? C.green : C.amber,
          fontWeight: 600,
        }}>
          {meetsTarget
            ? <Check size={11} strokeWidth={2.5} />
            : <TargetIcon size={11} strokeWidth={2} />}
          <span>target {format(target)}</span>
          {!meetsTarget && (
            <span style={{ color: C.amber, fontWeight: 500 }}>
              · need +{format(targetGap)}
            </span>
          )}
          {meetsTarget && (
            <span style={{ color: C.green, fontWeight: 500 }}>· hit</span>
          )}
        </div>
      )}
    </div>
  );
}

function SecondaryStat({ label, value, accent }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
      padding: '8px 0',
      borderBottom: `1px solid ${C.border}`,
      fontFamily: 'JetBrains Mono, monospace', fontSize: 12,
    }}>
      <span style={{ color: C.inkMuted }}>{label}</span>
      <span style={{ color: accent || C.ink, fontWeight: 600 }}>{value}</span>
    </div>
  );
}

function CohortNode({ node, isLast }) {
  const isInitial = node.kind === 'initial';
  const isSubStart = node.kind === 'subStart';
  return (
    <div style={{
      width: 165, flexShrink: 0,
      background: isInitial ? C.cardAlt : C.subSoft,
      border: `1px solid ${isInitial ? C.border : C.subMid}`,
      borderRadius: 8, padding: 12,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 9, color: isInitial ? C.inkSubtle : C.sub, letterSpacing: '0.08em', fontWeight: 600 }}>
          DAY {node.day}
        </div>
        {isLast && (
          <div style={{
            fontFamily: 'Geist, system-ui, sans-serif', fontSize: 8, fontWeight: 600,
            letterSpacing: '0.08em', color: C.sub,
            background: '#fff', padding: '1px 5px', borderRadius: 999,
            border: `1px solid ${C.subMid}`,
          }}>END</div>
        )}
      </div>
      <div style={{ fontFamily: 'Fraunces, serif', fontSize: 13, fontWeight: 500, color: C.ink, lineHeight: 1.2, marginTop: 2 }}>
        {node.stage}
      </div>
      <div style={{
        fontFamily: 'Fraunces, serif',
        fontSize: 26, fontWeight: 500, color: C.ink, marginTop: 8,
        letterSpacing: '-0.02em', fontVariationSettings: '"opsz" 144',
      }}>
        {fmt(node.count, node.count >= 100 ? 0 : 1)}
      </div>
      <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 10, color: C.inkMuted, marginTop: 1 }}>people</div>

      {node.revenue > 0 && (
        <div style={{
          marginTop: 8, fontFamily: 'JetBrains Mono, monospace',
          fontSize: 11, color: C.green, fontWeight: 600,
        }}>
          + ${fmt(node.revenue, 0)}
        </div>
      )}
      <div style={{ marginTop: node.revenue > 0 ? 2 : 8, fontFamily: 'JetBrains Mono, monospace', fontSize: 10, color: C.inkSubtle }}>
        cum ${fmt(node.cumulative, 0)}
      </div>
    </div>
  );
}

function CohortArrow({ loss }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'flex-start',
      flexShrink: 0, paddingTop: 36, width: 50,
    }}>
      <ArrowRight size={16} strokeWidth={1.5} color={C.borderStrong} />
      {loss && (
        <div style={{
          fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
          color: C.red, fontWeight: 600,
          marginTop: 6, textAlign: 'center',
          lineHeight: 1.2,
        }}>{loss}</div>
      )}
    </div>
  );
}

// ── main ─────────────────────────────────────────────

export default function FunnelROASLab() {
  const [state, setState] = useState(DEFAULT_STATE);
  const initialRoas = useMemo(() => calc(DEFAULT_STATE).roas, []);
  const [baselineRoas, setBaselineRoas] = useState(initialRoas);

  // In-app saves — list of { id, name, state, baselineRoas }
  const [saves, setSaves] = useState([]);
  const [savesOpen, setSavesOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [activeSaveId, setActiveSaveId] = useState(null);

  // ROAS Lab Report modal
  const [reportOpen, setReportOpen] = useState(false);
  const [report, setReport] = useState(null);

  const live = useMemo(() => calc(state), [state]);

  // Baseline profit margin uses effective margin (post drags), so GM/refunds/fees changes flow through
  const baselineProfitMargin = baselineRoas > 0 ? live.effectiveMarginPct - 100 / baselineRoas : 0;
  const isBaselineSynced = Math.abs(baselineRoas - live.roas) < 0.005;
  const syncBaseline = () => setBaselineRoas(live.roas);

  const setSub = (next) => setState({ ...state, sub: { ...state.sub, ...next } });

  // Approval rate handlers
  const handleApprovalSet = () => {
    setState({
      ...state,
      approvalSetAt: state.approvalRate,
      approvalSetCvr: state.checkout.cvr,
    });
  };
  const handleApprovalUnset = () => {
    setState({
      ...state,
      approvalSetAt: null,
      approvalSetCvr: null,
    });
  };
  const isApprovalSet = state.approvalSetAt != null && state.approvalSetCvr != null;

  // Save handlers
  const handleSave = () => {
    if (!saveName.trim()) return;
    const newSave = {
      id: Date.now(),
      name: saveName.trim(),
      state: JSON.parse(JSON.stringify(state)),
      baselineRoas,
    };
    setSaves([newSave, ...saves]);
    setActiveSaveId(newSave.id);
    setSaveName('');
  };
  const handleLoad = (save) => {
    setState(save.state);
    setBaselineRoas(save.baselineRoas);
    setActiveSaveId(save.id);
    setSavesOpen(false);
  };
  const handleDelete = (id) => {
    setSaves(saves.filter(s => s.id !== id));
    if (activeSaveId === id) setActiveSaveId(null);
  };

  // ROAS Lab Report
  const handleRunReport = () => {
    const result = runRoasLabReport(state);
    setReport(result);
    setReportOpen(true);
  };

  // Required ROAS targets the BLENDED ROAS in sub mode, FE ROAS in normal mode
  const showTargetOnFrontEnd = !state.subEnabled;

  const containerMaxWidth = state.subEnabled ? 1640 : 1500;
  const rightPanelWidth = state.subEnabled ? 480 : 320;

  return (
    <div style={{
      background: C.canvas, minHeight: '100vh', padding: 24,
      fontFamily: 'Geist, system-ui, -apple-system, sans-serif', color: C.ink,
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;1,9..144,400&family=Geist:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');
        input[type=number]::-webkit-outer-spin-button,
        input[type=number]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        input[type=number] { -moz-appearance: textfield; }
        body { background: ${C.canvas}; }
        .scroll-x::-webkit-scrollbar { height: 8px; }
        .scroll-x::-webkit-scrollbar-track { background: ${C.cardMuted}; border-radius: 4px; }
        .scroll-x::-webkit-scrollbar-thumb { background: ${C.borderStrong}; border-radius: 4px; }
      `}</style>

      {/* HEADER */}
      <div style={{ maxWidth: containerMaxWidth, margin: '0 auto', marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <div>
            <div style={{
              fontFamily: 'JetBrains Mono, monospace', fontSize: 11,
              color: C.inkMuted, letterSpacing: '0.15em', textTransform: 'uppercase',
            }}>Operator Tool · v4</div>
            <h1 style={{
              fontFamily: 'Fraunces, serif',
              fontSize: 32, fontWeight: 500, fontStyle: 'italic',
              margin: '4px 0 2px', letterSpacing: '-0.02em',
              fontVariationSettings: '"opsz" 144',
            }}>Funnel ROAS Lab</h1>
            <p style={{ fontSize: 12, color: C.inkMuted, margin: 0 }}>
              Tweak any metric. Hover the help icons for levers. Run the Report to see the smallest move that hits your target.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, position: 'relative' }}>
            {/* RUN ROAS LAB REPORT BUTTON */}
            <button
              onClick={handleRunReport}
              style={{
                display: 'flex', alignItems: 'center', gap: 7,
                background: C.ink, color: C.canvas,
                border: 'none', borderRadius: 999,
                padding: '9px 16px',
                fontFamily: 'Geist, system-ui, sans-serif',
                fontSize: 11, fontWeight: 600,
                letterSpacing: '0.06em', textTransform: 'uppercase',
                cursor: 'pointer',
                transition: 'all 0.15s',
                boxShadow: `0 2px 6px ${C.shadow}`,
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = '#000'}
              onMouseLeave={(e) => e.currentTarget.style.background = C.ink}
            >
              <Sparkles size={13} strokeWidth={2} />
              Run ROAS Lab Report
            </button>

            {/* SAVES BUTTON */}
            <button
              onClick={() => setSavesOpen(!savesOpen)}
              style={{
                display: 'flex', alignItems: 'center', gap: 7,
                background: savesOpen ? C.amberSoft : C.cardAlt,
                color: savesOpen ? C.amber : C.ink,
                border: `1px solid ${savesOpen ? C.amber : C.border}`,
                borderRadius: 999,
                padding: '8px 14px',
                fontFamily: 'Geist, system-ui, sans-serif',
                fontSize: 11, fontWeight: 600,
                letterSpacing: '0.06em', textTransform: 'uppercase',
                cursor: 'pointer',
                transition: 'all 0.15s',
              }}
            >
              <FolderOpen size={13} strokeWidth={2} />
              Saves
              {saves.length > 0 && (
                <span style={{
                  background: savesOpen ? C.amber : C.borderStrong,
                  color: savesOpen ? C.canvas : C.canvas,
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: 10, fontWeight: 700,
                  padding: '1px 6px', borderRadius: 999,
                }}>{saves.length}</span>
              )}
            </button>

            {/* SAVES PANEL */}
            {savesOpen && (
              <div style={{
                position: 'absolute',
                top: '100%', right: 0, marginTop: 8, zIndex: 50,
                width: 320,
                background: C.card,
                border: `1px solid ${C.border}`,
                borderRadius: 10,
                padding: 14,
                boxShadow: '0 8px 24px rgba(60, 40, 20, 0.15)',
              }}>
                <div style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  marginBottom: 10,
                }}>
                  <div style={{
                    fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
                    letterSpacing: '0.12em', textTransform: 'uppercase',
                    color: C.inkSubtle, fontWeight: 700,
                  }}>Saved scenarios</div>
                  <button onClick={() => setSavesOpen(false)} style={{
                    background: 'transparent', border: 'none', cursor: 'pointer',
                    color: C.inkMuted, padding: 0, display: 'flex',
                  }}>
                    <XIcon size={14} strokeWidth={2} />
                  </button>
                </div>

                {/* Save current state */}
                <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                  <input
                    type="text"
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSave()}
                    placeholder="Name this scenario..."
                    style={{
                      flex: 1,
                      background: C.canvas,
                      border: `1px solid ${C.border}`,
                      borderRadius: 6, padding: '6px 10px',
                      fontFamily: 'Geist, system-ui, sans-serif',
                      fontSize: 12, color: C.ink, outline: 'none',
                    }}
                  />
                  <button
                    onClick={handleSave}
                    disabled={!saveName.trim()}
                    style={{
                      background: saveName.trim() ? C.ink : C.cardMuted,
                      color: saveName.trim() ? C.canvas : C.inkSubtle,
                      border: 'none', borderRadius: 6,
                      padding: '6px 12px',
                      fontSize: 11, fontWeight: 600,
                      fontFamily: 'Geist, system-ui, sans-serif',
                      cursor: saveName.trim() ? 'pointer' : 'not-allowed',
                      display: 'flex', alignItems: 'center', gap: 4,
                    }}
                  >
                    <SaveIcon size={12} strokeWidth={2} />
                    Save
                  </button>
                </div>

                {/* Saves list */}
                {saves.length === 0 ? (
                  <div style={{
                    fontFamily: 'JetBrains Mono, monospace', fontSize: 11,
                    color: C.inkSubtle, padding: '20px 8px',
                    textAlign: 'center', fontStyle: 'italic',
                  }}>
                    no saved scenarios yet
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 280, overflowY: 'auto' }}>
                    {saves.map(save => (
                      <div key={save.id} style={{
                        display: 'flex', alignItems: 'center', gap: 6,
                        padding: '6px 8px',
                        background: activeSaveId === save.id ? C.amberSoft : C.cardAlt,
                        border: `1px solid ${activeSaveId === save.id ? C.amber : C.border}`,
                        borderRadius: 6,
                      }}>
                        <button
                          onClick={() => handleLoad(save)}
                          style={{
                            flex: 1, background: 'transparent', border: 'none',
                            cursor: 'pointer', padding: 0, textAlign: 'left',
                            fontFamily: 'Geist, system-ui, sans-serif',
                            fontSize: 12, color: C.ink, fontWeight: 500,
                          }}
                        >
                          {save.name}
                          {activeSaveId === save.id && (
                            <span style={{
                              marginLeft: 6, fontSize: 9, fontWeight: 700,
                              color: C.amber, textTransform: 'uppercase',
                              letterSpacing: '0.08em',
                            }}>active</span>
                          )}
                        </button>
                        <button
                          onClick={() => handleDelete(save.id)}
                          title="Delete"
                          style={{
                            background: 'transparent', border: 'none',
                            cursor: 'pointer', color: C.inkSubtle,
                            padding: 4, display: 'flex',
                            transition: 'color 0.15s',
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.color = C.red}
                          onMouseLeave={(e) => e.currentTarget.style.color = C.inkSubtle}
                        >
                          <Trash2 size={12} strokeWidth={2} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* SUBSCRIPTION MODE TOGGLE */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10,
              background: state.subEnabled ? C.subSoft : C.cardAlt,
              border: `1px solid ${state.subEnabled ? C.subMid : C.border}`,
              borderRadius: 999, padding: '8px 14px',
              transition: 'all 0.2s',
            }}>
              <span style={{
                fontFamily: 'Geist, system-ui, sans-serif',
                fontSize: 11, fontWeight: 600,
                letterSpacing: '0.06em', textTransform: 'uppercase',
                color: state.subEnabled ? C.sub : C.inkMuted,
              }}>Subscription mode</span>
              <Toggle on={state.subEnabled} onChange={(v) => setState({ ...state, subEnabled: v })} accent={C.sub} />
            </div>
          </div>
        </div>
      </div>

      {/* MAIN GRID */}
      <div style={{
        maxWidth: containerMaxWidth, margin: '0 auto',
        display: 'grid',
        gridTemplateColumns: `300px 1fr ${rightPanelWidth}px`,
        gap: 18, alignItems: 'flex-start',
        transition: 'all 0.2s',
      }}>
        {/* LEFT — INPUTS */}
        <div style={{
          background: C.card, border: `1px solid ${C.border}`,
          borderRadius: 10, padding: 18,
          boxShadow: `0 1px 0 ${C.shadow}`,
        }}>
          <div style={{
            fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
            letterSpacing: '0.12em', textTransform: 'uppercase',
            color: C.inkSubtle, marginBottom: 14,
          }}>Inputs</div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <LabelWithLevers levers={LEVERS.cpc} leverTitle="reduce CPC">CPC</LabelWithLevers>
              <NumberField value={state.cpc} onChange={(v) => setState({ ...state, cpc: v })} prefix="$" step={0.05} />
            </div>

            <div>
              <Label sub="moves profit, not ROAS">Gross margin</Label>
              <NumberField value={state.grossMargin} onChange={(v) => setState({ ...state, grossMargin: v })} suffix="%" step={1} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <Label sub="full-cost drag">Refunds</Label>
                <NumberField value={state.refundPct} onChange={(v) => setState({ ...state, refundPct: v })} suffix="%" step={0.5} />
              </div>
              <div>
                <Label sub="processor cut">Txn fees</Label>
                <NumberField value={state.txnFeePct} onChange={(v) => setState({ ...state, txnFeePct: v })} suffix="%" step={0.1} />
              </div>
            </div>
            <div style={{
              fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
              color: C.inkMuted, marginTop: -8, lineHeight: 1.5,
            }}>
              effective margin{' '}
              <span style={{ color: C.ink, fontWeight: 600 }}>
                {fmt(live.effectiveMarginPct, 1)}%
              </span>
              <span style={{ color: C.inkSubtle }}> · GM − refunds − fees</span>
            </div>

            <div style={{ height: 1, background: C.border, opacity: 0.5 }} />

            <div>
              <Label>Clicks</Label>
              <NumberField value={state.clicks} onChange={(v) => setState({ ...state, clicks: v })} step={50} />
              <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 10, color: C.inkMuted, marginTop: 4 }}>
                generates <span style={{ color: C.ink, fontWeight: 600 }}>${fmt(live.cost, 2)}</span> cost
              </div>
            </div>

            {/* DROP-OFF — togglable, off by default */}
            <div>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4 }}>
                <Label sub="click → landing page view">Drop-off</Label>
                <Toggle
                  on={state.dropoffEnabled}
                  onChange={(v) => setState({ ...state, dropoffEnabled: v })}
                  accent={C.amber}
                />
              </div>
              {state.dropoffEnabled ? (
                <>
                  <NumberField value={state.dropoffPct} onChange={(v) => setState({ ...state, dropoffPct: v })} suffix="%" step={1} />
                  <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 10, color: C.inkMuted, marginTop: 4 }}>
                    generates <span style={{ color: C.ink, fontWeight: 600 }}>{fmt(live.lpHits, 0)}</span> LP hits
                  </div>
                </>
              ) : (
                <div style={{
                  fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
                  color: C.inkSubtle, fontStyle: 'italic',
                  background: C.cardMuted, border: `1px dashed ${C.border}`,
                  borderRadius: 6, padding: '6px 10px',
                }}>
                  off · all clicks land on LP
                </div>
              )}
            </div>

            {/* APPROVAL RATE — togglable, with Set baseline mechanic */}
            <div>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4 }}>
                <Label sub={isApprovalSet ? 'baseline locked · move slider to flex CVR' : 'enable, set baseline, then flex'}>
                  Approval rate
                </Label>
                <Toggle
                  on={state.approvalEnabled}
                  onChange={(v) => {
                    if (!v) {
                      // Toggling off — also unset baseline
                      setState({ ...state, approvalEnabled: false, approvalSetAt: null, approvalSetCvr: null });
                    } else {
                      setState({ ...state, approvalEnabled: true });
                    }
                  }}
                  accent={C.green}
                />
              </div>
              {state.approvalEnabled ? (
                <>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'stretch' }}>
                    <div style={{ flex: 1 }}>
                      <NumberField
                        value={state.approvalRate}
                        onChange={(v) => setState({ ...state, approvalRate: Math.min(94, v) })}
                        suffix="%" step={0.5}
                      />
                    </div>
                    {!isApprovalSet ? (
                      <button
                        onClick={handleApprovalSet}
                        style={{
                          background: C.green, color: C.canvas,
                          border: 'none', borderRadius: 6,
                          padding: '0 12px',
                          fontSize: 11, fontWeight: 700, letterSpacing: '0.06em',
                          fontFamily: 'Geist, system-ui, sans-serif',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          display: 'flex', alignItems: 'center', gap: 4,
                        }}
                      >
                        <LockIcon size={11} strokeWidth={2.5} />
                        Set
                      </button>
                    ) : (
                      <button
                        onClick={handleApprovalUnset}
                        title="Unlock baseline"
                        style={{
                          background: C.cardMuted, color: C.inkMuted,
                          border: `1px solid ${C.border}`, borderRadius: 6,
                          padding: '0 10px',
                          fontSize: 11, fontWeight: 600,
                          fontFamily: 'Geist, system-ui, sans-serif',
                          cursor: 'pointer',
                          display: 'flex', alignItems: 'center', gap: 4,
                        }}
                      >
                        <RefreshCw size={11} strokeWidth={2} />
                        Reset
                      </button>
                    )}
                  </div>
                  <div style={{
                    fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
                    color: C.inkMuted, marginTop: 4, lineHeight: 1.5,
                  }}>
                    {!isApprovalSet ? (
                      <span style={{ color: C.amber }}>
                        ✦ enter approval %, click Set to lock baseline (max 94%)
                      </span>
                    ) : (
                      <>
                        baseline{' '}
                        <span style={{ color: C.ink, fontWeight: 600 }}>{fmt(state.approvalSetAt, 1)}%</span>
                        {' @ '}
                        <span style={{ color: C.ink, fontWeight: 600 }}>{fmt(state.approvalSetCvr, 1)}%</span> CVR
                        {Math.abs(state.approvalRate - state.approvalSetAt) > 0.01 && (
                          <div style={{ color: C.green, marginTop: 2, fontWeight: 500 }}>
                            → effective CVR {fmt(live.effectiveCheckoutCvr, 2)}%
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              ) : (
                <div style={{
                  fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
                  color: C.inkSubtle, fontStyle: 'italic',
                  background: C.cardMuted, border: `1px dashed ${C.border}`,
                  borderRadius: 6, padding: '6px 10px',
                }}>
                  off · CVR is raw observed
                </div>
              )}
            </div>

            <div style={{ height: 1, background: C.border, opacity: 0.5 }} />

            {/* BASELINE & TARGET */}
            <div>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4 }}>
                <Label sub="auto-fills · editable · sync to refresh">Baseline ROAS</Label>
                <button
                  onClick={syncBaseline}
                  disabled={isBaselineSynced}
                  title="Sync baseline to current calculated ROAS"
                  style={{
                    background: isBaselineSynced ? 'transparent' : C.amberSoft,
                    border: `1px solid ${isBaselineSynced ? C.border : C.amber}`,
                    borderRadius: 6, padding: '3px 7px',
                    cursor: isBaselineSynced ? 'default' : 'pointer',
                    color: isBaselineSynced ? C.inkSubtle : C.amber,
                    display: 'flex', alignItems: 'center', gap: 4,
                    fontSize: 10, fontFamily: 'Geist, system-ui, sans-serif',
                    fontWeight: 600, letterSpacing: '0.04em',
                    transition: 'all 0.15s',
                  }}>
                  <RefreshCw size={11} strokeWidth={2} />Sync
                </button>
              </div>
              <NumberField value={baselineRoas} onChange={setBaselineRoas} suffix="×" step={0.05} />
              <div style={{
                fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
                color: C.inkMuted, marginTop: 4, lineHeight: 1.5,
              }}>
                profit margin <span style={{ color: C.ink, fontWeight: 600 }}>{fmt(baselineProfitMargin, 1)}%</span>
                {!isBaselineSynced && (
                  <div style={{ color: C.amber, marginTop: 2, fontWeight: 500 }}>
                    ✦ override · math says {fmt(live.roas, 2)}×
                  </div>
                )}
              </div>
            </div>

            <div>
              <Label sub={state.subEnabled ? `target margin at ${state.sub.timeFrameDays}d window` : 'target net profit margin'}>
                Desired profit margin
              </Label>
              <NumberField
                value={state.targetProfitMargin}
                onChange={(v) => setState({ ...state, targetProfitMargin: v })}
                suffix="%" step={1}
              />
              <div style={{
                fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
                color: C.inkMuted, marginTop: 4, lineHeight: 1.6,
              }}>
                {live.requiredRoas != null ? (
                  <>
                    target{' '}
                    <span style={{ color: C.ink, fontWeight: 600 }}>{fmt(live.requiredRoas, 2)}×</span>{' '}
                    {state.subEnabled ? 'blended ROAS' : 'ROAS'}
                  </>
                ) : (
                  <span style={{ color: C.red, fontWeight: 600 }}>
                    target unreachable · margin ({fmt(live.effectiveGmForTarget, 1)}%) ≤ target
                  </span>
                )}
                <div style={{ color: C.inkSubtle, marginTop: 2 }}>
                  break-even{' '}
                  <span style={{ color: C.ink, fontWeight: 600 }}>
                    {live.breakEvenRoas != null ? `${fmt(live.breakEvenRoas, 2)}×` : '—'}
                  </span>
                  {' · '}eff GM{' '}
                  <span style={{ color: C.ink, fontWeight: 600 }}>
                    {fmt(live.effectiveGmForTarget, 1)}%
                  </span>
                </div>
              </div>
            </div>

            {/* SUBSCRIPTION SECTION */}
            {state.subEnabled && (
              <>
                <div style={{
                  marginTop: 4, paddingTop: 12,
                  borderTop: `2px solid ${C.subMid}`,
                  position: 'relative',
                }}>
                  <div style={{
                    position: 'absolute', top: -7, left: 0,
                    background: C.card, padding: '0 8px',
                    fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
                    color: C.sub, letterSpacing: '0.12em', textTransform: 'uppercase',
                    fontWeight: 700,
                  }}>Subscription</div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 4 }}>
                    <div>
                      <Label sub="of buyers who also subscribe">Initial capture</Label>
                      <NumberField value={state.sub.captureRate} onChange={(v) => setSub({ captureRate: v })} suffix="%" step={1} />
                    </div>

                    <div>
                      <Label>Sub rebill price</Label>
                      <NumberField value={state.sub.rebillPrice} onChange={(v) => setSub({ rebillPrice: v })} prefix="$" step={5} />
                    </div>

                    <div>
                      <Label>Billing cycle</Label>
                      <NumberField value={state.sub.cycleDays} onChange={(v) => setSub({ cycleDays: v })} suffix="d" step={1} />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <Label sub="per-cycle is more accurate than blended avg">Churn by cycle</Label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                        <div>
                          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 9, color: C.inkSubtle, marginBottom: 2 }}>0→1</div>
                          <NumberField value={state.sub.churn1} onChange={(v) => setSub({ churn1: v })} suffix="%" step={1} />
                        </div>
                        <div>
                          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 9, color: C.inkSubtle, marginBottom: 2 }}>1→2</div>
                          <NumberField value={state.sub.churn2} onChange={(v) => setSub({ churn2: v })} suffix="%" step={1} />
                        </div>
                        <div>
                          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 9, color: C.inkSubtle, marginBottom: 2 }}>2→3</div>
                          <NumberField value={state.sub.churn3} onChange={(v) => setSub({ churn3: v })} suffix="%" step={1} />
                        </div>
                      </div>
                    </div>

                    <div>
                      <Label sub="rebills typically have no ad cost">Sub gross margin</Label>
                      <NumberField value={state.sub.subGM} onChange={(v) => setSub({ subGM: v })} suffix="%" step={1} />
                    </div>

                    <div>
                      <Label sub="LTV / target margin window">Time frame</Label>
                      <SegmentedControl
                        options={[
                          { value: 30, label: '30d' },
                          { value: 60, label: '60d' },
                          { value: 90, label: '90d' },
                        ]}
                        value={state.sub.timeFrameDays}
                        onChange={(v) => setSub({ timeFrameDays: v })}
                      />
                      {live.sub && (
                        <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 10, color: C.inkMuted, marginTop: 4 }}>
                          {live.sub.numRebills} rebill{live.sub.numRebills !== 1 ? 's' : ''} fit in window
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* MIDDLE — FUNNEL */}
        <div>
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            marginBottom: 8, padding: '0 4px',
          }}>
            <div style={{
              fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
              letterSpacing: '0.12em', textTransform: 'uppercase', color: C.inkSubtle,
            }}>Funnel · click any field to adjust</div>
            <div style={{
              fontFamily: 'JetBrains Mono, monospace', fontSize: 10, color: C.inkMuted,
            }}>
              total CVR <span style={{ color: C.ink, fontWeight: 600 }}>{fmt(live.totalCvr, 2)}%</span>
              <span style={{ margin: '0 8px', color: C.inkSubtle }}>·</span>
              {fmt(live.purchases, 1)} sales
              <span style={{ margin: '0 8px', color: C.inkSubtle }}>·</span>
              <span style={{ color: C.ink, fontWeight: 600 }}>${fmt(live.revenue, 2)}</span> revenue
            </div>
          </div>

          <div className="scroll-x" style={{
            display: 'flex', alignItems: 'stretch', gap: 8,
            overflowX: 'auto', padding: '4px 4px 12px',
          }}>
            <StepCard
              index="01" name="Landing Page" kind="Pre-sell"
              skipped={state.lp.unused}
              onSkipToggle={() => setState({ ...state, lp: { ...state.lp, unused: !state.lp.unused } })}
              canSkip
              derived={!state.lp.unused && (<div>{fmt(live.lpHits, 0)} hits → {fmt(live.afterLp, 0)} clicks</div>)}>
              <LabelWithLevers levers={LEVERS.lpCtr} leverTitle="improve LP CTR">LP CTR</LabelWithLevers>
              <NumberField
                value={state.lp.ctr}
                onChange={(v) => setState({ ...state, lp: { ...state.lp, ctr: v } })}
                suffix="%" step={0.5} disabled={state.lp.unused}
              />
            </StepCard>
            <Connector dimmed={state.lp.unused} />

            <StepCard
              index="02" name="Sales Page" kind="Convert"
              skipped={state.sp.unused}
              onSkipToggle={() => setState({ ...state, sp: { ...state.sp, unused: !state.sp.unused } })}
              canSkip
              derived={!state.sp.unused && (<div>{fmt(live.afterLp, 0)} in → {fmt(live.afterSp, 0)} clicks</div>)}>
              <LabelWithLevers levers={LEVERS.spCtr} leverTitle="improve SP CTR">SP CTR</LabelWithLevers>
              <NumberField
                value={state.sp.ctr}
                onChange={(v) => setState({ ...state, sp: { ...state.sp, ctr: v } })}
                suffix="%" step={1} disabled={state.sp.unused}
              />
            </StepCard>
            <Connector dimmed={state.sp.unused} />

            <StepCard
              index="03" name="Checkout" kind="Purchase"
              canSkip={false}
              derived={(
                <div>
                  {fmt(live.afterSp, 0)} hits → {fmt(live.purchases, 1)} sales
                  <div style={{ color: C.green, fontWeight: 600, marginTop: 2 }}>
                    + ${fmt(live.revenue, 0)} revenue
                  </div>
                </div>
              )}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div>
                  <LabelWithLevers levers={LEVERS.checkoutCvr} leverTitle="improve Checkout CVR">Checkout CVR</LabelWithLevers>
                  <NumberField
                    value={state.checkout.cvr}
                    onChange={(v) => setState({ ...state, checkout: { ...state.checkout, cvr: v } })}
                    suffix="%" step={0.5}
                  />
                </div>
                <div>
                  <LabelWithLevers levers={LEVERS.aov} leverTitle="lift AOV" sub="includes upsells">Total AOV</LabelWithLevers>
                  <NumberField
                    value={state.checkout.totalAov}
                    onChange={(v) => setState({ ...state, checkout: { ...state.checkout, totalAov: v } })}
                    prefix="$" step={5}
                  />
                </div>
              </div>
            </StepCard>
          </div>
        </div>

        {/* RIGHT — OUTPUTS */}
        <div style={{
          background: C.card, border: `1px solid ${C.border}`,
          borderRadius: 10, padding: 18,
          boxShadow: `0 1px 0 ${C.shadow}`,
        }}>
          <div style={{
            fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
            letterSpacing: '0.12em', textTransform: 'uppercase',
            color: C.inkSubtle, marginBottom: 14,
          }}>Output · live</div>

          {state.subEnabled ? (
            // 2-column: front-end | blended
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {/* Front-end column */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{
                  fontFamily: 'Geist, system-ui, sans-serif', fontSize: 9, fontWeight: 700,
                  letterSpacing: '0.1em', textTransform: 'uppercase',
                  color: C.inkMuted, marginBottom: -4,
                }}>Front-end · day 0</div>
                <OutputCard
                  label="ROAS"
                  value={live.roas}
                  baseline={baselineRoas}
                  format={(v) => `${fmt(v, 2)}×`}
                  deltaUnit="×"
                  compact
                  accent={live.roas >= baselineRoas ? C.green : C.red}
                />
                <OutputCard
                  label="Profit margin"
                  value={live.profitMargin}
                  baseline={baselineProfitMargin}
                  format={(v) => `${fmt(v, 1)}%`}
                  deltaUnit="pp"
                  compact
                  accent={live.profitMargin >= baselineProfitMargin ? C.green : C.red}
                />
                <OutputCard
                  label="CAC"
                  value={live.cac ?? 0}
                  format={(v) => `$${fmt(v, 2)}`}
                  compact
                />
              </div>

              {/* Blended column */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{
                  fontFamily: 'Geist, system-ui, sans-serif', fontSize: 9, fontWeight: 700,
                  letterSpacing: '0.1em', textTransform: 'uppercase',
                  color: C.sub, marginBottom: -4,
                }}>Blended · {state.sub.timeFrameDays}d</div>
                {live.sub && (
                  <>
                    <OutputCard
                      label={`Blended ROAS`}
                      value={live.sub.blendedRoas}
                      target={live.requiredRoas ?? undefined}
                      format={(v) => `${fmt(v, 2)}×`}
                      compact blue
                      accent={live.requiredRoas != null && live.sub.blendedRoas >= live.requiredRoas ? C.green : C.ink}
                    />
                    <OutputCard
                      label="Blended margin"
                      value={live.sub.blendedProfitMargin}
                      target={state.targetProfitMargin}
                      format={(v) => `${fmt(v, 1)}%`}
                      compact blue
                      accent={live.sub.blendedProfitMargin >= state.targetProfitMargin ? C.green : C.ink}
                    />
                    <OutputCard
                      label="Sub LTV / buyer"
                      value={live.sub.subLtvPerBuyer}
                      format={(v) => `$${fmt(v, 2)}`}
                      compact blue
                    />
                    <OutputCard
                      label="Blended LTV / buyer"
                      value={live.sub.blendedLtvPerBuyer}
                      format={(v) => `$${fmt(v, 2)}`}
                      compact blue
                    />
                    <OutputCard
                      label="LTGP / buyer"
                      value={live.sub.ltgpPerBuyer}
                      format={(v) => `$${fmt(v, 2)}`}
                      compact blue
                    />

                    {/* CAC : LTV ratio — anchor metric for the blended view */}
                    {live.sub.ltvCacRatio != null && live.cac != null && (() => {
                      const r = live.sub.ltvCacRatio;
                      const healthColor = r < 1 ? C.red : r < 3 ? C.amber : C.green;
                      const healthLabel = r < 1
                        ? 'losing on each customer'
                        : r < 3 ? 'positive · room to improve'
                        : 'healthy DTC ratio';
                      const healthIcon = r < 1 ? '⚠' : r < 3 ? '—' : '✓';
                      return (
                        <div style={{
                          background: C.subSoft,
                          border: `2px solid ${C.sub}`,
                          borderRadius: 10, padding: 12,
                          marginTop: 2,
                        }}>
                          <div style={{
                            display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
                          }}>
                            <div style={{
                              fontFamily: 'Geist, system-ui, sans-serif',
                              fontSize: 9, fontWeight: 700,
                              letterSpacing: '0.1em', textTransform: 'uppercase',
                              color: C.sub,
                            }}>CAC : LTV · {state.sub.timeFrameDays}d</div>
                          </div>
                          <div style={{
                            fontFamily: 'Fraunces, serif',
                            fontSize: 26, fontWeight: 500,
                            color: C.ink, marginTop: 4,
                            letterSpacing: '-0.02em',
                            fontVariationSettings: '"opsz" 144',
                          }}>
                            1 : {fmt(r, 2)}
                          </div>
                          <div style={{
                            marginTop: 4,
                            fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
                            color: C.inkMuted,
                          }}>
                            CAC <span style={{ color: C.ink, fontWeight: 600 }}>${fmt(live.cac, 2)}</span>
                            <span style={{ color: C.inkSubtle, margin: '0 6px' }}>·</span>
                            LTV <span style={{ color: C.ink, fontWeight: 600 }}>${fmt(live.sub.blendedLtvPerBuyer, 2)}</span>
                          </div>
                          <div style={{
                            marginTop: 6,
                            paddingTop: 6,
                            borderTop: `1px dashed ${C.subMid}`,
                            fontFamily: 'JetBrains Mono, monospace',
                            fontSize: 10, fontWeight: 600,
                            color: healthColor,
                          }}>
                            {healthIcon} {healthLabel}
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
            </div>
          ) : (
            // single column when sub off
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <OutputCard
                label="New ROAS"
                value={live.roas}
                baseline={baselineRoas}
                target={showTargetOnFrontEnd ? live.requiredRoas ?? undefined : undefined}
                format={(v) => `${fmt(v, 2)}×`}
                deltaUnit="×"
                accent={live.roas >= baselineRoas ? C.green : C.red}
              />
              <OutputCard
                label="Profit margin"
                value={live.profitMargin}
                baseline={baselineProfitMargin}
                target={state.targetProfitMargin}
                format={(v) => `${fmt(v, 1)}%`}
                deltaUnit="pp"
                accent={live.profitMargin >= baselineProfitMargin ? C.green : C.red}
              />
              <OutputCard
                label="CAC"
                value={live.cac ?? 0}
                format={(v) => `$${fmt(v, 2)}`}
                compact
              />
            </div>
          )}

          {/* Secondary stats - shared */}
          <div style={{ marginTop: 18 }}>
            <div style={{
              fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
              letterSpacing: '0.12em', textTransform: 'uppercase',
              color: C.inkSubtle, marginBottom: 6,
            }}>{state.subEnabled ? `Bottom line · ${state.sub.timeFrameDays}d` : 'Secondary'}</div>
            {state.subEnabled && live.sub ? (
              <>
                <SecondaryStat label="Initial revenue (d0)" value={`$${fmt(live.revenue, 2)}`} />
                <SecondaryStat label="Sub revenue" value={`$${fmt(live.sub.subRevenue, 2)}`} />
                <SecondaryStat label="Blended revenue" value={`$${fmt(live.sub.blendedRevenue, 2)}`} accent={C.sub} />
                <SecondaryStat label="Cost" value={`$${fmt(live.cost, 2)}`} />
                <SecondaryStat
                  label="Blended net profit"
                  value={`$${fmt(live.sub.blendedNetProfit, 2)}`}
                  accent={live.sub.blendedNetProfit >= 0 ? C.green : C.red}
                />
                <SecondaryStat
                  label="Effective GM"
                  value={`${fmt(live.sub.effectiveGM, 1)}%`}
                />
              </>
            ) : (
              <>
                <SecondaryStat label="Revenue" value={`$${fmt(live.revenue, 2)}`} />
                <SecondaryStat label="Cost" value={`$${fmt(live.cost, 2)}`} />
                <SecondaryStat
                  label="Net profit"
                  value={`$${fmt(live.netProfit, 2)}`}
                  accent={live.netProfit >= 0 ? C.green : C.red}
                />
              </>
            )}
          </div>
        </div>
      </div>

      {/* COHORT MAP — only when sub is on */}
      {state.subEnabled && live.sub && (
        <div style={{ maxWidth: containerMaxWidth, margin: '24px auto 0' }}>
          <div style={{
            background: C.card, border: `1px solid ${C.border}`,
            borderRadius: 10, padding: 18,
            boxShadow: `0 1px 0 ${C.shadow}`,
          }}>
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              marginBottom: 14,
            }}>
              <div>
                <div style={{
                  fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
                  letterSpacing: '0.12em', textTransform: 'uppercase',
                  color: C.sub, fontWeight: 700,
                }}>Cohort decay map · {state.sub.timeFrameDays} days</div>
                <div style={{
                  fontFamily: 'Fraunces, serif', fontSize: 18, fontWeight: 500,
                  color: C.ink, marginTop: 2, fontStyle: 'italic',
                  letterSpacing: '-0.01em',
                }}>
                  Where the cohort goes, where the revenue lands
                </div>
              </div>
              <div style={{
                fontFamily: 'JetBrains Mono, monospace', fontSize: 11,
                color: C.inkMuted, textAlign: 'right',
              }}>
                <div>
                  {live.sub.numRebills} rebill{live.sub.numRebills !== 1 ? 's' : ''} · sub LTV{' '}
                  <span style={{ color: C.ink, fontWeight: 600 }}>${fmt(live.sub.subLtvPerBuyer, 2)}</span>/buyer
                </div>
                <div style={{ marginTop: 2 }}>
                  end retention{' '}
                  <span style={{ color: C.ink, fontWeight: 600 }}>
                    {live.sub.subscribers > 0 ? fmt((live.sub.survivingFinal / live.sub.subscribers) * 100, 1) : '0.0'}%
                  </span> of subs
                </div>
              </div>
            </div>

            <div className="scroll-x" style={{
              display: 'flex', alignItems: 'stretch',
              overflowX: 'auto', paddingBottom: 8,
            }}>
              {live.sub.cohort.map((node, i) => (
                <Fragment key={i}>
                  <CohortNode node={node} isLast={i === live.sub.cohort.length - 1} />
                  {i < live.sub.cohort.length - 1 && (
                    <CohortArrow loss={live.sub.cohort[i + 1].droppedReason} />
                  )}
                </Fragment>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* FOOTER */}
      <div style={{
        maxWidth: containerMaxWidth, margin: '24px auto 0',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 10, color: C.inkSubtle, padding: '0 4px',
      }}>
        <div>
          {isBaselineSynced
            ? <span>baseline synced to current state</span>
            : <span style={{ color: C.amber, fontWeight: 600 }}>● baseline differs from live calc — hit Sync to reset comparison</span>}
        </div>
        <div>
          required ROAS = 100 / (GM − refunds − fees − target margin)
        </div>
      </div>

      {/* ROAS LAB REPORT MODAL */}
      {reportOpen && report && (
        <div
          onClick={() => setReportOpen(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 200,
            background: 'rgba(26, 20, 16, 0.5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 24,
            backdropFilter: 'blur(2px)',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: C.canvas,
              border: `1px solid ${C.borderStrong}`,
              borderRadius: 14,
              padding: 28,
              maxWidth: 540, width: '100%',
              boxShadow: '0 20px 60px rgba(26, 20, 16, 0.4)',
              position: 'relative',
            }}
          >
            <button
              onClick={() => setReportOpen(false)}
              style={{
                position: 'absolute', top: 16, right: 16,
                background: 'transparent', border: 'none',
                cursor: 'pointer', color: C.inkMuted,
                padding: 4, display: 'flex',
              }}
            >
              <XIcon size={18} strokeWidth={2} />
            </button>

            <div style={{
              display: 'flex', alignItems: 'center', gap: 8,
              fontFamily: 'JetBrains Mono, monospace', fontSize: 10,
              letterSpacing: '0.15em', textTransform: 'uppercase',
              color: C.amber, fontWeight: 700, marginBottom: 8,
            }}>
              <Sparkles size={13} strokeWidth={2.5} />
              ROAS Lab Report
            </div>

            <h2 style={{
              fontFamily: 'Fraunces, serif',
              fontSize: 28, fontWeight: 500, fontStyle: 'italic',
              color: C.ink, margin: '0 0 16px',
              letterSpacing: '-0.02em', lineHeight: 1.15,
              fontVariationSettings: '"opsz" 144',
            }}>
              {report.achievable
                ? 'Smallest lever to hit your target.'
                : 'Not possible with current economics.'}
            </h2>

            {report.achievable ? (
              <>
                <div style={{
                  background: C.card, border: `1px solid ${C.border}`,
                  borderRadius: 10, padding: 18, marginBottom: 14,
                }}>
                  <div style={{
                    fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
                    letterSpacing: '0.12em', textTransform: 'uppercase',
                    color: C.inkSubtle, fontWeight: 700, marginBottom: 8,
                  }}>The move</div>
                  <div style={{
                    fontFamily: 'Fraunces, serif',
                    fontSize: 22, fontWeight: 500,
                    color: C.ink, lineHeight: 1.3,
                    letterSpacing: '-0.01em',
                  }}>
                    {LEVER_LABELS[report.recommendation.key].direction}{' '}
                    <span style={{ fontStyle: 'italic', color: C.green }}>
                      {LEVER_LABELS[report.recommendation.key].name}
                    </span>{' '}
                    from{' '}
                    <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 18, color: C.inkMuted }}>
                      {LEVER_LABELS[report.recommendation.key].format(report.recommendation.current)}
                    </span>
                    {' → '}
                    <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 18, color: C.green, fontWeight: 600 }}>
                      {LEVER_LABELS[report.recommendation.key].format(report.recommendation.newValue)}
                    </span>
                  </div>
                  <div style={{
                    marginTop: 10, paddingTop: 10,
                    borderTop: `1px dashed ${C.border}`,
                    fontFamily: 'JetBrains Mono, monospace', fontSize: 11,
                    color: C.inkMuted, lineHeight: 1.6,
                  }}>
                    delta{' '}
                    <span style={{ color: C.ink, fontWeight: 600 }}>
                      {report.recommendation.relativeChange < 1
                        ? `${fmt(report.recommendation.relativeChange * 100, 1)}%`
                        : `${fmt(report.recommendation.relativeChange, 2)}×`}
                    </span>
                    {' from current'}
                    <br />
                    target margin{' '}
                    <span style={{ color: C.ink, fontWeight: 600 }}>
                      {fmt(state.targetProfitMargin, 0)}%
                    </span>
                    {state.subEnabled && ` at ${state.sub.timeFrameDays}d window`}
                  </div>
                </div>

                {/* Levers list for that metric */}
                {LEVERS[report.recommendation.key] && (
                  <div style={{
                    background: C.amberSoft,
                    border: `1px solid ${C.amber}`,
                    borderRadius: 10, padding: 14,
                  }}>
                    <div style={{
                      fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
                      letterSpacing: '0.12em', textTransform: 'uppercase',
                      color: C.amber, fontWeight: 700, marginBottom: 8,
                    }}>How to pull it</div>
                    <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.6, color: C.ink }}>
                      {LEVERS[report.recommendation.key].map((lever, i) => (
                        <li key={i} style={{ marginBottom: i < LEVERS[report.recommendation.key].length - 1 ? 4 : 0 }}>
                          {lever}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </>
            ) : (
              <>
                <p style={{
                  fontSize: 14, lineHeight: 1.6, color: C.ink, margin: '0 0 16px',
                }}>
                  Even pushing every lever to its hard cap, your target profit margin of{' '}
                  <strong>{fmt(state.targetProfitMargin, 0)}%</strong> can't be reached with the current funnel economics.
                </p>
                <div style={{
                  background: C.subSoft,
                  border: `1px solid ${C.subMid}`,
                  borderRadius: 10, padding: 16,
                }}>
                  <div style={{
                    fontFamily: 'JetBrains Mono, monospace', fontSize: 9,
                    letterSpacing: '0.12em', textTransform: 'uppercase',
                    color: C.sub, fontWeight: 700, marginBottom: 6,
                  }}>What to try</div>
                  <div style={{ fontSize: 13, lineHeight: 1.5, color: C.ink, marginBottom: 12 }}>
                    Add recurring revenue. Toggle on subscription mode to explore how a recurring offer reshapes the economics.
                  </div>
                  {!state.subEnabled && (
                    <button
                      onClick={() => {
                        setState({ ...state, subEnabled: true });
                        setReportOpen(false);
                      }}
                      style={{
                        background: C.sub, color: C.canvas,
                        border: 'none', borderRadius: 8,
                        padding: '8px 14px',
                        fontFamily: 'Geist, system-ui, sans-serif',
                        fontSize: 11, fontWeight: 600,
                        letterSpacing: '0.06em', textTransform: 'uppercase',
                        cursor: 'pointer',
                      }}
                    >
                      Toggle subscription mode on
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
