let fetchedAt=0, current;
const labels={starting:'Waiting for the first scan',running:'Running',settling:'Scoring remaining trades',ended:'Session finished',expired:'Session did not start in time',delayed:'Waiting for the next verified check'};
export function paperPractice(node){
 const box=node('details');box.className='gx-history-list';
 box.append(node('summary','5-minute paper training'));
 const body=node('div');box.append(body);
 const renderRows=(host,rows)=>{
  for(const r of rows.slice().reverse()){
   const at=new Date(r.openedAt||r.slot).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
   const line=r.status==='skipped'?'Skipped · '+r.lesson:(r.direction>0?'Long':'Short')+(r.learned?' (adapted)':'')+' · '+(r.status==='open'?'Scoring pending':r.status==='unscored'?r.lesson:r.lesson+' · '+(100*r.net).toFixed(2)+'% after costs');
   host.append(node('p',at+' · '+line));
  }
 };
 const show=()=>{
  body.textContent='Checking practice trades…';
  if(!current||Date.now()-fetchedAt>20000){
   fetchedAt=Date.now();
   current=fetch('/api/robot/practice-five',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()});
  }
  current.then(d=>{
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
    renderRows(archive,d.previous);body.append(archive);
   }
  }).catch(()=>{body.textContent='Training status unavailable. Tap Refresh.';});
 };
 const refresh=node('button','Refresh');refresh.type='button';refresh.onclick=()=>{fetchedAt=0;show()};box.append(refresh);
 box.addEventListener('toggle',()=>{if(box.open)show()});
 return box;
}
