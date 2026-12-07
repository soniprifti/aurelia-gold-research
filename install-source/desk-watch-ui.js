import {marketName,marketOK} from './live-feed.js';
import {FOCUS_MAX,FOCUS_PERIOD,focusSelection,focusResultCurrent,scanFocusedMarkets} from './desk-watch-analysis.js';
const KEY='gracex.focus-watch.v1';
const utc=t=>new Date(t).toISOString().slice(11,16)+' UTC';
export function bindFocusWatch({root,storage,openMarket}){
 const by=id=>root.querySelector('#gx-focus-'+id),doc=root.ownerDocument,win=doc.defaultView;
 const button=by('run'),repeat=by('repeat'),picker=by('pick'),status=by('status'),host=by('results');
 let settings=null;
 try{const s=JSON.parse(storage?.getItem(KEY)||'null');if(s&&s.v===1&&Array.isArray(s.symbols))settings=s;}catch{}
 repeat.checked=settings?.repeat===true;
 let stars=[],selected=[],active=false,busy=false,serial=0,lastStart=-Infinity,timer=null,explicit=!!settings;
 const rows=new Map();
 const save=()=>{try{storage?.setItem(KEY,JSON.stringify({v:1,symbols:selected,repeat:repeat.checked}));}catch{}};
 const visible=()=>active&&!doc.hidden;
 function paint(){
  const has=selected.length>0;
  button.disabled=busy||!has;
  repeat.disabled=!has;
  button.textContent=busy?'Checking…':'Scan now';
  const fragment=doc.createDocumentFragment();
  for(const symbol of selected){
   const row=rows.get(symbol),li=doc.createElement('li'),top=doc.createElement('div'),label=doc.createElement('button'),badge=doc.createElement('span'),reason=doc.createElement('p');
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
  host.hidden=!has;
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
  if(busy||!selected.length||!visible())return;
  if(Date.now()-lastStart<FOCUS_PERIOD){
   status.textContent='Give the data feed '+Math.max(1,Math.ceil((FOCUS_PERIOD-Date.now()+lastStart)/1000))+'s before running another scan.';
   return;
  }
  lastStart=Date.now();const token=++serial;
  const proceed=()=>token===serial&&visible();
  busy=true;rows.clear();status.textContent='Checking '+selected.length+' starred market'+(selected.length===1?'':'s')+'…';paint();
  const count=(await scanFocusedMarkets(selected,{proceed,onResult(row){if(proceed()){rows.set(row.symbol,row);paint();}}})).length;
  if(token!==serial)return;
  busy=false;
  if(!visible())return;
  status.textContent=count?count+' market'+(count===1?'':'s')+' checked. A setup isn’t guaranteed.':'No check was completed.';
  paint();
 }
 function reconcile(){
  if(timer!==null){win.clearInterval(timer);timer=null;}
  if(!visible()){
   if(busy){busy=false;serial++;}
   return;
  }
  paint();
  if(repeat.checked&&Date.now()-lastStart>=FOCUS_PERIOD)void run();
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
   if(JSON.stringify(next)===JSON.stringify(stars)&&stars.length)return;
   stars=next;
   selected=focusSelection(explicit?(settings?.symbols??selected):stars,stars);
   settings=null;
   if(busy){serial++;busy=false;}
   for(const key of rows.keys())if(!selected.includes(key))rows.delete(key);
   paintPicker();paint();
  },
  setActive(value){active=value===true;reconcile();}
 };
}
