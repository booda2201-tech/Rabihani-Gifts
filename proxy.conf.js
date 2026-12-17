/**
 * Dev proxies. Both paths hit the live API:
 *   https://api.rabahni.com
 * The stempurl staging site currently fails to start (HTTP 500.30)
 * and does not allow https://rabahni.com in CORS.
 */
const API_HOST = 'https://api.rabahni.com';
const GIFTS_HOST = 'https://api.rabahni.com';

function attachProxyHelpers(proxyRes, label) {
  proxyRes.headers['x-proxied-by'] = label;
}

function proxyErrorHandler(label) {
  return (err, _req, res) => {
    console.error(`[proxy:${label}]`, err.message);
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
    }
    res.end(JSON.stringify({
      message: 'تعذر الوصول لسيرفر الـ API عبر الـ proxy',
      detail: err.message
    }));
  };
}

module.exports = {
  '/api': {
    target: API_HOST,
    secure: true,
    changeOrigin: true,
    logLevel: 'debug',
    pathRewrite: {
      '^/api': '/api'
    },
    onProxyReq(proxyReq) {
      proxyReq.removeHeader('origin');
      proxyReq.setHeader('host', new URL(API_HOST).host);
    },
    onProxyRes(proxyRes) {
      attachProxyHelpers(proxyRes, 'rabihani-ng-dev');
    },
    onError: proxyErrorHandler('api')
  },
  '/gift-api': {
    target: GIFTS_HOST,
    secure: true,
    changeOrigin: true,
    logLevel: 'debug',
    pathRewrite: {
      '^/gift-api': '/api'
    },
    onProxyReq(proxyReq) {
      proxyReq.removeHeader('origin');
      proxyReq.setHeader('host', new URL(GIFTS_HOST).host);
    },
    onProxyRes(proxyRes) {
      attachProxyHelpers(proxyRes, 'rabihani-gifts-prod');
    },
    onError: proxyErrorHandler('gift-api')
  }
};
