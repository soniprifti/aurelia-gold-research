let fetchedAt=0, current;
const labels={starting:'Waiting for the first scan',running:'Running',settling:'Scoring remaining trades',ended:'Session finished',expired:'Session did not start in time'};
export function paperPractice(node){
 const box=node('details');box.id='gx-practice-five';box.className='gx-history-list';
 box.append(node('summary','5-minute paper training'));
 const body=node('div');box.append(body);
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
   for(const r of p.slice().reverse()){
    const at=new Date(r.openedAt||r.slot).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
    const line=r.status==='skipped'?'Skipped · '+r.lesson:(r.direction>0?'Long':'Short')+' · '+(r.status==='open'?'Scoring pending':r.lesson+' · '+(100*r.net).toFixed(2)+'% after costs');
    body.append(node('p',at+' · '+line));
   }
  }).catch(()=>{body.textContent='Training status unavailable. Tap Refresh.';});
 };
 const refresh=node('button','Refresh');refresh.type='button';refresh.onclick=()=>{fetchedAt=0;show()};box.append(refresh);
 box.addEventListener('toggle',()=>{if(box.open)show()});
 return box;
}
