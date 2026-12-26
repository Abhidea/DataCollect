(() => {
  const tabAgent = document.getElementById('tab-agent');
  const tabForm = document.getElementById('tab-form');
  const agentPanel = document.getElementById('agent-panel');
  const formPanel = document.getElementById('form-panel');

  // Chat Agent elements
  const chatMessagesEl = document.getElementById('chat-messages');
  const quickRepliesEl = document.getElementById('quick-replies');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const chatSendBtn = document.getElementById('chat-send-btn');
  const agentResetBtn = document.getElementById('agent-reset-btn');
  const agentAlert = document.getElementById('agent-alert');

  // Classic Form elements
  const form = document.getElementById('data-form');
  const submitBtn = document.getElementById('submit-btn');
  const submitSpinner = document.getElementById('submit-spinner');
  const submitText = document.getElementById('submit-text');
  const alertBanner = document.getElementById('alert-banner');

  const connectionBtn = document.getElementById('connection-btn');
  const connectionLabel = document.getElementById('connection-label');
  const recipientEmailEl = document.getElementById('recipient-email');
  const sheetLinkEl = document.getElementById('sheet-link');
  const modalSheetLinkEl = document.getElementById('modal-sheet-link');
  const cardFooter = document.querySelector('.card-footer');

  const historySection = document.getElementById('history-section');
  const historyCount = document.getElementById('history-count');
  const historyBody = document.getElementById('history-body');

  const setupModal = document.getElementById('setup-modal');
  const closeModalBtn = document.getElementById('close-modal-btn');
  const cancelModalBtn = document.getElementById('cancel-modal-btn');
  const copyScriptBtn = document.getElementById('copy-script-btn');
  const copyFeedback = document.getElementById('copy-feedback');
  const configForm = document.getElementById('config-form');
  const appsScriptUrlInput = document.getElementById('apps-script-url');
  const configAlert = document.getElementById('config-alert');
  const saveConfigBtn = document.getElementById('save-config-btn');
  const configSpinner = document.getElementById('config-spinner');
  const saveConfigText = document.getElementById('save-config-text');

  const fields = {
    name: document.getElementById('name'),
    gender: document.getElementById('gender'),
    age: document.getElementById('age'),
    gmail: document.getElementById('gmail'),
  };

  let isConfigured = false;
  let isPublicMode = false;

  const agentState = {
    collected: { name: null, gender: null, age: null, gmail: null },
    awaitingConfirmation: false,
    history: [],
    busy: false,
  };

  function switchTab(mode) {
    const showAgent = mode === 'agent';
    tabAgent.classList.toggle('active', showAgent);
    tabAgent.setAttribute('aria-selected', String(showAgent));
    tabForm.classList.toggle('active', !showAgent);
    tabForm.setAttribute('aria-selected', String(!showAgent));
    agentPanel.classList.toggle('hidden', !showAgent);
    formPanel.classList.toggle('hidden', showAgent);
    if (showAgent) {
      chatInput.focus();
    }
  }

  tabAgent.addEventListener('click', () => switchTab('agent'));
  tabForm.addEventListener('click', () => switchTab('form'));

  function showAlert(el, type, message, actionButton) {
    el.className = `alert alert-${type}`;
    el.textContent = '';

    const textSpan = document.createElement('span');
    textSpan.textContent = message;
    el.appendChild(textSpan);

    if (actionButton) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      btn.textContent = actionButton.label;
      btn.addEventListener('click', actionButton.onClick);
      el.appendChild(btn);
    }
  }

  function hideAlert(el) {
    el.className = 'alert hidden';
    el.textContent = '';
  }

  function clearFieldErrors() {
    for (const key of Object.keys(fields)) {
      fields[key].classList.remove('invalid');
      const errEl = document.getElementById(`error-${key}`);
      if (errEl) errEl.textContent = '';
    }
  }

  function setFieldError(key, message) {
    if (fields[key]) fields[key].classList.add('invalid');
    const errEl = document.getElementById(`error-${key}`);
    if (errEl) errEl.textContent = message;
  }

  function validateClientForm() {
    clearFieldErrors();
    const name = fields.name.value.trim();
    const gender = fields.gender.value.trim();
    const ageVal = fields.age.value.trim();
    const gmail = fields.gmail.value.trim().toLowerCase();

    let valid = true;

    if (!name) {
      setFieldError('name', 'Name is required.');
      valid = false;
    } else if (name.length > 120) {
      setFieldError('name', 'Name must be 120 characters or fewer.');
      valid = false;
    }

    if (!gender) {
      setFieldError('gender', 'Please select a gender.');
      valid = false;
    }

    const ageNum = Number(ageVal);
    if (!ageVal || !Number.isInteger(ageNum) || ageNum < 1 || ageNum > 120) {
      setFieldError('age', 'Enter a whole number between 1 and 120.');
      valid = false;
    }

    if (!gmail) {
      setFieldError('gmail', 'Gmail address is required.');
      valid = false;
    } else if (!/^[^\s@]+@(gmail|googlemail)\.com$/i.test(gmail)) {
      setFieldError('gmail', 'Enter a valid Gmail address (e.g. name@gmail.com).');
      valid = false;
    }

    return valid ? { name, gender, age: ageNum, gmail } : null;
  }

  function setConnectionUI(configured) {
    isConfigured = configured;
    if (configured) {
      connectionBtn.className = 'status-pill status-connected';
      connectionLabel.textContent = 'Google Sheet Connected';
    } else {
      connectionBtn.className = 'status-pill status-setup';
      connectionLabel.textContent = 'Connect Google Sheet';
    }
  }

  function renderSubmissions(list) {
    if (!Array.isArray(list) || list.length === 0) {
      historySection.classList.add('hidden');
      return;
    }

    historySection.classList.remove('hidden');
    historyCount.textContent = String(list.length);
    historyBody.textContent = '';

    for (const item of list.slice(0, 15)) {
      const tr = document.createElement('tr');
      const cells = [
        item.name,
        item.gender,
        String(item.age),
        item.gmail,
        item.sheetRow ? `#${item.sheetRow}` : 'Saved',
      ];
      for (const value of cells) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.appendChild(td);
      }
      historyBody.appendChild(tr);
    }
  }

  async function refreshSubmissions() {
    if (isPublicMode) return;
    try {
      const subsRes = await fetch('/api/submissions');
      if (subsRes.ok) {
        const subsData = await subsRes.json();
        renderSubmissions(subsData.submissions || []);
      }
    } catch {
      // Ignore history refresh failure
    }
  }

  // --- Chat Agent UI ---
  function updateProgressChips() {
    const labels = { name: 'Name', gender: 'Gender', age: 'Age', gmail: 'Gmail' };
    for (const key of Object.keys(labels)) {
      const chip = document.getElementById(`chip-${key}`);
      if (!chip) continue;
      const val = agentState.collected[key];
      const labelEl = chip.querySelector('.chip-label');
      if (val !== null && val !== undefined && val !== '') {
        chip.classList.add('done');
        labelEl.textContent = `${labels[key]}: ${val}`;
      } else {
        chip.classList.remove('done');
        labelEl.textContent = labels[key];
      }
    }
  }

  function appendChatMessage(role, text, variant) {
    const div = document.createElement('div');
    if (variant === 'success') {
      div.className = 'msg msg-success';
    } else {
      div.className = role === 'user' ? 'msg msg-user' : 'msg msg-assistant';
    }
    div.textContent = text;
    chatMessagesEl.appendChild(div);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
    return div;
  }

  function showTypingIndicator() {
    const div = document.createElement('div');
    div.className = 'msg msg-assistant msg-typing';
    div.id = 'typing-indicator';
    for (let i = 0; i < 3; i += 1) {
      const dot = document.createElement('span');
      dot.className = 'typing-dot';
      div.appendChild(dot);
    }
    chatMessagesEl.appendChild(div);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  function removeTypingIndicator() {
    const el = document.getElementById('typing-indicator');
    if (el) el.remove();
  }

  function renderQuickReplies(items) {
    quickRepliesEl.textContent = '';
    if (!Array.isArray(items) || items.length === 0) {
      quickRepliesEl.classList.add('hidden');
      return;
    }

    quickRepliesEl.classList.remove('hidden');
    for (const label of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        label === 'Confirm & Submit' || label === 'Submit Another Response'
          ? 'quick-reply-btn primary-chip'
          : 'quick-reply-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => {
        if (label === 'Submit Another Response') {
          resetAgentConversation();
        } else {
          sendAgentMessage(label);
        }
      });
      quickRepliesEl.appendChild(btn);
    }
  }

  function setAgentBusy(busy) {
    agentState.busy = busy;
    chatInput.disabled = busy;
    chatSendBtn.disabled = busy;
  }

  function resetAgentConversation() {
    agentState.collected = { name: null, gender: null, age: null, gmail: null };
    agentState.awaitingConfirmation = false;
    agentState.history = [];
    chatMessagesEl.textContent = '';
    hideAlert(agentAlert);
    updateProgressChips();
    renderQuickReplies([]);
    appendChatMessage(
      'assistant',
      "Hi! I'm your Data Collector assistant. Tell me your Name, Gender, Age, and Gmail — all at once or one step at a time.\n\nLet's start: what is your full name?"
    );
    chatInput.focus();
  }

  async function sendAgentMessage(rawText) {
    const text = String(rawText || '').trim();
    if (!text || agentState.busy) return;

    hideAlert(agentAlert);
    appendChatMessage('user', text);
    renderQuickReplies([]);
    chatInput.value = '';

    setAgentBusy(true);
    showTypingIndicator();

    try {
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          collected: agentState.collected,
          awaitingConfirmation: agentState.awaitingConfirmation,
          history: agentState.history.slice(-8),
        }),
      });

      const data = await res.json();
      removeTypingIndicator();

      if (!res.ok || !data.ok) {
        appendChatMessage('assistant', data.error || 'Sorry, something went wrong. Please try again.');
        return;
      }

      agentState.collected = data.collected || { name: null, gender: null, age: null, gmail: null };
      agentState.awaitingConfirmation = Boolean(data.awaitingConfirmation);
      agentState.history.push({ role: 'user', content: text });
      agentState.history.push({ role: 'assistant', content: data.reply });
      if (agentState.history.length > 16) {
        agentState.history = agentState.history.slice(-16);
      }

      updateProgressChips();
      appendChatMessage('assistant', data.reply, data.submitted ? 'success' : undefined);
      renderQuickReplies(data.quickReplies || []);

      if (data.needsSetup && !isPublicMode) {
        showAlert(agentAlert, 'warn', 'Connect your Google Sheet so submissions can be saved.', {
          label: 'Connect Google Sheet',
          onClick: openSetupModal,
        });
      }

      if (data.submitted) {
        await refreshSubmissions();
      }
    } catch {
      removeTypingIndicator();
      appendChatMessage('assistant', 'Network error while reaching the server. Please try again.');
    } finally {
      setAgentBusy(false);
      chatInput.focus();
    }
  }

  chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    sendAgentMessage(chatInput.value);
  });

  agentResetBtn.addEventListener('click', resetAgentConversation);

  // --- Setup Modal ---
  function openSetupModal() {
    hideAlert(configAlert);
    copyFeedback.textContent = '';
    setupModal.classList.remove('hidden');
    appsScriptUrlInput.focus();
  }

  function closeSetupModal() {
    setupModal.classList.add('hidden');
  }

  async function loadInitialState() {
    resetAgentConversation();

    try {
      const [configRes, subsRes] = await Promise.all([
        fetch('/api/config'),
        fetch('/api/submissions'),
      ]);

      if (configRes.ok) {
        const config = await configRes.json();
        isPublicMode = Boolean(config.publicMode);
        setConnectionUI(Boolean(config.configured));

        if (isPublicMode) {
          connectionBtn.classList.add('hidden');
          if (cardFooter) cardFooter.classList.add('hidden');
          if (!config.configured) {
            const msg = 'This form is not connected yet. Set APPS_SCRIPT_URL in Vercel Environment Variables and redeploy.';
            showAlert(alertBanner, 'warn', msg);
            showAlert(agentAlert, 'warn', msg);
          }
        } else {
          if (config.appsScriptUrl) {
            appsScriptUrlInput.value = config.appsScriptUrl;
          }
          if (config.recipientEmail) {
            recipientEmailEl.textContent = config.recipientEmail;
          }
          if (config.sheetUrl) {
            sheetLinkEl.href = config.sheetUrl;
            modalSheetLinkEl.href = config.sheetUrl;
          }
          if (!config.configured) {
            const msg = 'Finish the 1-minute Google Apps Script connection so submissions update your Sheet and send emails.';
            showAlert(alertBanner, 'warn', msg, { label: 'Connect Now', onClick: openSetupModal });
            showAlert(agentAlert, 'warn', msg, { label: 'Connect Now', onClick: openSetupModal });
          }
        }
      }

      if (subsRes.ok) {
        const subsData = await subsRes.json();
        renderSubmissions(subsData.submissions || []);
      }
    } catch {
      showAlert(alertBanner, 'error', 'Could not reach the server.');
    }
  }

  for (const key of Object.keys(fields)) {
    fields[key].addEventListener('input', () => {
      fields[key].classList.remove('invalid');
      const errEl = document.getElementById(`error-${key}`);
      if (errEl) errEl.textContent = '';
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(alertBanner);

    const payload = validateClientForm();
    if (!payload) return;

    if (!isConfigured) {
      if (isPublicMode) {
        showAlert(
          alertBanner,
          'error',
          'This form is not connected yet. Set APPS_SCRIPT_URL in Vercel Environment Variables and redeploy.'
        );
      } else {
        showAlert(
          alertBanner,
          'warn',
          'Please connect your Google Sheet first before submitting.',
          { label: 'Connect Google Sheet', onClick: openSetupModal }
        );
      }
      return;
    }

    submitBtn.disabled = true;
    submitSpinner.classList.remove('hidden');
    submitText.textContent = 'Submitting...';

    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        if (data.fieldErrors) {
          for (const [k, msg] of Object.entries(data.fieldErrors)) {
            setFieldError(k, msg);
          }
        }
        if (data.needsSetup) {
          showAlert(alertBanner, 'warn', data.error, {
            label: 'Connect Google Sheet',
            onClick: openSetupModal,
          });
        } else {
          showAlert(alertBanner, 'error', data.error || 'Submission failed.');
        }
        return;
      }

      form.reset();
      clearFieldErrors();
      showAlert(
        alertBanner,
        'success',
        data.message || 'Submitted! Google Sheet updated and email sent.'
      );

      await refreshSubmissions();
    } catch {
      showAlert(alertBanner, 'error', 'Network error while submitting. Please try again.');
    } finally {
      submitBtn.disabled = false;
      submitSpinner.classList.add('hidden');
      submitText.textContent = 'Submit';
    }
  });

  connectionBtn.addEventListener('click', openSetupModal);
  closeModalBtn.addEventListener('click', closeSetupModal);
  cancelModalBtn.addEventListener('click', closeSetupModal);
  setupModal.addEventListener('click', (event) => {
    if (event.target === setupModal) closeSetupModal();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !setupModal.classList.contains('hidden')) {
      closeSetupModal();
    }
  });

  copyScriptBtn.addEventListener('click', async () => {
    copyFeedback.textContent = '';
    try {
      const res = await fetch('/api/apps-script-code');
      if (!res.ok) throw new Error('Failed to load script');
      const code = await res.text();
      await navigator.clipboard.writeText(code);
      copyFeedback.textContent = 'Copied to clipboard!';
    } catch {
      copyFeedback.textContent = 'Copy failed — open google-apps-script/Code.gs directly.';
    }
  });

  configForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(configAlert);

    const appsScriptUrl = appsScriptUrlInput.value.trim();
    if (!appsScriptUrl) {
      showAlert(configAlert, 'error', 'Please paste your Google Apps Script Web App URL.');
      return;
    }

    saveConfigBtn.disabled = true;
    configSpinner.classList.remove('hidden');
    saveConfigText.textContent = 'Testing connection...';

    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appsScriptUrl }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        showAlert(configAlert, 'error', data.error || 'Could not connect to Apps Script.');
        return;
      }

      setConnectionUI(true);
      hideAlert(alertBanner);
      hideAlert(agentAlert);
      showAlert(alertBanner, 'success', 'Connected! Ready to save entries to Google Sheets and email okabhi@gmail.com.');
      closeSetupModal();
    } catch {
      showAlert(configAlert, 'error', 'Network error while testing connection.');
    } finally {
      saveConfigBtn.disabled = false;
      configSpinner.classList.add('hidden');
      saveConfigText.textContent = 'Save & Test Connection';
    }
  });

  loadInitialState();
})();
