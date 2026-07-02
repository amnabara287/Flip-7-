const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 8;
const MIN_PLAYERS = 2;
const WIN_SCORE = 200;
const FLIP_BONUS = 15;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static('public'));

const rooms = new Map();

function makeRoomCode() {
  let code = '';
  do {
    code = Array.from({ length: 5 }, () => ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function shuffle(cards) {
  const arr = cards.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createDeck() {
  const cards = [];

  // Number cards: 0 appears once, 1 appears once, 2 appears twice, etc. Higher values are riskier.
  cards.push({ type: 'number', value: 0, label: '0' });
  for (let value = 1; value <= 12; value += 1) {
    const copies = value;
    for (let i = 0; i < copies; i += 1) cards.push({ type: 'number', value, label: String(value) });
  }

  // Original generic special cards. These avoid using official branding/assets.
  [2, 4, 6, 8, 10].forEach((value) => {
    for (let i = 0; i < 2; i += 1) cards.push({ type: 'boost', value, label: `+${value}` });
  });
  for (let i = 0; i < 6; i += 1) cards.push({ type: 'shield', value: 1, label: 'Shield' });
  for (let i = 0; i < 4; i += 1) cards.push({ type: 'freeze', value: 0, label: 'Freeze' });
  for (let i = 0; i < 4; i += 1) cards.push({ type: 'triple', value: 0, label: 'Flip 3' });

  return shuffle(cards);
}

function roundScore(player) {
  const numberTotal = player.numbers.reduce((sum, card) => sum + card.value, 0);
  const boostTotal = player.boosts.reduce((sum, card) => sum + card.value, 0);
  return numberTotal + boostTotal;
}

function visiblePlayer(player) {
  return {
    id: player.id,
    name: player.name,
    isHost: player.isHost,
    total: player.total,
    numbers: player.numbers,
    boosts: player.boosts,
    shields: player.shields,
    active: player.active,
    busted: player.busted,
    banked: player.banked,
    connected: player.connected,
    roundScore: roundScore(player)
  };
}

function roomState(room) {
  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    currentPlayerId: room.currentPlayerId,
    roundNumber: room.roundNumber,
    deckCount: room.deck.length,
    lastCard: room.lastCard,
    message: room.message,
    winnerId: room.winnerId,
    winScore: WIN_SCORE,
    flipBonus: FLIP_BONUS,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    players: room.order.map((id) => visiblePlayer(room.players.get(id))).filter(Boolean),
    log: room.log.slice(-8)
  };
}

function emitRoom(room) {
  io.to(room.code).emit('room:update', roomState(room));
}

function log(room, text) {
  room.log.push({ text, at: Date.now() });
  if (room.log.length > 80) room.log = room.log.slice(-80);
}

function getRoomBySocket(socket) {
  const code = socket.data.roomCode;
  if (!code) return null;
  return rooms.get(code) || null;
}

function createRoom(hostSocket, name) {
  const code = makeRoomCode();
  const player = createPlayer(hostSocket.id, name, true);
  const room = {
    code,
    phase: 'lobby',
    hostId: hostSocket.id,
    players: new Map([[hostSocket.id, player]]),
    order: [hostSocket.id],
    currentIndex: 0,
    currentPlayerId: null,
    deck: [],
    discard: [],
    lastCard: null,
    roundNumber: 0,
    winnerId: null,
    message: 'Waiting for players.',
    log: []
  };
  rooms.set(code, room);
  hostSocket.data.roomCode = code;
  hostSocket.join(code);
  log(room, `${player.name} created the room.`);
  return room;
}

function createPlayer(id, name, isHost = false) {
  const safeName = String(name || 'Player').trim().slice(0, 18) || 'Player';
  return {
    id,
    name: safeName,
    isHost,
    connected: true,
    total: 0,
    numbers: [],
    boosts: [],
    shields: 0,
    active: false,
    busted: false,
    banked: false
  };
}

function joinRoom(socket, code, name) {
  const room = rooms.get(String(code || '').trim().toUpperCase());
  if (!room) throw new Error('Room not found. Check the code and try again.');
  if (room.players.size >= MAX_PLAYERS) throw new Error('Room is full. Maximum is 8 players.');
  if (room.phase !== 'lobby') throw new Error('This game already started. Create a new room or wait for the next game.');
  const player = createPlayer(socket.id, name, false);
  room.players.set(socket.id, player);
  room.order.push(socket.id);
  socket.data.roomCode = room.code;
  socket.join(room.code);
  log(room, `${player.name} joined the room.`);
  return room;
}

function resetPlayerForRound(player) {
  player.numbers = [];
  player.boosts = [];
  player.shields = 0;
  player.active = true;
  player.busted = false;
  player.banked = false;
}

function startGame(room, socketId) {
  if (room.hostId !== socketId) throw new Error('Only the host can start the game.');
  if (room.players.size < MIN_PLAYERS) throw new Error('You need at least 2 players to start.');
  if (room.players.size > MAX_PLAYERS) throw new Error('Maximum 8 players allowed.');
  room.order.forEach((id) => {
    const player = room.players.get(id);
    player.total = 0;
  });
  room.roundNumber = 0;
  room.winnerId = null;
  log(room, 'The game started. First player to 200 points wins.');
  startRound(room);
}

function startRound(room) {
  room.phase = 'playing';
  room.roundNumber += 1;
  room.deck = createDeck();
  room.discard = [];
  room.lastCard = null;
  room.currentIndex = 0;
  room.order.forEach((id) => {
    const player = room.players.get(id);
    if (player) resetPlayerForRound(player);
  });
  room.currentPlayerId = room.order[0] || null;
  room.message = `Round ${room.roundNumber}. Draw or bank when it is your turn.`;
  log(room, `Round ${room.roundNumber} started.`);
}

function nextActivePlayer(room) {
  const total = room.order.length;
  if (!total) return null;

  for (let steps = 0; steps < total; steps += 1) {
    room.currentIndex = (room.currentIndex + 1) % total;
    const nextId = room.order[room.currentIndex];
    const nextPlayer = room.players.get(nextId);
    if (nextPlayer && nextPlayer.active) {
      room.currentPlayerId = nextId;
      return nextId;
    }
  }
  room.currentPlayerId = null;
  return null;
}

function ensureDeck(room) {
  if (room.deck.length === 0) {
    room.deck = shuffle(room.discard);
    room.discard = [];
    log(room, 'The discard pile was shuffled into a new deck.');
  }
}

function drawOne(room) {
  ensureDeck(room);
  const card = room.deck.pop();
  room.lastCard = card || null;
  if (card) room.discard.push(card);
  return card;
}

function processDraw(room, player, source = 'normal') {
  if (!player.active) return;
  const card = drawOne(room);
  if (!card) return;

  if (source === 'triple') log(room, `${player.name} flips an extra card: ${card.label}.`);
  else log(room, `${player.name} flips ${card.label}.`);

  if (card.type === 'number') {
    const duplicate = player.numbers.some((owned) => owned.value === card.value);
    if (duplicate) {
      if (player.shields > 0) {
        player.shields -= 1;
        room.message = `${player.name} used a Shield to survive a duplicate ${card.value}.`;
        log(room, `${player.name} used a Shield and avoided busting.`);
      } else {
        player.active = false;
        player.busted = true;
        player.banked = false;
        room.message = `${player.name} busted on duplicate ${card.value}.`;
        log(room, `${player.name} busted and scores 0 this round.`);
      }
      return;
    }

    player.numbers.push(card);
    player.numbers.sort((a, b) => a.value - b.value);

    if (player.numbers.length >= 7) {
      const gained = roundScore(player) + FLIP_BONUS;
      player.total += gained;
      player.active = false;
      player.banked = true;
      room.message = `${player.name} hit 7 unique numbers and scored ${gained} including the +${FLIP_BONUS} bonus!`;
      log(room, `${player.name} hit 7 unique numbers. Round ends immediately.`);
      endRound(room);
    }
    return;
  }

  if (card.type === 'boost') {
    player.boosts.push(card);
    room.message = `${player.name} gained a +${card.value} boost.`;
    return;
  }

  if (card.type === 'shield') {
    player.shields += 1;
    room.message = `${player.name} gained a Shield. It blocks one duplicate number.`;
    return;
  }

  if (card.type === 'freeze') {
    const gained = roundScore(player);
    player.total += gained;
    player.active = false;
    player.banked = true;
    room.message = `${player.name} was frozen and banked ${gained} points.`;
    log(room, `${player.name} banks ${gained} points because of Freeze.`);
    return;
  }

  if (card.type === 'triple') {
    room.message = `${player.name} must flip 3 extra cards.`;
    for (let i = 0; i < 3; i += 1) {
      if (!player.active || room.phase !== 'playing') break;
      processDraw(room, player, 'triple');
    }
  }
}

function activePlayers(room) {
  return room.order.map((id) => room.players.get(id)).filter((p) => p && p.active);
}

function findWinner(room) {
  const winners = room.order.map((id) => room.players.get(id)).filter((p) => p && p.total >= WIN_SCORE);
  if (!winners.length) return null;
  winners.sort((a, b) => b.total - a.total);
  return winners[0];
}

function maybeEndRound(room) {
  if (room.phase !== 'playing') return;
  if (activePlayers(room).length === 0) endRound(room);
}

function endRound(room) {
  const winner = findWinner(room);
  if (winner) {
    room.phase = 'gameover';
    room.winnerId = winner.id;
    room.currentPlayerId = null;
    room.message = `${winner.name} wins with ${winner.total} points!`;
    log(room, `${winner.name} won the game.`);
    return;
  }

  room.phase = 'between';
  room.currentPlayerId = null;
  room.message = 'Round over. Host can start the next round.';
  log(room, 'Round over.');
}

function currentPlayer(room) {
  if (!room.currentPlayerId) return null;
  return room.players.get(room.currentPlayerId) || null;
}

function drawTurn(room, socketId) {
  if (room.phase !== 'playing') throw new Error('The round is not active.');
  const player = currentPlayer(room);
  if (!player || player.id !== socketId) throw new Error('It is not your turn.');
  if (!player.active) throw new Error('You are not active this round.');

  processDraw(room, player);

  if (room.phase === 'playing') {
    maybeEndRound(room);
    if (room.phase === 'playing' && player.active) nextActivePlayer(room);
    if (room.phase === 'playing' && !player.active) nextActivePlayer(room);
  }
}

function bankTurn(room, socketId) {
  if (room.phase !== 'playing') throw new Error('The round is not active.');
  const player = currentPlayer(room);
  if (!player || player.id !== socketId) throw new Error('It is not your turn.');
  if (!player.active) throw new Error('You are not active this round.');

  const gained = roundScore(player);
  player.total += gained;
  player.active = false;
  player.banked = true;
  room.message = `${player.name} banked ${gained} points.`;
  log(room, `${player.name} banks ${gained} points.`);

  maybeEndRound(room);
  if (room.phase === 'playing') nextActivePlayer(room);
}

function nextRound(room, socketId) {
  if (room.hostId !== socketId) throw new Error('Only the host can start the next round.');
  if (room.phase !== 'between') throw new Error('You can only start the next round after a round ends.');
  startRound(room);
}

function returnToLobby(room, socketId) {
  if (room.hostId !== socketId) throw new Error('Only the host can return to lobby.');
  room.phase = 'lobby';
  room.currentPlayerId = null;
  room.winnerId = null;
  room.roundNumber = 0;
  room.deck = [];
  room.lastCard = null;
  room.message = 'Back in lobby.';
  room.order.forEach((id) => {
    const p = room.players.get(id);
    if (!p) return;
    p.total = 0;
    resetPlayerForRound(p);
    p.active = false;
  });
  log(room, 'Returned to lobby.');
}

function handleDisconnect(socket) {
  const room = getRoomBySocket(socket);
  if (!room) return;
  const player = room.players.get(socket.id);
  if (!player) return;
  log(room, `${player.name} left the room.`);
  room.players.delete(socket.id);
  room.order = room.order.filter((id) => id !== socket.id);

  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === socket.id) {
    room.hostId = room.order[0];
    room.order.forEach((id) => {
      const p = room.players.get(id);
      if (p) p.isHost = id === room.hostId;
    });
    const host = room.players.get(room.hostId);
    if (host) log(room, `${host.name} is now the host.`);
  }

  if (room.currentPlayerId === socket.id && room.phase === 'playing') {
    room.currentPlayerId = null;
    room.currentIndex = Math.max(0, room.currentIndex - 1);
    maybeEndRound(room);
    if (room.phase === 'playing') nextActivePlayer(room);
  }

  if (room.phase === 'lobby') room.message = 'Waiting for players.';
  emitRoom(room);
}

io.on('connection', (socket) => {
  socket.emit('hello', { id: socket.id });

  socket.on('room:create', ({ name }, ack = () => {}) => {
    try {
      const room = createRoom(socket, name);
      ack({ ok: true, code: room.code, playerId: socket.id });
      emitRoom(room);
    } catch (error) {
      ack({ ok: false, error: error.message });
    }
  });

  socket.on('room:join', ({ code, name }, ack = () => {}) => {
    try {
      const room = joinRoom(socket, code, name);
      ack({ ok: true, code: room.code, playerId: socket.id });
      emitRoom(room);
    } catch (error) {
      ack({ ok: false, error: error.message });
    }
  });

  socket.on('game:start', (ack = () => {}) => {
    try {
      const room = getRoomBySocket(socket);
      if (!room) throw new Error('You are not in a room.');
      startGame(room, socket.id);
      ack({ ok: true });
      emitRoom(room);
    } catch (error) {
      ack({ ok: false, error: error.message });
    }
  });

  socket.on('game:draw', (ack = () => {}) => {
    try {
      const room = getRoomBySocket(socket);
      if (!room) throw new Error('You are not in a room.');
      drawTurn(room, socket.id);
      ack({ ok: true });
      emitRoom(room);
    } catch (error) {
      ack({ ok: false, error: error.message });
    }
  });

  socket.on('game:bank', (ack = () => {}) => {
    try {
      const room = getRoomBySocket(socket);
      if (!room) throw new Error('You are not in a room.');
      bankTurn(room, socket.id);
      ack({ ok: true });
      emitRoom(room);
    } catch (error) {
      ack({ ok: false, error: error.message });
    }
  });

  socket.on('game:nextRound', (ack = () => {}) => {
    try {
      const room = getRoomBySocket(socket);
      if (!room) throw new Error('You are not in a room.');
      nextRound(room, socket.id);
      ack({ ok: true });
      emitRoom(room);
    } catch (error) {
      ack({ ok: false, error: error.message });
    }
  });

  socket.on('game:lobby', (ack = () => {}) => {
    try {
      const room = getRoomBySocket(socket);
      if (!room) throw new Error('You are not in a room.');
      returnToLobby(room, socket.id);
      ack({ ok: true });
      emitRoom(room);
    } catch (error) {
      ack({ ok: false, error: error.message });
    }
  });

  socket.on('disconnect', () => handleDisconnect(socket));
});

server.listen(PORT, () => {
  console.log(`Seven Flip Rooms running on http://localhost:${PORT}`);
});
