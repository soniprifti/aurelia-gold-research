const frequencies=[1,2,3,4,5,6];
const valid=(v)=>Number.isFinite(v)&&v>0;

export function planGrid({id,time,anchor,atr,risk=25,capital=1000,fillCost=.00125,exitCost=.00125,baseline=false,spacing=.5,stopAtr=4,targetAtr=1.85}){
 if(![anchor,atr,risk,capital,spacing,stopAtr,targetAtr].every(valid)||stopAtr<=6*spacing||![fillCost,exitCost].every(x=>Number.isFinite(x)&&x>=0&&x<.2))throw Error('Invalid sizing inputs');
 const stop=anchor-atr*stopAtr;
 if(!valid(stop))return null;
 const rungs=(baseline?[1]:frequencies).map((weight,i)=>({id:'L'+(i+1),price:anchor-(i+1)*spacing*atr,qty:weight,status:'WAITING'}));
 const riskUnit=rungs.reduce((a,r)=>a+r.qty*(r.price*(1+fillCost)-stop*(1-exitCost)),0);
 const costUnit=rungs.reduce((a,r)=>a+r.qty*r.price*(1+fillCost),0);
 const size=Math.min(risk/riskUnit,capital/costUnit);
 if(!valid(size))return null;
 for(const r of rungs)r.qty*=size;
 // Avoid bounding orders with float roundoff backwards: risk includes buy and sell costs.
 const modeledRisk=riskUnit*size, cashReserved=costUnit*size;
 return {id,time,anchor,atr,stop,targetAtr,rungs,fillCost,exitCost,modeledRisk,cashReserved,
         expires:time+60*60_000,forceExit:time+4*60*60_000,entries:[],target:null,status:'ARMED'};
}
export function stepGrid(g,b){
 if(!g||g.status==='CLOSED'||g.status==='CANCELLED'||b.t<g.time)return [];
 const ev=[], close=(reason,price)=>{
  const qty=g.entries.reduce((s,x)=>s+x.qty,0);
  const spent=g.entries.reduce((s,r)=>s+r.qty*r.price*(1+g.fillCost),0);
  const exitValue=price*qty*(1-g.exitCost);
  const fees=g.entries.reduce((s,r)=>s+r.qty*r.price*g.fillCost,0)+price*qty*g.exitCost;
  for(const r of g.rungs)if(r.status==='WAITING')r.status='CANCELLED';
  g.status=qty?'CLOSED':'CANCELLED';
  ev.push({type:qty?'EXIT':'CANCEL',at:b.t,cycle:g.id,reason,price,qty,cost:fees,pnl:exitValue-spent,netR:qty?(exitValue-spent)/g.modeledRisk:0});
 };
 if(b.t>=g.forceExit){close('TIME',b.o);return ev}
 if(b.o<=g.stop){close('GAP_STOP',b.o);return ev}
 if(b.t>=g.expires){
  if(!g.entries.length){close('NO_TOUCH',b.o);return ev}
  for(const r of g.rungs)if(r.status==='WAITING')r.status='CANCELLED';
 }
 for(const r of g.rungs){
  if(r.status!=='WAITING'||b.l>r.price)continue;
  r.status='FILLED';
  const entry={price:r.price,qty:r.qty,at:b.t,rung:r.id};
  g.entries.push(entry);g.status='HOLDING';
  ev.push({type:'FILL',cycle:g.id,...entry,cost:r.qty*r.price*g.fillCost});
 }
 if(!g.entries.length)return ev;
 // A low touching a rung might have occurred after the high. Never profit from that assumed order.
 // Stops on an ambiguous bar are charged; stop gaps can exceed planned modeled risk.
 if(b.l<=g.stop){close('STOP',g.stop);return ev}
 const qty=g.entries.reduce((s,r)=>s+r.qty,0), raw=g.entries.reduce((s,r)=>s+r.price*r.qty,0)/qty;
 g.average=raw;
 g.target=(raw*(1+g.fillCost)+g.targetAtr*g.atr)/(1-g.exitCost);
 if(ev.length===0&&b.h>=g.target)close('TARGET',g.target);
 return ev;
}

function ema(values,n){
 const k=2/(n+1);let x=values[0];for(let i=1;i<values.length;i++)x+=k*(values[i]-x);return x;
}
export function evaluateClose(bars){
 if(bars.length<100)return null;
 const last=bars.at(-1), close=bars.map(b=>b.c);
 const atr=bars.slice(-14).reduce((a,b,i)=>{const p=bars[bars.length-15+i].c;return a+Math.max(b.h-b.l,Math.abs(b.h-p),Math.abs(b.l-p))},0)/14;
 const fast=ema(close,20),slow=ema(close,50);
 if(fast<=slow||last.c<slow||atr/last.c<.0005||atr/last.c>.006)return null;
 return {anchor:last.c,atr};
}
export function simulateGrid(bars,{from=-Infinity,to=Infinity,baseline=false,costMultiple=1,collect=false,config={}}={}){
 if(!Number.isFinite(costMultiple)||costMultiple<=0)throw Error('Invalid cost multiple');
 const history=[],results=[],journal=[];let basket, group=[], proposals=0, trades=0, prior=0;
 for(const b of bars){
  if(![b.t,b.o,b.h,b.l,b.c].every(valid)||b.t%60_000!==0||b.h<Math.max(b.o,b.c)||b.l>Math.min(b.o,b.c)||b.t<=prior)throw Error('Invalid or unsorted minute');
  if(prior&&b.t!==prior+60_000){
   if(basket&&!['CLOSED','CANCELLED'].includes(basket.status))throw Error('Data gap while basket armed or open');
   history.length=0;group=[];
  }
  prior=b.t;
  if(b.t>=to)break;
  if(basket){
   const events=stepGrid(basket,b);
   if(collect)journal.push(...events);
   for(const e of events)if(e.type==='EXIT'){results.push(e);trades++}
   if(basket.status==='CLOSED'||basket.status==='CANCELLED')basket=null;
  }
  if((b.t/60_000)%5===0)group=[];
  group.push(b);
  if((b.t/60_000)%5!==4||group.length!==5)continue;
  history.push({t:b.t+60_000,c:b.c,h:Math.max(...group.map(x=>x.h)),l:Math.min(...group.map(x=>x.l))});
  if(history.length>200)history.shift();
  const eligible=b.t+60_000>=from&&b.t+60_000<to;
  if(!eligible||basket)continue;
  const s=evaluateClose(history);
  if(s&&(config.minAtrCost==null||s.atr/s.anchor>=(.0025*costMultiple)*config.minAtrCost)){
   basket=planGrid({id:'G'+(b.t+60_000),time:b.t+60_000,...s,...config,baseline,fillCost:.00125*costMultiple,exitCost:.00125*costMultiple});
   if(basket){proposals++;if(collect)journal.push({type:'PLAN',at:basket.time,cycle:basket.id,planned:structuredClone(basket)});}
  }
 }
 let equity=0, high=0, drawdown=0, wins=0,losses=0,gross=0,negative=0;
 for(const r of results){equity+=r.netR;high=Math.max(high,equity);drawdown=Math.max(drawdown,high-equity);if(r.pnl>0){wins++;gross+=r.pnl}if(r.pnl<0){losses++;negative-=r.pnl}}
 return {proposals,trades,wins,losses,net:results.reduce((a,r)=>a+r.pnl,0),netR:equity,maxDrawdownR:drawdown,profitFactor:negative?gross/negative:null,
   stops:results.filter(x=>x.reason.includes('STOP')).length,targetExits:results.filter(x=>x.reason==='TARGET').length,
   incomplete:basket?{status:basket.status,fills:basket.entries.length}:null,...(collect?{journal}: {})};
}
