const {
  RECIPIENT_EMAIL,
  validateSubmission,
  parseAppsScriptResponse,
} = require('../lib/core');

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body || '{}');
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return JSON.parse(raw || '{}');
}

function createSubmitHandler(fetchImpl = globalThis.fetch) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ ok: false, error: 'Method not allowed.' });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
    }

    const validation = validateSubmission(body);
    if (!validation.valid) {
      return res.status(400).json({
        ok: false,
        error: 'Please correct the highlighted fields.',
        fieldErrors: validation.errors,
      });
    }

    const appsScriptUrl = (process.env.APPS_SCRIPT_URL || '').trim();
    if (!appsScriptUrl) {
      return res.status(503).json({
        ok: false,
        error:
          'Server is missing the APPS_SCRIPT_URL environment variable. Add it in Vercel Project Settings -> Environment Variables and redeploy.',
      });
    }

    try {
      const response = await fetchImpl(appsScriptUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(validation.data),
      });

      const parsed = await parseAppsScriptResponse(response);
      if (!parsed.ok) {
        return res.status(502).json({ ok: false, error: parsed.error });
      }

      if (!parsed.data || parsed.data.ok !== true) {
        return res.status(502).json({
          ok: false,
          error:
            (parsed.data && parsed.data.error) ||
            'Google Apps Script failed to save the submission.',
        });
      }

      const recipientEmail = parsed.data.recipientEmail || RECIPIENT_EMAIL;
      const sheetRow = parsed.data.sheetRow || null;

      return res.status(200).json({
        ok: true,
        message: 'Thank you! Your information has been submitted successfully.',
        submission: {
          ...validation.data,
          sheetRow,
          emailSent: parsed.data.emailSent !== false,
          recipientEmail,
          timestamp: parsed.data.timestamp || new Date().toISOString(),
        },
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err && err.message ? err.message : 'Internal server error.',
      });
    }
  };
}

const defaultHandler = createSubmitHandler();
defaultHandler.createSubmitHandler = createSubmitHandler;

module.exports = defaultHandler;
