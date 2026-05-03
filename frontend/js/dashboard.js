/**
 * dashboard.js – Teacher dashboard logic
 * Auth gate, stats, charts, attendance table, student management.
 * Charts use Chart.js loaded via CDN.
 */

// ── Load Chart.js dynamically ──────────────────────────────────────
(function loadChartJS() {
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
  s.onload = initDashboard;
  document.head.appendChild(s);
})();

function initDashboard() {
  // ── Auth gate ──────────────────────────────────────────────────
  const overlay    = document.getElementById('loginOverlay');
  const dashContent= document.getElementById('dashContent');
  const btnLogin   = document.getElementById('btnLogin');
  const loginError = document.getElementById('loginError');
  const btnLogout  = document.getElementById('btnLogout');

  if (API.AuthAPI.isLoggedIn()) showDashboard();

  btnLogin && btnLogin.addEventListener('click', async () => {
    const u = document.getElementById('loginUser').value.trim();
    const p = document.getElementById('loginPass').value;
    loginError.classList.add('hidden');
    try {
      await API.AuthAPI.login(u, p);
      showDashboard();
    } catch (e) {
      loginError.textContent = e.message;
      loginError.classList.remove('hidden');
    }
  });

  // Enter key in login
  document.getElementById('loginPass') &&
  document.getElementById('loginPass').addEventListener('keydown', e => {
    if (e.key === 'Enter') btnLogin.click();
  });

  btnLogout && btnLogout.addEventListener('click', () => {
    API.AuthAPI.logout();
    overlay.classList.remove('hidden');
    dashContent.classList.add('hidden');
  });

  function showDashboard() {
    overlay.classList.add('hidden');
    dashContent.classList.remove('hidden');
    loadAll();
  }

  // ── Data loading ───────────────────────────────────────────────
  let weeklyChartInst = null;
  let pieChartInst    = null;

  async function loadAll() {
    await Promise.all([loadSummary(), loadStudents()]);
    await loadHistory();
    loadWeeklyChart();
  }

  async function loadSummary(date) {
    try {
      const s = await API.AttendanceAPI.summary(date);
      document.getElementById('statTotal').textContent   = s.total_students;
      document.getElementById('statPresent').textContent = s.present;
      document.getElementById('statAbsent').textContent  = s.absent;
      const rate = s.total_students > 0
        ? Math.round((s.present / s.total_students) * 100) + '%'
        : '–';
      document.getElementById('statRate').textContent = rate;

      renderPieChart(s.present, s.absent);
      renderTable(s.records);
    } catch (e) { console.error('Summary load error:', e); }
  }

  async function loadHistory(from, to) {
    const today = new Date().toISOString().slice(0,10);
    from = from || today;
    to   = to   || today;
    try {
      const rows = await API.AttendanceAPI.history(from, to);
      renderTable(rows);
    } catch (e) { console.error('History load error:', e); }
  }

  async function loadStudents() {
    try {
      const students = await API.StudentsAPI.list();
      renderStudentsTable(students);
      return students;
    } catch (e) { console.error('Students load error:', e); }
  }

  // ── Table renderers ────────────────────────────────────────────
  function renderTable(records) {
    const tbody = document.getElementById('attTableBody');
    if (!records || records.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="table-empty">No attendance records found.</td></tr>';
      return;
    }
    tbody.innerHTML = records.map(r => `
      <tr>
        <td><code style="color:var(--cyan);font-size:.8rem">${esc(r.student_id)}</code></td>
        <td>${esc(r.name)}</td>
        <td>${esc(r.class_name)}</td>
        <td>${esc(r.date)}</td>
        <td>${esc(r.time || '–')}</td>
        <td><span class="badge-present">${esc(r.status)}</span></td>
      </tr>
    `).join('');
  }

  function renderStudentsTable(students) {
    const tbody = document.getElementById('studentsTableBody');
    if (!students || students.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="table-empty">No students registered.</td></tr>';
      return;
    }
    tbody.innerHTML = students.map(s => `
      <tr>
        <td><code style="color:var(--cyan);font-size:.8rem">${esc(s.id)}</code></td>
        <td>${esc(s.name)}</td>
        <td>${esc(s.class_name)}</td>
        <td style="font-size:.8rem;color:var(--text-dim)">${esc((s.registered_at||'').slice(0,10))}</td>
        <td>${s.face_embedding !== undefined && s.face_embedding !== null
          ? '<span class="badge-reg">✓ SET</span>'
          : '<span class="badge-noreg">NOT SET</span>'}</td>
        <td>${s.is_active ? '<span class="badge-present">ACTIVE</span>' : '<span class="badge-absent">INACTIVE</span>'}</td>
        <td>
          <button class="btn-del" data-id="${esc(s.id)}">REMOVE</button>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('.btn-del').forEach(btn => {
      btn.addEventListener('click', () => removeStudent(btn.dataset.id));
    });
  }

  async function removeStudent(id) {
    if (!confirm(`Deactivate student ${id}?`)) return;
    try {
      await API.StudentsAPI.remove(id);
      loadStudents();
    } catch (e) { alert(e.message); }
  }

  // ── Charts ─────────────────────────────────────────────────────
  function renderPieChart(present, absent) {
    const ctx = document.getElementById('pieChart').getContext('2d');
    if (pieChartInst) pieChartInst.destroy();
    pieChartInst = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ['Present', 'Absent'],
        datasets: [{
          data: [present || 0, absent || 0],
          backgroundColor: ['rgba(57,255,110,0.7)', 'rgba(255,60,95,0.7)'],
          borderColor: ['#39ff6e', '#ff3c5f'],
          borderWidth: 1,
        }],
      },
      options: {
        responsive: true,
        plugins: {
          legend: { labels: { color: '#c8e6f7', font: { family: 'Rajdhani', size: 13 } } },
        },
      },
    });
  }

  async function loadWeeklyChart() {
    const days = 7;
    const labels = [];
    const presentData = [];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      labels.push(iso.slice(5)); // MM-DD
      try {
        const s = await API.AttendanceAPI.summary(iso);
        presentData.push(s.present);
      } catch (_) { presentData.push(0); }
    }

    const ctx = document.getElementById('weeklyChart').getContext('2d');
    if (weeklyChartInst) weeklyChartInst.destroy();
    weeklyChartInst = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Present',
          data: presentData,
          backgroundColor: 'rgba(0,220,255,0.3)',
          borderColor: '#00dcff',
          borderWidth: 1,
          borderRadius: 4,
        }],
      },
      options: {
        responsive: true,
        scales: {
          x: { ticks: { color: '#6a8fa8' }, grid: { color: 'rgba(0,220,255,0.06)' } },
          y: { ticks: { color: '#6a8fa8', stepSize: 1 }, grid: { color: 'rgba(0,220,255,0.06)' } },
        },
        plugins: { legend: { display: false } },
      },
    });
  }

  // ── Filter & export controls ───────────────────────────────────
  document.getElementById('filterDate') &&
  document.getElementById('filterDate').addEventListener('change', e => {
    const d = e.target.value;
    if (d) { loadSummary(d); }
  });

  document.getElementById('btnRefresh') &&
  document.getElementById('btnRefresh').addEventListener('click', () => loadAll());

  document.getElementById('btnExportCSV') &&
  document.getElementById('btnExportCSV').addEventListener('click', async () => {
    const today = new Date().toISOString().slice(0,10);
    try { await API.AttendanceAPI.exportCSV(today, today); }
    catch (e) { alert(e.message); }
  });

  // ── Add student modal ──────────────────────────────────────────
  const addModal    = document.getElementById('addStudentModal');
  const btnAdd      = document.getElementById('btnAddStudent');
  const btnCancel   = document.getElementById('btnCancelAdd');
  const btnConfirm  = document.getElementById('btnConfirmAdd');
  const modalError  = document.getElementById('modalError');

  btnAdd    && btnAdd.addEventListener('click', () => addModal.classList.remove('hidden'));
  btnCancel && btnCancel.addEventListener('click', () => addModal.classList.add('hidden'));

  btnConfirm && btnConfirm.addEventListener('click', async () => {
    const id   = document.getElementById('newStudentId').value.trim().toUpperCase();
    const name = document.getElementById('newStudentName').value.trim();
    const cls  = document.getElementById('newStudentClass').value.trim();
    modalError.classList.add('hidden');

    try {
      await API.StudentsAPI.create({ id, name, class_name: cls });
      addModal.classList.add('hidden');
      loadStudents();
      // clear inputs
      ['newStudentId','newStudentName','newStudentClass'].forEach(i => {
        document.getElementById(i).value = '';
      });
    } catch (e) {
      modalError.textContent = e.message;
      modalError.classList.remove('hidden');
    }
  });
}

// ── XSS-safe text escape ───────────────────────────────────────────
function esc(str) {
  const d = document.createElement('div');
  d.appendChild(document.createTextNode(String(str ?? '')));
  return d.innerHTML;
}
