# Jesus the Living Bread Church — Christmas Fellowship Game (v3.0)

Live mobile party game for **Jesus the Living Bread Church (CBAP) — Christmas Fellowship (December 20, 2026)**. Runs 100% in the cloud on **Cloudflare Workers + Durable Objects** (Free plan compatible) — no laptop install required!

## What's New in v3.0
- **Modern PH Taglish & Simpler Copy** — Short, natural, easy-to-read labels across Player, Host, Leaders, and Admin screens (original questions kept intact).
- **Christian Fellowship Theme** — Zero Santa imagery; 20 Christian/festive avatars (`⭐`, `🕊️`, `✝️`, `📖`, `🕯️`, `🌟`, `🎄`, `🔔`, `🎁`, `🎶`, `👼`, `🐑`, `👑`, `🍞`, `❤️`, `🙌`, `✨`, `🎵`, `🌿`, `💛`).
- **JTLB Church Emblem & Color Palette** — Custom simplified vector emblem inspired by the JTLB Church (CBAP) logo, paired with the Dec 20 Christmas Fellowship poster colors (festive crimson, pine green, mint, church gold, ocean blue).
- **High-Visibility Reactions + Quick Photo Snap (`📷 Snap`)** — Bigger, clearer reaction bar on phones, large floating emojis on the projector, plus instant selfie/photo reactions that pop up as gold-framed Polaroid cards (with a Host toggle to pause/resume photos anytime).
- **VIP Renamed to Leaders** — `/leaders` page for Pastor, Church Chairwoman, Worship Head, Youth Leader, etc. (old `/vip` links redirect automatically).
- **15 Bug Fixes & Host QoL** — Double-press guard on **Next**, offline name reclaim, separate Leaders-only key, brute-force `429` protection, mid-game content snapshot, `+10s` timer boost (works even while paused), **Skip Round**, **Clear Offline**, **Clear Lobby**, **Download CSV**, and mobile half-open socket watchdog.

## Pages
| Page | URL | Who Uses It |
| --- | --- | --- |
| **Players** | `/` | Church members on phones (scan QR on projector) |
| **Host / Projector** | `/host` | Laptop connected to TV/projector |
| **Leaders Form** | `/leaders` | Pastor & church leaders (share the Leaders-only link from Host or Admin) |
| **Live Editor** | `/admin` | Game coordinator (edit titles, questions, options, timers live — no redeploy needed) |

## Zero-Install Deploy (GitHub + Cloudflare Workers)
1. Upload all files in this folder to a **GitHub repository** (using GitHub's **Add file → Upload files** in your browser).
2. Go to [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Import a repository**.
3. Select your GitHub repo and keep the default build settings (`wrangler.jsonc` is pre-configured). Click **Deploy**.
4. In Cloudflare → your Worker → **Settings → Variables and Secrets**, add a **Secret**:
   - Name: `HOST_KEY`
   - Value: your secret password (e.g., `jlbc2026!`)
5. Open `https://<your-worker>.workers.dev/host`, log in with your `HOST_KEY`, copy the **Leaders Form Link** for your leaders, and project the QR code!

## Optional Local Tests
```bash
npm test
```
Runs both `test/simulate.mjs` (full 20-player game + hibernation + photo reactions) and `test/regression.mjs` (all 15 bug-fix & QoL regression tests).
