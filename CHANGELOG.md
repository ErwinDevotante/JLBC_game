## v3.7.1 — Hot Seat Flow, Fluid Lightweight UI & Bug Fixes (Dec 20 2026)
- **Round 2 (Hot Seat!) flow**: During `leader_pick`, `/host` and other players' phones show only a general waiting message (question text, options, and leader identity stay hidden) while the spotlight leader is prompted privately on their phone; once the leader locks in, the full question and leader badge appear immediately for everyone in `ask`.
- **Fluid & lightweight rendering**: Removed expensive `backdrop-filter: blur()`, `background-attachment: fixed`, and continuous `drop-shadow` keyframe repaints; added balanced padding and spacing across phone and projector views for comfortable breathing room without congestion.
- **Technical & visual bug fixes**: Scoped `.emblem-sm` 32px rule to `.topbar` (fixing tiny/left-aligned card emblems), guarded `admin.html` `statusLabel()` against null state during `awards`, styled the admin announcement input, fixed `host.html` `confetti()` resize listener leak and `keydown` null guard/duplicate branches, and reduced redundant DOM writes in `tick()`.

## v3.7.0 — JLBC Christmas Fellowship (Dec 20 2026)
- Round 4 "Sudden Death Trivia ⚡" tiebreaker (5 editable questions with a fixed correct answer in Admin → ⚡ Tiebreaker). Starts automatically after the Round 3 standings only if 2+ players tie for #1; +250 ⭐ per correct answer plus up to +50 ⭐ speed bonus. In an automatic tiebreaker only the tied players score (everyone else plays for fun) and it ends as soon as one of them leads. Buttons: ⚡ Launch Tiebreaker / ⏭ End & Show Podium on /admin and (when projector controls are on) /host.
- Camera-first join: visitors without a member face take a live selfie (oval cut-out sticker); emoji only as an emergency fallback. Photos are stored per player (DO storage `photo:<pid>`), served at `/api/pface/<pid>`, included in backup/restore.
- New titles: **JLBC Christmas Fellowship** / (Jesus The Living Bread Church); R1 "Majority Wins" (Taglish blurb); R2 **Hot Seat! 🔥**; R3 **Sino Kaya? 👀** / JLBC Awards Night. Old saved defaults migrate automatically.
- Mystery Hot Seat: the server hides the leader's name/face/role/online state from the projector and all phones (except the leader). Admin page still sees everything. Role text removed.
- Admin switch "Projector (Host page) controls" (default OFF). When OFF the host page is display-only.
- Awards Night ceremony (8 awards incl. Pinakamabilis Sumagot, Pinakamatagal Mag-isip, Last-Second Hero, Pabago-bago ng Isip, Hari/Reyna ng Reactions): winners' faces fly out of the crowd into the award. Bigger final podium. Looping party screen with every face dancing at random sizes.
- Reactions: side lanes only, shrink under load, hard caps, "+N" counter, max 2 live selfies at once; room-wide rate limit. Lobby/phone show a clear "react / LIVE CAMERA" arrow.

# v3.6.0: projector-first redesign, risk fixes, quality-of-life

## Projector (host screen) redesign
- Every size is now tied to one screen-relative unit, so text keeps the same proportion on a small side projector
  and on a big wall screen. Nothing the congregation must read is smaller than ~2.2% of the screen width
  (about 22px on a 1024×576 projector, 42px on 1080p).
- Questions are 4–5× larger than before (auto-sized by length); answer cards are bigger with larger letter badges.
- Giant countdown number that turns red and pulses in the last 5 seconds; big "answered" counter.
- Reveal shows one short line ("🏆 22 matched! +100 ⭐") because the winning card is highlighted.
- Lobby: QR + URL + three-step hint, huge player count, name chips that scale down for 16 / 36+ players.
- Standings, round intros, leader spotlight, podium and awards all re-laid out with larger type.
- Final screen: the "Thanks for playing" list is capped at 2 lines (it used to run into the control bar).
- Floating emoji / photo reactions are larger. Operator control bar still auto-hides.
- Phones: base text 17px → 18px.

## Risk fixes
1. **Leader hijack.** A guest named "Mercy Grace" could take Mercy's secret "hot seat". Matching now uses tiers
   (locked-in → reserved face → exact name, titles like "Pastor"/"Ate" ignored → name contains) and only the strongest
   tier present in the room counts. The leader faces are reserved: someone else cannot join with Roland's face.
2. **Renaming a leader in the editor** (e.g. "Pastor Roland") no longer breaks detection. The face is derived from the
   name on the server, and titles are ignored when matching.
3. **Backup answers could not be cleared.** New 🗑 buttons: admin (all or per leader) and on the Leaders page.
4. Not testable here: a real Cloudflare deploy and real phones. Run the rehearsal checklist the day before.

## Quality-of-life
1. ✅ **Rehearsal checklist** (admin → Live, lobby/test only): live link, leaders online, default key, leftover backups, players, offline, photos, timer.
2. 🗑 **Clear backup answers** (see above).
3. 📣 **Announcement banner** (admin → Live) on the projector and every phone; "Call missing leaders" names who is absent; player QR in admin.
4. ↩ **Undo** for the last score change or kick (60 seconds).
5. **Softer all-answered shortcut:** grace 4 s → 5 s, and 8 s whenever someone is offline, so a phone blip can still answer.
6. 📵 **Offline counter** on the projector lobby and question header.
7. 💾 **Save / restore the whole game** (admin → Live): players, scores, questions, backup answers and game position.
8. 📸 **Result card** on phones (final screen): shareable PNG with name, rank and stars, plus a "scan to save your result card" QR on the projector.
9. Final-screen overlap fixed.

## Tests
- regression suite 32 → 45 tests; stress model checker now also exercises announce, undo, clear backups and export→import round-trips (45,000 random operations).
- `src/names.js` holds the shared name normalisation.

# v3.5.1: bug-check release

## Fixed
1. **Admin showed "0/5 online" and "No players joined yet" even with players in the lobby.**
   `admin.html` called `window.PaskoWS()`, which does not exist (the shared client exports `io`). The
   resulting error was swallowed by a `.catch`, so the page quietly rendered with no live data.
   Now uses `io()`. The admin also says "Connecting…" or "Live link lost" instead of showing fake zeros.
2. **Admin buttons missed taps during a question.** Every answer rebuilt the whole admin page, so a
   press could land on a button that had just been replaced (6 of 20 taps registered in testing, now 20 of 20).
   Renders are now throttled, skipped when nothing changed, and held while a finger is down.
3. **Double-tapping Next in admin could skip a whole reveal/round.** Added a client lock and made the
   server's 1.2s double-press cooldown apply to admin Next too (host and admin share it).
4. **Phones never noticed a dead connection.** A half-open socket (Wi-Fi to cellular handover, phone
   sleep) showed no banner and queued nothing for up to ~35s. A missing ping reply now abandons the socket
   at once, a hung connect attempt times out after 6s, and wake/online events probe the link.
5. **The server never completed the WebSocket close handshake.** A client `close()` stayed stuck in
   CLOSING, so reconnect logic that waits for the `close` event could stall. The Durable Object now replies.
6. `adjustScore` could be pushed to Infinity (serialised as `null`). Deltas are now bounded (±100,000) and scores capped at 1,000,000.
7. Non-string `name` values were coerced to e.g. "[object Object]". They are now rejected.
8. The host-key brute-force limit over WebSocket reset with every new socket. It is now per client IP.
9. Asset cache-busting bumped to `?v=3.5.1` so phones and admin devices do not keep the old JS.

## Admin additions
- 📝 marker on a leader whose backup answers were pre-saved (their question skips the live pick).

## Tests added (`npm test`)
- `test/pages.mjs`: static check that every function/namespace a page calls is really defined.
  It fails on the v3.5 admin.html.
- `test/stress.mjs`: seeded random-walk model checker (joins, drops, answers, every host/admin command,
  content edits, hibernation, alarms) asserting invariants after every step. `npm run test:stress` runs 40 seeds × 2000 steps.
- 4 new regression tests (score bounds, name types, per-IP key limit, shared Next cooldown).
