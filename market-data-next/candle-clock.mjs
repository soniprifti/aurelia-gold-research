// Shared UTC time boundaries; provider adapters still verify venue and interval metadata.
export const fixedMinutes=Object.freeze({'1m':1,'5m':5,'15m':15,'30m':30,'1h':60,'4h':240,'12h':720,'1d':1440,'1w':10080,'2w':20160});
const monday=Date.UTC(1970,0,5),day=86400000;
export function bucketOpen(time,interval){
 if(!Number.isSafeInteger(time))throw Error('invalid timestamp');
 if(interval==='1M'){const d=new Date(time);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1);}
 if(!Object.hasOwn(fixedMinutes,interval))throw Error('invalid interval');
 const step=fixedMinutes[interval]*60000,anchor=step>=7*day?monday:0;
 return Math.floor((time-anchor)/step)*step+anchor;
}
export function bucketEnd(time,interval){
 if(interval==='1M'){const d=new Date(time);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1);}
 if(!Object.hasOwn(fixedMinutes,interval))throw Error('invalid interval');
 return time+fixedMinutes[interval]*60000;
}
