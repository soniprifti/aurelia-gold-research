const KEY='gracex.motion.v1';
export function installDeskPreferences({doc,navigate,storage,desk}){
 const el=id=>doc.getElementById(id);
 const settings=el('gx-settings-sheet'),account=el('gx-account-sheet'),motion=el('gx-motion'),status=el('gx-pref-status');
 const paperSwitch=el('gx-paper-privacy'),chartRoom=el('chart-space'),roomSwitch=el('gx-chart-room');
 const getMotion=()=>{try{return storage?.getItem(KEY)==='reduced'?'reduced':'system';}catch{return 'system';}};
 function applyMotion(){const value=getMotion();motion.value=value;if(value==='reduced')doc.documentElement.dataset.gxMotion='reduced';else delete doc.documentElement.dataset.gxMotion;}
 function sync(){paperSwitch.checked=desk.paperPrivacy();roomSwitch.checked=chartRoom.getAttribute('aria-pressed')==='true';}
 applyMotion();
 motion.addEventListener('change',()=>{try{if(!storage)throw Error();storage.setItem(KEY,motion.value==='reduced'?'reduced':'system');applyMotion();status.hidden=true;}catch{applyMotion();status.textContent='This browser could not save your motion setting.';status.hidden=false;}});
 el('gx-settings-open').addEventListener('click',()=>{sync();if(!settings.open)settings.showModal();});
 el('paper-open').addEventListener('click',()=>{if(account.open)account.close();});
 el('gx-paper-back').addEventListener('click',()=>{if(!account.open)account.showModal();});
 el('gx-settings-watch').addEventListener('click',()=>{settings.close();navigate('watchlist');});
 paperSwitch.addEventListener('change',()=>{desk.setPaperPrivacy(paperSwitch.checked);sync();});
 roomSwitch.addEventListener('change',()=>{if(roomSwitch.checked!==(chartRoom.getAttribute('aria-pressed')==='true'))chartRoom.click();sync();});
}
