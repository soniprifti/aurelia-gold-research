(() => {
 const nav=document.querySelector('nav.gx-destinations[aria-label="Main navigation"]');
 if(!nav)return;
 const key='gracex.manager-corner.v1';
 const url=new URL(location.href),mode=url.searchParams.get('manager');
 let shown=false;
 try { shown=localStorage.getItem(key)==='show'; } catch {}
 if(mode==='show'||mode==='hide'){
  shown=mode==='show';
  try { if(shown)localStorage.setItem(key,'show');else localStorage.removeItem(key); } catch {}
  url.searchParams.delete('manager');
  try { history.replaceState(history.state,'',url.href); } catch {}
 }
 if(!shown)return;
 const link=document.createElement('a');
 link.className='gx-manager-link';
 link.href='https://gracex-owner-desk.longmotor32.chatgpt.site/';
 link.target='_blank';link.rel='noopener noreferrer';
 link.setAttribute('aria-label','Manager (opens in a new tab)');
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','19');svg.setAttribute('height','19');
 svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
 svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.6');
 svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
 const shape=document.createElementNS('http://www.w3.org/2000/svg','path');
 shape.setAttribute('d','M5 7h14v12H5zM9 7V5h6v2M5 11h14M10 11v2h4v-2');svg.append(shape);
 const label=document.createElement('span');label.textContent='Manager';
 link.append(svg,label);nav.append(link);nav.setAttribute('data-gx-manager','shown');
})();
