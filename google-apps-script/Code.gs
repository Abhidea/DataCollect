/**
 * Google Apps Script backend & public hosted form for Data Collector App
 *
 * Updates Google Sheet:
 *   https://docs.google.com/spreadsheets/d/1rq6-C0Q9EZwnH-VSBBGOqJL59u2YIlXdZi0Cwrxfqi8/edit?usp=drive_link
 * Sends email notification to:
 *   okabhi@gmail.com
 *
 * Deploy as Web App:
 *   Execute as: Me
 *   Who has access: Anyone
 *
 * Once deployed, share the Web App URL (https://script.google.com/macros/s/.../exec)
 * directly with anyone to let them submit the form from any device.
 */

const SPREADSHEET_ID = '1rq6-C0Q9EZwnH-VSBBGOqJL59u2YIlXdZi0Cwrxfqi8';
const RECIPIENT_EMAIL = 'okabhi@gmail.com';
const SHEET_NAME = ''; // Leave empty to use the first sheet tab

const HEADERS = ['Timestamp', 'Name', 'Gender', 'Age', 'Gmail'];

/**
 * Serves the public shareable HTML form on GET,
 * or returns JSON health status when called with ?format=json.
 */
function doGet(e) {
  if (e && e.parameter && e.parameter.format === 'json') {
    return jsonResponse({
      ok: true,
      service: 'Data Collector Apps Script',
      spreadsheetId: SPREADSHEET_ID,
      recipientEmail: RECIPIENT_EMAIL,
    });
  }

  return HtmlService.createHtmlOutput(PUBLIC_FORM_HTML)
    .setTitle('Data Collector')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Form submission endpoint (POST) used by external/local web apps.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: 'Missing request body.' });
    }
    const payload = JSON.parse(e.postData.contents);
    return jsonResponse(submitForm(payload));
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

/**
 * Shared submission handler called by both the hosted HTML form (google.script.run)
 * and the HTTP POST endpoint (doPost).
 */
function submitForm(payload) {
  try {
    const data = payload || {};
    const name = String(data.name || '').trim();
    const gender = String(data.gender || '').trim();
    const age = Number(data.age);
    const gmail = String(data.gmail || '').trim().toLowerCase();

    if (!name || name.length > 120) {
      return { ok: false, error: 'Please provide a valid name.' };
    }
    if (!gender || gender.length > 50) {
      return { ok: false, error: 'Please select a valid gender.' };
    }
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      return { ok: false, error: 'Age must be a whole number between 1 and 120.' };
    }
    if (!/^[^\s@]+@(gmail|googlemail)\.com$/i.test(gmail)) {
      return { ok: false, error: 'Please provide a valid Gmail address (e.g. name@gmail.com).' };
    }

    const timestamp = new Date();
    const rowNumber = appendToSheet(timestamp, name, gender, age, gmail);
    sendNotificationEmail(timestamp, name, gender, age, gmail, rowNumber);

    return {
      ok: true,
      sheetRow: rowNumber,
      emailSent: true,
      recipientEmail: RECIPIENT_EMAIL,
      timestamp: timestamp.toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? err.message : String(err),
    };
  }
}

/**
 * Appends a validated submission to the target Google Sheet.
 */
function appendToSheet(timestamp, name, gender, age, gmail) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = SHEET_NAME
      ? spreadsheet.getSheetByName(SHEET_NAME)
      : spreadsheet.getSheets()[0];

    if (!sheet) {
      throw new Error('Target sheet tab not found.');
    }

    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS);
      sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    }

    sheet.appendRow([timestamp, name, gender, age, gmail]);
    return sheet.getLastRow();
  } finally {
    lock.releaseLock();
  }
}

/**
 * Sends a formatted email containing the submitted details.
 */
function sendNotificationEmail(timestamp, name, gender, age, gmail, rowNumber) {
  const formattedTime = Utilities.formatDate(
    timestamp,
    Session.getScriptTimeZone(),
    'yyyy-MM-dd HH:mm:ss z'
  );
  const sheetUrl = 'https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit';

  const subject = 'New Data Submission: ' + name;
  const plainBody = [
    'A new submission has been recorded.',
    '',
    'Name: ' + name,
    'Gender: ' + gender,
    'Age: ' + age,
    'Gmail: ' + gmail,
    'Submitted At: ' + formattedTime,
    'Sheet Row: #' + rowNumber,
    '',
    'View Google Sheet: ' + sheetUrl,
  ].join('\n');

  const htmlBody = [
    '<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1e293b;">',
    '  <h2 style="margin: 0 0 12px; color: #0f172a;">New Data Submission</h2>',
    '  <p style="margin: 0 0 16px; color: #475569;">A new entry was submitted and saved to your Google Sheet.</p>',
    '  <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">',
    '    <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0; font-weight: bold; background: #f8fafc; width: 130px;">Name</td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;">' + escapeHtml(name) + '</td></tr>',
    '    <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0; font-weight: bold; background: #f8fafc;">Gender</td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;">' + escapeHtml(gender) + '</td></tr>',
    '    <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0; font-weight: bold; background: #f8fafc;">Age</td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;">' + escapeHtml(String(age)) + '</td></tr>',
    '    <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0; font-weight: bold; background: #f8fafc;">Gmail</td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;"><a href="mailto:' + escapeHtml(gmail) + '">' + escapeHtml(gmail) + '</a></td></tr>',
    '    <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0; font-weight: bold; background: #f8fafc;">Submitted At</td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;">' + escapeHtml(formattedTime) + '</td></tr>',
    '    <tr><td style="padding: 8px 12px; border: 1px solid #e2e8f0; font-weight: bold; background: #f8fafc;">Sheet Row</td><td style="padding: 8px 12px; border: 1px solid #e2e8f0;">#' + escapeHtml(String(rowNumber)) + '</td></tr>',
    '  </table>',
    '  <p style="margin: 0;"><a href="' + sheetUrl + '" style="color: #4f46e5; text-decoration: none; font-weight: bold;">Open Google Sheet &rarr;</a></p>',
    '</div>',
  ].join('\n');

  MailApp.sendEmail({
    to: RECIPIENT_EMAIL,
    replyTo: gmail,
    subject: subject,
    body: plainBody,
    htmlBody: htmlBody,
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Optional helper: Run this once in the Apps Script editor to grant
 * Google Sheets and Mail permissions before deploying.
 */
function testAuthorizePermissions() {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  Logger.log('Connected to spreadsheet: ' + spreadsheet.getName());
  Logger.log('Remaining daily email quota: ' + MailApp.getRemainingDailyQuota());
}

/**
 * Self-contained responsive HTML form served directly at your public Web App URL.
 */
const PUBLIC_FORM_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Arial, sans-serif;
        color: #0f172a;
        background:
          radial-gradient(circle at top left, rgba(79, 70, 229, 0.08), transparent 42%),
          radial-gradient(circle at bottom right, rgba(16, 185, 129, 0.06), transparent 40%),
          #f6f7fb;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px 16px;
        line-height: 1.5;
      }
      .card {
        width: 100%;
        max-width: 500px;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        padding: 28px;
        box-shadow: 0 12px 32px -12px rgba(15, 23, 42, 0.12), 0 2px 6px rgba(15, 23, 42, 0.04);
      }
      .header { margin-bottom: 22px; }
      .header h1 { margin: 0; font-size: 1.35rem; font-weight: 700; letter-spacing: -0.02em; }
      .header p { margin: 4px 0 0; font-size: 0.9rem; color: #64748b; }
      .row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
      .field { margin-bottom: 16px; }
      label { display: block; margin-bottom: 6px; font-size: 0.875rem; font-weight: 600; }
      input, select {
        width: 100%;
        padding: 11px 13px;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        font: inherit;
        font-size: 0.95rem;
        color: #0f172a;
        background: #fff;
        transition: border-color 0.15s, box-shadow 0.15s;
      }
      input:focus, select:focus {
        outline: none;
        border-color: #4f46e5;
        box-shadow: 0 0 0 4px rgba(79, 70, 229, 0.16);
      }
      input.invalid, select.invalid { border-color: #dc2626; }
      .err { margin: 4px 0 0; min-height: 17px; font-size: 0.8rem; color: #dc2626; }
      .btn {
        width: 100%;
        margin-top: 6px;
        padding: 12px 18px;
        border: none;
        border-radius: 10px;
        background: #4f46e5;
        color: #fff;
        font: inherit;
        font-size: 0.95rem;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }
      .btn:hover:not(:disabled) { background: #4338ca; }
      .btn:disabled { opacity: 0.65; cursor: not-allowed; }
      .spinner {
        width: 16px;
        height: 16px;
        border: 2px solid rgba(255, 255, 255, 0.35);
        border-top-color: #fff;
        border-radius: 50%;
        animation: spin 0.7s linear infinite;
      }
      @keyframes spin { to { transform: rotate(360deg); } }
      .alert {
        padding: 12px 14px;
        border-radius: 10px;
        font-size: 0.88rem;
        margin-bottom: 18px;
      }
      .alert-success { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
      .alert-error { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
      .hidden { display: none !important; }
      @media (max-width: 520px) {
        .card { padding: 22px 18px; }
        .row { grid-template-columns: 1fr; gap: 0; }
      }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="header">
        <h1>Participant Information</h1>
        <p>Please fill in all 4 fields and click Submit.</p>
      </div>

      <div id="banner" class="alert hidden" role="status" aria-live="polite"></div>

      <form id="data-form" novalidate>
        <div class="field">
          <label for="name">Name</label>
          <input type="text" id="name" name="name" placeholder="Enter full name" maxlength="120" required />
          <p class="err" id="err-name"></p>
        </div>

        <div class="row">
          <div class="field">
            <label for="gender">Gender</label>
            <select id="gender" name="gender" required>
              <option value="" disabled selected>Select gender</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Non-binary">Non-binary</option>
              <option value="Other">Other</option>
              <option value="Prefer not to say">Prefer not to say</option>
            </select>
            <p class="err" id="err-gender"></p>
          </div>

          <div class="field">
            <label for="age">Age</label>
            <input type="number" id="age" name="age" min="1" max="120" step="1" inputmode="numeric" placeholder="e.g. 25" required />
            <p class="err" id="err-age"></p>
          </div>
        </div>

        <div class="field">
          <label for="gmail">Gmail</label>
          <input type="email" id="gmail" name="gmail" placeholder="yourname@gmail.com" required />
          <p class="err" id="err-gmail"></p>
        </div>

        <button type="submit" id="submit-btn" class="btn">
          <span id="spinner" class="spinner hidden"></span>
          <span id="btn-text">Submit</span>
        </button>
      </form>
    </main>

    <script>
      (function () {
        var form = document.getElementById('data-form');
        var banner = document.getElementById('banner');
        var btn = document.getElementById('submit-btn');
        var spinner = document.getElementById('spinner');
        var btnText = document.getElementById('btn-text');
        var fields = {
          name: document.getElementById('name'),
          gender: document.getElementById('gender'),
          age: document.getElementById('age'),
          gmail: document.getElementById('gmail')
        };

        function showBanner(type, msg) {
          banner.className = 'alert alert-' + type;
          banner.textContent = msg;
        }

        function clearErrors() {
          Object.keys(fields).forEach(function (k) {
            fields[k].classList.remove('invalid');
            document.getElementById('err-' + k).textContent = '';
          });
        }

        function setError(k, msg) {
          fields[k].classList.add('invalid');
          document.getElementById('err-' + k).textContent = msg;
        }

        function setLoading(loading) {
          btn.disabled = loading;
          spinner.classList.toggle('hidden', !loading);
          btnText.textContent = loading ? 'Submitting...' : 'Submit';
        }

        Object.keys(fields).forEach(function (k) {
          fields[k].addEventListener('input', function () {
            fields[k].classList.remove('invalid');
            document.getElementById('err-' + k).textContent = '';
          });
        });

        form.addEventListener('submit', function (e) {
          e.preventDefault();
          banner.className = 'alert hidden';
          clearErrors();

          var name = fields.name.value.trim();
          var gender = fields.gender.value.trim();
          var ageVal = fields.age.value.trim();
          var ageNum = Number(ageVal);
          var gmail = fields.gmail.value.trim().toLowerCase();
          var ok = true;

          if (!name || name.length > 120) { setError('name', 'Name is required.'); ok = false; }
          if (!gender) { setError('gender', 'Please select a gender.'); ok = false; }
          if (!ageVal || !Number.isInteger(ageNum) || ageNum < 1 || ageNum > 120) {
            setError('age', 'Enter a whole number between 1 and 120.');
            ok = false;
          }
          if (!/^[^\\s@]+@(gmail|googlemail)\\.com$/i.test(gmail)) {
            setError('gmail', 'Enter a valid Gmail address (e.g. name@gmail.com).');
            ok = false;
          }
          if (!ok) return;

          setLoading(true);
          google.script.run
            .withSuccessHandler(function (res) {
              setLoading(false);
              if (res && res.ok) {
                form.reset();
                showBanner('success', 'Thank you! Your information has been submitted successfully.');
              } else {
                showBanner('error', (res && res.error) || 'Submission failed. Please try again.');
              }
            })
            .withFailureHandler(function (err) {
              setLoading(false);
              showBanner('error', (err && err.message) || 'Something went wrong. Please try again.');
            })
            .submitForm({ name: name, gender: gender, age: ageNum, gmail: gmail });
        });
      })();
    </script>
  </body>
</html>`;
