export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      const backendOrigin = (env.BACKEND_URL || 'https://physiqlab-backend.onrender.com').replace(/\/+$/, '');
      const targetUrl = `${backendOrigin}${url.pathname}${url.search}`;

      const headers = new Headers(request.headers);
      headers.delete('host');
      headers.set('x-forwarded-host', url.host);
      headers.set('x-forwarded-proto', 'https');

      const init = {
        method: request.method,
        headers,
        redirect: 'manual',
      };

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = request.body;
        init.duplex = 'half';
      }

      return fetch(targetUrl, init);
    }

    return env.ASSETS.fetch(request);
  },
};
