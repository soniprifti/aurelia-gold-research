import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const swap=(s,a,b)=>{assert.equal(s.split(a).length,2,'Contextual trade anchor: '+a.slice(0,70));return s.replace(a,()=>b);};
export async function installContextualTrade({main,bundle,version}){
 const form=main.match(/<form id="plan-form"[^>]*>[\s\S]*?<\/form>/)?.[0];
 const risk=form?.match(/<label class="gx-risk-field">[\s\S]*?<\/label>/)?.[0];
 const direction=form?.match(/<fieldset class="ticket-direction">[\s\S]*?<\/fieldset>/)?.[0];
 const quote=form?.match(/<div class="ticket-quote">[^\n]*?<\/div>/)?.[0];
 assert.ok(form&&risk&&direction&&quote);
 let streamlined=swap(form,risk+direction+'\n'+quote,quote+'\n'+direction.replace('<span>Long</span>','<span>Buy <small>Long</small></span>').replace('<span>Short</span>','<span>Sell <small>Short</small></span>')+'\n'+risk);
 streamlined=swap(streamlined,'<span class="badge">SIMULATION</span>','<span class="gx-ticket-mode" id="gx-ticket-mode">Market</span><span class="badge">PAPER ONLY</span>');
 streamlined=swap(streamlined,'Custom entry, stop and target','Optional entry price, stop &amp; target');
 main=swap(main,form,streamlined);
 const legacy=main.match(/<a class="gx-pref-row" href="\/classic.html#journal">[\s\S]*?<\/a>/)?.[0],
  quick=main.match(/<div class="paper-quickbar" aria-label="Quick paper trading">[\s\S]*?<\/div>/)?.[0];
 assert.ok(legacy&&quick);
 main=swap(main,legacy,'');
 main=swap(main,'Older closed manual trades appear in History. The original journal is under Account.','Older saved paper trades appear in History when available on this device.');
 main=swap(main,quick,`<div class="paper-quickbar" aria-label="Quick paper trading"><button type="button" id="chart-paper-ticket" class="quiet gx-context-ticket" aria-haspopup="dialog"><svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 4v12M4 10h12"/></svg><span id="chart-paper-label">Paper trade</span></button></div>`);
 main=swap(main,'<section id="gx-signal-chart-reasons" hidden></section><p class="fine" id="gx-signal-chart-note">','<button type="button" class="quiet" id="gx-signal-chart-details">Signal details</button><button type="button" class="quiet" id="gx-signal-chart-live" hidden>Live market chart</button><section id="gx-signal-chart-reasons" hidden></section><p class="fine" id="gx-signal-chart-note">');
 main=swap(main,'</head>','<link rel="stylesheet" href="/workspace/contextual-trade.css?v='+version+'"></head>');
 bundle['contextual-trade.css']=await readFile('install-source/contextual-trade.css','utf8');
 let w=bundle['workspace.js'];
 w=swap(w,` const button=el('chart-resume-draft'),draft=resume.draft(market);
 button.hidden=!draft;
 if(draft)button.setAttribute('aria-label','Resume draft for '+marketName(market));
 else button.removeAttribute('aria-label');`,` const button=el('chart-paper-ticket'),label=el('chart-paper-label'),draft=resume.draft(market);
 label.textContent=draft?'Resume paper draft':'Paper trade';
 button.setAttribute('aria-label',(draft?'Resume paper draft for ':'Paper trade for ')+marketName(market));`);
 w=swap(w,`el('chart-resume-draft').onclick=()=>{
 const draft=resume.draft(market);
 if(draft){selectMarket(draft.market,draft.interval);desk.resumeTicket(draft);}
};`,`el('chart-paper-ticket').onclick=()=>{
 const draft=resume.draft(market);
 if(draft){selectMarket(draft.market,draft.interval);desk.resumeTicket(draft);}
 else desk.openTicket();
};`);
 bundle['workspace.js']=w;
 let paper=bundle['paper-desk.js'];
 for(const line of [" el('chart-buy-ticket').onclick=()=>openTicket(null,'long');"," el('chart-sell-ticket').onclick=()=>openTicket(null,'short');"," el('chart-paper-account').onclick=()=>{view='positions';showPaper();};"])paper=swap(paper,line+'\n','');
 paper=swap(paper," function hints(){"," function hints(){\n  el('gx-ticket-mode').textContent=awaitsPrice()?'Price trigger':'Market';");
 paper=swap(paper,"'Planned paper risk $'+money(paperRiskUsd)","'Planned paper risk $'+paperRiskUsd.toFixed(2)");
 bundle['paper-desk.js']=paper;
 let watch=bundle['desk-watch-ui.js'];
 watch=swap(watch,`   label.type='button';label.className='quiet';label.textContent=marketName(symbol);
   label.onclick=()=>openMarket(symbol);`,`   const asset=doc.createElement('strong');asset.textContent=marketName(symbol);
   label.type='button';label.className='quiet gx-focus-open-chart';label.textContent='Open chart';label.setAttribute('aria-label','Open '+marketName(symbol)+' chart');
   label.onclick=()=>openMarket(symbol,'5m');`);
 watch=swap(watch,'   top.append(label,badge);','   top.className=\'gx-focus-chart-row\';top.append(asset,badge,label);');
 bundle['desk-watch-ui.js']=watch;
 let robot=bundle['robot-desk.js'];
 robot=swap(robot,'onRegular:onRegularChart,readDetail:','onRegular:onRegularChart,onDetails:detail,onLive:openMarket,readDetail:');
 robot=swap(robot,`   row.append(head,node('p',simple(r.reason)||'Open to read the setup.'),button(r.stage==='watch'?'Open chart':'Reason & chart',()=>r.stage==='watch'?chooseWatch(r.id):detail(r)));host.append(row);`,`   const hasChart=signalSymbol(r.symbol)&&name(r.id)&&['long','short'].includes(r.side);
   const action=button(hasChart?'Open chart':'Signal details',()=>{if(r.stage==='watch'&&hasChart)chooseWatch(r.id);else if(hasChart)signalChart.show(r);else detail(r);});
   if(hasChart)action.setAttribute('aria-label','Open '+displaySymbol(r.symbol)+' signal chart');
   row.append(head,node('p',simple(r.reason)||'Open to read the setup.'),action);host.append(row);`);
 robot=swap(robot,"if(!isTest(value)&&signalSymbol(value.symbol)&&name(value.id))actions.append","if(el('gx-signal-chart').hidden&&!isTest(value)&&signalSymbol(value.symbol)&&name(value.id))actions.append");
 robot=swap(robot,"if(marketOK(value.symbol))actions.append(button('Open live chart'","if(el('gx-signal-chart').hidden&&marketOK(value.symbol))actions.append(button('Open live chart'");
 bundle['robot-desk.js']=robot;
 let panel=bundle['signal-chart-panel.js'];
 panel=swap(panel,'readTrades,onRegular})','readTrades,onRegular,onDetails,onLive})');
 panel=swap(panel,"signal.status==='history'?'Archived signal':'Confirmed signal · no fill shown'","signal.status==='history'?'Archived signal':signal.status==='unverified'||!detailVerified?'Signal status unverified':'Confirmed signal · no fill shown'");
 panel=swap(panel," const banner=get('gx-signal-chart-state'), levels=get('gx-signal-chart-levels');"," const banner=get('gx-signal-chart-state'), levels=get('gx-signal-chart-levels');\n const details=get('gx-signal-chart-details'),liveChart=get('gx-signal-chart-live');if(details)details.onclick=()=>{if(current)onDetails?.(current.signal);};\n if(liveChart)liveChart.onclick=()=>{const s=current?.signal;if(s&&marketOK(s.symbol))onLive?.(s.symbol,Object.hasOwn(intervals,s.interval)?s.interval:'5m');};");
 panel=swap(panel,"  const v=signalViewData(signal,readTrades(),{strategy});","  const v=signalViewData(signal,readTrades(),{strategy});\n  if(liveChart)liveChart.hidden=!marketOK(signal.symbol);");
 bundle['signal-chart-panel.js']=panel;
 return main;
}
