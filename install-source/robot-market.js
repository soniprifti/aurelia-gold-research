export function marketCheckCache({onChange=()=>{},fetcher=(...args)=>fetch(...args),now=()=>Date.now()}={}){
 const slots=new Map();
 return {
  read:symbol=>slots.get(symbol)?.scan||null,
  state:symbol=>slots.get(symbol)?.state,
  check(symbol){
   if(!/^[A-Z0-9]{3,20}$/.test(symbol))return;
   const existing=slots.get(symbol),at=now();
   if(existing&&(existing.state==='pending'||at-existing.at<60000))return;
   slots.set(symbol,{at,state:'pending',scan:existing?.scan});
   if(slots.size>32)slots.delete(slots.keys().next().value);
   void (async()=>{
    let next={at:now(),state:'failed'};
    try{
     const res=await fetcher('/api/robot/market/'+symbol,{cache:'no-store',signal:AbortSignal.timeout(7000)});
     if(res.ok){
      const data=await res.json();
      if(data.symbol===symbol&&data.scan===null)next={at:now(),state:'none'};
      else if(data.symbol===symbol&&data.scan?.symbol===symbol&&Number.isFinite(data.scan.checked_at))next={at:now(),state:'found',scan:data.scan};
     }
    }catch{}
    slots.set(symbol,next);onChange();
   })();
  }
 };
}
