import {marketName,marketOK} from './live-feed.js';
import {FOCUS_MAX,FOCUS_PERIOD,focusSelection,focusResultCurrent,scanFocusedMarkets} from './desk-watch-analysis.js';
export const STARTER_MARKETS=Object.freeze(['BTCUSD','ETHUSD','SOLUSD']);
const KEY='gracex.focus-watch.v1';
const utc=t=>new Date(t).toISOString().slice(11,16)+' UTC';
export function bindFocusWatch({root,storage,openMarket}){
 const by=id=>root.querySelector('#gx-focus-'+id),doc=root.ownerDocument,win=doc.defaultView;
 const button=by('run'),repeat=by('repeat'),picker=by('pick'),status=by('status'),host=by('results');
 let settings=null;
 try{const s=JSON.parse(storage?.getItem(KEY)||'null');if(s&&s.v===1&&Array.isArray(s.symbols))settings=s;}catch{}
 repeat.checked=settings?.repeat===true;
 let initialized=false,stars=[],selected=[],active=false,busy=false,serial=0,lastStart=-Infinity,timer=null,explicit=!!settings;
 const rows=new Map();
 const save=()=>{try{storage?.setItem(KEY,JSON.stringify({v:1,symbols:selected,repeat:repeat.checked}));}catch{}};
 const visible=()=>active&&!doc.hidden;
 const targets=()=>stars.length?selected:STARTER_MARKETS;
 const idle=()=>stars.length?(selected.length?'Ready to check your selected markets.':'Choose at least one starred market.'):'Try BTC, ETH and SOL without adding them to your watchlist.';
 function paint(){
  const list=targets(),has=list.length>0;
  button.disabled=busy||!has;
  repeat.disabled=!has;
  button.textContent=busy?'Checking…':stars.length?'Scan now':'Scan BTC, ETH & SOL';
  if(!stars.length&&!busy&&!rows.size)status.textContent=idle();
  const fragment=doc.createDocumentFragment();
  for(const symbol of list){
   const row=rows.get(symbol);if(!row&&!busy)continue;
   const li=doc.createElement('li'),top=doc.createElement('div'),label=doc.createElement('button'),badge=doc.createElement('span'),reason=doc.createElement('p');
   label.type='button';label.className='quiet';label.textContent=marketName(symbol);
   label.onclick=()=>openMarket(symbol);
   const current=focusResultCurrent(row);
   badge.textContent=row?(current?row.state:'Earlier check'):busy?'Checking…':'Not checked';
   badge.dataset.kind=current&&/^(BUY|SELL) setup$/.test(row.state)?row.state.split(' ')[0].toLowerCase():current&&row.state==='Unverified'?'unverified':'';
   top.append(label,badge);
   reason.textContent=row?(current?row.reason+' · Checked '+utc(row.checkedAt)+(row.closedAt?' · 5m close '+utc(row.closedAt):''):'This result is no longer current. Scan again for fresh closed candles.'):busy?'Waiting for verified candles.':'Run a focus scan to see this market’s latest check.';
   li.append(top,reason);fragment.append(li);
  }
  host.replaceChildren(fragment);
  host.hidden=!host.childElementCount;
 }
 function paintPicker(){
  const focused=picker.contains(doc.activeElement)?doc.activeElement.value:null;
  picker.replaceChildren();
  if(!stars.length){
   const note=doc.createElement('p');note.textContent='Star markets below to add them here.';picker.append(note);
  }
  for(const symbol of stars){
   const label=doc.createElement('label'),check=doc.createElement('input'),name=doc.createElement('span');
   check.type='checkbox';check.value=symbol;check.checked=selected.includes(symbol);
   check.disabled=!check.checked&&selected.length>=FOCUS_MAX;
   name.textContent=marketName(symbol);label.append(check,name);picker.append(label);
   check.onchange=()=>{
    explicit=true;
    selected=focusSelection(check.checked?[...selected,symbol]:selected.filter(x=>x!==symbol),stars);
    if(!check.checked)rows.delete(symbol);
    if(busy){serial++;busy=false;}
    save();paintPicker();paint();
    status.textContent=selected.length?selected.length+' selected. Scan when you’re ready.':'Pick up to '+FOCUS_MAX+' starred markets.';
   };
  }
  if(focused)Array.from(picker.querySelectorAll('input')).find(x=>x.value===focused)?.focus({preventScroll:true});
 }
 async function run(){
  const list=targets();if(busy||!list.length||!visible())return;
  if(Date.now()-lastStart<FOCUS_PERIOD){
   status.textContent='Give the data feed '+Math.max(1,Math.ceil((FOCUS_PERIOD-Date.now()+lastStart)/1000))+'s before running another scan.';
   return;
  }
  lastStart=Date.now();const token=++serial;
  const proceed=()=>token===serial&&visible();
  busy=true;rows.clear();status.textContent=stars.length?'Checking '+list.length+' starred market'+(list.length===1?'':'s')+'…':'Checking BTC, ETH and SOL…';paint();
  const results=await scanFocusedMarkets(list,{proceed,onResult(row){if(proceed()){rows.set(row.symbol,row);paint();}}});
  if(token!==serial)return;
  busy=false;
  if(!visible())return;
  const verified=results.filter(r=>r.state!=='Unverified'),setups=verified.filter(r=>/^(BUY|SELL) setup$/.test(r.state)).length,unverified=results.length-verified.length;
  status.textContent=results.length?(setups?setups+(setups===1?' setup found. ':' setups found. '):verified.length?'No setup in the verified checks. ':'')+(verified.length+' of '+results.length+' verified.'+(unverified?' Unverified markets did not count.':'')):'No check was completed.';
  paint();
 }
 function reconcile(){
  if(timer!==null){win.clearInterval(timer);timer=null;}
  if(!visible()){
   if(busy){busy=false;serial++;}
   return;
  }
  paint();
  if(repeat.checked&&selected.length&&Date.now()-lastStart>=FOCUS_PERIOD)void run();
  timer=win.setInterval(()=>{
   if(!visible())return;
   if(repeat.checked&&selected.length&&!busy&&Date.now()-lastStart>=FOCUS_PERIOD)void run();
   else if(!busy&&!host.contains(doc.activeElement))paint();
  },10000);
 }
 button.onclick=()=>void run();
 repeat.onchange=()=>{explicit=true;save();status.textContent=repeat.checked?'Auto-checks run only while this page is visible.':'Automatic checks off. You can still scan now.';reconcile();};
 doc.addEventListener('visibilitychange',reconcile);
 return {
  sync(favorites){
   const next=[...new Set((favorites||[]).filter(marketOK))];
   if(initialized&&JSON.stringify(next)===JSON.stringify(stars))return;
   initialized=true;
   stars=next;
   selected=focusSelection(explicit?(settings?.symbols??selected):stars,stars);
   settings=null;
   if(busy){serial++;busy=false;}
   for(const key of rows.keys())if(!targets().includes(key))rows.delete(key);
   status.textContent=idle();
   paintPicker();paint();
  },
  setActive(value){active=value===true;reconcile();}
 };
}
