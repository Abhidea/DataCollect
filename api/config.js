const {
  SHEET_ID,
  RECIPIENT_EMAIL,
  ALLOWED_GENDERS,
} = require('../lib/core');

module.exports = function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }

  const configured = Boolean((process.env.APPS_SCRIPT_URL || '').trim());
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    configured,
    publicMode: true,
    sheetId: SHEET_ID,
    recipientEmail: RECIPIENT_EMAIL,
    allowedGenders: ALLOWED_GENDERS,
  });
};
