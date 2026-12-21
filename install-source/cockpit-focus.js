// Presentation-only: an authoritative, explainable choice using the published ledger.
(()=>{
 const valid=v=>typeof v==='string'&&/^[A-Z0-9]{2,14}USD$/.test(v);
 const at=x=>typeof x==='number'&&Number.isFinite(x)?x:Date.parse(x||'')||0;
 const select=(rows,filter,date)=>rows.filter(r=>r&&valid(r.symbol)&&filter(r)).sort((a,b)=>date(b)-date(a)||a.symbol.localeCompare(b.symbol))[0];
 function focus(ledger,previous,now){
  const safe=valid(previous)?previous:'BTCUSD';
  const ledgerRows=Array.isArray(ledger?.trades)?ledger.trades:[];
  const open=select(ledgerRows,r=>r.strategy==='trinity'&&r.automatic===true&&r.realOrders!==true&&r.status==='OPEN'&&
      (at(r.fillAt)||at(r.openedAt))>0&&(at(r.fillAt)||at(r.openedAt))<=now,r=>at(r.fillAt)||at(r.openedAt));
  if(open)return {symbol:open.symbol,stage:'fill',reason:'Open Trinity paper position',id:open.id};
  const signals=Array.isArray(ledger?.signals)?ledger.signals:[];
  const ready=ledger?.enabled===true&&ledger.scannerDown!==true&&at(ledger.lastReadyScan)>0&&
     at(ledger.lastReadyScan)<=now&&now-at(ledger.lastReadyScan)<=180000;
  if(ready){
   const setup=select(signals,r=>r.strategy==='trinity'&&r.entered===false&&/^(active|confirmed)$/i.test(r.status||'')&&
      at(r.expiresAt)>now&&at(r.createdAt)>0&&at(r.createdAt)<=now,r=>at(r.createdAt));
   if(setup)return {symbol:setup.symbol,stage:'setup',reason:'Latest confirmed setup · not filled',id:setup.id};
  }
  const scans=Array.isArray(ledger?.scans)?ledger.scans:[];
  const candidate=r=>r.state==='ready'&&at(r.checked_at)>0&&at(r.checked_at)<=now&&now-at(r.checked_at)<=600000;
  const current=scans.find(r=>r?.symbol===safe&&candidate(r));
  const pick=ready&&(current||select(scans,candidate,r=>at(r.checked_at)));
  return pick?{symbol:pick.symbol,stage:'scan',reason:'Latest available robot checks',id:null}:{symbol:safe,stage:'scan',reason:'Holding market · no fresh robot check',id:null};
 }
 if(typeof module!=='undefined'&&module.exports)module.exports={focus};
 else globalThis.GXCMarketFocus=focus;
})();
