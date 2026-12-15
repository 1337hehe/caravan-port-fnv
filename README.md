# Mojave Caravan Online

A **Fallout: New Vegas** Caravan web game combining Pip-Boy HUD styling with **tetr.io**-inspired navigation, live WebSocket matchmaking, accounts, leveling rewards, custom decks, and an admin dashboard.

## Repository Structure

```text
mojave-caravan/
├── public/
│   └── index.html          # Frontend client (HUD, animations, game board, modals)
├── server/
│   ├── index.js            # Express REST API (auth, deck, leveling, feedback, admin)
│   ├── db.js               # Persistent JSON database (accounts, feedback, stats)
│   ├── matchmaking.js      # WebSocket server for Casual & Competitive live queues
│   └── promote-admin.js    # CLI tool to grant/revoke Administrator privileges
├── data/                   # Auto-created at runtime (stores caravan-db.json)
├── .env.example            # Environment variable template
└── package.json
```

## Local Setup

1. Install Node.js (v18+ recommended).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and set a strong `JWT_SECRET`.
4. Start the server:
   ```bash
   npm start
   ```
5. Open `http://localhost:3000` in your browser.

## How to Make an Account an Administrator

1. Register your account normally on the website (e.g., `Courier6`).
2. In your server terminal (or hosting provider's Shell tab), run:
   ```bash
   npm run promote-admin Courier6
   ```
3. Refresh the website—you will now see the **5th Card (Admin Stuff)** on the casino table! From there, you can also promote/demote or ban other accounts directly from **Admin Stuff → Accounts Database**.

## Deploying Online (Render / Railway / Fly.io)

Because this app uses **WebSockets** for live two-way multiplayer and a persistent server for accounts, deploy it to a Node.js host (not static-only hosts like GitHub Pages):

### Option A: Render.com (Free / Simple)
1. Push this folder to a GitHub repository.
2. Create a new **Web Service** on Render and connect your repo.
3. Set **Build Command** to `npm install` and **Start Command** to `npm start`.
4. Add environment variable `JWT_SECRET` (any long random string).
5. *(Optional)* Attach a Render Persistent Disk mounted at `/opt/render/project/src/data` so `caravan-db.json` survives redeploys.

### Option B: Railway.app
1. Push to GitHub and click **New Project → Deploy from GitHub repo**.
2. Railway auto-detects `npm start` and exposes both HTTP and `wss://` WebSockets on your public URL.
3. Add `JWT_SECRET` in **Variables**.
