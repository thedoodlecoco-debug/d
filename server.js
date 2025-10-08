import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import admin from 'firebase-admin';

dotenv.config();

if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.error('FIREBASE_SERVICE_ACCOUNT env var not set. Exiting.');
  process.exit(1);
}

const serviceAccount = JSON.parse(
  Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT, 'base64').toString('utf8')
);

admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });

const db = admin.firestore();
const app = express();
const server = http.createServer(app);
app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => res.json({ ok: true }));

app.get('/api/messages', async (req, res) => {
  try {
    const limit = Math.min(100, parseInt(req.query.limit || '50', 10));
    const room = req.query.room || 'global';
    const snap = await db.collection('messages')
      .where('room', '==', room)
      .orderBy('createdAt', 'desc')
      .limit(limit).get();
    const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    res.json(docs.reverse());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  }
});

const io = new Server(server, { cors: { origin: '*' } });

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Auth token required'));
    const decoded = await admin.auth().verifyIdToken(token);
    socket.user = { uid: decoded.uid, ...decoded };
    next();
  } catch (err) {
    console.error('Socket auth error', err.message);
    next(new Error('Authentication error'));
  }
});

io.on('connection', socket => {
  const user = socket.user;
  console.log('socket connected', user.uid);

  socket.on('joinRoom', async ({ room = 'global' } = {}) => {
    socket.join(room);
    socket.to(room).emit('user:joined', { uid: user.uid, name: user.name || user.email || 'Anonymous' });
    try {
      const snap = await db.collection('messages')
        .where('room', '==', room)
        .orderBy('createdAt', 'desc')
        .limit(50)
        .get();
      const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() })).reverse();
      socket.emit('room:history', msgs);
    } catch (e) { console.error('history error', e); }
  });

  socket.on('leaveRoom', ({ room = 'global' } = {}) => {
    socket.leave(room);
    socket.to(room).emit('user:left', { uid: user.uid });
  });

  socket.on('typing', ({ room = 'global', typing = true } = {}) => {
    socket.to(room).emit('typing', { uid: user.uid, typing });
  });

  socket.on('sendMessage', async ({ room = 'global', content } = {}) => {
    if (!content || !String(content).trim()) return;
    const doc = {
      room,
      content: String(content).trim(),
      authorUid: user.uid,
      authorName: user.name || user.email || 'Anonymous',
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    };
    try {
      const ref = await db.collection('messages').add(doc);
      const snap = await ref.get();
      const saved = { id: ref.id, ...snap.data() };
      io.to(room).emit('message:new', saved);
      io.to(room).emit('message:animated', { id: ref.id, animation: 'pop', speed: 'fast' });
    } catch (err) { console.error('save message error', err); }
  });

  socket.on('disconnecting', () => {
    const rooms = Array.from(socket.rooms).filter(r => r !== socket.id);
    rooms.forEach(r => socket.to(r).emit('user:left', { uid: user.uid }));
  });

  socket.on('disconnect', () => { console.log('socket disconnected', user.uid); });
});

const PORT = process.env.PORT || 10000;
server.listen(PORT, () => console.log('Server running on port', PORT));
