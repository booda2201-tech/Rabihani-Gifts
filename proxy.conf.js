/**
 * Dev proxy: browser calls /api/* on localhost:4200
 * and webpack forwards to the staging API host.
 *
 * Backend host (confirmed reachable):
 *   http://alhendalcompany-001-site2.stempurl.com
 */
const API_HOST = 'http://alhendalcompany-001-site2.stempurl.com';

module.exports = {
  '/api': {
    target: API_HOST,
    secure: false,
    changeOrigin: true,
    logLevel: 'debug',
    // Keep /api prefix — ASP.NET routes are /api/...
    pathRewrite: {
      '^/api': '/api'
    },
    onProxyReq(proxyReq) {
      // Avoid CORS/origin mismatches when forwarding from the Angular dev server.
      proxyReq.removeHeader('origin');
      proxyReq.setHeader('host', new URL(API_HOST).host);
    },
    onProxyRes(proxyRes) {
      // Helpful when debugging from DevTools Network tab.
      proxyRes.headers['x-proxied-by'] = 'rabihani-ng-dev';
    },
    onError(err, _req, res) {
      console.error('[proxy] API proxy error:', err.message);
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
      }
      res.end(JSON.stringify({
        message: 'تعذر الوصول لسيرفر الـ API عبر الـ proxy',
        detail: err.message
      }));
    }
  }
};
