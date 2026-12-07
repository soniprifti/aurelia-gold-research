const id=name=>document.getElementById(name);
const svgNS='http://www.w3.org/2000/svg',reduce=matchMedia('(prefers-reduced-motion: reduce)');
const pages=['home','analyze','chart','watchlist','signals','paper'];
const panel={home:'home-page',analyze:'analyze-page',chart:'chart-page',watchlist:'watch-page',signals:'signals-page',paper:'paper-page'};
let anims=[];
export function playWorkspaceTransition(next,from){
 for(const a of anims)a.cancel();
 anims=[];
 const page=id(panel[next]),glow=id('gx-route-glow');
 if(reduce.matches||!page?.animate||!glow?.animate)return;
 const dir=pages.indexOf(next)>pages.indexOf(from)?1:-1;
 anims=[
  page.animate([{opacity:.3,transform:'translate3d('+(28*dir)+'px,10px,0) scale(.987)'},{opacity:1,transform:'none'}],{duration:390,easing:'cubic-bezier(.19,.76,.25,1)'}),
  glow.animate([{opacity:0,transform:'translateX('+(dir>0?'-110%':'420%')+')'},{opacity:.9,offset:.25},{opacity:.48,offset:.73},{opacity:0,transform:'translateX('+(dir>0?'420%':'-110%')+')'}],{duration:480,easing:'ease-in-out'})
 ];
}
const stages={
 trend:['Trend bias','Direction and EMA alignment','GraceX compares price direction with moving averages rather than treating one green or red candle as a trend.'],
 structure:['Price pattern','Support, resistance and pattern','The setup needs a structure and an entry condition, such as a close beyond a level.'],
 momentum:['Momentum & volume','Momentum and participation','Momentum and volume give context to the move. A weak or unverified check is not an entry.'],
 decision:['Entry decision','Checking scanner','A heads-up is not an entry. Open Intelligence to see the detailed checks for this market.']
};
const states={loading:'Checking scanner',offline:'Unverified',unseen:'Not checked yet',quiet:'No setup',watch:'Heads-up only',confirmed:'Confirmed signal'};
function opening(){
 const splash=id('gx-launch'),url=new URL(location.href),navigation=performance.getEntriesByType('navigation')[0];
 if(reduce.matches||document.hidden||url.searchParams.has('signal')||(url.hash&&url.hash!=='#home')||navigation?.type==='back_forward')return;
 splash.hidden=false;
 let done=false;
 const close=()=>{if(done)return;done=true;splash.hidden=true;};
 splash.addEventListener('animationend',close,{once:true});
 setTimeout(close,710);
}
export function installAnalysisUX({read,symbol,openAnalyze,navigate}){
 const root=id('gx-intelligence-home'),circuit=id('home-circuit'),tracks=id('circuit-tracks'),pulses=id('circuit-pulses');
 const history=id('gx-account-sheet'),explain=id('gx-explain-sheet');
 let routeKey='',selected=null;
 for(const key of ['trend','structure','momentum'])id('stage-value-'+key).textContent=stages[key][1];
 function refresh(){
  const current=read(),context=symbol();
  id('home-context').textContent=context+' · Scanner';
  id('stage-value-decision').textContent=states[current.state]||'Unverified';
  if(selected&&explain.open&&selected==='decision')id('gx-explain-result').textContent=context+' · '+current.reason;
 }
 function route(){
  if(root.closest('[hidden]')||document.hidden||reduce.matches){circuit.pauseAnimations?.();return;}
  circuit.unpauseAnimations?.();
  const b=root.getBoundingClientRect(),h=root.querySelector('.home-hero').getBoundingClientRect(),s=id('gracex-core').getBoundingClientRect();
  if(!b.width||!s.width)return;
  const nodes=[...root.querySelectorAll('.tile-node')].map(x=>{const n=x.getBoundingClientRect();return [n.x+n.width/2-b.x,n.y+n.height/2-b.y];});
  const x=s.x+s.width*.5-b.x,y=s.y+s.height*.5-b.y,hero=h.bottom-b.y;
  const key=[b.width,b.height,x,y,...nodes.flat()].map(Math.round).join('/');
  if(routeKey===key)return;
  routeKey=key;circuit.setAttribute('viewBox','0 0 '+b.width+' '+b.height);tracks.replaceChildren();pulses.replaceChildren();
  function add(tag,attributes,host){const e=document.createElementNS(svgNS,tag);for(const [k,v]of Object.entries(attributes))e.setAttribute(k,v);host.append(e);return e;}
  nodes.forEach(([tx,ty],i)=>{
   const edge=Math.min(b.width-5,x+13+i*7),lane=ty-14+i%2*3;
   const d=`M ${x} ${y} C ${edge} ${y+18} ${edge} ${hero-8} ${edge} ${hero+7} C ${edge} ${lane-7} ${tx} ${lane-6} ${tx} ${ty}`;
   add('path',{d},tracks);const pulse=add('g',{},pulses);
   add('circle',{r:9,fill:'url(#pulse-light)'},pulse);add('circle',{r:2.1,fill:'#ffe4c5'},pulse);
   add('animateMotion',{dur:(3.9+i*.38)+'s',begin:-i*.9+'s',repeatCount:'indefinite',path:d},pulse);
  });
 }
 id('gx-account-open').onclick=()=>history.showModal();
 for(const [button,dest,view] of [['gx-history-personal','paper','data-paper-view'],['gx-history-robot','signals','data-signal-view']]){
  id(button).onclick=()=>{history.close();navigate(dest);document.querySelector('['+view+'="history"]')?.click();};
 }
 id('gx-open-analysis').onclick=openAnalyze;
 id('gx-explain-open').onclick=()=>{explain.close();openAnalyze();};
 root.querySelectorAll('[data-analysis-stage]').forEach(b=>b.onclick=()=>{
  selected=b.dataset.analysisStage;const [title,,text]=stages[selected];
  id('gx-explain-title').textContent=title;id('gx-explain-text').textContent=text;
  id('gx-explain-result').textContent=selected==='decision'?symbol()+' · '+read().reason:'';
  explain.showModal();
 });
 window.addEventListener('gracex:scanner-status',refresh);
 window.addEventListener('hashchange',route);
 document.addEventListener('visibilitychange',route);
 reduce.addEventListener('change',route);
 if(typeof ResizeObserver==='function')new ResizeObserver(route).observe(root);
 opening();return {show(){refresh();requestAnimationFrame(route);}};
}
