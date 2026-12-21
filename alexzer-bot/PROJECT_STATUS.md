# PROJECT_STATUS

Last updated: 2026-12-20. Resume from here.

## Verified
- `npm run typecheck`: 0 errors. `npm test`: 24/24 pass (core, guards, anti-nuke bypass scenarios, recovery pipeline, log flood control, message vault, command/emoji integrity).
- `dist/` builds and loads (32 slash commands, 4 context menus, 5 component routes).
- **Not yet run against a live Discord server** (no token in the build environment). First live test checklist below.

## Benchmark (`npm run bench`, decision time only, no network)
```
AlexZer decision latency (microseconds, single core, no network)

sliding window hit                                3343k ops/s   p50    0.20 us   p99     0.56 us
anti-spam: clean message                           256k ops/s   p50    2.57 us   p99     7.00 us
anti-spam: mass ping verdict                       243k ops/s   p50    1.78 us   p99     4.69 us
anti-scam: clean message (no link)                 528k ops/s   p50    1.29 us   p99     3.29 us
anti-scam: scam link verdict                       141k ops/s   p50    5.63 us   p99    14.04 us
anti-scam: IP-logger verdict                       135k ops/s   p50    6.07 us   p99    16.29 us
auto-mod: 150 words incl. bypass folds             119k ops/s   p50    6.62 us   p99    19.59 us
anti-nuke: audit entry -> ban request issued                     p50       7 us   p99       79 us   (n=400)

The request itself then travels to Discord; that network time (typically tens of ms) is outside the code.
```
Detection and the decision to act cost microseconds. The ban/delete request then needs one network round trip to Discord (tens of ms); no code can make that sub-millisecond. Recovery starts immediately after the punish request is sent; channel/role creation speed is bounded by Discord's rate limits (parallelised, 4 at a time).

## Architecture
`src/core` (config, SQLite wrapper + migrations, settings + schema, rate limiters, emoji manager, UI cards, access levels, scheduler, enforcement) / `src/modules/<feature>` (service.ts + commands.ts) / `src/events` (thin routers). `core/schema.ts` is the single source of truth for every editable setting (drives `/config`, ready for a dashboard). Detection is synchronous; enforcement fires delete + punish in parallel; bookkeeping is fire-and-forget.

## Threats considered (nuke-bot evasion)
Burst limits dodged by going slow -> slow-burn windows. Several accounts under their own limits -> pooled counter + beast mode. Audit log delayed/blocked -> gateway early warning. Hijacked whitelisted account -> anti-betray / Zero Trust. Permission escalation via roles, member roles, channel overwrites, linked roles -> reverted. Disabling the bot's permissions or outranking it -> health watch alerts the owner. Log wiping -> vault. Deleting native AutoMod rules -> re-synced. Text filter evasion -> folding, collapse, spaced-letter and link de-obfuscation.
Cannot be stopped by any bot: the server owner's own account, kicking/banning the bot itself first (needs its permission), an attacker ranked above the bot's role.

## Not built (honest list)
- Web dashboard (use `/config`, `/security`, `/status`; schema is ready for one).
- Automation (welcome/leave messages, auto-roles, temp voice, sticky, autoresponders, scheduled posts).
- Order/hierarchy reorder protection: Discord does not audit-log reorders, so a safe attribution is impossible.
- Hardware/IP device tracking for alts (privacy; needs an external web page). Anti-alt uses age, names, ban-evasion fingerprints instead.
- Music, leveling, giveaways.
- Vanity URL revert is best effort (undocumented endpoint).
- Reactions on restored messages cannot be restored.

## First live test checklist
1. Run `/setup`, move the bot role to the top, check `/security` (no warnings).
2. With a throwaway alt: delete 3 channels quickly -> alt banned, channels return (`/status` shows neutralised timings).
3. Spam / mass-ping / scam link / grabify link from a test account.
4. Delete a log channel and bulk-delete log messages -> vault restores them.
5. Flip a channel to age-restricted with a non-trusted admin -> reverts.
6. Mass-create 30 channels -> log shows one folded summary, not 30 posts.

## Next steps
Web dashboard on top of `core/schema.ts`; Automation module; live tuning of default limits from real incidents (`incidents` table).
