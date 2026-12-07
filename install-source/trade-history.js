const positive=n=>Number.isFinite(n)&&n>0;
const priceFormat=new Intl.NumberFormat('en-US',{maximumFractionDigits:12});
const usdFormat=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',signDisplay:'exceptZero'});
export function parsePaperRisk(input){
 const value=String(input??'').trim();
 if(!/^\d{1,7}(?:[.,]\d{1,2})?$/.test(value))return null;
 const result=Number(value.replace(',','.'));
 return result>=0.01&&result<=1000000?result:null;
}
export function historyValues(trade,{robot=false,hide=false}={}){
 if(!trade||String(trade.status).toLowerCase()!=='closed'||trade.test===true)return null;
 const entry=positive(trade.entry)?trade.entry:null,exit=positive(trade.exit)?trade.exit:null;
 const side=String(trade.side||'').toLowerCase();
 const r=robot?(Number.isFinite(trade.pnlR)?trade.pnlR:null):
  entry!==null&&exit!==null&&positive(trade.risk)&&['long','short'].includes(side)?(exit-entry)*(side==='long'?1:-1)/trade.risk:null;
 const raw=Number.isFinite(trade.pnlUsd)?trade.pnlUsd:
  r!==null&&positive(trade.paperRiskUsd)?r*trade.paperRiskUsd:null;
 const usd=Number.isFinite(raw)?Number(raw.toFixed(2)):null;
 const rRounded=Number.isFinite(r)?Number(r.toFixed(2)):null;
 const net=usd??rRounded;
 return {entry:hide?null:entry,exit:hide?null:exit,side:side==='long'?'Long':side==='short'?'Short':'Direction not recorded',
  tone:hide?'neutral':net>0?'win':net<0?'loss':'neutral',
  result:hide?'Hidden':usd!==null?usdFormat.format(usd):rRounded!==null?(rRounded>0?'+':'')+rRounded.toFixed(2)+'R':'Not recorded',
  note:!hide&&usd===null&&rRounded!==null?'USD not recorded':''};
}
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
export function tradeHistoryRow(trade,{label,robot=false,hide=false,action}){
 const v=historyValues(trade,{robot,hide});if(!v)return null;
 const row=node('article',undefined,'gx-history-row');
 const asset=node('div',undefined,'gx-history-asset'),outcome=node('div',undefined,'gx-history-outcome');
 asset.append(node('strong',label),node('small',v.side));
 outcome.append(node('strong',v.result));outcome.dataset.tone=v.tone;
 if(v.note)outcome.append(node('small',v.note));
 row.append(asset,outcome);
 if(!hide){
  const prices=node('div',undefined,'gx-history-prices');
  for(const [key,value] of [['Entry',v.entry],['Exit',v.exit]]){
   const field=node('span',key+' ');field.append(node('b',value===null?'—':priceFormat.format(value)));prices.append(field);
  }
  if(action)prices.append(action);
  row.append(prices);
 }
 return row;
}
