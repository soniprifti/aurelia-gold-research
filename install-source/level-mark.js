const clamp=(v,min,max)=>Math.max(min,Math.min(v,max));
export function levelApprovalPoint({host,chart,marker,height=38,width=80}){
 if(!host||!chart||!marker||![host.left,host.top,chart.left,chart.top,chart.width,chart.height,marker.left,marker.top,marker.width,marker.height,height,width].every(Number.isFinite)||chart.width<=0||chart.height<=0||marker.width<=0||marker.height<=0)return null;
 const cx=marker.left+marker.width/2,cy=marker.top+marker.height/2;
 if(cx<chart.left||cx>chart.left+chart.width||cy<chart.top||cy>chart.top+chart.height)return null;
 const left=clamp(cx-width-12,chart.left+4,chart.left+chart.width-width-4);
 const top=clamp(cy-height/2,chart.top+4,chart.top+chart.height-height-4);
 return {left:Math.round(left-host.left),top:Math.round(top-host.top),nudge:top+height/2>cy+1?'below':top+height/2<cy-1?'above':'center'};
}

const currency=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',signDisplay:'exceptZero'});
const positive=n=>Number.isFinite(n)&&n>0;
export function levelProfitPreview(position,price,{hide=false}={}){
 if(hide)return null;
 if(!positive(price)||!positive(position?.entry)||!positive(position?.risk)||!['long','short'].includes(position?.side))return null;
 const r=(price-position.entry)*(position.side==='long'?1:-1)/position.risk;
 if(!Number.isFinite(r))return null;
 const raw=positive(position.paperRiskUsd)?r*position.paperRiskUsd:null;
 const usd=Number.isFinite(raw)?Number(raw.toFixed(2)):null,rr=Number(r.toFixed(2));
 const risk=(rr>0?'+':'')+(rr||0).toFixed(2)+'R';
 const amount=usd===null?risk:currency.format(usd||0),shown=usd??rr;
 return {amount,risk,tone:shown>0?'profit':shown<0?'loss':'flat'};
}
