const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {
  SHEET_ID,
  SHEET_URL,
  RECIPIENT_EMAIL,
  ALLOWED_GENDERS,
  validateSubmission,
  validateAppsScriptUrl,
  parseAppsScriptResponse,
  sendJson,
} = require('../lib/core');
const { createAgentHandler } = require('../lib/agent-handler');

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const APPS_SCRIPT_PATH = path.join(ROOT_DIR, 'google-apps-script', 'Code.gs');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function loadEnvFile(envPath = path.join(ROOT_DIR, '.env')) {
  if (!fs.existsSync(envPath)) return {};
  const result = {};
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) result[key] = value;
  }
  return result;
}

function createStorage(dataDir) {
  const configPath = path.join(dataDir, 'config.json');
  const submissionsPath = path.join(dataDir, 'submissions.json');

  function ensureDir() {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  function readJson(filePath, fallback) {
    try {
      if (!fs.existsSync(filePath)) return fallback;
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return fallback;
    }
  }

  function writeJson(filePath, value) {
    ensureDir();
    fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
  }

  return {
    getSavedConfig() {
      return readJson(configPath, {});
    },
    saveConfig(next) {
      writeJson(configPath, next);
    },
    getSubmissions() {
      const list = readJson(submissionsPath, []);
      return Array.isArray(list) ? list : [];
    },
    addSubmission(entry) {
      const list = this.getSubmissions();
      list.unshift(entry);
      const trimmed = list.slice(0, 100);
      writeJson(submissionsPath, trimmed);
      return trimmed;
    },
  };
}

function readRequestBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createApp(options = {}) {
  const envFromFile = loadEnvFile(options.envPath);
  const dataDir = options.dataDir || path.join(ROOT_DIR, 'data');
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const storage = createStorage(dataDir);
  const handleAgentRequest = createAgentHandler({
    fetchImpl,
    getAppsScriptUrl,
    onSubmissionSaved(entry) {
      storage.addSubmission(entry);
    },
  });

  function getAppsScriptUrl() {
    const saved = storage.getSavedConfig();
    if (saved.appsScriptUrl) return saved.appsScriptUrl;
    if (options.appsScriptUrl) return options.appsScriptUrl;
    if (process.env.APPS_SCRIPT_URL) return process.env.APPS_SCRIPT_URL;
    if (envFromFile.APPS_SCRIPT_URL) return envFromFile.APPS_SCRIPT_URL;
    return '';
  }

  async function testAppsScriptConnection(url) {
    const checkUrl = new URL(url);
    checkUrl.searchParams.set('format', 'json');
    const response = await fetchImpl(checkUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      headers: { Accept: 'application/json' },
    });
    const parsed = await parseAppsScriptResponse(response);
    if (!parsed.ok) {
      return { ok: false, error: parsed.error };
    }
    if (!parsed.data || parsed.data.ok !== true) {
      return {
        ok: false,
        error: (parsed.data && parsed.data.error) || 'Apps Script health check failed.',
      };
    }
    return { ok: true, details: parsed.data };
  }

  async function handleRequest(req, res) {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const pathname = urlObj.pathname;

    try {
      if (req.method === 'GET' && pathname === '/api/config') {
        const appsScriptUrl = getAppsScriptUrl();
        return sendJson(res, 200, {
          configured: Boolean(appsScriptUrl),
          appsScriptUrl,
          sheetId: SHEET_ID,
          sheetUrl: SHEET_URL,
          recipientEmail: RECIPIENT_EMAIL,
          allowedGenders: ALLOWED_GENDERS,
        });
      }

      if (req.method === 'POST' && pathname === '/api/config') {
        const raw = await readRequestBody(req);
        let body;
        try {
          body = JSON.parse(raw || '{}');
        } catch {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON body.' });
        }

        const check = validateAppsScriptUrl(body.appsScriptUrl);
        if (!check.valid) {
          return sendJson(res, 400, { ok: false, error: check.error });
        }

        if (body.skipTest !== true) {
          const testResult = await testAppsScriptConnection(check.url);
          if (!testResult.ok) {
            return sendJson(res, 502, {
              ok: false,
              error: testResult.error,
            });
          }
        }

        storage.saveConfig({
          appsScriptUrl: check.url,
          updatedAt: new Date().toISOString(),
        });

        return sendJson(res, 200, {
          ok: true,
          configured: true,
          appsScriptUrl: check.url,
        });
      }

      if (req.method === 'POST' && pathname === '/api/test-connection') {
        const appsScriptUrl = getAppsScriptUrl();
        if (!appsScriptUrl) {
          return sendJson(res, 400, {
            ok: false,
            error: 'No Google Apps Script Web App URL is configured yet.',
          });
        }
        const testResult = await testAppsScriptConnection(appsScriptUrl);
        if (!testResult.ok) {
          return sendJson(res, 502, { ok: false, error: testResult.error });
        }
        return sendJson(res, 200, { ok: true, details: testResult.details });
      }

      if (req.method === 'GET' && pathname === '/api/apps-script-code') {
        const code = fs.readFileSync(APPS_SCRIPT_PATH, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        return res.end(code);
      }

      if (req.method === 'GET' && pathname === '/api/submissions') {
        return sendJson(res, 200, {
          ok: true,
          submissions: storage.getSubmissions(),
        });
      }

      if (req.method === 'POST' && pathname === '/api/agent') {
        return handleAgentRequest(req, res);
      }

      if (req.method === 'POST' && pathname === '/api/submit') {
        const raw = await readRequestBody(req);
        let body;
        try {
          body = JSON.parse(raw || '{}');
        } catch {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON body.' });
        }

        const validation = validateSubmission(body);
        if (!validation.valid) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Please correct the highlighted fields.',
            fieldErrors: validation.errors,
          });
        }

        const appsScriptUrl = getAppsScriptUrl();
        if (!appsScriptUrl) {
          return sendJson(res, 400, {
            ok: false,
            needsSetup: true,
            error:
              'Google Sheet & Email connection is not configured yet. Click "Connect Google Sheet" to finish the 1-minute setup.',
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
        if (!parsed.ok) {
          return sendJson(res, 502, { ok: false, error: parsed.error });
        }

        if (!parsed.data || parsed.data.ok !== true) {
          return sendJson(res, 502, {
            ok: false,
            error:
              (parsed.data && parsed.data.error) ||
              'Google Apps Script failed to save the submission.',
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

        storage.addSubmission(entry);

        return sendJson(res, 200, {
          ok: true,
          message: `Saved to Google Sheet${entry.sheetRow ? ` (row #${entry.sheetRow})` : ''} and emailed ${entry.recipientEmail}.`,
          submission: entry,
        });
      }

      if (req.method === 'GET') {
        const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const safePath = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
        const fullPath = path.join(PUBLIC_DIR, safePath);

        if (
          fullPath.startsWith(PUBLIC_DIR) &&
          fs.existsSync(fullPath) &&
          fs.statSync(fullPath).isFile()
        ) {
          const ext = path.extname(fullPath).toLowerCase();
          const contentType = MIME_TYPES[ext] || 'application/octet-stream';
          const content = fs.readFileSync(fullPath);
          res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Length': content.length,
          });
          return res.end(content);
        }
      }

      return sendJson(res, 404, { ok: false, error: 'Not found.' });
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: err && err.message ? err.message : 'Internal server error.',
      });
    }
  }

  return http.createServer(handleRequest);
}

if (require.main === module) {
  const envFromFile = loadEnvFile();
  const port = Number(process.env.PORT || envFromFile.PORT || 3000);
  const host = process.env.HOST || envFromFile.HOST || '127.0.0.1';
  const server = createApp();

  server.listen(port, host, () => {
    console.log(`Data Collector App running at http://${host}:${port}`);
    console.log(`Target Sheet: ${SHEET_URL}`);
    console.log(`Notification Email: ${RECIPIENT_EMAIL}`);
  });
}

module.exports = {
  createApp,
  validateSubmission,
  validateAppsScriptUrl,
  SHEET_ID,
  SHEET_URL,
  RECIPIENT_EMAIL,
};
