const {
  RECIPIENT_EMAIL,
  validateSubmission,
  parseAppsScriptResponse,
  sendJson,
} = require('./core');
const { runAgentTurn } = require('./agent-engine');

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

function createAgentHandler(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const getAppsScriptUrl =
    options.getAppsScriptUrl || (() => (process.env.APPS_SCRIPT_URL || '').trim());
  const onSubmissionSaved = options.onSubmissionSaved || null;

  return async function handler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'Invalid JSON body.' });
    }

    try {
      const turn = await runAgentTurn(body, { fetchImpl });

      if (turn.action !== 'submit') {
        return sendJson(res, 200, {
          ok: true,
          reply: turn.reply,
          collected: turn.collected,
          missingFields: turn.missingFields,
          awaitingConfirmation: turn.awaitingConfirmation,
          submitted: false,
          quickReplies: turn.quickReplies,
          mode: turn.mode,
        });
      }

      const validation = validateSubmission(turn.collected);
      if (!validation.valid) {
        return sendJson(res, 200, {
          ok: true,
          reply: 'Some details need a quick fix before submitting. Please check your Name, Gender, Age, and Gmail.',
          collected: turn.collected,
          missingFields: turn.missingFields,
          awaitingConfirmation: false,
          submitted: false,
          quickReplies: ['Start Over'],
          mode: turn.mode,
        });
      }

      const appsScriptUrl = getAppsScriptUrl();
      if (!appsScriptUrl) {
        return sendJson(res, 200, {
          ok: true,
          reply:
            'Your details look great, but the Google Sheet connection (APPS_SCRIPT_URL) is not configured yet.',
          collected: validation.data,
          missingFields: [],
          awaitingConfirmation: true,
          submitted: false,
          needsSetup: true,
          quickReplies: ['Confirm & Submit'],
          mode: turn.mode,
        });
      }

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
      if (!parsed.ok || !parsed.data || parsed.data.ok !== true) {
        const errMsg = !parsed.ok
          ? parsed.error
          : (parsed.data && parsed.data.error) || 'Google Apps Script failed to save the submission.';
        console.error('Agent submission error:', errMsg);
        return sendJson(res, 200, {
          ok: true,
          reply: `I couldn't save your submission just now (${errMsg}). Would you like me to try again?`,
          collected: validation.data,
          missingFields: [],
          awaitingConfirmation: true,
          submitted: false,
          quickReplies: ['Confirm & Submit', 'Start Over'],
          mode: turn.mode,
        });
      }

      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        ...validation.data,
        sheetRow: parsed.data.sheetRow || null,
        emailSent: parsed.data.emailSent !== false,
        recipientEmail: parsed.data.recipientEmail || RECIPIENT_EMAIL,
        timestamp: parsed.data.timestamp || new Date().toISOString(),
      };

      if (onSubmissionSaved) {
        onSubmissionSaved(entry);
      }

      return sendJson(res, 200, {
        ok: true,
        reply: `All done, ${entry.name}! Your information has been saved to the Google Sheet and emailed to ${entry.recipientEmail}.`,
        collected: { name: null, gender: null, age: null, gmail: null },
        missingFields: ['name', 'gender', 'age', 'gmail'],
        awaitingConfirmation: false,
        submitted: true,
        submission: entry,
        quickReplies: ['Submit Another Response'],
        mode: turn.mode,
      });
    } catch (err) {
      console.error('Unexpected error in /api/agent:', err);
      return sendJson(res, 500, {
        ok: false,
        error: err && err.message ? err.message : 'Internal server error.',
      });
    }
  };
}

module.exports = { createAgentHandler };
