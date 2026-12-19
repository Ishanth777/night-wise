let token = '';
const el = id => document.getElementById(id);
const status = text => { el('status').textContent = text; };
async function api(path, method='GET', body) {
  const r = await fetch('/api'+path,{method,headers:{'Content-Type':'application/json', ...(token ? {Authorization:'Bearer '+token} : {})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
  if (!r.ok) throw new Error('Request failed ('+r.status+')');
  if (r.status===204) return null;
  return (await r.json()).data;
}
function show(id, value) {
  const pre=document.createElement('pre'); pre.textContent=JSON.stringify(value,null,2);
  el(id).replaceChildren(pre);
}
async function refresh() {
  const q=await api('/operations/quality');
  show('quality',{shops:q.shops,lights:q.lights,reports:q.reports,duplicateCandidates:q.duplicateCandidates,note:q.note});
  show('areas',q.reportAreas); show('feedback',q.reviewedFeedback);
  try {
    const rows=await api('/operations/feedback/pending');
    el('pending').replaceChildren();
    for (const row of rows) {
      const card=document.createElement('article');
      const text=document.createElement('p'); text.textContent=row.category+' · '+row.value+' · '+(row.comment || 'No comment');
      card.append(text);
      for (const [label,decision] of [['Reviewed','reviewed'],['Reject','rejected']]) {
        const button=document.createElement('button'); button.textContent=label;
        button.onclick=()=>run(async()=>{await api('/operations/feedback/'+row.id+'/review','POST',{status:decision,verification:'unverified'}); await refresh();});
        card.append(button);
      }
      el('pending').append(card);
    }
    if (!rows.length) el('pending').textContent='No pending feedback.';
  } catch { el('pending').textContent='Admin access required to review feedback.'; }
}
async function run(fn) { try { status(''); await fn(); } catch(e) { status(e.message); } }
el('login').onsubmit=e=>{e.preventDefault(); run(async()=>{
  const data=await api('/auth/login','POST',{email:el('email').value,password:el('password').value});
  token=data.accessToken; el('password').value='';
  try { await refresh(); } catch(err) { token=''; throw err; }
  el('login').hidden=true; el('dashboard').hidden=false;
});};
el('refresh').onclick=()=>run(refresh);
el('logout').onclick=()=>{token=''; el('dashboard').hidden=true; el('login').hidden=false; status('Signed out.');};
el('audit').onsubmit=e=>{e.preventDefault(); run(async()=>{
  await api('/operations/lighting-audits','POST',{lat:Number(el('lat').value),lng:Number(el('lng').value),condition:el('condition').value,observedAt:new Date(el('observed').value).toISOString(),evidence:el('evidence').value});
  el('audit').reset(); await refresh(); status('Observation recorded.');
});};
