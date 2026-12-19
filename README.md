# Jesus the Living Bread Church — Christmas Fellowship Game (v2.0)

Christian church Christmas fellowship game — overhauled for **100% cloud hosting on Cloudflare Workers + Durable Objects** with a built-in **Live Game Editor (`/admin`)** so you never need to touch GitHub again after your first deploy.

## What's new in v2.0

- **Live Game Editor (`/admin`):** Edit event title, timers, round points, streak bonus, and every question/option right in your browser (even from your phone). Saves directly to Cloudflare Durable Object SQLite storage—live instantly with zero GitHub edits or redeploys. Also supports JSON export/import and 1-click Reset to Defaults.
- **Built-in Sound Effects (`sfx.js`):** Zero-dependency Web Audio chimes for lobby joins, 5-second countdown ticks, answer reveals, and final podium fanfare (with `M` shortcut / mute button).
- **Live Crowd Reactions:** Players can tap `🎄 😂 👏 🔥 ❤️ 🙌` on their phones during the Lobby, Reveal, Standings, and Final screens to float live reactions across the projector.
- **Avatar Picker:** Players can choose their Christmas emoji avatar right when joining.
- **Streaks & Final Awards:** Tracks hot streaks (`🔥 3x`), optional Streak Bonus points, and crowns superlative awards (`🔥 On Fire`, `🎯 VIP Mind Reader`, `⭐ Crowd Favorite`) on the Final Podium.

## One-time cloud setup (no laptop install required)

1. Upload the files inside this folder (`package.json`, `wrangler.jsonc`, `src/`, `public/`, `test/`) to a new private GitHub repository using GitHub's **Upload files** button.
2. In **Cloudflare Dashboard → Workers & Pages → Create → Import a repository**, select your repo and click **Save and Deploy**.
3. Under **Settings → Variables and Secrets**, add a Secret named `HOST_KEY` (e.g. `pasko2026` or your own password).

## Your party URLs

- **Live Editor (edit questions, timers, copy VIP link):** `https://<your-worker-url>/admin`
- **Host Projector Screen:** `https://<your-worker-url>/host`
- **VIP Setup (share with Pastor/Elders):** `https://<your-worker-url>/vip?key=<HOST_KEY>`
- **Players (QR code):** `https://<your-worker-url>/`
