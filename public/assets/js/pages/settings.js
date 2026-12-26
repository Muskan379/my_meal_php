import { icon } from '../icons.js';
import { escapeHtml, toast, confirmDialog } from '../ui.js';
import { apiFetch } from '../api.js';
import { saveSettings, formatDateTime } from '../store.js';
import { logoutAll, refreshSession } from '../auth.js';

const CURRENCIES = [
  { symbol: '$', label: '$ — US Dollar' },
  { symbol: '₹', label: '₹ — Indian Rupee' },
  { symbol: '€', label: '€ — Euro' },
  { symbol: '£', label: '£ — British Pound' },
  { symbol: '¥', label: '¥ — Yen / Yuan' },
  { symbol: 'R', label: 'R — Rand' },
];

export function renderSettings(container, { state, auth, onLoggedOut }) {
  const isOwner = auth.user?.role === 'OWNER';
  const canEditBiz = auth.user?.role === 'OWNER' || auth.user?.role === 'MANAGER';

  const local = container._settingsLocal || {
    members: [],
    adminCount: 1,
    maxAdmins: 2,
    logs: [],
    loadedExtra: false,
    adminStep: 'idle', // 'idle' | 'confirm-add' | 'confirm-remove'
    adminOtp: '',
    devAdminOtp: '',
    adminRemoveTarget: null,
    adminForm: { name: '', email: '', password: '' },
    teamForm: { name: '', email: '', password: '', role: 'STAFF' },
  };
  container._settingsLocal = local;

  async function loadTeamAndLogs() {
    if (!canEditBiz) return;
    try {
      const [teamRes, auditRes] = await Promise.all([
        apiFetch('/api/settings/team'),
        apiFetch('/api/settings/audit'),
      ]);
      local.members = teamRes.members || [];
      local.adminCount = Number(teamRes.adminCount || 1);
      local.maxAdmins = Number(teamRes.maxAdmins || 2);
      local.logs = auditRes.logs || [];
      local.loadedExtra = true;
      render();
    } catch {
      local.loadedExtra = true;
    }
  }

  if (!local.loadedExtra && canEditBiz) {
    loadTeamAndLogs();
  }

  function render() {
    const admins = local.members.filter((m) => m.role === 'OWNER');
    const staff = local.members.filter((m) => m.role !== 'OWNER');

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1>Settings &amp; Security</h1>
            <p class="subtitle">Manage business profile, password security, 2-Admin OTP access &amp; team roles</p>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-head">
              <h3>Business Profile</h3>
              <span class="badge badge-ok">${escapeHtml(auth.user?.role || 'STAFF')}</span>
            </div>
            <form id="biz-settings-form" class="auth-form">
              <label class="field">
                <span>Business Name *</span>
                <input name="businessName" required value="${escapeHtml(state.settings.businessName || '')}" ${canEditBiz ? '' : 'disabled'} />
              </label>
              <label class="field">
                <span>Owner / Manager Name</span>
                <input name="ownerName" value="${escapeHtml(state.settings.ownerName || '')}" ${canEditBiz ? '' : 'disabled'} />
              </label>
              <div class="form-grid">
                <label class="field">
                  <span>Currency</span>
                  <select name="currency" ${canEditBiz ? '' : 'disabled'}>
                    ${CURRENCIES.map((c) => `<option value="${escapeHtml(c.symbol)}" ${state.settings.currency === c.symbol ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
                  </select>
                </label>
                <label class="field">
                  <span>Default Low-Stock Alert</span>
                  <input name="lowStockGlobal" type="number" min="0" value="${escapeHtml(state.settings.lowStockGlobal ?? 10)}" ${canEditBiz ? '' : 'disabled'} />
                </label>
              </div>
              ${canEditBiz ? `<button type="submit" class="btn btn-primary">Save Business Settings</button>` : ''}
            </form>
          </div>

          <div class="card">
            <div class="card-head">
              <h3>Account Security &amp; Sessions</h3>
              <span class="muted">${escapeHtml(auth.user?.email || '')}</span>
            </div>
            <form id="pw-change-form" class="auth-form">
              <label class="field">
                <span>Current Password *</span>
                <input name="currentPassword" type="password" required autocomplete="current-password" />
              </label>
              <label class="field">
                <span>New Password * (min 8 chars)</span>
                <input name="newPassword" type="password" minlength="8" required autocomplete="new-password" />
              </label>
              <div style="display:flex;gap:10px;flex-wrap:wrap">
                <button type="submit" class="btn btn-primary">${icon('key-round', 15)} Update Password</button>
                <button type="button" class="btn btn-danger" id="logout-all-btn">${icon('log-out', 15)} Sign Out All Devices</button>
              </div>
            </form>
          </div>
        </div>

        ${isOwner ? `
          <div class="grid-2" style="margin-top:18px">
            <div class="card">
              <div class="card-head">
                <h3>${icon('shield-check', 17)} 2-Admin Shared Access (OTP-Protected)</h3>
                <span class="badge ${admins.length >= 2 ? 'badge-low' : 'badge-ok'}">${admins.length} / ${local.maxAdmins} Admins</span>
              </div>
              <p class="muted" style="font-size:12.5px;margin-bottom:12px">
                Up to 2 Admins can share full OWNER access to this business. Adding or removing the 2nd Admin requires a 6-digit confirmation OTP sent to your email.
              </p>

              <ul class="top-list" style="margin-bottom:14px">
                ${admins.map((a) => `
                  <li>
                    <div>
                      <strong>${escapeHtml(a.name)}</strong> ${a.id === auth.user?.id ? '<span class="badge badge-ok">You</span>' : ''}
                      <div class="muted" style="font-size:12px">${escapeHtml(a.email)}</div>
                    </div>
                    ${a.id !== auth.user?.id ? `<button type="button" class="btn btn-sm btn-danger" data-remove-admin="${escapeHtml(a.id)}">Remove (OTP)</button>` : '<span class="muted" style="font-size:12px">Primary</span>'}
                  </li>
                `).join('')}
              </ul>

              ${local.devAdminOtp ? `
                <div class="profit-distinction" style="margin-bottom:12px">
                  <strong>Dev Admin Authorization OTP:</strong> <span style="font-family:monospace;font-weight:700;letter-spacing:2px">${escapeHtml(local.devAdminOtp)}</span>
                </div>
              ` : ''}

              ${local.adminStep === 'idle' ? (
                admins.length < local.maxAdmins ? `
                  <form id="admin-req-form" class="auth-form">
                    <div class="form-grid">
                      <label class="field">
                        <span>2nd Admin Name *</span>
                        <input name="name" required placeholder="Partner name" value="${escapeHtml(local.adminForm.name)}" />
                      </label>
                      <label class="field">
                        <span>2nd Admin Email *</span>
                        <input name="email" type="email" required placeholder="partner@business.com" value="${escapeHtml(local.adminForm.email)}" />
                      </label>
                      <label class="field full">
                        <span>Initial Password * (min 8 chars)</span>
                        <input name="password" type="password" minlength="8" required value="${escapeHtml(local.adminForm.password)}" />
                      </label>
                    </div>
                    <button type="submit" class="btn btn-primary">${icon('mail', 15)} Send 6-Digit Authorization OTP</button>
                  </form>
                ` : '<p class="muted" style="font-size:12.5px">Maximum of 2 Admins reached. Remove one above (via OTP) to replace.</p>'
              ) : `
                <form id="admin-confirm-form" class="auth-form">
                  <p class="muted" style="font-size:12.5px">
                    ${local.adminStep === 'confirm-add'
                      ? `Enter the 6-digit OTP sent to ${escapeHtml(auth.user?.email || '')} to authorize the 2nd Admin.`
                      : `Enter the 6-digit OTP sent to ${escapeHtml(auth.user?.email || '')} to confirm removing admin access.`}
                  </p>
                  <label class="field">
                    <span>6-Digit Authorization OTP *</span>
                    <input name="otp" inputmode="numeric" maxlength="6" required placeholder="123456" value="${escapeHtml(local.adminOtp)}" />
                  </label>
                  <div style="display:flex;gap:8px">
                    <button type="submit" class="btn btn-primary">Confirm with OTP</button>
                    <button type="button" class="btn btn-ghost" id="admin-cancel-otp">Cancel</button>
                  </div>
                </form>
              `}
            </div>

            <div class="card">
              <div class="card-head">
                <h3>${icon('users', 17)} Staff &amp; Manager Accounts</h3>
                <span class="muted">${staff.length} team members</span>
              </div>

              <ul class="top-list" style="margin-bottom:14px">
                ${staff.length ? staff.map((m) => `
                  <li>
                    <div>
                      <strong>${escapeHtml(m.name)}</strong> <span class="cat-pill">${escapeHtml(m.role)}</span>
                      <div class="muted" style="font-size:12px">${escapeHtml(m.email)}</div>
                    </div>
                    <button type="button" class="icon-btn danger" data-del-member="${escapeHtml(m.id)}" title="Remove">${icon('trash-2', 15)}</button>
                  </li>
                `).join('') : '<li class="muted">No staff or manager accounts added yet.</li>'}
              </ul>

              <form id="team-add-form" class="auth-form">
                <div class="form-grid">
                  <label class="field">
                    <span>Full Name *</span>
                    <input name="name" required placeholder="Staff member name" value="${escapeHtml(local.teamForm.name)}" />
                  </label>
                  <label class="field">
                    <span>Role</span>
                    <select name="role">
                      <option value="STAFF" ${local.teamForm.role === 'STAFF' ? 'selected' : ''}>STAFF (Entry &amp; View)</option>
                      <option value="MANAGER" ${local.teamForm.role === 'MANAGER' ? 'selected' : ''}>MANAGER (Can Delete &amp; Reports)</option>
                    </select>
                  </label>
                  <label class="field">
                    <span>Email *</span>
                    <input name="email" type="email" required placeholder="staff@business.com" value="${escapeHtml(local.teamForm.email)}" />
                  </label>
                  <label class="field">
                    <span>Password *</span>
                    <input name="password" type="password" minlength="8" required placeholder="Min 8 chars" value="${escapeHtml(local.teamForm.password)}" />
                  </label>
                </div>
                <button type="submit" class="btn btn-primary">${icon('user-plus', 15)} Add Team Member</button>
              </form>
            </div>
          </div>
        ` : ''}

        ${canEditBiz ? `
          <div class="card" style="margin-top:18px">
            <div class="card-head">
              <h3>Recent Security &amp; Audit Activity</h3>
              <span class="muted">${local.logs.length} events</span>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr><th>Action</th><th>Details</th><th>User</th><th>When</th></tr>
                </thead>
                <tbody>
                  ${local.logs.length ? local.logs.slice(0, 15).map((l) => `
                    <tr>
                      <td><span class="cat-pill">${escapeHtml(l.action)}</span></td>
                      <td>${escapeHtml(l.details || l.entity || '—')}</td>
                      <td class="muted">${escapeHtml(l.user?.email || '—')}</td>
                      <td class="muted">${escapeHtml(formatDateTime(l.createdAt))}</td>
                    </tr>
                  `).join('') : '<tr><td colspan="4" class="empty">No audit logs recorded yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}

        <div class="card" style="margin-top:18px">
          <div class="card-head"><h3>About Stock. Go</h3></div>
          <ul class="about-list">
            <li><strong>Stack:</strong> PHP 8.6 REST API + MongoDB + HTML/CSS + Vanilla JavaScript</li>
            <li><strong>Security:</strong> Bcrypt password hashing, 6-digit Email OTP verification &amp; passwordless login, HMAC-SHA256 HTTP-only session tokens, multi-tenant business isolation, and 2-Admin OTP authorization.</li>
          </ul>
        </div>
      </div>
    `;

    const bizForm = container.querySelector('#biz-settings-form');
    if (bizForm) {
      bizForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(bizForm);
        const res = await saveSettings({
          businessName: String(fd.get('businessName') || '').trim(),
          ownerName: String(fd.get('ownerName') || '').trim(),
          currency: String(fd.get('currency') || '$'),
          lowStockGlobal: Number(fd.get('lowStockGlobal') || 10),
        });
        if (!res.ok) {
          toast(res.error || 'Save failed', 'error');
          return;
        }
        await refreshSession();
        toast('Business settings saved');
      });
    }

    const pwForm = container.querySelector('#pw-change-form');
    if (pwForm) {
      pwForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(pwForm);
        try {
          await apiFetch('/api/auth/change-password', {
            method: 'POST',
            body: JSON.stringify({
              currentPassword: String(fd.get('currentPassword') || ''),
              newPassword: String(fd.get('newPassword') || ''),
            }),
          });
          pwForm.reset();
          toast('Password updated');
        } catch (err) {
          toast(err.message || 'Password update failed', 'error');
        }
      });
    }

    container.querySelector('#logout-all-btn').addEventListener('click', () => {
      confirmDialog({
        title: 'Sign Out All Devices',
        message: 'Revoke all active sessions on every browser and device?',
        confirmLabel: 'Sign Out All',
        onConfirm: async () => {
          await logoutAll();
          if (onLoggedOut) onLoggedOut();
        },
      });
    });

    const adminReqForm = container.querySelector('#admin-req-form');
    if (adminReqForm) {
      adminReqForm.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', (e) => { local.adminForm[e.target.name] = e.target.value; });
      });
      adminReqForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await apiFetch('/api/settings/admins/request-otp', {
            method: 'POST',
            body: JSON.stringify({
              name: local.adminForm.name.trim(),
              email: local.adminForm.email.trim(),
              password: local.adminForm.password,
            }),
          });
          local.adminStep = 'confirm-add';
          local.devAdminOtp = res.devAdminOtp || '';
          local.adminOtp = res.devAdminOtp || '';
          toast(res.message || 'OTP sent to your email', 'info');
          render();
        } catch (err) {
          toast(err.message || 'Could not request OTP', 'error');
        }
      });
    }

    container.querySelectorAll('[data-remove-admin]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const adminId = btn.getAttribute('data-remove-admin');
        try {
          const res = await apiFetch('/api/settings/admins/remove-otp', {
            method: 'POST',
            body: JSON.stringify({ adminId }),
          });
          local.adminStep = 'confirm-remove';
          local.devAdminOtp = res.devAdminOtp || '';
          local.adminOtp = res.devAdminOtp || '';
          toast(res.message || 'Confirmation OTP sent', 'info');
          render();
        } catch (err) {
          toast(err.message || 'Could not request removal OTP', 'error');
        }
      });
    });

    const adminConfirmForm = container.querySelector('#admin-confirm-form');
    if (adminConfirmForm) {
      adminConfirmForm.querySelector('[name="otp"]').addEventListener('input', (e) => { local.adminOtp = e.target.value; });
      container.querySelector('#admin-cancel-otp').addEventListener('click', () => {
        local.adminStep = 'idle';
        local.devAdminOtp = '';
        local.adminOtp = '';
        render();
      });
      adminConfirmForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await apiFetch('/api/settings/admins/confirm-otp', {
            method: 'POST',
            body: JSON.stringify({ otp: local.adminOtp.trim() }),
          });
          local.adminStep = 'idle';
          local.devAdminOtp = '';
          local.adminOtp = '';
          local.adminForm = { name: '', email: '', password: '' };
          toast(res.message || 'Admin updated');
          await loadTeamAndLogs();
        } catch (err) {
          toast(err.message || 'Invalid OTP', 'error');
        }
      });
    }

    const teamForm = container.querySelector('#team-add-form');
    if (teamForm) {
      teamForm.querySelectorAll('input, select').forEach((inp) => {
        const ev = inp.tagName === 'SELECT' ? 'change' : 'input';
        inp.addEventListener(ev, (e) => { local.teamForm[e.target.name] = e.target.value; });
      });
      teamForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await apiFetch('/api/settings/team', {
            method: 'POST',
            body: JSON.stringify({
              name: local.teamForm.name.trim(),
              email: local.teamForm.email.trim(),
              password: local.teamForm.password,
              role: local.teamForm.role,
            }),
          });
          local.teamForm = { name: '', email: '', password: '', role: 'STAFF' };
          toast('Team member added');
          await loadTeamAndLogs();
        } catch (err) {
          toast(err.message || 'Failed to add member', 'error');
        }
      });
    }

    container.querySelectorAll('[data-del-member]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-del-member');
        confirmDialog({
          title: 'Remove Team Member',
          message: 'Revoke access for this staff/manager account?',
          onConfirm: async () => {
            await apiFetch(`/api/settings/team/${id}`, { method: 'DELETE' });
            toast('Team member removed');
            await loadTeamAndLogs();
          },
        });
      });
    });
  }

  render();
}
