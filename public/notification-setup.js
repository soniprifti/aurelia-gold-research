'use strict';
(() => {
 const id = name => document.getElementById(name);
 const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const status = text => { id('status').textContent = text; };
 let values = null;
 id('generate').addEventListener('click', async () => {
   if (values) return;
   id('generate').disabled = true;
   try {
     if (!isSecureContext || !crypto.subtle) throw new Error('Secure browser required');
     const keys = await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
     const jwk = await crypto.subtle.exportKey('jwk',keys.privateKey);
     const raw = new Uint8Array(await crypto.subtle.exportKey('raw',keys.publicKey));
     if (raw.length !== 65 || raw[0] !== 4) throw new Error('Unexpected public key');
     const owner = b64(crypto.getRandomValues(new Uint8Array(32)));
     values = {owner,private:JSON.stringify(jwk),public:b64(raw)};
     id('public').value = values.public;
     id('results').hidden = false;
     status('Generated locally. Copy each value into its matching Cloudflare field. Keep this tab open.');
   } catch { values = null; id('generate').disabled = false; status('Could not generate credentials. Open this HTTPS page in Chrome or Safari.'); }
 });
 for (const name of ['owner','private','public']) {
   id('copy-'+name).addEventListener('click',async () => {
     if (!values) return;
     try { await navigator.clipboard.writeText(values[name]); status(name === 'public' ? 'Public key copied.' : 'Private value copied. Paste only into the correct Cloudflare Secret field or your password manager.'); }
     catch { const field=id(name);field.hidden=false;field.value=values[name];field.focus();field.select();status('Clipboard unavailable. Copy the selected field manually, away from screenshots or other people.'); }
   });
 }
 id('clear').addEventListener('click',()=>{
   if(!confirm('Clear this page only after saving all credentials securely? Lost private keys cannot be recovered here.'))return;
   values=null;for(const name of ['owner','private','public']){id(name).value='';if(name!=='public')id(name).hidden=true;}
   id('results').hidden=true;id('generate').disabled=false;status('Cleared from this page. Clear your clipboard separately after saving.');
 });
})();
