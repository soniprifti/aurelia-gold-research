export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/background-health') {
      const ready = Boolean(env.DB && typeof env.DB.prepare === 'function');
      return new Response(JSON.stringify({databaseBinding: ready, monitoring: false, notifications: false}), {
        status: ready ? 200 : 503,
        headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}
      });
    }
    return env.ASSETS.fetch(request);
  }
};
