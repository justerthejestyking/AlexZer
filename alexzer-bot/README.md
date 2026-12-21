# AlexZer

Free, premium-grade Discord security and moderation bot. TypeScript, discord.js v14, SQLite. No paid tiers, no API keys (only your Discord bot token).

## Run it (5 steps)
1. Discord Developer Portal -> your application -> **Bot**: enable **Server Members Intent** and **Message Content Intent**, copy the token.
2. Copy `.env.example` to `.env`, paste the token.
3. `npm install --omit=dev` then `npm start` (the compiled `dist/` is already included, nothing to build).
4. Open the invite link printed in the console, add the bot, then **drag its role to the very top** of Server Settings > Roles.
5. In your server run **/setup** (server owner). Re-running it is safe.

Panel hosts (bot-hosting.net, Pterodactyl): startup file `index.js`, Node 20+ (22 recommended), run `npm install --omit=dev` once. A 256 MB plan is fine; it is a single process (no sharding).
Rebuild after editing TypeScript: `npm install` then `npm run build`.

## Owner
Account `1270061125446275123` is built in as bot owner: every command works in every server with no Discord permissions, no cooldowns, never limited by the protections. Add more owners with `OWNER_IDS`.

## Icon
`assets/brand/alexzer-icon.gif` (512 px, 72-frame 360-degree 3D coin spin, loops) and `alexzer-icon-256.gif` (lighter), `alexzer-icon.png` (static). Upload one in the Developer Portal (Bot > Icon). `/avatar` shows it. Regenerate with `python3 scripts/make-icon.py your-art.jpg` (if the demon is not upright run `EXTRA_ROT=20 python3 scripts/make-icon.py`).

## What it does
- **Anti-Nuke**: real-time audit-log engine, executor-verified. Limits per action, slow-burn (5 min / 1 h) windows, pooled detection of several accounts, beast mode, gateway early warning, Zero Trust, anti-betray (trusted users keep x3 limits), maintenance window, emergency mode, dangerous-permission/role/overwrite reverts, unauthorised bot and webhook blocking, mass timeout / role-strip limits, health watch (alerts if the bot loses permissions or is outranked).
- **Auto-Recovery**: snapshots of channels, categories, permissions, roles + members, emojis, stickers, server settings and icon/banner. Rebuilds exactly, then re-posts archived messages (authors, embeds, attachments up to 4 MB, stickers, pins) through a temporary webhook.
- **Log Vault** (inbuilt): every log entry is archived, log channels are locked, and deleted or wiped log messages/channels come back. Bursts are coalesced so a nuker cannot flood the logs.
- **Message Vault**: messages are archived; mass wipes by untrusted users are reversed.
- **Anti-Raid**: join surge + username-cluster detection, risk scoring (old accounts never punished), one-request bulk ban, honeypot channel, verification-level bump, paused invites, lockdown with exact restore, filtered cleanup.
- **Anti-Spam / mass ping**, **Anti-Scam + IP-logger shield** (local lists and heuristics, no keys), **Anti-Alt** (age, names, ban-evasion), **Auto-Mod** (anti-bypass folding, invites, links, native AutoMod sync), **Auto un-NSFW**, **Verification** (adaptive, animated-icon puzzle, maths, button), **Tickets** (HTML transcripts), **Reaction roles** (+ button panels), **Moderation** (cases, edit-in-place logs, temp bans, warn thresholds, purge, lock, quarantine, one-tap context menus, command permits).
- Every setting: `/config show|set|add|remove`. Live status: `/security`, `/status`.

Free forever.
