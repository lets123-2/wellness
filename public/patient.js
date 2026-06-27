const socket = io();
let selectedConcern = null;
let activeRequestId = null;
let call = null;

const $ = (id) => document.getElementById(id);
const show = (id) => { ['step-concern','step-doctors','step-waiting'].forEach(s => $(s).style.display = s===id ? 'block':'none'); };
function toast(msg){ const t=$('toast'); t.textContent=msg; t.classList.add('show'); setTimeout(()=>t.classList.remove('show'),2600); }
function patientName(){ return ($('pname').value || '').trim() || 'A patient'; }

// ---- Step 1: load concerns ----
fetch('/api/concerns').then(r=>r.json()).then(list=>{
  const grid = $('concern-grid');
  grid.innerHTML = list.map(c=>`
    <button class="card" data-key="${c.key}" data-title="${c.title}">
      <span class="ic">${c.icon}</span>
      <h3>${c.title}</h3><p>${c.desc}</p>
    </button>`).join('');
  grid.querySelectorAll('.card').forEach(card=>{
    card.addEventListener('click', ()=> openDoctors(card.dataset.key, card.dataset.title));
  });
});

// ---- Step 2: doctors for a concern ----
function openDoctors(key, title){
  selectedConcern = { key, title };
  $('doc-heading').textContent = `Experts for ${title}`;
  fetch('/api/doctors?concern='+encodeURIComponent(key)).then(r=>r.json()).then(docs=>{
    const grid = $('doc-grid');
    if(!docs.length){ grid.innerHTML = `<div class="empty">No experts tagged for this yet.</div>`; }
    else grid.innerHTML = docs.map(d=>{
      const initials = d.name.replace('Dr. ','').split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
      return `<div class="doc" data-id="${d.id}">
        <div class="avatar" style="background:${d.color}">${initials}</div>
        <h3>${d.name}</h3>
        <div class="spec">${d.spec}</div>
        <div class="meta">${d.years} years experience</div>
        <div class="stars">★★★★★ <b>${d.rating.toFixed(1)}</b></div>
        <div class="status ${d.online?'on':'off'}"><span class="dot"></span>${d.online?'Online now':'Offline'}</div>
        <button class="btn btn-primary request" data-id="${d.id}" data-name="${d.name}" ${d.online?'':'disabled'}>
          ${d.online?'Request session':'Unavailable'}
        </button>
      </div>`;
    }).join('');
    grid.querySelectorAll('.request').forEach(btn=>{
      btn.addEventListener('click', ()=> requestSession(btn.dataset.id, btn.dataset.name));
    });
    show('step-doctors');
  });
}
$('back-to-concerns').addEventListener('click', ()=> show('step-concern'));

// ---- Step 3: request + wait ----
function requestSession(doctorId, doctorName){
  socket.emit('request_session', { doctorId, patientName: patientName(), concern: selectedConcern?.title || '' });
  $('wait-title').textContent = `Waiting for ${doctorName}…`;
  show('step-waiting');
}
$('cancel-wait').addEventListener('click', ()=>{
  if(activeRequestId) socket.emit('cancel_request', { requestId: activeRequestId });
  activeRequestId = null;
  show('step-doctors');
});

socket.on('request_sent', ({requestId, online})=>{
  activeRequestId = requestId;
  if(!online){ $('wait-sub').textContent = "This doctor just went offline. Try another expert."; }
});
socket.on('request_declined', ()=>{ toast('The doctor is unavailable right now.'); show('step-doctors'); activeRequestId=null; });
socket.on('request_accepted', ({roomId, role})=>{ startCall(roomId, role); });

// ---- Call ----
function startCall(roomId, role){
  $('call').classList.add('open');
  $('callBadge').textContent = 'Session with your doctor';
  $('connecting').style.display = 'block';
  call = createCall({
    socket, roomId, role,
    localVideo: $('localVideo'), remoteVideo: $('remoteVideo'),
    onEnd: endCall,
  });
  $('remoteVideo').onplaying = ()=>{ $('connecting').style.display='none'; };
  call.start().catch(err=>{ toast('Camera/mic blocked: '+err.message); endCall(); });
}
function endCall(){
  $('call').classList.remove('open');
  if(call){ call.end(); call=null; }
  activeRequestId=null;
  show('step-doctors');
}
$('hangBtn').addEventListener('click', ()=>{ if(call) call.end(); endCall(); });
$('muteBtn').addEventListener('click', (e)=>{ if(!call)return; const muted=call.toggleMute(); e.currentTarget.classList.toggle('off',muted); });
$('videoBtn').addEventListener('click', (e)=>{ if(!call)return; const off=call.toggleVideo(); e.currentTarget.classList.toggle('off',off); });
