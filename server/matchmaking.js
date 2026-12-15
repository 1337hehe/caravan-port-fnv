/**
 * server/matchmaking.js
 * ---------------------
 * Handles live WebSocket matchmaking for two queues:
 *   - 'casual': Both players use a standard 52-card deck.
 *   - 'competitive': Players bring their saved Personal Card Deck.
 *
 * When 2 players are in the same queue, they are paired into a room
 * and their moves are relayed in real time.
 */

const { recordMatch } = require('./db');

const queues = {
  casual: [],
  competitive: []
};

const rooms = new Map();

function attachMatchmaking(wss) {
  wss.on('connection', (ws) => {
    ws.id = Math.random().toString(36).slice(2, 10);
    ws.roomId = null;
    ws.queueMode = null;

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      // 1. Join Casual or Competitive Queue
      if (msg.type === 'JOIN_QUEUE') {
        const mode = msg.mode === 'competitive' ? 'competitive' : 'casual';
        removeFromQueues(ws);

        ws.playerInfo = {
          username: msg.username || 'Guest',
          level: msg.level || 1,
          deck: Array.isArray(msg.deck) ? msg.deck : null
        };
        ws.queueMode = mode;

        const queue = queues[mode];
        if (queue.length > 0) {
          const opponent = queue.shift();
          createRoom(opponent, ws, mode);
        } else {
          queue.push(ws);
          ws.send(JSON.stringify({ type: 'QUEUED', mode }));
        }
      }

      // 2. Leave Queue
      if (msg.type === 'LEAVE_QUEUE') {
        removeFromQueues(ws);
      }

      // 3. Relay Game Move to Opponent
      if (msg.type === 'GAME_ACTION' && ws.roomId) {
        const room = rooms.get(ws.roomId);
        if (!room) return;
        const target = room.p1 === ws ? room.p2 : room.p1;
        if (target.readyState === 1) {
          target.send(JSON.stringify({ type: 'OPPONENT_ACTION', action: msg.action }));
        }
      }

      // 4. Match Finished
      if (msg.type === 'MATCH_END' && ws.roomId) {
        const room = rooms.get(ws.roomId);
        if (room) {
          recordMatch(room.mode);
          rooms.delete(ws.roomId);
          room.p1.roomId = null;
          room.p2.roomId = null;
        }
      }
    });

    ws.on('close', () => {
      removeFromQueues(ws);
      if (ws.roomId) {
        const room = rooms.get(ws.roomId);
        if (room) {
          const other = room.p1 === ws ? room.p2 : room.p1;
          if (other && other.readyState === 1) {
            other.send(JSON.stringify({ type: 'OPPONENT_DISCONNECTED' }));
          }
          rooms.delete(ws.roomId);
        }
      }
    });
  });
}

function removeFromQueues(ws) {
  ['casual', 'competitive'].forEach((m) => {
    const idx = queues[m].indexOf(ws);
    if (idx !== -1) queues[m].splice(idx, 1);
  });
  ws.queueMode = null;
}

function createRoom(p1, p2, mode) {
  const roomId = `room_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  p1.roomId = roomId;
  p2.roomId = roomId;
  p1.queueMode = null;
  p2.queueMode = null;

  rooms.set(roomId, { id: roomId, p1, p2, mode });

  p1.send(JSON.stringify({
    type: 'MATCH_FOUND',
    roomId,
    mode,
    role: 'host',
    opponent: p2.playerInfo
  }));

  p2.send(JSON.stringify({
    type: 'MATCH_FOUND',
    roomId,
    mode,
    role: 'guest',
    opponent: p1.playerInfo
  }));
}

module.exports = { attachMatchmaking };
