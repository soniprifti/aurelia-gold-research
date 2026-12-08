import {INTERVAL_MS,automaticPaperPlan,quoteMidpoint} from './gracex-core.mjs';

const windowMs=INTERVAL_MS['5m'];
export const priceText=n=>Number.isFinite(n)?Number(n.toPrecision(7)).toString():'—';
export const sideText=side=>side==='long'?'BUY':'SELL';

export function potentialSetup({analysis,consensus,quote,model,now}){
 const side=consensus.side,bar=analysis.bars?.at(-1);
 if(!bar||!['long','short'].includes(side))return null;
 const trigger=Number(side==='long'?bar.high:bar.low);
 const mark=quoteMidpoint(quote);
 const expiresAt=bar.time+2*windowMs;
 const distance=side==='long'?trigger-mark:mark-trigger;
 const near=Math.min(0.25*analysis.atr,0.0025*trigger);
 if(mark===null||now<bar.time+windowMs||now>=expiresAt||!(trigger>0&&distance>0&&distance<=near))return null;
 const plan=automaticPaperPlan({...analysis,paperEntrySide:side},{...quote,mid:trigger,ask:trigger,bid:trigger},model);
 return plan?{side,trigger,observed:mark,expiresAt,barTime:bar.time,plan}:null;
}

export const confirmationSnapshot=(rows,consensus,bars,side)=>({
 reason:'The 5-minute candle closed '+(side==='long'?'above the prior high':'below the prior low')+'; '+consensus.reason,
 checks:rows.map(row=>({interval:row.interval,aligned:row.watchSide===side})),
 candles:bars.slice(-30).map(({time,open,high,low,close})=>({time,open,high,low,close}))
});

export function withSignalStatus(signal,scan,now){
 if(signal.archivedAt)return {...signal,status:'history'};
 if(!Number.isFinite(signal.expiresAt))return {...signal,status:'history',archiveReason:'Earlier confirmed signal; no saved validity window.'};
 if(now>=signal.expiresAt)return {...signal,status:'history',archivedAt:signal.expiresAt,archiveReason:'Entry window expired.'};
 if(!scan||scan.state!=='ready'||now-scan.checked_at>180000)return {...signal,status:'unverified'};
 return {...signal,status:'confirmed'};
}

export function alertPayload(signal){
 const watching=signal.stage==='watch';
 const levels=signal.plan?(' · Stop '+priceText(signal.plan.stop)+(Number.isFinite(signal.plan.tp1)?' · TP1 '+priceText(signal.plan.tp1)+' · TP2 '+priceText(signal.plan.tp2):' · Target '+priceText(signal.plan.target))):'';
 const wave=signal.trendWave?.pattern?.status==='confirmed'?signal.trendWave.pattern.pattern:null;
 return {type:'gracex-signal-v1',title:'GRACEX · '+(signal.demo?'DEMO ':'')+(signal.strategy==='TrendWave'?'TrendWave ':watching?'Potential ':signal.scanner?signal.scanner+' ':'Confirmed ')+signal.symbol+' '+sideText(signal.side),
  body:watching?'Watching '+priceText(signal.trigger)+levels+'. Proposed paper levels, not confirmed.'
    :(signal.plan?(signal.entered?'Paper entry ':'Paper reference ')+priceText(signal.plan.entry)+levels+'. ':'')+(wave?wave+'. ':'')+(signal.entered?(signal.demo?'Demo position opened on an unproven signal. Not counted in results.':'Paper position opened.'):'No paper position opened.')+' No real order.',
  tag:signal.id,signalId:signal.id,ttl:Number.isFinite(signal.expiresAt)?Math.max(0,Math.min(300,Math.floor((signal.expiresAt-signal.createdAt)/1000))):300};
}
