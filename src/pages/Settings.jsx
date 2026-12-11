import { useEffect, useState } from 'react';
import { Shield, Users, KeyRound, LogOut, Trash2, UserPlus } from 'lucide-react';
import { saveSettings } from '../lib/inventory.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.jsx';
import { useToast } from '../components/UI.jsx';
import { UNITS } from '../lib/seed.js';

export default function Settings({ settings, categories, products }) {
  const toast = useToast();
  const { user, logoutAll } = useAuth();
  const isOwner = user?.role === 'OWNER';
  const canEdit = ['OWNER', 'MANAGER'].includes(user?.role);

  const [form, setForm] = useState({
    businessName: settings.businessName || '',
    ownerName: settings.ownerName || '',
    currency: settings.currency || '$',
    lowStockGlobal: settings.lowStockGlobal ?? 10,
  });

  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [team, setTeam] = useState([]);
  const [memberForm, setMemberForm] = useState({ name: '', email: '', password: '', role: 'STAFF' });

  useEffect(() => {
    setForm({
      businessName: settings.businessName || '',
      ownerName: settings.ownerName || '',
      currency: settings.currency || '$',
      lowStockGlobal: settings.lowStockGlobal ?? 10,
    });
  }, [settings]);

  useEffect(() => {
    if (canEdit) {
      apiFetch('/api/settings/team').then((r) => setTeam(r.members || [])).catch(() => {});
    }
  }, [canEdit]);

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function submit(e) {
    e.preventDefault();
    const res = await saveSettings({
      businessName: form.businessName.trim() || 'Stock. Go',
      ownerName: form.ownerName.trim(),
      currency: form.currency || '$',
      lowStockGlobal: Number(form.lowStockGlobal) || 10,
    });
    if (res.ok) toast('Settings saved');
    else toast(res.error, 'error');
  }

  async function submitPassword(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(pwForm),
      });
      toast(res.message);
      setPwForm({ currentPassword: '', newPassword: '' });
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function addMember(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/settings/team', {
        method: 'POST',
        body: JSON.stringify(memberForm),
      });
      setTeam((t) => [...t, res.member]);
      setMemberForm({ name: '', email: '', password: '', role: 'STAFF' });
      toast(`${res.member.role} account created`);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function removeMember(id) {
    try {
      await apiFetch(`/api/settings/team/${id}`, { method: 'DELETE' });
      setTeam((t) => t.filter((m) => m.id !== id));
      toast('Team member removed');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Settings &amp; Security</h1>
          <p className="page-sub">Business profile, role-based team access and account security</p>
        </div>
      </div>

      <div className="grid-2" style={{ marginTop: 0 }}>
        <div className="card">
          <div className="card-head"><h2>Business profile</h2></div>
          <form onSubmit={submit} noValidate>
            <div className="form-grid">
              <div className="field">
                <label>Business name</label>
                <input disabled={!canEdit} value={form.businessName} onChange={(e) => set('businessName', e.target.value)} placeholder="Stock. Go" />
              </div>
              <div className="field">
                <label>Owner / manager</label>
                <input disabled={!canEdit} value={form.ownerName} onChange={(e) => set('ownerName', e.target.value)} placeholder="Your name" />
              </div>
              <div className="field">
                <label>Currency symbol</label>
                <select disabled={!canEdit} value={form.currency} onChange={(e) => set('currency', e.target.value)}>
                  {['$', '€', '£', '₹', '¥', 'R'].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Default low-stock threshold</label>
                <input disabled={!canEdit} type="number" min="0" value={form.lowStockGlobal} onChange={(e) => set('lowStockGlobal', e.target.value)} />
              </div>
            </div>
            {canEdit && (
              <div className="modal-actions">
                <button type="submit" className="btn btn-primary">Save settings</button>
              </div>
            )}
          </form>
        </div>

        <div className="card">
          <div className="card-head"><h2><Shield size={17} /> Account &amp; Password</h2></div>
          <p className="cell-muted" style={{ marginBottom: 12 }}>
            Signed in as <strong>{user?.name}</strong> ({user?.email}) · Role: <span className="chip">{user?.role}</span>
          </p>
          <form onSubmit={submitPassword}>
            <div className="form-grid">
              <div className="field">
                <label>Current password</label>
                <input type="password" required value={pwForm.currentPassword} onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })} />
              </div>
              <div className="field">
                <label>New password</label>
                <input type="password" required value={pwForm.newPassword} onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })} />
              </div>
            </div>
            <div className="modal-actions space-between">
              <button type="button" className="btn btn-outline btn-sm" onClick={logoutAll}>
                <LogOut size={14} /> Sign out all sessions
              </button>
              <button type="submit" className="btn btn-primary btn-sm"><KeyRound size={14} /> Update password</button>
            </div>
          </form>
        </div>
      </div>

      {canEdit && (
        <div className="grid-2">
          <div className="card">
            <div className="card-head"><h2><Users size={17} /> Team &amp; Role Access</h2></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Email</th><th>Role</th><th /></tr></thead>
                <tbody>
                  {team.map((m) => (
                    <tr key={m.id}>
                      <td className="cell-strong">{m.name}</td>
                      <td className="cell-muted">{m.email}</td>
                      <td><span className="chip">{m.role}</span></td>
                      <td className="th-actions">
                        {isOwner && m.role !== 'OWNER' && (
                          <button className="icon-btn icon-danger" onClick={() => removeMember(m.id)}><Trash2 size={14} /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {isOwner && (
              <form onSubmit={addMember} style={{ marginTop: 16 }}>
                <div className="form-grid">
                  <div className="field">
                    <label>Staff / Manager Name</label>
                    <input required value={memberForm.name} onChange={(e) => setMemberForm({ ...memberForm, name: e.target.value })} placeholder="Full name" />
                  </div>
                  <div className="field">
                    <label>Role</label>
                    <select value={memberForm.role} onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value })}>
                      <option value="STAFF">STAFF</option>
                      <option value="MANAGER">MANAGER</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Email</label>
                    <input type="email" required value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} placeholder="staff@business.com" />
                  </div>
                  <div className="field">
                    <label>Initial Password</label>
                    <input type="password" required value={memberForm.password} onChange={(e) => setMemberForm({ ...memberForm, password: e.target.value })} placeholder="Min 8 chars + number" />
                  </div>
                </div>
                <div className="modal-actions">
                  <button type="submit" className="btn btn-outline btn-sm"><UserPlus size={14} /> Add Team Member</button>
                </div>
              </form>
            )}
          </div>

          <div className="card">
            <div className="card-head"><h2>About this app</h2></div>
            <ul className="about-list">
              <li><strong>Stock. Go</strong> — full-stack PostgreSQL + Prisma inventory &amp; financial management.</li>
              <li>{products.length} products across {categories.length} categories isolated to your business workspace.</li>
              <li>All financial metrics (Sales Revenue, COGS, Gross Profit, Net Profit, Outstanding Dues) update automatically in real time.</li>
              <li>Use <strong>Backup &amp; Data</strong> for full JSON database backups and CSV bulk import/export.</li>
              <li>Units available: {UNITS.join(', ')}.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
