const token = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
const statusEl = document.getElementById('status');
const map = document.getElementById('map');
async function refresh() {
  try {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('invalid');
    const r = await fetch('/api/shares/view', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token}), cache:'no-store'});
    if (!r.ok) throw new Error('ended');
    const {data} = await r.json();
    if (data.lat == null || data.lng == null) throw new Error('ended');
    statusEl.textContent = 'Last updated ' + new Date(data.updated_at).toLocaleString() +
      (data.checkin_overdue ? ' · Check-in overdue' : '') + ' · Expires ' + new Date(data.expires_at).toLocaleTimeString();
    map.href = 'https://www.openstreetmap.org/?mlat=' + encodeURIComponent(data.lat) + '&mlon=' + encodeURIComponent(data.lng) + '#map=16/' + data.lat + '/' + data.lng;
    map.hidden = false;
    setTimeout(refresh, 15000);
  } catch (_) {
    statusEl.textContent = 'Sharing is unavailable or has ended. Reload the original link to retry.';
    map.hidden = true;
  }
}
refresh();
