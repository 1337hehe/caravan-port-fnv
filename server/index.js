/**
 * server/index.js
 * ---------------
 * Main Express + WebSocket server for Mojave Caravan.
 * Serves the static frontend from /public and exposes REST endpoints for:
 *   - Auth (check username, register, login, profile)
 *   - Personal Deck & Leveling XP progression
 *   - Feedback & Bug Reports
 *   - Admin Dashboard (Accounts DB, Ban/Unban, Promote, Website Stats)
 */

const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { WebSocketServer } = require('ws');

const {
  readDb,
  writeDb,
  getUser,
  createUser,
  updateUser,
  listUsers,
  addFeedback,
  recordMatch
} = require('./db');
const { attachMatchmaking } = require('./matchmaking');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-mojave-caravan-secret';

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// Middleware: Verify JWT session token
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not authenticated' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = getUser(payload.username);
    if (!user) return res.status(401).json({ error: 'Account not found' });
    if (user.banned) return res.status(403).json({ error: 'This account is banned.' });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' });
  }
}

// Middleware: Verify Administrator role
function requireAdmin(req, res, next) {
  if (!req.user || !req.user.isAdmin) {
    return res.status(403).json({ error: 'Administrator privileges required' });
  }
  next();
}

function sanitizeUser(user) {
  const { passwordHash, ...safe } = user;
  return safe;
}

// --- AUTH ROUTES ---

// Check if a username exists (tetr.io-style first step)
app.get('/api/auth/check/:username', (req, res) => {
  const user = getUser(req.params.username);
  res.json({ exists: Boolean(user), banned: user ? Boolean(user.banned) : false });
});

// Register a new account (username + password, optional email)
app.post('/api/auth/register', async (req, res) => {
  const { username, password, email } = req.body || {};
  if (!username || !password || username.trim().length < 2) {
    return res.status(400).json({ error: 'Username (min 2 chars) and password are required.' });
  }
  if (getUser(username.trim())) {
    return res.status(409).json({ error: 'Username is already taken.' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = createUser({ username: username.trim(), passwordHash, email: (email || '').trim() });
  const token = jwt.sign({ username: user.username }, JWT_SECRET, { expiresIn: '30d' });
  res.status(201).json({ token, user: sanitizeUser(user) });
});

// Log in to an existing account
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body || {};
  const user = getUser((username || '').trim());
  if (!user) return res.status(404).json({ error: 'Account not found.' });
  if (user.banned) return res.status(403).json({ error: 'This account has been banned.' });

  const ok = await bcrypt.compare(password || '', user.passwordHash);
  if (!ok) return res.status(401).json({ error: 'Incorrect password.' });

  const token = jwt.sign({ username: user.username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: sanitizeUser(user) });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

// --- DECK & LEVELING ROUTES ---

app.post('/api/deck', requireAuth, (req, res) => {
  const { customDeck } = req.body || {};
  if (!Array.isArray(customDeck) || customDeck.length < 30) {
    return res.status(400).json({ error: 'Competitive deck must contain at least 30 cards.' });
  }
  const updated = updateUser(req.user.username, (u) => ({ ...u, customDeck }));
  res.json({ user: sanitizeUser(updated) });
});

app.post('/api/progress/match', requireAuth, (req, res) => {
  const { won, mode } = req.body || {};
  recordMatch(mode || 'solo');

  const xpEarned = won ? 120 : 45;
  let leveledUpTo = null;
  let randomReward = null;
  let choiceRewardsAdded = 0;

  const updated = updateUser(req.user.username, (u) => {
    let xp = u.xp + xpEarned;
    let level = u.level;
    let collection = [...u.collection];
    let pendingChoiceRewards = u.pendingChoiceRewards || 0;

    // Simple XP curve: level * 150 XP per level
    while (xp >= level * 150) {
      xp -= level * 150;
      level += 1;
      leveledUpTo = level;

      // Every 20 levels: 3 cards of player's choice
      if (level % 20 === 0) {
        pendingChoiceRewards += 3;
        choiceRewardsAdded += 3;
      } else if (level % 5 === 0) {
        // Every 5 levels (5, 10, 15, 25, 30...): 1 random bonus card
        const pool = ['S_A', 'H_A', 'D_A', 'C_A', 'S_K', 'H_K', 'D_J', 'C_Q', 'JOKER_B', 'JOKER_R'];
        randomReward = pool[Math.floor(Math.random() * pool.length)];
        collection.push(randomReward);
      }
    }

    return {
      ...u,
      xp,
      level,
      wins: u.wins + (won ? 1 : 0),
      losses: u.losses + (won ? 0 : 1),
      collection,
      pendingChoiceRewards
    };
  });

  res.json({
    user: sanitizeUser(updated),
    xpEarned,
    leveledUpTo,
    randomReward,
    choiceRewardsAdded
  });
});

app.post('/api/progress/claim-choice', requireAuth, (req, res) => {
  const { cards } = req.body || {};
  if (!Array.isArray(cards) || cards.length !== 3) {
    return res.status(400).json({ error: 'Please choose exactly 3 cards.' });
  }
  if ((req.user.pendingChoiceRewards || 0) < 3) {
    return res.status(400).json({ error: 'No pending level-20 card choices available.' });
  }
  const updated = updateUser(req.user.username, (u) => ({
    ...u,
    collection: [...u.collection, ...cards],
    pendingChoiceRewards: Math.max(0, (u.pendingChoiceRewards || 0) - 3)
  }));
  res.json({ user: sanitizeUser(updated) });
});

// --- FEEDBACK / BUG REPORT ROUTE ---

app.post('/api/feedback', (req, res) => {
  const { username, category, message } = req.body || {};
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Message cannot be empty.' });
  }
  const entry = addFeedback({ username, category, message: message.trim() });
  res.status(201).json({ entry });
});

// --- ADMIN ROUTES ---

app.get('/api/admin/overview', requireAuth, requireAdmin, (req, res) => {
  const db = readDb();
  res.json({
    accounts: listUsers(),
    feedback: db.feedback,
    stats: db.stats
  });
});

app.post('/api/admin/ban', requireAuth, requireAdmin, (req, res) => {
  const { username, banned } = req.body || {};
  const updated = updateUser(username, (u) => ({ ...u, banned: Boolean(banned) }));
  if (!updated) return res.status(404).json({ error: 'Account not found.' });
  res.json({ user: sanitizeUser(updated) });
});

app.post('/api/admin/promote', requireAuth, requireAdmin, (req, res) => {
  const { username, isAdmin } = req.body || {};
  const updated = updateUser(username, (u) => ({ ...u, isAdmin: Boolean(isAdmin) }));
  if (!updated) return res.status(404).json({ error: 'Account not found.' });
  res.json({ user: sanitizeUser(updated) });
});

app.post('/api/admin/feedback/:id/resolve', requireAuth, requireAdmin, (req, res) => {
  const db = readDb();
  const item = db.feedback.find((f) => f.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Report not found.' });
  item.resolved = !item.resolved;
  writeDb(db);
  res.json({ item });
});

// Start HTTP + WebSocket Server
const server = http.createServer(app);
const wss = new WebSocketServer({ server });
attachMatchmaking(wss);

server.listen(PORT, () => {
  console.log(`Mojave Caravan server running on http://localhost:${PORT}`);
});
