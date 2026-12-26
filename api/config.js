const {
  SHEET_ID,
  RECIPIENT_EMAIL,
  ALLOWED_GENDERS,
  sendJson,
} = require('../lib/core');

module.exports = function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
  }

  const configured = Boolean((process.env.APPS_SCRIPT_URL || '').trim());
  return sendJson(res, 200, {
    configured,
    publicMode: true,
    sheetId: SHEET_ID,
    recipientEmail: RECIPIENT_EMAIL,
    allowedGenders: ALLOWED_GENDERS,
  });
};
