import {readFileSync,writeFileSync,existsSync} from 'node:fs';
// One ledger of every backtest trial: each variant or settings comparison that was tried, kept or not.
// Picking the best of many tries inflates results, so the number of tries must stay visible.
// Re-running the same lab, key and config replaces that entry; a different config is a new trial.
export function recordTrials(ledger,lab,entries,at=new Date().toISOString()){
 const id=t=>t.lab+'|'+t.key+'|'+t.config,fresh=entries.map(e=>({lab,at,...e})),ids=new Set(fresh.map(id));
 const trials=[...(ledger?.trials||[]).filter(t=>!ids.has(id(t))),...fresh];
 return {count:trials.length,trials};
}
export function updateLedgerFile(file,lab,entries){
 const next=recordTrials(existsSync(file)?JSON.parse(readFileSync(file,'utf8')):null,lab,entries);
 writeFileSync(file,JSON.stringify(next,null,1)+'\n');return next;
}
