// Public, read-only Kraken spot market data. No account or private endpoint.

const minutes=Object.freeze({'1m':1,'5m':5,'15m':15,'30m':30,'1h':60,'4h':240,'1d':1440,'1w':10080});
function result(payload){if(!payload||!Array.isArray(payload.error)||payload.error.length||!payload.result||typeof payload.result!=='object')throw Error('Kraken market feed unavailable');return payload.result;}
function sole(payload){const values=Object.entries(result(payload)).filter(([k])=>k!=='last');if(values.length!==1)throw Error('Unexpected market response');return values[0][1];}
const feedPositive=x=>Number.isFinite(x)&&x>0;
export function parseTicker(payload,now=Date.now()){
 const row=sole(payload),bid=Number(row?.b?.[0]),ask=Number(row?.a?.[0]),last=Number(row?.c?.[0]);
 if(![bid,ask,last].every(feedPositive)||ask<bid)throw Error('Invalid exchange quote');
 return {bid,ask,mid:(bid+ask)/2,last,quoteAgeSeconds:0,localReceivedAt:now,marketState:'open',stale:false,source:'Kraken spot · receipt time'};
}
export function parseOHLC(payload,interval,now=Date.now()){
 const step=minutes[interval]*60000, rows=sole(payload);if(!step||!Array.isArray(rows)||rows.length<2)throw Error('Invalid exchange candles');
 const map=new Map();for(const row of rows){if(!Array.isArray(row)||row.length<8)throw Error('Invalid exchange candle');const [t,o,h,l,c,,v]=row.map(Number),time=t*1000;
 if(![time,o,h,l,c,v].every(Number.isFinite)||!feedPositive(time)||![o,h,l,c].every(feedPositive)||v<0||h<Math.max(o,c)||l>Math.min(o,c)||time>now+10000)throw Error('Invalid exchange candle');
 map.set(time,{time,openTime:new Date(time).toISOString(),open:o,high:h,low:l,close:c,volume:v,isOpen:time+step>now});}
 const bars=[...map.values()].sort((a,b)=>a.time-b.time); // Kraken last bar is always uncommitted.
 bars.at(-1).isOpen=true;
 if(bars.filter(b=>!b.isOpen).length<2)throw Error('Not enough closed exchange candles');return {bars};
}

const fiat=new Set(['USD','EUR','GBP','JPY','CHF','CAD','AUD','NZD','CNY','CNH','HKD','SGD','NOK','SEK','DKK','MXN','ZAR','TRY','PLN','HUF','CZK','THB','INR','ILS','KRW','TWD','BRL','AED','SAR','RUB']);
const aliases={XBT:'BTC',XDG:'DOGE'};
export function cryptoCatalog(payload){const out=new Map();for(const [key,row] of Object.entries(result(payload))){if(row?.status!=='online'||typeof row.wsname!=='string'||key.includes('.'))continue;const parts=row.wsname.split('/').map(v=>aliases[v]||v);if(parts.length!==2||!parts.every(v=>/^[A-Z0-9]{2,16}$/.test(v))||fiat.has(parts[0])||!fiat.has(parts[1])&&!['USDT','USDC','BTC','ETH'].includes(parts[1]))continue;const name=parts.join('');if(!out.has(name))out.set(name,{name,type:'Crypto',description:parts.join('/'),pair:key,marketDataSource:'Kraken spot',venue:'kraken'});}return [...out.values()];}
export function forexCatalog(payload){if(!Array.isArray(payload))throw Error('Invalid forex catalog');const out=new Map();for(const row of payload){const name=String(row?.name||'').toUpperCase();if(String(row?.type).toLowerCase()!=='forex'||!/^([A-Z]{3})([A-Z]{3})$/.test(name)||!fiat.has(name.slice(0,3))||!fiat.has(name.slice(3)))continue;out.set(name,{name,type:'Forex',description:name.slice(0,3)+'/'+name.slice(3),pair:name,marketDataSource:'biquote FX',venue:'forex'});}return [...out.values()];}
export function parseForexQuote(row,symbol,now=Date.now()){if(row?.symbol!==symbol)throw Error('Forex quote symbol mismatch');const bid=Number(row.bid),ask=Number(row.ask),last=Number(row.last)||((bid+ask)/2),t=Date.parse(row.time||row.timestamp);if(![bid,ask,last].every(feedPositive)||ask<bid||!Number.isFinite(t)||t>now+10000)throw Error('Invalid FX quote');const age=Math.max(0,(now-t)/1000);return {bid,ask,last,mid:(bid+ask)/2,timestamp:new Date(t).toISOString(),quoteAgeSeconds:age,localReceivedAt:now,marketState:age>90?'stale':'open',stale:age>90,source:'biquote FX'};}
export function parseForexBars(payload,symbol,interval,now=Date.now(),minimumClosed=2){const step=minutes[interval]*60000;if(payload?.symbol!==symbol||payload.interval!==interval||!step||!Array.isArray(payload.bars))throw Error('FX candles unavailable');const out=new Map();for(const row of payload.bars){const time=Date.parse(row.openTime),[open,high,low,close]=[row.open,row.high,row.low,row.close].map(Number),volume=Number(row.volume??row.tickVolume??0);if(!Number.isFinite(time)||time>now+10000||![open,high,low,close].every(feedPositive)||high<Math.max(open,close)||low>Math.min(open,close)||!Number.isFinite(volume)||volume<0)throw Error('Invalid FX candle');out.set(time,{time,openTime:new Date(time).toISOString(),open,high,low,close,volume,isOpen:row.isOpen===true||time+step>now});}const bars=[...out.values()].sort((a,b)=>a.time-b.time);if(bars.filter(b=>!b.isOpen).length<minimumClosed)throw Error('Not enough closed FX candles');return {bars};}
