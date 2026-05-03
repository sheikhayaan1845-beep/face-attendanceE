/**
 * api.js – Centralized API client
 * Never exposes tokens to DOM; handles errors safely.
 */

// Update this URL to your Backend URL (e.g., https://your-backend.onrender.com)
// If left as is, it will use the current website's origin.
const BACKEND_URL = window.BACKEND_URL || window.location.origin;
const API_BASE = BACKEND_URL + '/api';

// ── Token storage (sessionStorage – cleared on tab close) ──────────
const TokenStore = {
  get:    ()    => sessionStorage.getItem('fa_token'),
  set:    (tok) => sessionStorage.setItem('fa_token', tok),
  clear:  ()    => sessionStorage.removeItem('fa_token'),
  exists: ()    => !!sessionStorage.getItem('fa_token'),
};

// ── Base fetch wrapper with auth headers ───────────────────────────
async function apiFetch(path, options = {}) {
  const token = TokenStore.get();
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(API_BASE + path, { ...options, headers });

  if (res.status === 401) {
    TokenStore.clear();
    throw new ApiError(401, 'Session expired. Please log in again.');
  }
  if (res.status === 429) {
    throw new ApiError(429, 'Too many requests. Please wait a moment.');
  }

  const data = await res.json().catch(() => ({ detail: 'Unexpected server response.' }));
  if (!res.ok) {
    throw new ApiError(res.status, data.detail || 'Request failed.');
  }
  return data;
}

// Custom error class
class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ── Auth ───────────────────────────────────────────────────────────
const AuthAPI = {
  async login(username, password) {
    const data = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    TokenStore.set(data.access_token);
    return data;
  },
  logout() { TokenStore.clear(); },
  async me() { return apiFetch('/auth/me'); },
  isLoggedIn: () => TokenStore.exists(),
};

// ── Students ───────────────────────────────────────────────────────
const StudentsAPI = {
  list:   ()     => apiFetch('/students/'),
  get:    (id)   => apiFetch(`/students/${encodeURIComponent(id)}`),
  create: (body) => apiFetch('/students/', { method: 'POST', body: JSON.stringify(body) }),
  remove: (id)   => apiFetch(`/students/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

// ── Attendance ─────────────────────────────────────────────────────
const AttendanceAPI = {
  summary: (date)             => apiFetch(`/attendance/summary${date ? '?target_date='+date : ''}`),
  history: (from, to)         => apiFetch(`/attendance/history?from_date=${from}&to_date=${to}`),
  exportCSV: async (from, to) => {
    const token = TokenStore.get();
    const res = await fetch(
      `${API_BASE}/attendance/export/csv?from_date=${from}&to_date=${to}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) throw new ApiError(res.status, 'Export failed.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance_${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },
};

// ── Face ───────────────────────────────────────────────────────────
const FaceAPI = {
  /**
   * @param {string} studentId
   * @param {string[]} images – array of base64 data-URLs
   */
  register: (studentId, images) =>
    apiFetch('/face/register', {
      method: 'POST',
      body: JSON.stringify({ student_id: studentId, images }),
    }),

  /**
   * @param {string} image – single base64 data-URL
   */
  scan: (image) =>
    apiFetch('/face/scan', {
      method: 'POST',
      body: JSON.stringify({ image }),
    }),

  clearFace: (id) =>
    apiFetch(`/face/register/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

// Expose globally
window.API       = { AuthAPI, StudentsAPI, AttendanceAPI, FaceAPI, ApiError };
window.TokenStore = TokenStore;
