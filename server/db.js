/**
 * server/db.js
 * ------------
 * Lightweight, zero-native-build persistent JSON database for Mojave Caravan.
 * Stores user accounts, custom decks, leveling progress, feedback/bug reports,
 * and website statistics.
 *
 * NOTE FOR BEGINNERS:
 * Using a JSON file (`data/caravan-db.json`) makes it easy to inspect your
 * database in any text editor without installing extra database software.
 * When you scale up later, you can swap these functions for PostgreSQL or SQLite.
 */

const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'caravan-db.json');

// Default 52-card standard deck IDs (e.g., "S_A", "H_10", "D_K")
function createStandard52Deck() {
  const suits = ['S', 'H', 'D', 'C'];
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const cards = [];
  for (const s of suits) {
    for (const r of ranks) {
      cards.push(`${s}_${r}`);
    }
  }
  return cards;
}

function ensureDbFile() {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    const initialData = {
      users: {},
      feedback: [],
      stats: {
        totalMatches: 0,
        casualMatches: 0,
        competitiveMatches: 0,
        soloMatches: 0,
        dailyActivity: {}
      }
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(initialData, null, 2));
  }
}

function readDb() {
  ensureDbFile();
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function writeDb(data) {
  ensureDbFile();
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

function getUser(username) {
  const db = readDb();
  return db.users[username.toLowerCase()] || null;
}

function createUser({ username, passwordHash, email = '' }) {
  const db = readDb();
  const key = username.toLowerCase();
  if (db.users[key]) return null;

  const standard52 = createStandard52Deck();
  const user = {
    username,
    email,
    passwordHash,
    isAdmin: false,
    banned: false,
    level: 1,
    xp: 0,
    wins: 0,
    losses: 0,
    collection: [...standard52], // Starts with standard 52-card deck
    customDeck: [...standard52], // Used for Competitive matchmaking
    pendingChoiceRewards: 0,     // Awarded every 20 levels (3 cards of choice)
    createdAt: new Date().toISOString()
  };

  db.users[key] = user;
  writeDb(db);
  return user;
}

function updateUser(username, updaterFn) {
  const db = readDb();
  const key = username.toLowerCase();
  if (!db.users[key]) return null;
  db.users[key] = updaterFn(db.users[key]);
  writeDb(db);
  return db.users[key];
}

function listUsers() {
  const db = readDb();
  return Object.values(db.users).map(({ passwordHash, ...safe }) => safe);
}

function addFeedback({ username, category, message }) {
  const db = readDb();
  const entry = {
    id: Date.now().toString(36),
    username: username || 'Guest',
    category: category || 'Feedback',
    message,
    resolved: false,
    createdAt: new Date().toISOString()
  };
  db.feedback.unshift(entry);
  writeDb(db);
  return entry;
}

function recordMatch(mode) {
  const db = readDb();
  db.stats.totalMatches += 1;
  if (mode === 'casual') db.stats.casualMatches += 1;
  if (mode === 'competitive') db.stats.competitiveMatches += 1;
  if (mode === 'solo') db.stats.soloMatches += 1;

  const day = new Date().toISOString().slice(0, 10);
  db.stats.dailyActivity[day] = (db.stats.dailyActivity[day] || 0) + 1;
  writeDb(db);
}

module.exports = {
  readDb,
  writeDb,
  getUser,
  createUser,
  updateUser,
  listUsers,
  addFeedback,
  recordMatch,
  createStandard52Deck
};
