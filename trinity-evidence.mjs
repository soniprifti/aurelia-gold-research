// Paper-only evidence. Keep the observed spread and model charge separate:
// Trinity's all-in model charge is not an itemized broker fee or realized spread.
const positive = n => Number.isFinite(n) && n > 0;
const stamp = n => Number.isSafeInteger(n) && n >= 0;
export const TRINITY_EVIDENCE_VERSION = 'trinity-v1';
const paper = t => t?.strategy === 'trinity' && t.mode === 'paper' &&
  t.automatic === true && t.realOrders === false && t.demo !== true && t.test !== true;
export function captureTrinityEntry(t, q, now) {
  const direction = t?.side === 'long' ? 1 : t?.side === 'short' ? -1 : 0;
  if (!paper(t) || !direction || t.strategyVersion !== TRINITY_EVIDENCE_VERSION ||
    t.fillAt !== now || !stamp(now) || !stamp(q?.localReceivedAt) ||
    now-q.localReceivedAt < -5000 || now-q.localReceivedAt > 60_000 ||
    q.marketState !== 'open' || q.stale !== false ||
    typeof q.source !== 'string' || !q.source.trim() || q.source.length > 100 ||
    ![q.bid,q.ask,t.entry,t.initialStop,t.initialRisk].every(positive) ||
    q.ask < q.bid || t.entry !== (direction > 0 ? q.ask : q.bid) ||
    !Number.isFinite(t.costPct) || t.costPct < 0 || t.costPct >= 100) return null;
  const risk = direction*(t.entry-t.initialStop);
  if (!positive(risk) || Math.abs(risk-t.initialRisk)>1e-9*risk) return null;
  return {
    source:q.source, receivedAt:q.localReceivedAt, bid:q.bid, ask:q.ask,
    initialStop:t.initialStop, initialRisk:risk, spreadR:(q.ask-q.bid)/risk,
    modeledCostR:t.costPct/100*t.entry/risk, costModelVersion:'trinity-all-in-v1'
  };
}
export function gradeTrinityClose(t) {
  if (!paper(t) || t.status !== 'CLOSED' || t.strategyVersion !== TRINITY_EVIDENCE_VERSION ||
    !Number.isFinite(t.pnlR) || !Number.isFinite(t.grossR) || t.pnlR > t.grossR) return null;
  const snap=t.entryEvidence;
  const chargedR=t.grossR-t.pnlR;
  const available=snap && Number.isFinite(snap.modeledCostR) && snap.modeledCostR>=0 &&
    Math.abs(chargedR-snap.modeledCostR)<=1e-9*Math.max(1,chargedR);
  const direction=t.side==='long'?1:t.side==='short'?-1:0;
  const gap=t.exitReason==='Invalidation' && direction && [t.stop,t.exitPrice,t.initialRisk].every(positive)
    ? Math.max(0,direction*(t.stop-t.exitPrice)/t.initialRisk):null;
  const outcome=t.grossR>=0 && t.pnlR<0 ? 'cost_flipped_loss'
    : gap>0 ? 'beyond_stop'
    : t.pnlR<-.05 ? 'price_loss' : t.pnlR>.05 ? 'win' : 'near_flat';
  // A frozen paper comparison scores the cost filter without changing the actual decision.
  const skip=available ? snap.modeledCostR>.15 : null;
  return {outcome,chargedR,stopGapR:gap,entryEvidence:available?'captured':'missing',
    shadow:available?{rule:'modeled-cost-cap-v1',wouldSkip:skip,baselineR:t.pnlR,candidateR:skip?0:t.pnlR}:null};
}
