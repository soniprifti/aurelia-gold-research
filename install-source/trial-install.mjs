import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const change=(s,a,b)=>{assert.equal(s.split(a).length,2,'Missing trial workspace anchor: '+a);return s.replace(a,()=>b);};
export function installTrial({main,bundle,version}){
 const rev=version.split('.').at(-1);
 main=change(main,'Your trading desk.','Market Overview');
 main=change(main,'id="home-workspace">Open chart','id="home-workspace">Search markets');
 main=change(main,'<section class="home-live" aria-labelledby="home-live-title">',`<section class="gx-home-markets" aria-labelledby="gx-home-markets-title"><h2 id="gx-home-markets-title">Markets</h2><p>Recent 5-minute candles · tap a market to open Chart</p><div id="gx-home-market-list"></div></section><section class="home-live" aria-labelledby="home-live-title">`);
 main=change(main,'<p class="fine" id="gx-active-watch-note"',`<details id="gx-trial"><summary>Trend Reclaim · live paper trial</summary>
 <p id="gx-trial-status" role="status">Open to check the trial.</p><p id="gx-trial-clock"></p><p>Live prices, simulated positions only. BTC, ETH and SOL. $25 planned risk; no real orders. The existing robot keeps its own strategy and history.</p>
 <h3>Official news filter</h3><p id="gx-trial-news-status"></p><ul id="gx-trial-news"></ul>
 <h3>Latest decisions</h3><ul id="gx-trial-scans"></ul><h3>Trial paper positions</h3><ul id="gx-trial-trades"></ul></details><p class="fine" id="gx-active-watch-note"`);
 main=change(main,'</head>',`<link rel="stylesheet" href="/workspace/paper-trial.css?v=${rev}"></head>`);
 main=change(main,'</body>',`<script defer src="/workspace/paper-trial-ui.js?v=${rev}"></script></body>`);
 bundle['paper-trial-ui.js']=readFileSync(new URL('./paper-trial-ui.js',import.meta.url),'utf8');
 bundle['paper-trial.css']=readFileSync(new URL('./paper-trial.css',import.meta.url),'utf8');
 let w=bundle['workspace.js'];
 w=change(w,"let defaultPage='home';try{if(storage?.getItem('gracex.home.seen.v1'))defaultPage='chart';}catch{}","const defaultPage='home';");
 w=change(w,"const chartMarket=(market,tf)=>{navigate('chart',{focus:false});selectMarket(market,tf);};","const chartMarket=(market,tf)=>{robot.closeSignalChart();navigate('chart',{focus:false});selectMarket(market,tf);};");
 w=change(w,"el('home-workspace').onclick=()=>navigate('chart');","el('home-workspace').onclick=()=>{openMarkets();el('market-search').focus();};");
 w=change(w,'const showHome=installHomeDemo();',`const showHome=installHomeDemo();
 function showHomeMarkets(){
  const host=el('gx-home-market-list');if(host.childElementCount)return;
  for(const symbol of ['BTCUSD','ETHUSD','SOLUSD','XRPUSD']){
   const b=document.createElement('button');b.type='button';decorateWatchlistRow(b,symbol);b.onclick=()=>chartMarket(symbol);host.append(b);
  }
 }`);
 w=change(w,"if(next==='home'){paintHomeSignal();showHome();}","if(next==='home'){showHomeMarkets();paintHomeSignal();showHome();}");
 bundle['workspace.js']=w;
 bundle['robot-desk.js']=change(bundle['robot-desk.js'],'return {update,selection:strip','return {closeSignalChart:signalChart.close,update,selection:strip');
 return {main,bundle};
}
