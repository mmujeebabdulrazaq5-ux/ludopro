# Ludo Master Pro

Ludo with bots and pass & play (works with no setup), plus **online play**: accounts with your own name and
profile picture, friend requests, online/offline friends, private rooms, 1v1 coin-bet challenges
(500, 1,000, 1,500 ... 5,000), and **text + voice chat** during matches.

```
Browser (Vercel, static site)  <---->  Supabase  (Auth + Postgres + Storage + Realtime)
```

There is **no game server to host**. Everything online runs inside Supabase:

* **Accounts** = Supabase Auth (email + password). Your name and picture come from your account.
* **Pictures** = Supabase Storage (bucket `avatars`, 128 px JPEG).
* **Dice, rules, bets and payouts** = Postgres functions in `supabase/schema.sql`. The browser can only *ask* to
  roll or move; the database rolls the dice, checks the move, holds the bets and pays the winner, so nobody can cheat.
* **Instant updates** = Supabase Realtime (with a 10-second refresh as a safety net).
* **Chat** = messages stored in Postgres (only the players of that match / room can read them).
* **Voice** = WebRTC between the players. The audio goes player to player; Supabase only passes the small handshake messages.

---

## Setup (about 15 minutes, no credit card)

### 1. Create the Supabase project
1. Go to https://supabase.com, sign up (GitHub login is fine) and click **New project**.
2. Choose a name, a **database password** (save it) and a region close to your players. Wait ~2 minutes.

### 2. Create the tables and game rules
1. In the project open **SQL Editor** > **New query**.
2. Open `supabase/schema.sql` from this repo, copy **everything**, paste it, press **Run**.
   You should see "Success". It is safe to run again later.

### 3. Turn off email confirmation (important)
**Authentication > Sign In / Providers > Email > turn OFF "Confirm email" > Save.**
Supabase's built-in mailer only sends to your own team and only 2 mails per hour, so with confirmation on, normal
players could not sign up. (Turning it off means an account can be created with an email the person does not own.
That is fine for a casual game. If you want verified emails, set up your own SMTP in Authentication > SMTP first.)

### 4. Copy your two keys
**Project Settings > API** (or "API Keys"): copy the **Project URL** and the **anon / publishable** key.
Never use the `service_role` / secret key in the website.

### 5. Put the code on GitHub
```bash
git init
git add .
git commit -m "Ludo Master Pro"
git branch -M main
git remote add origin https://github.com/<your-username>/ludo-master-pro.git
git push -u origin main
```

### 6. Deploy on Vercel
1. https://vercel.com > **Add New > Project** > import the repo (Vercel detects **Vite**).
2. Under **Environment Variables** add:

   | Name | Value |
   |------|-------|
   | `VITE_SUPABASE_URL` | your Project URL |
   | `VITE_SUPABASE_ANON_KEY` | your anon / publishable key |

3. **Deploy.** Open the link, tap **Play Online**, create an account with a name and a photo.

(Changing these variables later needs a redeploy; they are baked in at build time.)

## Run on your own computer
```bash
npm install
cp .env.example .env     # then paste your URL and key into .env
npm run dev              # http://localhost:5173
npm run typecheck
```
Without the two variables the game still runs offline; only the Online screen says it is not set up.

---

## Coin shop (real rupees)
Players buy coins in **Shop > Buy coins** (Rs 100 to Rs 5,000 packs). Payment is manual so it works in Pakistan without a card gateway:

1. The player sends the pack price to your **JazzCash / Easypaisa / bank** account and types the **transaction ID** and the number they paid from.
2. The order shows up for you under **Shop > Admin: coin orders**. Check the ID, amount and sender in your JazzCash/Easypaisa app, then tap **Approve**. The coins are added to the player's online wallet at once (or tap Reject).

Setup:
* Run the new `supabase/schema.sql` again (safe to re-run). It adds `coin_packs`, `coin_orders`, `admins` and the shop functions.
* Make yourself admin once, in the SQL Editor (use your in-game username):
  ```sql
  insert into public.admins (user_id) select id from public.profiles where lower(username) = lower('YourName') on conflict do nothing;
  ```
* On Vercel add `VITE_PAY_NAME`, `VITE_PAY_JAZZCASH`, `VITE_PAY_EASYPAISA` (and optionally `VITE_PAY_BANK`), then redeploy.
* Prices live in two places that must match: `COIN_PACKS` in `src/store.tsx` (what the player sees) and the `coin_packs` table in `supabase/schema.sql` (what the server records).
* Automatic card payments need a payment-gateway merchant account (for example Safepay or PayFast). The same `coin_orders` table can be used for that later.

One wallet: once you are signed in, the coins at the top of the screen, in the shop and in your profile are all the same online wallet. Skins and the daily wheel use it too.

## Chat and voice
* **Text chat:** tap the blue chat button during an online match (or use "Room chat" in a room lobby). There are quick replies
  (GG, Nice move!, ...), a pop-up for new messages while the chat is closed, and **Mute <player>** to hide someone.
  Messages are limited to 200 characters and 1 message per second.
* **Voice chat:** tap the **mic button** at the top of the board (or "Join voice" in the chat panel). Every player who wants to talk
  taps it and allows the microphone. A green ring shows who is speaking; tap the mic again to mute yourself. Voice only works
  on an **https://** page (Vercel is https) and only between the players of a running match.
* **If voice says "can't connect":** direct player-to-player audio is blocked by some mobile and office networks. The fix is a
  TURN relay server. Get TURN credentials from a TURN provider (many have a free tier, check their current limits) or run your own
  coturn, then add these three variables on Vercel and redeploy:

  | Name | Example |
  |------|---------|
  | `VITE_TURN_URL` | `turn:your-turn-host:3478,turns:your-turn-host:443?transport=tcp` |
  | `VITE_TURN_USERNAME` | your TURN username |
  | `VITE_TURN_CREDENTIAL` | your TURN password |

  (Chat always works; only voice needs this.)
* **Updating an existing project:** if you set up Supabase before chat existed, open **SQL Editor** and run the new
  `supabase/schema.sql` again. It is safe to re-run and only adds the new chat/voice tables and functions.

## How online play works
* **Friends:** send a request by username (or the + next to an online player). When it is accepted you see each other
  as Online / In a match / Offline. You count as online while the app is open (it checks in every ~10 s).
* **Bet challenge:** pick 500 to 5,000 coins and challenge an online player. If they accept within 30 s, both stakes are
  taken by the database and the winner receives the pot. Leaving, being offline for 60 s on your turn, or missing 3 turns
  in a row is a forfeit. A match nobody touches for 10 minutes is cancelled and the bets are refunded.
* **Rooms:** private 6-letter code, 2 to 4 players, no bet. Friends can be invited.
* **Wallet:** everyone starts with 5,000 online coins; below 500 you can claim 1,000 free once a day.
* **Leaderboard:** real players ranked by online wins.

## Free plan: what to know
* A free Supabase project is **paused after 7 days without activity**. Open the dashboard and press Resume; data is kept.
* Limits (free plan): 500 MB database, 1 GB file storage, 200 simultaneous Realtime connections. That is plenty for a
  friends-and-family game. Check supabase.com/pricing for the current numbers.
* Coins are game currency only. Two accounts owned by one person can pass coins by losing on purpose; do not give coins
  real-money value without extra fraud checks.
* Password reset by email is not included.

## Files
* `src/App.tsx` the game screens, `src/ludo_online.tsx` online screens + Supabase connection
* `src/online_playback.ts` animates the server's results (dice tumble, token walking)
* `src/online_chat.tsx` text chat, `src/online_voice.ts` voice (WebRTC)
* `src/shared/ludo_engine.ts` the offline engine (the database engine in `schema.sql` follows the same rules)
* `supabase/schema.sql` tables, security rules, the game engine and all online actions
