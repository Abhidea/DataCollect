const { sendJson } = require('../lib/core');

module.exports = function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
  }
  return sendJson(res, 200, { ok: true, submissions: [] });
};
