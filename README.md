# Ludo Master Pro

Ludo with bots, pass & play, and **online play**: accounts with a name and profile picture, friend
requests, online/offline friends, private rooms, and 1v1 coin-bet challenges (500, 1,000, 1,500 ...).

```
Browser (Vercel, static site)  <-- WebSocket + HTTP -->  Game server (Render)  -->  Postgres (Neon, free)
```

* **Website** = `src/App.tsx`, `src/ludo_online.tsx` (React + Vite + Tailwind). Hosted on **Vercel**.
* **Game server** = `src/server/ludo_server.ts` (Node + WebSocket). Hosted on **Render**.
  It rolls the dice, checks every move and holds all coin balances, so nobody can cheat from the browser.
* **Shared rules** = `src/shared/ludo_engine.ts` (the browser and the server run the exact same code).
* **Database** = Postgres. Accounts, friends, wallets and profile pictures live there.

> Why two hosts? Vercel only runs short serverless functions, it cannot keep a WebSocket server running.
> So the website goes to Vercel and the live game server goes to Render. Both have free plans.

---

## 1. Put the code on GitHub

```bash
git init
git add .
git commit -m "Ludo Master Pro"
git branch -M main
git remote add origin https://github.com/<your-username>/ludo-master-pro.git
git push -u origin main
```
(Create the empty repo first on github.com > New repository.)

## 2. Free database (Neon)

1. Sign up at https://neon.tech and create a project.
2. Copy the **connection string** (looks like `postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require`).
   The server creates its own table on first start, nothing else to set up.

## 3. Deploy the game server on Render

1. https://render.com > **New > Blueprint** > pick your GitHub repo (it reads `render.yaml`).
   (Or **New > Web Service**: build `npm ci && npm run build:server`, start `npm run start:server`, health check `/health`.)
2. When asked for **DATABASE_URL**, paste the Neon connection string.
3. Deploy. You get an address like `https://ludo-master-server.onrender.com`.
   Open `https://ludo-master-server.onrender.com/health`, it should show `{"ok":true,...}`.

> **Free plan note:** Render puts free services to sleep after ~15 minutes without traffic. The first visitor then
> waits up to a minute while it wakes (the game shows "Waking up the server..." and retries by itself).
> To avoid this, ping `/health` every 5 minutes with a free monitor (UptimeRobot) or use a paid plan.

## 4. Deploy the website on Vercel

1. https://vercel.com > **Add New > Project** > import the same GitHub repo. Vercel detects **Vite** automatically.
2. Open **Environment Variables** and add:

   | Name | Value |
   |------|-------|
   | `VITE_SERVER_URL` | `wss://ludo-master-server.onrender.com`  (your Render address, with `wss://`) |

3. Deploy. Open your Vercel link, tap **Play Online**, create an account (name + optional photo), done.

If you change `VITE_SERVER_URL` later, **redeploy** on Vercel (the value is baked in at build time).

---

## Run it on your own computer

```bash
npm install
npm run build:server && npm run start:server      # game server on http://localhost:8080 (saves to ludo_data.json)
npm run dev                                       # website on http://localhost:5173
```
Open http://localhost:5173, go to **Online > Server settings** and use `ws://localhost:8080`
(or put `VITE_SERVER_URL=ws://localhost:8080` in a `.env` file).
`npm run dev:server` restarts the server automatically while you edit it. `npm run typecheck` checks all code.

## Settings (server environment variables, all optional)

| Variable | Default | Meaning |
|----------|---------|---------|
| `DATABASE_URL` | none | Postgres. If missing, a local `ludo_data.json` file is used (it is **erased** on free hosts) |
| `PORT` | 8080 | Render sets this for you |
| `TURN_SECONDS` | 20 | Time a player has per turn in online matches |
| `DISCONNECT_GRACE_MS` | 45000 | How long a dropped player can come back before it counts as a forfeit |
| `CHALLENGE_TTL_MS` | 30000 | How long a bet challenge stays open |

## How the online features work

* **Account**: username + password (hashed with scrypt). The photo is resized to 128x128 in the browser and stored on the server.
  The name and photo show in the header, profile, friends list, online players list, rooms and matches.
* **Friends**: send a request by username (or the + button next to an online player). The other player accepts; both then see each other as Online / In a match / Offline.
* **Bet challenges**: pick 500 to 5,000 coins, challenge an online player. If they accept, both bets are held by the server and the winner gets the pot. Leaving or being away 45 s = forfeit.
* **Rooms**: private 6-letter code, 2 to 4 players, no bet.
* **Wallet**: everyone starts with 5,000 online coins. Below 500 coins you can claim 1,000 free once a day.
* **Leaderboard**: real players, ranked by online wins.

## Good to know

* Coins are game currency only. Two accounts owned by one person can pass coins by losing on purpose; do not give coins real-money value without anti-fraud checks.
* Passwords cannot be recovered (there is no email). Add an email/OAuth login if you need password reset.
* One server instance only (matches live in its memory). That is plenty for hundreds of players.
