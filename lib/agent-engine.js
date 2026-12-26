const {
  ALLOWED_GENDERS,
  RECIPIENT_EMAIL,
  validateSubmission,
} = require('./core');

const FIELD_ORDER = ['name', 'gender', 'age', 'gmail'];

const GENDER_PATTERNS = [
  { value: 'Prefer not to say', regex: /\b(prefer\s+not\s+to\s+say|rather\s+not\s+say|not\s+saying|skip\s+gender|decline)\b/i },
  { value: 'Non-binary', regex: /\b(non[\s-]?binary|enby|genderqueer|nb)\b/i },
  { value: 'Female', regex: /\b(female|woman|girl|lady|she\/her)\b/i },
  { value: 'Male', regex: /\b(male|man|boy|gentleman|he\/him)\b/i },
  { value: 'Other', regex: /\bother\b/i },
];

const CONFIRM_REGEX = /^(yes|yeah|yep|yup|sure|ok|okay|confirm|confirm\s*&?\s*submit|submit|send|go\s+ahead|looks\s+good|correct|all\s+good|proceed|do\s+it)[!. ]*$/i;
const RESET_REGEX = /\b(start\s+over|restart|reset|clear\s+all|new\s+form)\b/i;

function normalizeCollected(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const result = { name: null, gender: null, age: null, gmail: null };

  if (typeof src.name === 'string' && src.name.trim()) {
    result.name = src.name.trim().slice(0, 120);
  }
  if (typeof src.gender === 'string' && ALLOWED_GENDERS.includes(src.gender.trim())) {
    result.gender = src.gender.trim();
  }
  if (src.age !== null && src.age !== undefined && src.age !== '') {
    const num = Number(src.age);
    if (Number.isInteger(num) && num >= 1 && num <= 120) {
      result.age = num;
    }
  }
  if (typeof src.gmail === 'string' && /^[^\s@]+@(gmail|googlemail)\.com$/i.test(src.gmail.trim())) {
    result.gmail = src.gmail.trim().toLowerCase();
  }

  return result;
}

function getMissingFields(collected) {
  return FIELD_ORDER.filter((field) => collected[field] === null || collected[field] === '');
}

function detectEditRequest(text) {
  const lower = text.trim().toLowerCase();
  const editMatch = lower.match(/^(?:edit|change|update|fix|redo)\s+(name|gender|age|gmail|email)\b/i);
  if (!editMatch) return null;
  const rawField = editMatch[1].toLowerCase();
  const field = rawField === 'email' ? 'gmail' : rawField;
  const remainder = text.trim().slice(editMatch[0].length).replace(/^\s*(to|is|:|=)\s*/i, '').trim();
  return { field, remainder };
}

function extractGender(text, expectGender) {
  for (const entry of GENDER_PATTERNS) {
    const match = text.match(entry.regex);
    if (match) {
      return { value: entry.value, matchedText: match[0] };
    }
  }
  if (expectGender) {
    const short = text.trim().toLowerCase();
    if (short === 'm') return { value: 'Male', matchedText: text.trim() };
    if (short === 'f') return { value: 'Female', matchedText: text.trim() };
  }
  const labeledShort = text.match(/\bgender\s*(?:is|:|=)?\s*(m|f)\b/i);
  if (labeledShort) {
    return {
      value: labeledShort[1].toLowerCase() === 'm' ? 'Male' : 'Female',
      matchedText: labeledShort[0],
    };
  }
  return null;
}

function extractEmail(text) {
  const match = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (!match) return null;
  const email = match[0].toLowerCase();
  if (/^[^\s@]+@(gmail|googlemail)\.com$/i.test(email)) {
    return { valid: true, value: email, matchedText: match[0] };
  }
  return {
    valid: false,
    value: email,
    matchedText: match[0],
    error: `"${email}" isn't a Gmail address. Please share a valid @gmail.com address.`,
  };
}

function extractAge(text, expectAge) {
  // Labeled age: "age 27", "age: 27", "27 years old", "27 yrs", "27yo", "i'm 27", "i am 27"
  const labeledPatterns = [
    /\bage\s*(?:is|:|=)?\s*(-?\d+(?:\.\d+)?)\b/i,
    /\b(-?\d+(?:\.\d+)?)\s*(?:years?\s*old|yrs?\s*old|yrs|yo|y\/o)\b/i,
    /\b(?:i'?m|i\s+am)\s+(-?\d+(?:\.\d+)?)\b/i,
  ];

  for (const regex of labeledPatterns) {
    const m = text.match(regex);
    if (m) {
      return validateAgeToken(m[1], m[0]);
    }
  }

  // Standalone number when expecting age or comma/space-delimited age in multi-field input
  if (expectAge) {
    const trimmed = text.trim();
    const numMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)$/);
    if (numMatch) {
      return validateAgeToken(numMatch[1], numMatch[0]);
    }
  }

  // Standalone 1-3 digit token surrounded by separators (not part of email)
  const withoutEmails = text.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, ' ');
  const tokenMatch = withoutEmails.match(/(?:^|[\s,;/-])(\d{1,3})(?=$|[\s,;/-])/);
  if (tokenMatch) {
    return validateAgeToken(tokenMatch[1], tokenMatch[1]);
  }

  return null;
}

function validateAgeToken(rawNum, matchedText) {
  const num = Number(rawNum);
  if (!Number.isInteger(num) || num < 1 || num > 120) {
    return {
      valid: false,
      matchedText,
      error: 'Age needs to be a whole number between 1 and 120. How old are you?',
    };
  }
  return { valid: true, value: num, matchedText };
}

function cleanNameCandidate(raw) {
  return raw
    .replace(/^(?:hi|hello|hey|hola|namaste|greetings)[,!.\s]+/i, '')
    .replace(/^(?:my\s+name\s+is|i\s+am|i'm|im|call\s+me|this\s+is|name\s*[:=-]?)\s+/i, '')
    .replace(/\b(?:and|age|gender|gmail|email|is|am|years?\s*old|yrs?)\b.*$/i, '')
    .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function looksLikeValidName(candidate) {
  if (!candidate || candidate.length < 2 || candidate.length > 120) return false;
  if (/\d/.test(candidate)) return false;
  if (candidate.includes('@')) return false;
  if (CONFIRM_REGEX.test(candidate) || RESET_REGEX.test(candidate)) return false;
  for (const entry of GENDER_PATTERNS) {
    if (new RegExp(`^${entry.regex.source}$`, 'i').test(candidate)) return false;
  }
  return /^[A-Za-z][A-Za-z\s.'-]*$/.test(candidate);
}

function extractName(text, expectName, consumedSpans) {
  // Explicit name introduction
  const introMatch = text.match(
    /(?:my\s+name\s+is|name\s*(?:is|:|=)|call\s+me|i'?m|i\s+am)\s+([A-Za-z][A-Za-z\s.'-]{1,60}?)(?=\s*(?:,|\.|;|\band\b|\bage\b|\bgender\b|\bgmail\b|\bemail\b|\d|$))/i
  );
  if (introMatch) {
    const cleaned = cleanNameCandidate(introMatch[1]);
    if (looksLikeValidName(cleaned)) {
      return cleaned;
    }
  }

  // Strip already-extracted spans (email, gender, age) and see if a clean name remains
  let residual = text;
  for (const span of consumedSpans) {
    if (span) residual = residual.replace(span, ' ');
  }
  residual = residual
    .replace(/\b(?:age|gender|gmail|email)\s*[:=-]?\s*/gi, ' ')
    .replace(/\b(?:years?\s*old|yrs?\s*old|yrs|yo)\b/gi, ' ');

  const cleaned = cleanNameCandidate(residual);
  if (expectName && looksLikeValidName(cleaned)) {
    return cleaned;
  }

  // Even when not explicitly expecting name, if multiple fields were supplied together and a clean name remains
  if (consumedSpans.length >= 1 && looksLikeValidName(cleaned)) {
    return cleaned;
  }

  return null;
}

function promptForField(field, justCaptured) {
  const ack = justCaptured.length > 0
    ? `Got it (${justCaptured.join(', ')}). `
    : '';

  switch (field) {
    case 'name':
      return {
        reply: `${ack}What is your full name?`,
        quickReplies: [],
      };
    case 'gender':
      return {
        reply: `${ack}What is your gender? You can pick an option below or type it.`,
        quickReplies: [...ALLOWED_GENDERS],
      };
    case 'age':
      return {
        reply: `${ack}How old are you? (Please enter a whole number between 1 and 120.)`,
        quickReplies: [],
      };
    case 'gmail':
      return {
        reply: `${ack}Lastly, what is your Gmail address? (e.g. name@gmail.com)`,
        quickReplies: [],
      };
    default:
      return { reply: `${ack}Please share your details.`, quickReplies: [] };
  }
}

function buildConfirmationPrompt(collected) {
  return {
    reply:
      `Thanks, ${collected.name}! Here's what I collected:\n` +
      `• Name: ${collected.name}\n` +
      `• Gender: ${collected.gender}\n` +
      `• Age: ${collected.age}\n` +
      `• Gmail: ${collected.gmail}\n\n` +
      `Should I submit this now?`,
    quickReplies: ['Confirm & Submit', 'Edit Name', 'Edit Gender', 'Edit Age', 'Edit Gmail', 'Start Over'],
  };
}

function processWithBuiltInAgent({ message, collected: rawCollected, awaitingConfirmation }) {
  const text = String(message || '').trim();
  const collected = normalizeCollected(rawCollected);

  if (!text) {
    const missing = getMissingFields(collected);
    if (missing.length === 0) {
      const conf = buildConfirmationPrompt(collected);
      return {
        action: 'confirm',
        collected,
        missingFields: [],
        awaitingConfirmation: true,
        reply: conf.reply,
        quickReplies: conf.quickReplies,
        mode: 'built-in',
      };
    }
    const prompt = promptForField(missing[0], []);
    return {
      action: 'ask',
      collected,
      missingFields: missing,
      awaitingConfirmation: false,
      reply:
        missing.length === 4
          ? "Hi! I'm your Data Collector assistant. Tell me your Name, Gender, Age, and Gmail — all at once or one step at a time. Let's start: what's your full name?"
          : prompt.reply,
      quickReplies: prompt.quickReplies,
      mode: 'built-in',
    };
  }

  if (RESET_REGEX.test(text)) {
    const empty = { name: null, gender: null, age: null, gmail: null };
    return {
      action: 'reset',
      collected: empty,
      missingFields: [...FIELD_ORDER],
      awaitingConfirmation: false,
      reply: "No problem — let's start fresh! What is your full name?",
      quickReplies: [],
      mode: 'built-in',
    };
  }

  const editReq = detectEditRequest(text);
  if (editReq) {
    collected[editReq.field] = null;
    if (!editReq.remainder) {
      const prompt = promptForField(editReq.field, []);
      return {
        action: 'ask',
        collected,
        missingFields: getMissingFields(collected),
        awaitingConfirmation: false,
        reply: `Sure! ${prompt.reply}`,
        quickReplies: prompt.quickReplies,
        mode: 'built-in',
      };
    }
    // Fall through to extract the replacement value from editReq.remainder
  }

  const missingBefore = getMissingFields(collected);
  if (awaitingConfirmation && missingBefore.length === 0 && !editReq && CONFIRM_REGEX.test(text)) {
    return {
      action: 'submit',
      collected,
      missingFields: [],
      awaitingConfirmation: false,
      reply: 'Submitting your details now...',
      quickReplies: [],
      mode: 'built-in',
    };
  }

  const parseText = editReq ? editReq.remainder : text;
  const nextExpected = editReq ? editReq.field : missingBefore[0] || null;
  const consumedSpans = [];
  const justCaptured = [];
  const validationErrors = [];

  // 1. Extract email
  const emailRes = extractEmail(parseText);
  if (emailRes) {
    consumedSpans.push(emailRes.matchedText);
    if (emailRes.valid) {
      collected.gmail = emailRes.value;
      justCaptured.push(`Gmail: ${emailRes.value}`);
    } else {
      validationErrors.push(emailRes.error);
    }
  } else if (nextExpected === 'gmail' && !editReq) {
    validationErrors.push('Please enter a valid Gmail address (for example, alex@gmail.com).');
  }

  // 2. Extract gender
  const genderRes = extractGender(parseText, nextExpected === 'gender');
  if (genderRes) {
    consumedSpans.push(genderRes.matchedText);
    collected.gender = genderRes.value;
    justCaptured.push(`Gender: ${genderRes.value}`);
  } else if (nextExpected === 'gender' && consumedSpans.length === 0) {
    validationErrors.push(`Please choose one of: ${ALLOWED_GENDERS.join(', ')}.`);
  }

  // 3. Extract age
  const ageRes = extractAge(parseText, nextExpected === 'age');
  if (ageRes) {
    consumedSpans.push(ageRes.matchedText);
    if (ageRes.valid) {
      collected.age = ageRes.value;
      justCaptured.push(`Age: ${ageRes.value}`);
    } else {
      validationErrors.push(ageRes.error);
    }
  } else if (nextExpected === 'age' && consumedSpans.length === 0) {
    validationErrors.push('Please enter your age as a whole number between 1 and 120.');
  }

  // 4. Extract name
  const shouldTryName =
    collected.name === null ||
    nextExpected === 'name' ||
    /\b(my\s+name\s+is|call\s+me|name\s*[:=])\b/i.test(parseText);
  if (shouldTryName) {
    const nameVal = extractName(parseText, nextExpected === 'name', consumedSpans);
    if (nameVal) {
      collected.name = nameVal;
      justCaptured.push(`Name: ${nameVal}`);
    } else if (nextExpected === 'name' && consumedSpans.length === 0 && validationErrors.length === 0) {
      validationErrors.push("I didn't catch a valid name there. Please enter your full name (letters only).");
    }
  }

  const missingAfter = getMissingFields(collected);

  if (validationErrors.length > 0 && justCaptured.length === 0) {
    const targetField = nextExpected || missingAfter[0];
    return {
      action: 'ask',
      collected,
      missingFields: missingAfter,
      awaitingConfirmation: false,
      reply: validationErrors[0],
      quickReplies: targetField === 'gender' ? [...ALLOWED_GENDERS] : [],
      mode: 'built-in',
    };
  }

  if (missingAfter.length === 0) {
    const check = validateSubmission(collected);
    if (check.valid) {
      const conf = buildConfirmationPrompt(check.data);
      const prefix = validationErrors.length > 0 ? `${validationErrors[0]}\n\n` : '';
      return {
        action: 'confirm',
        collected: check.data,
        missingFields: [],
        awaitingConfirmation: true,
        reply: `${prefix}${conf.reply}`,
        quickReplies: conf.quickReplies,
        mode: 'built-in',
      };
    }
  }

  const nextField = missingAfter[0];
  const prompt = promptForField(nextField, justCaptured);
  const errorPrefix = validationErrors.length > 0 ? `${validationErrors[0]} ` : '';
  return {
    action: 'ask',
    collected,
    missingFields: missingAfter,
    awaitingConfirmation: false,
    reply: `${errorPrefix}${prompt.reply}`,
    quickReplies: prompt.quickReplies,
    mode: 'built-in',
  };
}

async function processWithAIGateway({ message, collected, awaitingConfirmation, history, fetchImpl }) {
  const apiKey = (process.env.AI_GATEWAY_API_KEY || '').trim();
  if (!apiKey) return null;

  const model = (process.env.AI_GATEWAY_MODEL || 'google/gemini-2.5-flash').trim();
  const baseCollected = normalizeCollected(collected);

  const systemPrompt = [
    'You are a friendly, concise Data Collector AI agent.',
    'Your job is to collect 4 required fields from the user: name, gender, age, gmail.',
    `Allowed gender values: ${ALLOWED_GENDERS.join(', ')}. Map informal replies (e.g., "man"->"Male", "woman"->"Female", "nb"->"Non-binary") to the closest allowed value.`,
    'Age must be a whole integer between 1 and 120.',
    'Gmail must end with @gmail.com or @googlemail.com.',
    'Extract any fields mentioned in the user message (even all 4 at once) and preserve previously collected fields unless the user updates or resets them.',
    'Once all 4 fields are valid, summarize them clearly and ask the user to confirm before submitting (action: "confirm").',
    'When awaitingConfirmation is true and the user confirms (yes/confirm/submit/looks good), set action: "submit".',
    'If the user asks to start over/reset, clear all fields and set action: "reset".',
    'Respond ONLY with a valid JSON object matching this exact schema:',
    '{"reply":"string","collected":{"name":string|null,"gender":string|null,"age":number|null,"gmail":string|null},"action":"ask"|"confirm"|"submit"|"reset"}',
    `Current collected state: ${JSON.stringify(baseCollected)}`,
    `awaitingConfirmation: ${Boolean(awaitingConfirmation)}`,
  ].join('\n');

  const safeHistory = Array.isArray(history)
    ? history
        .slice(-8)
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m) => ({ role: m.role, content: m.content.slice(0, 600) }))
    : [];

  const messages = [
    { role: 'system', content: systemPrompt },
    ...safeHistory,
    { role: 'user', content: String(message || '').slice(0, 1000) },
  ];

  const response = await fetchImpl('https://ai-gateway.vercel.sh/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages,
    }),
  });

  if (!response.ok) {
    throw new Error(`AI Gateway returned HTTP ${response.status}`);
  }

  const data = await response.json();
  const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!content) {
    throw new Error('AI Gateway returned an empty response');
  }

  const cleanJson = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const parsed = JSON.parse(cleanJson);
  const nextCollected =
    parsed.action === 'reset'
      ? { name: null, gender: null, age: null, gmail: null }
      : normalizeCollected({ ...baseCollected, ...(parsed.collected || {}) });

  const missingFields = getMissingFields(nextCollected);
  const canSubmit = missingFields.length === 0 && validateSubmission(nextCollected).valid;
  let action = parsed.action || 'ask';
  if (action === 'submit' && !canSubmit) action = 'ask';
  if (action === 'ask' && canSubmit) action = 'confirm';

  const quickReplies =
    action === 'confirm'
      ? ['Confirm & Submit', 'Edit Name', 'Edit Gender', 'Edit Age', 'Edit Gmail', 'Start Over']
      : missingFields[0] === 'gender'
        ? [...ALLOWED_GENDERS]
        : [];

  return {
    action,
    collected: nextCollected,
    missingFields,
    awaitingConfirmation: action === 'confirm',
    reply: typeof parsed.reply === 'string' && parsed.reply.trim()
      ? parsed.reply.trim()
      : action === 'confirm'
        ? buildConfirmationPrompt(nextCollected).reply
        : promptForField(missingFields[0] || 'name', []).reply,
    quickReplies,
    mode: 'ai',
  };
}

async function runAgentTurn(input, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const text = String((input && input.message) || '').trim();

  // For empty initial greeting or explicit reset, built-in is instant and deterministic
  if (text && !RESET_REGEX.test(text) && (process.env.AI_GATEWAY_API_KEY || '').trim()) {
    try {
      const aiResult = await processWithAIGateway({
        message: text,
        collected: input.collected,
        awaitingConfirmation: Boolean(input.awaitingConfirmation),
        history: input.history,
        fetchImpl,
      });
      if (aiResult) return aiResult;
    } catch (err) {
      console.error('AI Gateway fallback to built-in agent:', err && err.message ? err.message : err);
    }
  }

  return processWithBuiltInAgent({
    message: text,
    collected: input && input.collected,
    awaitingConfirmation: Boolean(input && input.awaitingConfirmation),
  });
}

module.exports = {
  runAgentTurn,
  processWithBuiltInAgent,
  normalizeCollected,
  getMissingFields,
  FIELD_ORDER,
  RECIPIENT_EMAIL,
};
