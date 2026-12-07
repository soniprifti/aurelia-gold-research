export const HOUR=3600, FOUR=14400;
export const contiguous=(a,step)=>a.length>0&&a.every((b,i)=>!i||b.t-a[i-1].t===step);
const average=a=>a.reduce((x,y)=>x+y,0)/a.length;
const ema=(v,n)=>v.reduce((a,b,i)=>i?a+(b-a)*2/(n+1):b,0);
export function trend(h,i,t){
 const rows=h.slice(Math.max(0,i-48),i);
 if(rows.length!==48||!contiguous(rows,FOUR)||rows.at(-1).t+FOUR>t||rows.at(-1).t+2*FOUR<=t)return 0;
 const c=rows.map(b=>b.c),fast=ema(c,8),slow=ema(c,21),before=ema(c.slice(0,-3),8);
 return Math.sign(fast-slow)===Math.sign(fast-before)&&Math.sign(fast-slow)===Math.sign(c.at(-1)-slow)?Math.sign(fast-slow):0;
}
export function watch(a,i,d){
 if(![1,-1].includes(d)||i<15)return null;
 const x=a.slice(i-15,i+1);if(!contiguous(x,HOUR))return null;
 const b=x[15], prev=x.slice(0,15), level=d===1?Math.min(...prev.slice(-8).map(z=>z.l)):Math.max(...prev.slice(-8).map(z=>z.h));
 const atr=average(prev.slice(1).map((z,k)=>Math.max(z.h-z.l,Math.abs(z.h-prev[k].c),Math.abs(z.l-prev[k].c))));
 const exact=d===1?b.l:b.h, trigger=d===1?b.h:b.l;
 if(!(atr>0)||!(b.h>b.l)||d*(level-exact)<.10*atr||d*(b.c-level)<=0||d*(b.c-(b.h+b.l)/2)<=0)return null;
 return {i,t:b.t,d,level,exact,trigger,stop:exact-d*.1*atr,atr};
}
export function phase(a,setup,i,d){
 const b=a[i];if(!b||i>setup.i+3)return 'expired';
 if(i<=setup.i||b.t!==setup.t+(i-setup.i)*HOUR||d!==setup.d)return 'invalidated';
 if(setup.d===1?b.l<setup.exact:b.h>setup.exact)return 'invalidated';
 return setup.d*(b.c-setup.trigger)>0?'confirmed':'heads-up';
}
export function model(a,s,decision,limit,roundTrip){
 const {d,stop,atr,level,trigger}=s, next=a[decision+1];
 if(!next||next.t!==a[decision].t+HOUR||next.t>=limit)return null;
 const p=next.o,risk=d*(p-stop);
 if(risk<.5*atr||d*(p-level)<=0||d*(p-trigger)>.75*atr)return null;
 const target=p+d*2*risk;
 for(let j=decision+1;j<=decision+24;j++){
  const b=a[j];if(!b||b.t>=limit||b.t!==a[j-1].t+HOUR)return null;
  const hit=d===1?b.l<=stop:b.h>=stop, won=d===1?b.h>=target:b.l<=target;
  const exit=hit?(d===1?Math.min(stop,b.o):Math.max(stop,b.o)):won?target:j===decision+24?b.c:null;
  if(exit!==null)return {entry:p,stop,target,exit,at:b.t,r:(d*(exit-p)-roundTrip*(p+exit)/2)/risk};
 }
 return null;
}
