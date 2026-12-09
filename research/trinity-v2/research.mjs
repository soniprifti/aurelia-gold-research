// Trinity research grid: tune on the first ~9 months, report the frozen last 90 days once.
import {readFileSync,existsSync,readdirSync,writeFileSync} from 'node:fs';
const R=new URL('../..',import.meta.url).pathname.replace(/\/$/,'');
const {STEP,series,viewAt,biasRow,trendRow,poc,waveCandidates}=await import(R+'/install-source/scanners/trinity.js');
const {fold}=await import(R+'/trinity-lab.mjs');
const {metrics}=await import(R+'/highwin-lab.mjs');
const dir=process.argv[2],CUT=Date.parse('2026-09-09T00:00:00Z');
const names=[...new Set(readdirSync(dir).filter(f=>/-15m\.json$/.test(f)).map(f=>f.split('-')[0]))].sort();

const grid=[];
for(const frames of [['15m','30m','1h','5m'],['15m','30m','1h'],['30m','1h']])
for(const adx of [25,30])for(const conf of [8,6])for(const minRisk of [0,.005,.01,.015])for(const near of [.1,.3])
for(const exit of ['near1to1','2R','3R','half1R+3R','trail','half1R+trail'])grid.push({frames,adx,conf,minRisk,near,exit});
const out=grid.map(()=>[]);

function sim(m5,i,side,fill,stop,exit,st){
 const s=side==='long'?1:-1,risk=s*(fill-stop),Rv=p=>s*(p-fill)/risk;let st0=stop,half=false;
 const tgt=exit==='2R'?2:exit==='3R'||exit==='half1R+3R'?3:exit==='near1to1'?null:null;
 for(let k=i;k<m5.length&&k<i+8640;k++){
  const b=m5[k],close=(p,why)=>({exitAt:b.time+STEP['5m'],gross:(half?.5:0)+(half?.5:1)*Rv(p),why});
  if(s>0?b.low<=st0:b.high>=st0)return close(s>0?Math.min(st0,b.open):Math.max(st0,b.open),'stop');
  const fav=Rv(s>0?b.high:b.low);
  if(exit.startsWith('half1R')&&!half&&fav>=1){half=true;st0=fill;}
  if(exit==='near1to1'&&fav>=st.nearR)return close(fill+s*st.nearR*risk,'target');
  if(tgt&&fav>=tgt)return close(fill+s*tgt*risk,'target');
  if(exit.endsWith('trail')){const c=b.time+STEP['5m'],j=st.at.get(c-STEP[st.tf]);if(j!==undefined){const d=st.s.st.dir[j],l=st.s.st.line[j];if(d!==s)return close(b.close,'flip');st0=s>0?Math.max(st0,l):Math.min(st0,l);}}
 }
 return null;
}
for(const symbol of names){
 const load=f=>JSON.parse(readFileSync(dir+'/'+symbol+'-'+f+'.json','utf8'));
 if(!existsSync(dir+'/'+symbol+'-5m.json'))continue;
 const m5=load('5m'),m15=load('15m'),h1=load('1h');
 const frames={'5m':m5,'15m':m15,'30m':fold(m15,STEP['15m'],'30m'),'1h':h1,'4h':fold(h1,STEP['1h'],'4h'),'1d':fold(h1,STEP['1h'],'1d')};
 const sets=Object.fromEntries(Object.entries(frames).map(([tf,b])=>[tf,series(b)]));
 const idx=Object.fromEntries(['5m','15m','30m','1h'].map(tf=>[tf,new Map(frames[tf].map((b,k)=>[b.time,k]))]));
 const times=new Set();
 for(const tf of ['15m','30m','1h','5m']){const {dir:d}=sets[tf].st,b=sets[tf].bars;for(let f=1;f<b.length;f++)if(d[f]&&d[f-1]&&d[f]!==d[f-1])for(let T=b[f].time+STEP[tf];T<b[f].time+3*STEP[tf];T+=STEP['5m'])times.add(T);}
 // One snapshot per check time: everything a config needs.
 const snaps=[];
 for(const T of [...times].sort((a,b)=>a-b)){
  const i=idx['5m'].get(T);if(i===undefined)continue;const price=m5[i].open;
  const view=viewAt(sets,T);view['1m']=view['5m'];
  const rows=['15m','30m','1h','4h'].map(tf=>biasRow(view[tf]));
  const dirs=rows.slice(0,3).map(r=>r.direction),same=dirs[0]!=='none'&&dirs.every(x=>x===dirs[0]);
  if(!same||!rows.slice(0,3).every(r=>r.phase==='Trending'))continue;
  const side=dirs[0]==='bullish'?'long':'short',d=side==='long'?1:-1,minAdx=Math.min(...rows.slice(0,3).map(r=>r.adx));
  const cands=waveCandidates(view).filter(w=>w.side===side);if(!cands.length)continue;
  const trend=['1m','5m','15m','30m','4h'].map(tf=>trendRow(view[tf])===(d>0?'up':'down'));
  const pocs=['15m','30m','1h'].map(tf=>{const x=view[tf],p=poc(x.s.bars,x.i);return Number.isFinite(p)&&d*(price-p)>0;});
  const v=view['15m'],avg=v.s.bars.slice(v.i-20,v.i).reduce((n,b)=>n+(b.volume||0),0)/20,vol=avg>0?v.s.bars[v.i].volume/avg:0;
  const score=trend.filter(Boolean).length+pocs.filter(Boolean).length,only4h=score===7&&!trend[4];
  snaps.push({T,i,price,side,minAdx,score,only4h,vol,cands});
 }
 grid.forEach((cfg,g)=>{
  const taken=new Set();let busyUntil=0;
  for(const x of snaps){
   if(x.T<busyUntil)continue;
   if(x.minAdx<cfg.adx||x.vol<1)continue;
   if(!(cfg.conf===8?(x.score===8||x.only4h):x.score>=cfg.conf))continue;
   const w=cfg.frames.map(tf=>x.cands.find(c=>c.tf===tf)).find(Boolean);if(!w)continue;
   const id=w.tf+w.at;if(taken.has(id))continue;
   const s=w.side==='long'?1:-1,risk=s*(x.price-w.stop);
   if(!(risk>0)||risk<cfg.minRisk*x.price||s*(x.price-w.entry)>cfg.near*w.atr)continue;
   const R0=Math.abs(w.entry-w.stop),ex=[.5,1,1.5,2,3].map(k=>w.entry+s*k*R0),nearR=ex.map(p=>s*(p-x.price)/risk).find(r=>r>=1);
   if(cfg.exit==='near1to1'&&nearR===undefined)continue;
   const tf=w.tf,j=idx[tf]?.get(w.at);
   const r=sim(m5,x.i,w.side,x.price,w.stop,cfg.exit,{nearR,tf,s:sets[tf],at:idx[tf]});
   if(!r)continue;taken.add(id);busyUntil=r.exitAt;
   out[g].push({symbol,fillAt:x.T,closedAt:r.exitAt,grossR:r.gross,costPerPct:x.price/risk/100});
  }
 });
 console.error(symbol,snaps.length);
}
// Portfolio: max 4 open, 1 per coin (already one per coin above).
function book(list,cost){const open=[],res=[];for(const t of [...list].sort((a,b)=>a.fillAt-b.fillAt)){for(let k=open.length-1;k>=0;k--)if(open[k].closedAt<=t.fillAt)open.splice(k,1);if(open.length>=4)continue;open.push(t);const pnlR=t.grossR-cost*t.costPerPct;res.push({...t,pnlR,win:pnlR>0});}return res;}
const rows=grid.map((cfg,g)=>{const all=out[g],tune=all.filter(t=>t.fillAt<CUT),test=all.filter(t=>t.fillAt>=CUT);
 return {cfg,tune:metrics(book(tune,.2)),tune2x:metrics(book(tune,.4)),test:metrics(book(test,.2)),test2x:metrics(book(test,.4)),full:metrics(book(all,.2))};});
writeFileSync('/tmp/claude-0/s/519622115487/scratchpad/research.json',JSON.stringify(rows));
const ok=rows.filter(r=>r.tune.trades>=100).sort((a,b)=>b.tune.expectancyR-a.tune.expectancyR);
console.log('configs',rows.length,'with 100+ tune trades',ok.length,'positive in tune',ok.filter(r=>r.tune.expectancyR>0).length);
for(const r of ok.slice(0,15))console.log(JSON.stringify(r.cfg),'TUNE',r.tune.trades,r.tune.winRate,r.tune.expectancyR,r.tune.profitFactor,'2x',r.tune2x.expectancyR,'| TEST',r.test.trades,r.test.winRate,r.test.expectancyR,r.test.profitFactor,r.test.maxDrawdownR,'2x',r.test2x.expectancyR);
