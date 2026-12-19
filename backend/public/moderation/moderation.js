let token = '';
const login = document.querySelector('#login');
const workspace = document.querySelector('#workspace');
const reports = document.querySelector('#reports');
const statusLine = document.querySelector('#status');

async function api(path, body) {
  const response = await fetch('/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error('Request failed (' + response.status + '). Check your access or try again.');
  return response.status === 204 ? null : (await response.json()).data;
}
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
async function load() {
  statusLine.textContent = 'Loading…';
  const rows = await api('/reports/pending');
  reports.replaceChildren();
  for (const row of rows) {
    const card = document.createElement('article');
    card.append(element('h2', '#' + row.id + ' · ' + row.kind),
      element('p', 'Severity ' + row.severity + ' · ' + row.lat + ', ' + row.lng),
      element('p', 'Submitted ' + row.created_at), element('p', row.note || 'No details'));
    const note = document.createElement('textarea');
    note.setAttribute('aria-label', 'Moderation note');
    note.placeholder = 'Optional moderation note';
    const verified = document.createElement('input');
    verified.type = 'checkbox';
    const label = document.createElement('label');
    label.append(verified, document.createTextNode(' Evidence independently verified'));
    card.append(note, label);
    for (const decision of ['published', 'rejected']) {
      const button = element('button', decision === 'published' ? 'Publish' : 'Reject');
      button.onclick = async () => {
        button.disabled = true;
        try {
          await api('/reports/' + row.id + '/moderate', { decision, note: note.value || undefined, verified: decision === 'published' && verified.checked });
          await load();
        } catch (e) { statusLine.textContent = e.message; button.disabled = false; }
      };
      card.append(button);
    }
    reports.append(card);
  }
  statusLine.textContent = rows.length ? rows.length + ' pending reports' : 'No pending reports.';
}
login.onsubmit = async e => {
  e.preventDefault();
  try {
    const form = new FormData(login);
    const session = await api('/auth/login', { email: form.get('email'), password: form.get('password') });
    token = session.accessToken;
    await load();
    login.reset();
    login.hidden = true;
    workspace.hidden = false;
  } catch (e) { token = ''; statusLine.textContent = e.message; }
};
document.querySelector('#refresh').onclick = () => load().catch(e => statusLine.textContent = e.message);
document.querySelector('#logout').onclick = () => {
  token = '';
  reports.replaceChildren();
  workspace.hidden = true;
  login.hidden = false;
  statusLine.textContent = 'Signed out.';
};
