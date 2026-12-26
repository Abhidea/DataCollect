const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  createApp,
  validateSubmission,
  validateAppsScriptUrl,
  SHEET_ID,
  RECIPIENT_EMAIL,
} = require('../scripts/dev-server');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'trialapp-test-'));
}

async function startTestServer(options = {}) {
  const dataDir = options.dataDir || makeTempDir();
  const server = createApp({ ...options, dataDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    dataDir,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

test('validateSubmission accepts valid data and normalizes fields', () => {
  const res = validateSubmission({
    name: '  Aarav Sharma  ',
    gender: 'Male',
    age: '28',
    gmail: '  Aarav.Sharma@Gmail.com ',
  });

  assert.equal(res.valid, true);
  assert.deepEqual(res.data, {
    name: 'Aarav Sharma',
    gender: 'Male',
    age: 28,
    gmail: 'aarav.sharma@gmail.com',
  });
});

test('validateSubmission rejects missing/invalid fields', () => {
  const res = validateSubmission({
    name: '',
    gender: 'InvalidOption',
    age: 150,
    gmail: 'person@yahoo.com',
  });

  assert.equal(res.valid, false);
  assert.ok(res.errors.name);
  assert.ok(res.errors.gender);
  assert.ok(res.errors.age);
  assert.ok(res.errors.gmail);
});

test('validateAppsScriptUrl validates Google Apps Script exec URLs', () => {
  assert.equal(
    validateAppsScriptUrl('https://script.google.com/macros/s/AKfycbx12345_abc-DEF/exec').valid,
    true
  );
  assert.equal(
    validateAppsScriptUrl('https://script.google.com/macros/u/0/s/AKfycbx12345/exec').valid,
    true
  );
  assert.equal(
    validateAppsScriptUrl('https://script.google.com/macros/s/AKfycbx12345/dev').valid,
    false
  );
  assert.equal(validateAppsScriptUrl('http://example.com/exec').valid, false);
});

test('serves HTML form and pre-configured Apps Script metadata', async () => {
  const srv = await startTestServer();
  try {
    const htmlRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /id="name"/);
    assert.match(html, /id="gender"/);
    assert.match(html, /id="age"/);
    assert.match(html, /id="gmail"/);
    assert.match(html, /type="submit"/);

    const configRes = await fetch(`${srv.baseUrl}/api/config`);
    const config = await configRes.json();
    assert.equal(config.configured, false);
    assert.equal(config.sheetId, SHEET_ID);
    assert.equal(config.recipientEmail, RECIPIENT_EMAIL);

    const codeRes = await fetch(`${srv.baseUrl}/api/apps-script-code`);
    const code = await codeRes.text();
    assert.ok(code.includes(SHEET_ID));
    assert.ok(code.includes(RECIPIENT_EMAIL));
    assert.ok(code.includes('HtmlService.createHtmlOutput'));
    assert.ok(code.includes('function submitForm'));
  } finally {
    await srv.close();
  }
});

test('handles setup required, config saving, and end-to-end submission forwarding', async () => {
  const receivedPosts = [];
  const mockUrl = 'https://script.google.com/macros/s/AKfycbMockDeployment123/exec';

  const mockFetch = async (url, init = {}) => {
    if ((init.method || 'GET') === 'GET') {
      assert.equal(url, `${mockUrl}?format=json`);
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'Data Collector Apps Script',
          spreadsheetId: SHEET_ID,
          recipientEmail: RECIPIENT_EMAIL,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    assert.equal(url, mockUrl);

    const payload = JSON.parse(init.body);
    receivedPosts.push(payload);
    return new Response(
      JSON.stringify({
        ok: true,
        sheetRow: 2,
        emailSent: true,
        recipientEmail: RECIPIENT_EMAIL,
        timestamp: '2026-12-24T10:30:00.000Z',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const srv = await startTestServer({ fetchImpl: mockFetch });
  try {
    // Submitting before configuring returns needsSetup
    const preSubmit = await fetch(`${srv.baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Priya Nair',
        gender: 'Female',
        age: 26,
        gmail: 'priya.nair@gmail.com',
      }),
    });
    assert.equal(preSubmit.status, 400);
    const preBody = await preSubmit.json();
    assert.equal(preBody.needsSetup, true);

    // Save and test Apps Script URL
    const saveRes = await fetch(`${srv.baseUrl}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appsScriptUrl: mockUrl }),
    });
    assert.equal(saveRes.status, 200);
    const saveBody = await saveRes.json();
    assert.equal(saveBody.ok, true);

    // Submit valid form data
    const submitRes = await fetch(`${srv.baseUrl}/api/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Priya Nair',
        gender: 'Female',
        age: 26,
        gmail: 'priya.nair@gmail.com',
      }),
    });
    assert.equal(submitRes.status, 200);
    const submitBody = await submitRes.json();
    assert.equal(submitBody.ok, true);
    assert.equal(submitBody.submission.sheetRow, 2);
    assert.equal(submitBody.submission.recipientEmail, RECIPIENT_EMAIL);
    assert.equal(receivedPosts.length, 1);
    assert.deepEqual(receivedPosts[0], {
      name: 'Priya Nair',
      gender: 'Female',
      age: 26,
      gmail: 'priya.nair@gmail.com',
    });

    // Submission appears in local history
    const histRes = await fetch(`${srv.baseUrl}/api/submissions`);
    const histBody = await histRes.json();
    assert.equal(histBody.submissions.length, 1);
    assert.equal(histBody.submissions[0].name, 'Priya Nair');
  } finally {
    await srv.close();
  }
});

const configHandler = require('../api/config');
const submitHandler = require('../api/submit');
const agentApiHandler = require('../api/agent');
const { createSubmitHandler } = require('../lib/submit-handler');
const { createAgentHandler } = require('../lib/agent-handler');
const { processWithBuiltInAgent } = require('../lib/agent-engine');
const submissionsHandler = require('../api/submissions');

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end(payload) {
      this.body = payload ? JSON.parse(payload) : null;
      return this;
    },
  };
  return res;
}

test('Vercel API handlers work with raw Node ServerResponse in publicMode', async () => {
  assert.equal(typeof submitHandler, 'function');
  const prevUrl = process.env.APPS_SCRIPT_URL;
  process.env.APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbVercelTest/exec';

  try {
    const cfgRes = createMockRes();
    configHandler({ method: 'GET' }, cfgRes);
    assert.equal(cfgRes.statusCode, 200);
    assert.equal(cfgRes.body.configured, true);
    assert.equal(cfgRes.body.publicMode, true);
    assert.equal(cfgRes.body.appsScriptUrl, undefined);

    const subsRes = createMockRes();
    submissionsHandler({ method: 'GET' }, subsRes);
    assert.equal(subsRes.statusCode, 200);
    assert.deepEqual(subsRes.body.submissions, []);

    const forwarded = [];
    const handler = createSubmitHandler(async (url, init) => {
      assert.equal(url, process.env.APPS_SCRIPT_URL);
      forwarded.push(JSON.parse(init.body));
      return new Response(
        JSON.stringify({
          ok: true,
          sheetRow: 5,
          emailSent: true,
          recipientEmail: RECIPIENT_EMAIL,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const subRes = createMockRes();
    await handler(
      {
        method: 'POST',
        body: {
          name: 'Rohan Verma',
          gender: 'Male',
          age: 30,
          gmail: 'rohan.verma@gmail.com',
        },
      },
      subRes
    );

    assert.equal(subRes.statusCode, 200);
    assert.equal(subRes.body.ok, true);
    assert.equal(subRes.body.submission.sheetRow, 5);
    assert.equal(forwarded.length, 1);
  } finally {
    if (prevUrl === undefined) {
      delete process.env.APPS_SCRIPT_URL;
    } else {
      process.env.APPS_SCRIPT_URL = prevUrl;
    }
  }
});

test('returns actionable error when Apps Script responds with HTML login page', async () => {
  const mockUrl = 'https://script.google.com/macros/s/AKfycbPrivateDeploy/exec';
  const mockFetch = async () =>
    new Response('<!DOCTYPE html><html><body>accounts.google.com ServiceLogin</body></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    });

  const srv = await startTestServer({ fetchImpl: mockFetch });
  try {
    const res = await fetch(`${srv.baseUrl}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appsScriptUrl: mockUrl }),
    });
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.match(body.error, /Who has access: Anyone/i);
  } finally {
    await srv.close();
  }
});

test('agent extracts all 4 fields from a single natural message and asks to confirm', () => {
  const turn = processWithBuiltInAgent({
    message: "Hi, I'm Priya Nair, 26, female, priya.nair@gmail.com",
    collected: {},
    awaitingConfirmation: false,
  });

  assert.equal(turn.action, 'confirm');
  assert.equal(turn.awaitingConfirmation, true);
  assert.deepEqual(turn.collected, {
    name: 'Priya Nair',
    gender: 'Female',
    age: 26,
    gmail: 'priya.nair@gmail.com',
  });
  assert.ok(turn.quickReplies.includes('Confirm & Submit'));
});

test('agent guides step-by-step, validates errors, supports edits, and submits to Apps Script', async () => {
  assert.equal(typeof agentApiHandler, 'function');
  const prevUrl = process.env.APPS_SCRIPT_URL;
  process.env.APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbAgentTest/exec';

  const posted = [];
  const handler = createAgentHandler({
    fetchImpl: async (url, init) => {
      assert.equal(url, process.env.APPS_SCRIPT_URL);
      posted.push(JSON.parse(init.body));
      return new Response(
        JSON.stringify({
          ok: true,
          sheetRow: 9,
          emailSent: true,
          recipientEmail: RECIPIENT_EMAIL,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  async function send(message, state) {
    const res = createMockRes();
    await handler(
      {
        method: 'POST',
        body: {
          message,
          collected: state.collected,
          awaitingConfirmation: state.awaitingConfirmation,
        },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    return res.body;
  }

  try {
    let state = { collected: {}, awaitingConfirmation: false };

    state = await send('Aarav Mehta', state);
    assert.equal(state.collected.name, 'Aarav Mehta');
    assert.ok(state.quickReplies.includes('Male'));

    state = await send('Male', state);
    assert.equal(state.collected.gender, 'Male');

    state = await send('150', state);
    assert.equal(state.collected.age, null);
    assert.match(state.reply, /1 and 120/);

    state = await send('27', state);
    assert.equal(state.collected.age, 27);

    state = await send('aarav@yahoo.com', state);
    assert.equal(state.collected.gmail, null);
    assert.match(state.reply, /gmail\.com/i);

    state = await send('aarav.mehta@gmail.com', state);
    assert.equal(state.awaitingConfirmation, true);
    assert.equal(state.collected.gmail, 'aarav.mehta@gmail.com');

    // Edit age before submitting
    state = await send('Edit Age to 28', state);
    assert.equal(state.collected.age, 28);
    assert.equal(state.awaitingConfirmation, true);

    // Confirm and submit
    const finalTurn = await send('Confirm & Submit', state);
    assert.equal(finalTurn.submitted, true);
    assert.equal(finalTurn.submission.sheetRow, 9);
    assert.deepEqual(finalTurn.quickReplies, []);
    assert.equal(posted.length, 1);
    assert.deepEqual(posted[0], {
      name: 'Aarav Mehta',
      gender: 'Male',
      age: 28,
      gmail: 'aarav.mehta@gmail.com',
    });

    // Submitting a second time works immediately without needing a button
    const secondConfirm = await send('Meera Rao, Female, 31, meera.rao@gmail.com', finalTurn);
    assert.equal(secondConfirm.awaitingConfirmation, true);
    const secondFinal = await send('Confirm & Submit', secondConfirm);
    assert.equal(secondFinal.submitted, true);
    assert.equal(posted.length, 2);
    assert.deepEqual(posted[1], {
      name: 'Meera Rao',
      gender: 'Female',
      age: 31,
      gmail: 'meera.rao@gmail.com',
    });
  } finally {
    if (prevUrl === undefined) {
      delete process.env.APPS_SCRIPT_URL;
    } else {
      process.env.APPS_SCRIPT_URL = prevUrl;
    }
  }
});

test('agent uses Vercel AI Gateway when AI_GATEWAY_API_KEY is set and falls back on error', async () => {
  const prevKey = process.env.AI_GATEWAY_API_KEY;
  process.env.AI_GATEWAY_API_KEY = 'test-gateway-key';

  try {
    const aiHandler = createAgentHandler({
      fetchImpl: async (url) => {
        assert.equal(url, 'https://ai-gateway.vercel.sh/v1/chat/completions');
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    reply: 'Nice to meet you, Maya! What is your gender?',
                    collected: { name: 'Maya', gender: null, age: null, gmail: null },
                    action: 'ask',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });

    const res1 = createMockRes();
    await aiHandler({ method: 'POST', body: { message: 'Hey I am Maya', collected: {} } }, res1);
    assert.equal(res1.statusCode, 200);
    assert.equal(res1.body.mode, 'ai');
    assert.equal(res1.body.collected.name, 'Maya');

    // Fallback when AI Gateway returns 500
    const fallbackHandler = createAgentHandler({
      fetchImpl: async () => new Response('gateway down', { status: 500 }),
    });
    const res2 = createMockRes();
    await fallbackHandler(
      { method: 'POST', body: { message: 'Kiran, Female, 24, kiran@gmail.com', collected: {} } },
      res2
    );
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.mode, 'built-in');
    assert.equal(res2.body.awaitingConfirmation, true);
    assert.equal(res2.body.collected.name, 'Kiran');
  } finally {
    if (prevKey === undefined) {
      delete process.env.AI_GATEWAY_API_KEY;
    } else {
      process.env.AI_GATEWAY_API_KEY = prevKey;
    }
  }
});
