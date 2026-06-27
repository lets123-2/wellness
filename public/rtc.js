/**
 * createCall — minimal WebRTC peer connection over a Socket.IO room.
 * role: 'caller' (creates offer) or 'callee' (answers).
 * Uses a public STUN server. For calls across strict NATs/firewalls you would
 * also need a TURN server (see README).
 */
function createCall({ socket, roomId, role, localVideo, remoteVideo, onEnd }) {
  const config = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
  let pc = null;
  let localStream = null;
  let peerReady = false;
  let ended = false;

  async function setupMedia() {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    if (localVideo) { localVideo.srcObject = localStream; localVideo.muted = true; }

    pc = new RTCPeerConnection(config);
    localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));

    pc.ontrack = (e) => { if (remoteVideo) remoteVideo.srcObject = e.streams[0]; };
    pc.onicecandidate = (e) => {
      if (e.candidate) socket.emit('signal', { roomId, data: { kind: 'candidate', payload: e.candidate } });
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) end(false);
    };
  }

  async function maybeOffer() {
    if (role === 'caller' && pc && peerReady && !ended) {
      peerReady = false;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('signal', { roomId, data: { kind: 'offer', payload: offer } });
    }
  }

  socket.on('peer_ready', () => { peerReady = true; maybeOffer(); });

  socket.on('signal', async ({ data }) => {
    if (!pc || ended) return;
    try {
      if (data.kind === 'offer') {
        await pc.setRemoteDescription(new RTCSessionDescription(data.payload));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('signal', { roomId, data: { kind: 'answer', payload: answer } });
      } else if (data.kind === 'answer') {
        await pc.setRemoteDescription(new RTCSessionDescription(data.payload));
      } else if (data.kind === 'candidate') {
        await pc.addIceCandidate(new RTCIceCandidate(data.payload));
      }
    } catch (err) {
      console.error('signal error', err);
    }
  });

  socket.on('peer_hangup', () => end(false));

  async function start() {
    await setupMedia();
    if (role === 'callee') {
      socket.emit('peer_ready', { roomId }); // tell caller we are ready
    } else {
      maybeOffer(); // in case peer_ready already arrived
    }
  }

  function end(notify = true) {
    if (ended) return;
    ended = true;
    if (notify) socket.emit('hangup', { roomId });
    if (pc) pc.close();
    if (localStream) localStream.getTracks().forEach((t) => t.stop());
    pc = null; localStream = null;
    if (onEnd) onEnd();
  }

  function toggleMute() {
    if (!localStream) return false;
    const track = localStream.getAudioTracks()[0];
    if (track) { track.enabled = !track.enabled; return !track.enabled; }
    return false;
  }
  function toggleVideo() {
    if (!localStream) return false;
    const track = localStream.getVideoTracks()[0];
    if (track) { track.enabled = !track.enabled; return !track.enabled; }
    return false;
  }

  return { start, end, toggleMute, toggleVideo };
}
