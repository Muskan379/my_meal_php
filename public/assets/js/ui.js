export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toast(message, type = 'success') {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const iconChar = type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ';
  el.innerHTML = `<span class="toast-icon">${iconChar}</span><span>${escapeHtml(message)}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3500);
}

export function confirmDialog({ title, message, confirmLabel = 'Delete', onConfirm }) {
  const root = document.getElementById('confirm-root');
  if (!root) return;

  const close = () => {
    root.innerHTML = '';
  };

  root.innerHTML = `
    <div class="modal-overlay" id="confirm-overlay">
      <div class="modal confirm-modal" role="dialog" aria-modal="true">
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(message)}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" id="confirm-cancel">Cancel</button>
          <button type="button" class="btn btn-danger" id="confirm-ok">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#confirm-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'confirm-overlay') close();
  });
  root.querySelector('#confirm-cancel').addEventListener('click', close);
  root.querySelector('#confirm-ok').addEventListener('click', async () => {
    const btn = root.querySelector('#confirm-ok');
    btn.disabled = true;
    try {
      await onConfirm();
    } finally {
      close();
    }
  });
}
