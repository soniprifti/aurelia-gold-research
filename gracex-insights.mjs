// Read-only paper-journal analysis. No network, provider credentials or orders.
import { summarizeJournal } from './gracex.mjs';

export function makeInsightInput(trades = []) {
  const rows = Array.isArray(trades) ? trades.filter(row => row && typeof row === 'object') : [];
  const r = summarizeJournal(rows).robot;
  const measured = r.wins + r.losses + r.breakeven;
  const round = value => Number.isFinite(value) ? Number(value.toFixed(4)) : null;
  return Object.freeze({ schemaVersion: 1, mode: 'paper-only', measuredExits: measured,
    systemExits: r.closed, excludedExits: r.manualClosed + r.controlClosed, open: r.open,
    wins: r.wins, losses: r.losses, breakeven: r.breakeven,
    averageR: round(r.averageR), winRatePct: round(r.winRate), maxDrawdownR: round(r.maxDrawdownR),
    profitFactor: round(r.profitFactor), profitFactorUnbounded: r.profitFactor === Infinity });
}

export function localInsight(input) {
  if (input?.schemaVersion !== 1 || input.mode !== 'paper-only') throw new TypeError('Unsupported insight input');
  const flags = [];
  if (input.measuredExits < 30) flags.push('Small sample: not enough evidence for a reliable performance conclusion.');
  if (input.measuredExits < input.systemExits) flags.push('Some system exits have no measurable R result.');
  if (input.excludedExits) flags.push('Manual and kill-switch closes are excluded from system-exit metrics.');
  if (input.averageR !== null && input.averageR < 0) flags.push('Average measured paper result is negative.');
  if (!flags.length) flags.push('No basic data-quality flags triggered; results remain simulated.');
  return Object.freeze({ mode: 'local-only', sample: input.measuredExits, flags: Object.freeze(flags) });
}

// Future provider adapter boundary: aggregate-only payload, never raw journals,
// personal details, tokens, or trading instructions. No implementation is wired.
export function prepareInsightRequest(trades) {
  return Object.freeze({ purpose: 'describe-paper-performance', input: makeInsightInput(trades),
    constraints: Object.freeze(['Descriptive analysis only', 'No order execution or risk changes', 'Do not invent data']) });
}
