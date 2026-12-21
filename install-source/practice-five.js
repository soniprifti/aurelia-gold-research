let fetchedAt=0,current,pending;
export async function readPaperPractice(force=false){
 if(pending)return pending;
 if(!force&&current&&Date.now()-fetchedAt<18000)return current;
 pending=fetch('/api/robot/practice-five',{cache:'no-store',signal:AbortSignal.timeout(10000)})
  .then(r=>{if(!r.ok)throw Error('Practice ledger unavailable');return r.json()})
  .then(d=>{if(!Array.isArray(d?.rows))throw Error('Invalid practice ledger');current=d;fetchedAt=Date.now();return current})
  .finally(()=>{pending=null});
 return pending;
}
// After the current cycle is saved, do not re-read the whole ledger until
// the next scheduled minute. The foreground desk still checks every 20s.
export function practiceDue(d,now){
 const cycle=300000;
 return !d?.continuous||!Number.isFinite(d.lastCheck)||d.lastCheck<Math.floor((now-60000)/cycle)*cycle;
}
export function practiceTrade(r){
 if(!['open','closed','unscored'].includes(r?.status)||!Number.isFinite(r.entry)||r.entry<=0||!Number.isFinite(r.openedAt)||![1,-1].includes(r.direction))return null;
 if(r.status==='closed'&&(![r.exit,r.closedAt,r.net].every(Number.isFinite)||r.exit<=0||r.closedAt<r.openedAt))return null;
 return {id:'practice-'+r.slot,practice:true,type:'trade',symbol:'BTCUSD',status:r.status.toUpperCase(),side:r.direction>0?'long':'short',
  openedAt:r.openedAt,entry:r.entry,closedAt:r.status==='closed'?r.closedAt:null,exitPrice:r.status==='closed'?r.exit:null,
  net:r.status==='closed'?r.net:null,exitReason:r.lesson,learned:r.learned===true,samples:r.samples};
}
const labels={starting:'Waiting for the first scan',running:'Running',settling:'Scoring remaining trades',ended:'Session finished',expired:'Session did not start in time',delayed:'Waiting for the next verified check'};
export function paperPractice(node,{select,refresh:request}={}){
 const box=node('details');box.className='gx-history-list';
 box.append(node('summary','5-minute paper training'));
 const body=node('div');box.append(body);
 const renderRows=(host,rows)=>{
  for(const r of rows.slice().reverse()){
   const at=new Date(r.openedAt||r.slot).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
   const line=r.status==='skipped'?'Skipped · '+r.lesson:(r.direction>0?'Long':'Short')+(r.learned?' (adapted)':'')+' · '+(r.status==='open'?'Scoring pending':r.status==='unscored'?r.lesson:r.lesson+' · '+(100*r.net).toFixed(2)+'% after costs');
   const trade=host===body&&last?.continuous&&practiceTrade(r);
   if(select&&trade){const row=node('button',at+' · '+line,'gxc-small');row.type='button';row.onclick=()=>select(trade);const p=node('p');p.append(row);host.append(p)}
   else host.append(node('p',at+' · '+line));
  }
 };
 const status=node('p');box.append(status);
 let last,stale=false;
 box.receive=d=>{
   status.textContent='';
   if(last===d&&!stale)return;
   const archiveOpen=body.querySelector('details')?.open;
   stale=false;last=d;
   const p=Array.isArray(d.rows)?d.rows:[],closed=p.filter(r=>r.status==='closed');
   body.replaceChildren(node('p',(labels[d.state]||'Unknown')+' · BTC/USD · practice only'),
    node('p',p.filter(r=>r.status==='open').length+' open · '+closed.length+' scored · '+p.filter(r=>r.status==='skipped').length+' skipped'),
    node('p','One entry every 5 minutes on fresh data. Scores direction after 30 minutes and models 0.25% round-trip costs.'));
   if(d.continuous){
    const t=d.totals??{};
    body.replaceChildren(node('p',(labels[d.state]||'Waiting')+' · BTC/USD · practice only'),
     node('p','One paper sample on each verified 5-minute cycle, using observed bid/ask and modeled fees. Never counted as Trinity fills.'),
     node('p',(t.scored||0)+' scored · '+(t.wins||0)+' wins / '+(t.losses||0)+' losses · '+(t.adapted||0)+' adapted · '+(t.unscored||0)+' unscored'),
     node('p','A practice rule switches side only when enough similar results favour the other direction after costs.'));
    if(t.scored)body.append(node('p','Average after costs: '+(100*t.net/t.scored).toFixed(3)+'% · Unchanged rule: '+(100*t.baseline/t.scored).toFixed(3)+'%'));
   }else{
    const wins=closed.filter(r=>r.net>0).length,losses=closed.filter(r=>r.net<0).length;
    const baseline=closed.reduce((sum,r)=>sum+r.gross*r.baseline/r.direction-(d.roundTripCost??.0025),0);
    const chosen=closed.reduce((sum,r)=>sum+r.net,0);
    body.append(node('p',(d.plannedSlots||12)+' planned slots · '+wins+' wins / '+losses+' losses · '+p.filter(r=>r.learned).length+' adapted entries'));
    if(closed.length)body.append(node('p','Average per trade after modeled costs: '+(100*chosen/closed.length).toFixed(2)+'% · Unchanged rule: '+(100*baseline/closed.length).toFixed(2)+'%'));
   }
   renderRows(body,p);
   if(d.previous?.length){
    const archive=node('details');archive.append(node('summary','Earlier practice sessions · '+d.previous.length+' records'));
    renderRows(archive,d.previous);archive.open=Boolean(archiveOpen);body.append(archive);
   }
 };
 box.unavailable=()=>{stale=true;status.textContent=last?'Refresh failed · showing the last saved records.':'Training status unavailable. Try Refresh.'};
 const show=(force=false)=>{
  if(!last)status.textContent='Checking practice trades…';
  if(request){request(force);return}
  readPaperPractice(force).then(box.receive,box.unavailable);
 };
 const refresh=node('button','Refresh');refresh.type='button';refresh.onclick=()=>show(true);box.append(refresh);
 box.addEventListener('toggle',()=>{if(box.open&&!last)show()});
 return box;
}
