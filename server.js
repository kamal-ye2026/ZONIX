const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.ALLOWED_ORIGIN || true } });
const rooms = new Map();
const games = new Map();
const roomNames = { general: 'الغرفة العامة', games: 'غرفة اللاعبين', fun: 'غرفة الترفيه' };
const clean = (v, max) => String(v || '').replace(/[<>]/g, '').trim().slice(0, max);
function roomState(room) { if (!rooms.has(room)) rooms.set(room, { users: new Map(), messages: [] }); return rooms.get(room); }
function gameState(room) { if (!games.has(room)) games.set(room, { board: Array(9).fill(''), turn: 'X', players: {}, finished: false, result: '' }); return games.get(room); }
function publishGame(room) { io.to(room).emit('gameState', gameState(room)); }
app.get('/health', (_req, res) => res.json({ ok: true, app: 'ZONIX' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));
io.on('connection', socket => {
  let currentRoom = null, currentName = 'زائر';
  socket.on('join', payload => {
    const username = clean(payload && payload.username, 20);
    const room = clean(payload && payload.room, 20);
    if (username.length < 2 || !Object.hasOwn(roomNames, room)) return;
    if (currentRoom) { socket.leave(currentRoom); const old = roomState(currentRoom); old.users.delete(socket.id); io.to(currentRoom).emit('system', { text: currentName + ' غادر الغرفة' }); }
    currentRoom = room; currentName = username; socket.join(room);
    const state = roomState(room); state.users.set(socket.id, username);
    socket.emit('history', state.messages);
    socket.to(room).emit('system', { text: username + ' انضم إلى ' + roomNames[room] });
    publishGame(room);
  });
  socket.on('chat', payload => {
    if (!currentRoom) return;
    const text = clean(payload && payload.text, 500);
    if (!text) return;
    const state = roomState(currentRoom);
    const message = { username: currentName, text, at: Date.now() };
    state.messages.push(message); if (state.messages.length > 100) state.messages.shift();
    io.to(currentRoom).emit('message', message);
  });
  socket.on('play', payload => {
    if (!currentRoom) return;
    const g = gameState(currentRoom), index = Number(payload && payload.index);
    if (!Number.isInteger(index) || index < 0 || index > 8 || g.finished || g.board[index]) return;
    if (!g.players[socket.id]) {
      const used = Object.values(g.players);
      if (used.includes('X') && used.includes('O')) return;
      g.players[socket.id] = used.includes('X') ? 'O' : 'X';
    }
    if (g.players[socket.id] !== g.turn) return;
    g.board[index] = g.turn;
    const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    if (wins.some(line => line.every(n => g.board[n] === g.turn))) { g.finished = true; g.result = 'فاز اللاعب ' + g.turn + ' 🎉'; }
    else if (g.board.every(Boolean)) { g.finished = true; g.result = 'تعادل!'; }
    else g.turn = g.turn === 'X' ? 'O' : 'X';
    publishGame(currentRoom);
  });
  socket.on('newGame', () => { if (!currentRoom) return; games.set(currentRoom, { board: Array(9).fill(''), turn: 'X', players: {}, finished: false, result: '' }); publishGame(currentRoom); });
  socket.on('disconnect', () => { if (!currentRoom) return; const state = roomState(currentRoom); state.users.delete(socket.id); io.to(currentRoom).emit('system', { text: currentName + ' غادر الغرفة' }); });
});
const port = process.env.PORT || 3000;
server.listen(port, '0.0.0.0', () => console.log('ZONIX listening on ' + port));
