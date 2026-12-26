const SHEET_ID = '1rq6-C0Q9EZwnH-VSBBGOqJL59u2YIlXdZi0Cwrxfqi8';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit?usp=drive_link`;
const RECIPIENT_EMAIL = 'okabhi@gmail.com';
const ALLOWED_GENDERS = ['Male', 'Female', 'Non-binary', 'Other', 'Prefer not to say'];

function validateSubmission(input) {
  const errors = {};
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: { form: 'Invalid submission payload.' } };
  }

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const gender = typeof input.gender === 'string' ? input.gender.trim() : '';
  const ageRaw = input.age;
  const gmail = typeof input.gmail === 'string' ? input.gmail.trim().toLowerCase() : '';

  if (!name) {
    errors.name = 'Name is required.';
  } else if (name.length > 120) {
    errors.name = 'Name must be 120 characters or fewer.';
  }

  if (!gender) {
    errors.gender = 'Please select a gender.';
  } else if (!ALLOWED_GENDERS.includes(gender)) {
    errors.gender = 'Please select a valid gender option.';
  }

  const ageNumber =
    typeof ageRaw === 'number'
      ? ageRaw
      : typeof ageRaw === 'string' && ageRaw.trim() !== ''
        ? Number(ageRaw.trim())
        : NaN;

  if (!Number.isInteger(ageNumber) || ageNumber < 1 || ageNumber > 120) {
    errors.age = 'Age must be a whole number between 1 and 120.';
  }

  if (!gmail) {
    errors.gmail = 'Gmail address is required.';
  } else if (!/^[^\s@]+@(gmail|googlemail)\.com$/i.test(gmail)) {
    errors.gmail = 'Please enter a valid Gmail address (e.g. name@gmail.com).';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: { name, gender, age: ageNumber, gmail },
  };
}

function validateAppsScriptUrl(urlString) {
  if (typeof urlString !== 'string' || !urlString.trim()) {
    return { valid: false, error: 'Google Apps Script Web App URL is required.' };
  }
  const trimmed = urlString.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Please enter a valid HTTPS URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Apps Script Web App URL must use https://.' };
  }

  const isGoogleScript =
    parsed.hostname === 'script.google.com' &&
    /^\/macros\/(u\/\d+\/)?s\/[A-Za-z0-9_-]+\/exec$/.test(parsed.pathname);

  if (!isGoogleScript) {
    return {
      valid: false,
      error:
        'URL should look like https://script.google.com/macros/s/.../exec (from Deploy -> Web app).',
    };
  }

  return { valid: true, url: trimmed };
}

async function parseAppsScriptResponse(response) {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text);
    return { ok: true, data: parsed };
  } catch {
    const looksLikeGoogleAuth =
      text.includes('accounts.google.com') ||
      text.includes('ServiceLogin') ||
      text.includes('<!DOCTYPE html');
    if (looksLikeGoogleAuth) {
      return {
        ok: false,
        error:
          'Google Apps Script returned an HTML page instead of JSON. Make sure the Web App is deployed with "Who has access: Anyone" and you used the /exec URL.',
      };
    }
    return {
      ok: false,
      error: `Unexpected response from Google Apps Script (HTTP ${response.status}).`,
    };
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

module.exports = {
  SHEET_ID,
  SHEET_URL,
  RECIPIENT_EMAIL,
  ALLOWED_GENDERS,
  validateSubmission,
  validateAppsScriptUrl,
  parseAppsScriptResponse,
  sendJson,
};
