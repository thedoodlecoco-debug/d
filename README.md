# Discord Firebase Backend (Render-ready)

Backend uses Firebase Auth + Firestore for real-time chat. Socket.IO included.

## Deployment
1. Push repo to GitHub
2. Create a Web Service on Render
3. Build command: `npm install`
4. Start command: `node server.js`
5. Set env var `FIREBASE_SERVICE_ACCOUNT` (base64 encoded JSON of service account)

## Client snippet
```js
const token = await firebase.auth().currentUser.getIdToken();
const socket = io('https://your-render-app.onrender.com', { auth: { token } });
socket.emit('joinRoom', { room: 'global' });
socket.on('message:new', msg => console.log(msg));
```

Events: user:joined, user:left, typing, message:new, message:animated, room:history
