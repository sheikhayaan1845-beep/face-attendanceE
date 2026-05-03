/**
 * scan.js – Student face scan page logic
 * Manages camera, scan animation, result display, and recent log.
 */

(function () {
  const video    = document.getElementById('video');
  const overlay  = document.getElementById('overlay');
  const scanLine = document.getElementById('scanLine');
  const badge    = document.getElementById('camBadge');
  const badgeText= document.getElementById('camBadgeText');
  const badgeDot = badge.querySelector('.badge-dot');
  const btnScan  = document.getElementById('btnScan');
  const btnCam   = document.getElementById('btnCamera');

  const recentLog = document.getElementById('logList');
  let logEntries = [];
  let isScanning = false;

  // ── Boot camera ──────────────────────────────────────────────────
  async function initCamera() {
    try {
      await Camera.start(video);
      setCamBadge('READY', 'ready');
    } catch (e) {
      setCamBadge('NO CAMERA', 'err');
      showState('error', { msg: 'Camera access denied. Please allow camera permissions.' });
    }
  }

  function setCamBadge(text, type) {
    badgeText.textContent = text;
    badgeDot.className = 'badge-dot';
    if (type === 'ready') badgeDot.classList.add('ready');
  }

  // ── Scan ─────────────────────────────────────────────────────────
  btnScan.addEventListener('click', async () => {
    if (isScanning) return;
    isScanning = true;
    btnScan.disabled = true;
    scanLine.classList.add('active');
    setCamBadge('SCANNING…', '');
    showState('processing');

    try {
      const frame = Camera.captureFrame(video);
      const res   = await API.FaceAPI.scan(frame);
      handleScanResult(res, frame);
    } catch (err) {
      showState('error', { msg: err.message || 'Scan failed.' });
      playSound('error');
    } finally {
      scanLine.classList.remove('active');
      Camera.drawBox(overlay, video, null);
      setCamBadge('READY', 'ready');
      isScanning = false;
      setTimeout(() => { btnScan.disabled = false; }, 2000);
    }
  });

  btnCam.addEventListener('click', async () => {
    try { await Camera.switchCamera(video); }
    catch (e) { /* single camera – ignore */ }
  });

  // ── Result handler ────────────────────────────────────────────────
  function handleScanResult(res, frame) {
    if (res.status === 'success') {
      showState('success', res);
      drawFaceBox('#39ff6e');
      playSound('success');
      addLog(res.name, 'success', res.time || '--:--');
    } else if (res.status === 'already_marked') {
      showState('already', res);
      drawFaceBox('#ffb020');
      playSound('error');
      addLog(res.name, 'already', 'Already');
    } else if (res.status === 'unknown') {
      showState('unknown', res);
      drawFaceBox('#ff3c5f');
      playSound('error');
      addLog('Unknown', 'unknown', '--:--');
    } else if (res.status === 'no_face') {
      showState('error', { msg: 'No face detected. Please position your face in the frame.' });
    } else {
      showState('error', { msg: res.message || 'Unknown response.' });
    }
  }

  function drawFaceBox(color) {
    // Simple centred placeholder box (server doesn't return box coords in this flow)
    const vw = video.videoWidth  || 640;
    const vh = video.videoHeight || 480;
    Camera.drawBox(overlay, video, {
      x: vw * 0.25, y: vh * 0.1, w: vw * 0.5, h: vh * 0.8
    }, color);
  }

  // ── State renderer ────────────────────────────────────────────────
  const states = ['idle','processing','success','already','unknown','error'];

  function showState(name, data = {}) {
    states.forEach(s => {
      document.getElementById('result' + cap(s)).classList.add('hidden');
    });
    document.getElementById('result' + cap(name)).classList.remove('hidden');

    if (name === 'success') {
      document.getElementById('successName').textContent = data.name  || '–';
      document.getElementById('successId').textContent   = data.student_id || '–';
      document.getElementById('successTime').textContent = data.time  || '–';
      document.getElementById('successDate').textContent = data.date  || '–';
      document.getElementById('successConf').textContent = data.confidence ? data.confidence + '%' : '–';
    }
    if (name === 'already') {
      document.getElementById('alreadyName').textContent = data.name || '–';
    }
    if (name === 'error') {
      document.getElementById('errorMsg').textContent = data.msg || 'Unknown error.';
    }

    // Auto-reset to idle after a delay
    if (name !== 'idle' && name !== 'processing') {
      setTimeout(() => showState('idle'), 6000);
    }
  }

  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // ── Recent log ─────────────────────────────────────────────────────
  function addLog(name, type, time) {
    logEntries.unshift({ name, type, time });
    if (logEntries.length > 6) logEntries.pop();

    const dotClass = type === 'success' ? '' : type === 'already' ? 'yellow' : 'red';
    recentLog.innerHTML = logEntries.map(e => `
      <li class="log-item">
        <span class="log-dot ${e.type==='success'?'':e.type==='already'?'yellow':'red'}"></span>
        <span>${e.name}</span>
        <span style="color:var(--text-dim);font-size:.8rem">${e.time}</span>
      </li>
    `).join('');
  }

  // ── Audio feedback ─────────────────────────────────────────────────
  function playSound(type) {
    try {
      const el = document.getElementById(type === 'success' ? 'sndSuccess' : 'sndError');
      if (el) { el.currentTime = 0; el.play().catch(() => {}); }
    } catch (_) {}
  }

  // ── Init ───────────────────────────────────────────────────────────
  initCamera();
})();
