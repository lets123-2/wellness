const socket = io();
let myDoctorId = null;
let call = null;
const requests = {}; // requestId -> {patientName, concern}

const $ = (id)=>document.getElementById(id);
function toast(msg){ const t=$('toast'); t.textContent=msg; t.classList.add('show'); setTimeout(()=>t.classList.remove('show'),2600); }

// Populate doctor selector
fetch('/api/doctors').then(r=>r.json()).then(docs=>{
  $('docSelect').innerHTML = docs.map(d=>`<option value="${d.id}">${d.name} — ${d.spec}</option>`).join('');
});

$('goOnline').addEventListener('click', ()=>{
  myDoctorId = $('docSelect').value;
  const label = $('docSelect').selectedOptions[0].textContent.split(' — ')[0];
  socket.emit('register_doctor', { doctorId: myDoctorId });
  $('welcome').textContent = `Welcome, ${label}`;
  $('signin').style.display='none';
  $('dashboard').style.display='block';
  renderRequests();
});

// Incoming request
socket.on('incoming_request', ({requestId, patientName, concern})=>{
  requests[requestId] = { patientName, concern };
  renderRequests();
  toast(`New request from ${patientName}`);
});
socket.on('request_cancelled', ({requestId})=>{ delete requests[requestId]; renderRequests(); });

function renderRequests(){
  const list = $('req-list');
  const ids = Object.keys(requests);
  if(!ids.length){ list.innerHTML = `<div class="empty">No requests yet. New patient requests will appear here instantly.</div>`; return; }
  list.innerHTML = ids.map(id=>{
    const r = requests[id];
    return `<div class="req">
      <div class="info"><b>${r.patientName}</b><span>${r.concern || 'General support'}</span></div>
      <div class="actions">
        <button class="btn btn-ghost btn-sm decline" data-id="${id}">Decline</button>
        <button class="btn btn-primary btn-sm accept" data-id="${id}">Accept &amp; call</button>
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('.accept').forEach(b=> b.addEventListener('click', ()=> accept(b.dataset.id)));
  list.querySelectorAll('.decline').forEach(b=> b.addEventListener('click', ()=>{
    socket.emit('decline_request', { requestId:b.dataset.id }); delete requests[b.dataset.id]; renderRequests();
  }));
}

function accept(requestId){
  socket.emit('accept_request', { requestId });
  delete requests[requestId];
  renderRequests();
}

socket.on('request_accepted', ({roomId, role})=> startCall(roomId, role));

// ---- Call ----
function startCall(roomId, role){
  $('call').classList.add('open');
  $('connecting').style.display='block';
  call = createCall({
    socket, roomId, role,
    localVideo: $('localVideo'), remoteVideo: $('remoteVideo'),
    onEnd: endCall,
  });
  $('remoteVideo').onplaying = ()=>{ $('connecting').style.display='none'; };
  call.start().catch(err=>{ toast('Camera/mic blocked: '+err.message); endCall(); });
}
function endCall(){ $('call').classList.remove('open'); if(call){ call.end(); call=null; } }
$('hangBtn').addEventListener('click', ()=>{ if(call) call.end(); endCall(); });
$('muteBtn').addEventListener('click', e=>{ if(!call)return; e.currentTarget.classList.toggle('off', call.toggleMute()); });
$('videoBtn').addEventListener('click', e=>{ if(!call)return; e.currentTarget.classList.toggle('off', call.toggleVideo()); });
