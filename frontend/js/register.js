/**
 * register.js – Face registration wizard (teacher-only)
 * Three-step: select student → capture frames → confirm & save
 */

(function () {
  // ── Auth gate (reuse same login pattern as dashboard) ──────────
  const overlay   = document.getElementById('loginOverlay');
  const regContent= document.getElementById('regContent');
  const btnLogin  = document.getElementById('btnLogin');
  const loginError= document.getElementById('loginError');
  const btnLogout = document.getElementById('btnLogout');

  if (API.AuthAPI.isLoggedIn()) showPage();

  btnLogin && btnLogin.addEventListener('click', async () => {
    const u = document.getElementById('loginUser').value.trim();
    const p = document.getElementById('loginPass').value;
    loginError.classList.add('hidden');
    try {
      await API.AuthAPI.login(u, p);
      showPage();
    } catch (e) {
      loginError.textContent = e.message;
      loginError.classList.remove('hidden');
    }
  });

  document.getElementById('loginPass') &&
  document.getElementById('loginPass').addEventListener('keydown', e => {
    if (e.key === 'Enter') btnLogin.click();
  });

  btnLogout && btnLogout.addEventListener('click', () => {
    API.AuthAPI.logout();
    overlay.classList.remove('hidden');
    regContent.classList.add('hidden');
  });

  async function showPage() {
    overlay.classList.add('hidden');
    regContent.classList.remove('hidden');
    await loadStudents();
  }

  // ── Step elements ──────────────────────────────────────────────
  const steps   = [1,2,3].map(n => document.getElementById('step' + n));
  const contents= [1,2,3].map(n => document.getElementById('stepContent' + n));

  function goToStep(n) {
    steps.forEach((s,i) => s.classList.toggle('active', i === n-1));
    contents.forEach((c,i) => c.classList.toggle('hidden', i !== n-1));
  }

  // ── Step 1: Student selection ──────────────────────────────────
  const studentSelect  = document.getElementById('studentSelect');
  const studentPreview = document.getElementById('studentPreview');
  const btnToStep2     = document.getElementById('btnToStep2');

  async function loadStudents() {
    try {
      const list = await API.StudentsAPI.list();
      const active = list.filter(s => s.is_active);
      studentSelect.innerHTML = active.length
        ? '<option value="">Select a student…</option>' +
          active.map(s => `<option value="${esc(s.id)}">${esc(s.id)} – ${esc(s.name)} (${esc(s.class_name)})</option>`).join('')
        : '<option value="">No active students found.</option>';
    } catch (e) {
      studentSelect.innerHTML = '<option value="">Error loading students.</option>';
    }
  }

  studentSelect.addEventListener('change', () => {
    const val = studentSelect.value;
    btnToStep2.disabled = !val;
    if (val) {
      studentPreview.style.display = 'block';
      const opt = studentSelect.selectedOptions[0];
      studentPreview.textContent = `Selected: ${opt.text}`;
    } else {
      studentPreview.style.display = 'none';
    }
  });

  btnToStep2.addEventListener('click', async () => {
    goToStep(2);
    await startRegCamera();
  });

  // ── Step 2: Capture frames ─────────────────────────────────────
  const regVideo     = document.getElementById('regVideo');
  const regOverlay   = document.getElementById('regOverlay');
  const btnCapture   = document.getElementById('btnCapture');
  const btnClear     = document.getElementById('btnClearCaptures');
  const framesPreview= document.getElementById('framesPreview');
  const captureCount = document.getElementById('captureCount');
  const btnToStep3   = document.getElementById('btnToStep3');
  const btnBack1     = document.getElementById('btnBackStep1');

  const MAX_FRAMES = 8;
  let capturedFrames = [];

  async function startRegCamera() {
    try { await Camera.start(regVideo); }
    catch (e) { alert('Camera access required for registration.'); }
  }

  btnCapture.addEventListener('click', () => {
    if (capturedFrames.length >= MAX_FRAMES) return;
    const b64 = Camera.captureFrame(regVideo);
    capturedFrames.push(b64);
    updateCaptureUI();

    // Flash overlay
    Camera.drawBox(regOverlay, regVideo, {
      x: regVideo.videoWidth * 0.2,
      y: regVideo.videoHeight * 0.1,
      w: regVideo.videoWidth * 0.6,
      h: regVideo.videoHeight * 0.8,
    }, '#39ff6e');
    setTimeout(() => Camera.drawBox(regOverlay, regVideo, null), 300);
  });

  btnClear.addEventListener('click', () => {
    capturedFrames = [];
    updateCaptureUI();
  });

  function updateCaptureUI() {
    captureCount.textContent = capturedFrames.length;
    btnToStep3.disabled = capturedFrames.length < 1;
    framesPreview.innerHTML = capturedFrames.map((f, i) =>
      `<img class="frame-thumb" src="${f}" alt="Frame ${i+1}" />`
    ).join('');
  }

  btnToStep3.addEventListener('click', () => {
    Camera.stop();
    goToStep(3);
    showConfirm();
  });

  btnBack1.addEventListener('click', () => {
    Camera.stop();
    goToStep(1);
  });

  // ── Step 3: Confirm ────────────────────────────────────────────
  const confirmCard   = document.getElementById('confirmCard');
  const confirmStatus = document.getElementById('confirmStatus');
  const btnSaveReg    = document.getElementById('btnSaveReg');
  const btnBack2      = document.getElementById('btnBackStep2');

  function showConfirm() {
    const sid  = studentSelect.value;
    const sopt = studentSelect.selectedOptions[0];
    confirmCard.innerHTML = `
      <p><strong>Student:</strong> ${esc(sopt ? sopt.text : sid)}</p>
      <p><strong>Frames captured:</strong> ${capturedFrames.length}</p>
      <p style="margin-top:.5rem;color:var(--text-dim);font-size:.85rem">
        The system will compute and store a secure face embedding for this student.
        Raw images are not saved on the server.
      </p>
    `;
    confirmStatus.classList.add('hidden');
  }

  btnSaveReg.addEventListener('click', async () => {
    btnSaveReg.disabled = true;
    confirmStatus.className = 'confirm-status';
    confirmStatus.textContent = 'Registering face… please wait.';
    confirmStatus.classList.remove('hidden');

    try {
      const sid = studentSelect.value;
      const res = await API.FaceAPI.register(sid, capturedFrames);
      confirmStatus.className = 'confirm-status success';
      confirmStatus.textContent = `✓ ${res.message} (${res.frames_used} frames used)`;
      // Reset for next registration
      capturedFrames = [];
      setTimeout(() => {
        goToStep(1);
        confirmStatus.classList.add('hidden');
      }, 3000);
    } catch (e) {
      confirmStatus.className = 'confirm-status error';
      confirmStatus.textContent = `✕ ${e.message}`;
    } finally {
      btnSaveReg.disabled = false;
    }
  });

  btnBack2.addEventListener('click', async () => {
    goToStep(2);
    await startRegCamera();
  });

  // ── XSS-safe escape ───────────────────────────────────────────
  function esc(str) {
    const d = document.createElement('div');
    d.appendChild(document.createTextNode(String(str ?? '')));
    return d.innerHTML;
  }

  goToStep(1);
})();
