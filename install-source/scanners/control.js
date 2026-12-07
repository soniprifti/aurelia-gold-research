import {profiles,scanOverlay,waveStudies} from './scanner-model.js';
export function bindChartScanner(doc,onChange,storage){
 const el=id=>doc.getElementById(id),select=el('gx-scanner-pick'),info=el('gx-scanner-note'),state=el('gx-scanner-state'),legend=el('gx-scanner-legend'),reason=el('gx-scanner-reason'),studies=el('gx-wave-studies');
 let data=[],step=0,mode='loading',key='',memo=null;
 try{const saved=storage?.getItem('gracex.chart.scanner.v1');if(Object.hasOwn(profiles,saved))select.value=saved;}catch{}
 const write=(n,s)=>{if(n.textContent!==s)n.textContent=s;};
 let cutoff=Infinity;
 const update=()=>{
  const p=profiles[select.value];info.hidden=!p;
  studies.hidden=select.value!=='trend'||!['stream','live'].includes(mode);
 if(!p)return null;
  info.dataset.scanner=select.value;
  if(!['stream','live'].includes(mode)){
   write(state,mode==='unavailable'?'Not verified':'Waiting for live data');write(legend,p[1]);write(reason,'Scanner overlays are paused until market candles are verified.');return null;
  }
  // Open-candle price ticks should not change closed-candle analysis or announce it again.
  const first=data[0],last=data.at(-1),completed=last?.isOpen?data.at(-2):last;
  const token=[key,select.value,first?.time,data.length,last?.time,completed?.time,completed?.open,completed?.high,completed?.low,completed?.close,completed?.trades].join('|');
  const scoped=token+'|'+cutoff;
  if(memo?.token!==scoped){
   memo={token:scoped,model:scanOverlay(select.value,data,step,cutoff)};
   if(!studies.hidden){
    const seq=waveStudies(data,cutoff),y=v=>34-v*.30;
    const row=(label,values,low,high)=>'<div><span>'+label+'</span><svg viewBox="0 0 400 38" aria-hidden="true"><path d="M0 '+y(low)+'H400 M0 '+y(high)+'H400"/><polyline points="'+values.map((v,i)=>(i*399/Math.max(1,values.length-1))+','+y(v)).join(' ')+'"/></svg></div>';
    studies.hidden=seq.rsi.length<2;
    if(!studies.hidden)studies.innerHTML=row('RSI 14',seq.rsi,30,70)+row('Stochastic 14',seq.stoch,20,80);
   }
  }
  const model=memo.model;write(state,model.state+(cutoff===Infinity?'':' · earlier candles'));write(legend,p[1]);write(reason,model.reason);return model;
 };
 select.addEventListener('change',()=>{
  try{storage?.setItem('gracex.chart.scanner.v1',select.value);}catch{}
  update();onChange();
 });
 update();
 return {
  reset(next){key=next;data=[];step=0;cutoff=Infinity;mode='loading';memo=null;update();},
  feed(next){if(mode===next)return false;mode=next;update();return !!profiles[select.value];},
  read(rows,interval){data=rows;step=interval;return at=>{cutoff=at;return update();};}
 };
}
