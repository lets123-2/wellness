/**
 * Haven Wellness — backend
 * - REST: concerns + doctors (with concern-based matching)
 * - Realtime (Socket.IO):
 *     patient -> request_session -> doctor gets incoming_request
 *     doctor  -> accept_request  -> both get request_accepted (roomId + role)
 *     WebRTC signaling (offer/answer/ICE) relayed within the room
 */
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// Seed data (acts as the "database"). Each doctor is tagged with concern keys.
// ---------------------------------------------------------------------------
const concerns = [
  { key: 'stress',       title: 'Stress & Burnout',      icon: '😮‍💨', desc: "When everything feels like too much." },
  { key: 'anxiety',      title: 'Anxiety & Overthinking', icon: '🌀',  desc: "Racing thoughts that won't switch off." },
  { key: 'depression',   title: 'Depression & Sadness',  icon: '🌧️', desc: 'Low mood, low energy, feeling disconnected.' },
  { key: 'relationship', title: 'Relationship Problems', icon: '💔',  desc: 'Tension or trouble communicating.' },
  { key: 'family',       title: 'Family Issues',         icon: '🏠',  desc: 'Conflict and change at home.' },
  { key: 'loneliness',   title: 'Loneliness',            icon: '🌙',  desc: 'Feeling unseen or isolated.' },
  { key: 'grief',        title: 'Grief & Loss',          icon: '🕊️', desc: 'Working through a meaningful loss.' },
  { key: 'career',       title: 'Career Confusion',      icon: '🧭',  desc: 'Unsure of direction or next move.' },
  { key: 'student',      title: 'Student Stress',        icon: '📚',  desc: 'Exam and deadline pressure.' },
  { key: 'sleep',        title: 'Sleep Problems',        icon: '😴',  desc: 'Trouble falling or staying asleep.' },
  { key: 'confidence',   title: 'Low Self-Confidence',   icon: '🌱',  desc: 'Self-doubt holding you back.' },
  { key: 'anger',        title: 'Anger Management',      icon: '🌊',  desc: 'Reactions bigger than the moment.' },
];

const doctors = [
  { id: 1, name: 'Dr. Aanya Rao',   spec: 'Clinical Psychologist', years: 11, rating: 4.9, color: '#5aa784', tags: ['stress', 'burnout', 'anxiety', 'sleep'] },
  { id: 2, name: 'Marcus Kelly',    spec: 'CBT Therapist',         years: 8,  rating: 4.8, color: '#4a90a4', tags: ['anxiety', 'confidence', 'student'] },
  { id: 3, name: 'Dr. Sara Patel',  spec: 'Grief Counsellor',      years: 14, rating: 5.0, color: '#7ec79f', tags: ['grief', 'depression', 'loneliness'] },
  { id: 4, name: 'Liam Nguyen',     spec: 'Relationship Therapist',years: 7,  rating: 4.7, color: '#6f9bd0', tags: ['relationship', 'family', 'anger'] },
  { id: 5, name: 'Dr. Hana Yusuf',  spec: 'Psychiatrist',          years: 16, rating: 4.9, color: '#8a7bd8', tags: ['depression', 'anxiety', 'sleep'] },
  { id: 6, name: 'Ravi Menon',      spec: 'Career & Life Coach',   years: 9,  rating: 4.6, color: '#d89a5a', tags: ['career', 'confidence', 'stress', 'student'] },
  { id: 7, name: 'Dr. Elena Cruz',  spec: 'Family Therapist',      years: 12, rating: 4.8, color: '#5aa7a4', tags: ['family', 'relationship', 'loneliness'] },
  { id: 8, name: 'Noah Berg',       spec: 'Mindfulness Coach',     years: 6,  rating: 4.7, color: '#7fae5a', tags: ['anger', 'stress', 'sleep', 'anxiety'] },
];

// ---------------------------------------------------------------------------
// REST API
// ---------------------------------------------------------------------------
app.get('/api/concerns', (_req, res) => res.json(concerns));

app.get('/api/doctors', (req, res) => {
  const { concern } = req.query;
  let list = doctors;
  if (concern) list = doctors.filter((d) => d.tags.includes(concern));
  // attach live online flag
  res.json(list.map((d) => ({ ...d, online: onlineDoctors.has(String(d.id)) })));
});

app.get('/api/doctors/:id', (req, res) => {
  const d = doctors.find((x) => String(x.id) === String(req.params.id));
  if (!d) return res.status(404).json({ error: 'Doctor not found' });
  res.json({ ...d, online: onlineDoctors.has(String(d.id)) });
});

// ---------------------------------------------------------------------------
// Realtime state
// ---------------------------------------------------------------------------
const onlineDoctors = new Map(); // doctorId -> socket.id
const requests = new Map();      // requestId -> { doctorId, patientSocket, patientName, concern, status, roomId }

io.on('connection', (socket) => {
  // A doctor comes online from the doctor dashboard
  socket.on('register_doctor', ({ doctorId }) => {
    const id = String(doctorId);
    onlineDoctors.set(id, socket.id);
    socket.data.doctorId = id;
    socket.join('doctor:' + id);
    io.emit('doctor_status', { doctorId: id, online: true });
  });

  // Patient asks a specific doctor for a session
  socket.on('request_session', ({ doctorId, patientName, concern }) => {
    const requestId = 'req_' + Math.random().toString(36).slice(2, 9);
    const docSocket = onlineDoctors.get(String(doctorId));
    requests.set(requestId, {
      requestId,
      doctorId: String(doctorId),
      patientSocket: socket.id,
      patientName: patientName || 'A patient',
      concern: concern || '',
      status: 'pending',
    });
    socket.emit('request_sent', { requestId, online: !!docSocket });
    if (docSocket) {
      io.to(docSocket).emit('incoming_request', {
        requestId,
        patientName: patientName || 'A patient',
        concern: concern || '',
      });
    }
  });

  // Doctor accepts -> create a room, put both sockets in it, tell both roles
  socket.on('accept_request', ({ requestId }) => {
    const r = requests.get(requestId);
    if (!r || r.status !== 'pending') return;
    r.status = 'accepted';
    const roomId = 'room_' + requestId;
    r.roomId = roomId;

    socket.join(roomId); // doctor (callee)
    const patientSock = io.sockets.sockets.get(r.patientSocket);
    if (patientSock) patientSock.join(roomId); // patient (caller)

    io.to(r.patientSocket).emit('request_accepted', { roomId, role: 'caller', requestId });
    socket.emit('request_accepted', { roomId, role: 'callee', requestId });
  });

  // Doctor declines
  socket.on('decline_request', ({ requestId }) => {
    const r = requests.get(requestId);
    if (!r) return;
    r.status = 'declined';
    io.to(r.patientSocket).emit('request_declined', { requestId });
  });

  // Patient cancels while waiting
  socket.on('cancel_request', ({ requestId }) => {
    const r = requests.get(requestId);
    if (!r) return;
    const docSocket = onlineDoctors.get(r.doctorId);
    if (docSocket) io.to(docSocket).emit('request_cancelled', { requestId });
    requests.delete(requestId);
  });

  // Callee signals it is ready; relay to caller so it creates the offer
  socket.on('peer_ready', ({ roomId }) => {
    socket.to(roomId).emit('peer_ready');
  });

  // WebRTC signaling relay (offer / answer / ICE candidates)
  socket.on('signal', ({ roomId, data }) => {
    socket.to(roomId).emit('signal', { data });
  });

  // Either side hangs up
  socket.on('hangup', ({ roomId }) => {
    socket.to(roomId).emit('peer_hangup');
  });

  socket.on('disconnect', () => {
    if (socket.data.doctorId) {
      onlineDoctors.delete(socket.data.doctorId);
      io.emit('doctor_status', { doctorId: socket.data.doctorId, online: false });
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  Haven Wellness running:`);
  console.log(`  Patient  ->  http://localhost:${PORT}/`);
  console.log(`  Doctor   ->  http://localhost:${PORT}/doctor.html\n`);
});
