const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export async function credentialsReady(env) {
  try {
    if (typeof env.OWNER_CODE !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(env.OWNER_CODE)) return false;
    if (typeof env.VAPID_PUBLIC_KEY !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(env.VAPID_PUBLIC_KEY)) return false;
    if (typeof env.VAPID_PRIVATE_JWK !== 'string' || env.VAPID_PRIVATE_JWK.length > 2048) return false;
    const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !['x','y','d'].every(k => typeof jwk[k] === 'string' && /^[A-Za-z0-9_-]{43}$/.test(jwk[k]))) return false;
    const algorithm = {name:'ECDSA',namedCurve:'P-256'};
    const privateKey = await crypto.subtle.importKey('jwk',jwk,algorithm,false,['sign']);
    const publicKey = await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y},algorithm,true,['verify']);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw',publicKey));
    if (b64(raw) !== env.VAPID_PUBLIC_KEY) return false;
    const message = new TextEncoder().encode('GRACEX local credential verification');
    const signature = await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,message);
    return await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,signature,message);
  } catch { return false; }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/background-health') {
      const ready = Boolean(env.DB && typeof env.DB.prepare === 'function');
      return new Response(JSON.stringify({databaseBinding: ready, credentialsReady: await credentialsReady(env), monitoring: false, notifications: false}), {
        status: ready ? 200 : 503,
        headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}
      });
    }
    return env.ASSETS.fetch(request);
  }
};
