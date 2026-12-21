// Decision-latency benchmark: pure in-process work (no network). Run: npm run bench
import { AuditLogEvent as A } from 'discord.js';
import { fakeMsg, makeBot, staff } from '../tests/helpers';
import { SlidingWindow } from '../src/core/ratelimit';

function bench(name: string, n: number, fn: (i: number) => void) {
  for (let i = 0; i < Math.min(n, 2000); i++) fn(i); // warm-up
  const samples: number[] = [];
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < n; i++) { const s = process.hrtime.bigint(); fn(i); if (i % 4 === 0) samples.push(Number(process.hrtime.bigint() - s) / 1000); }
  const total = Number(process.hrtime.bigint() - t0) / 1e9;
  samples.sort((a, b) => a - b);
  const q = (p: number) => samples[Math.min(samples.length - 1, Math.floor(p * samples.length))];
  console.log(`${name.padEnd(46)} ${(n / total / 1000).toFixed(0).padStart(7)}k ops/s   p50 ${q(0.5).toFixed(2).padStart(7)} us   p99 ${q(0.99).toFixed(2).padStart(8)} us`);
}

async function main() {
  const bot = await makeBot();
  const m = staff(false) as never;
  const win = new SlidingWindow();
  console.log('AlexZer decision latency (microseconds, single core, no network)\n');
  bench('sliding window hit', 500_000, (i) => win.hit(`k${i % 500}`, 5000));
  bench('anti-spam: clean message', 200_000, (i) => bot.antispam.detect(fakeMsg({ guildId: 'b1', author: { id: `u${i % 800}` }, content: `hello world ${i}` }), m));
  bench('anti-spam: mass ping verdict', 200_000, (i) => bot.antispam.detect(fakeMsg({ guildId: 'b2', author: { id: `p${i}` }, mentions: { users: { size: 12 }, roles: { size: 0 } } }), m));
  bench('anti-scam: clean message (no link)', 200_000, (i) => bot.antiscam.detect(fakeMsg({ guildId: 'b3', content: `just talking ${i}` })));
  bench('anti-scam: scam link verdict', 100_000, () => bot.antiscam.detect(fakeMsg({ guildId: 'b3', content: 'free nitro https://dlscord.com/gift' })));
  bench('anti-scam: IP-logger verdict', 100_000, () => bot.antiscam.detect(fakeMsg({ guildId: 'b3', content: 'look https://grabify.link/AbC' })));
  bot.settings.update('b4', (s) => { s.autoMod.words = Array.from({ length: 150 }, (_, i) => `badword${i}`); });
  bench('auto-mod: 150 words incl. bypass folds', 100_000, (i) => bot.automod.detect(fakeMsg({ guildId: 'b4', content: `a normal sentence number ${i} with f u n text` }), m));

  // End-to-end anti-nuke decision: audit entry in -> ban request issued (stubbed network).
  Object.assign(bot.recovery, { recoverIncident: async () => ({ ms: 0, notes: [] }) });
  const lat: number[] = [];
  for (let i = 0; i < 400; i++) {
    let hit = 0n;
    const guild = { id: `nk${i}`, ownerId: 'o', name: 'T', roles: { cache: new Map() }, channels: { cache: new Map() }, fetchOwner: async () => null,
      members: { cache: new Map(), me: null, fetch: async () => null, fetchMe: async () => null, ban: async () => { hit = process.hrtime.bigint(); } } } as never;
    const e = (n: number) => ({ id: '1', action: A.ChannelDelete, executorId: 'bad', targetId: `c${n}`, reason: null, changes: [], extra: {} }) as never;
    await bot.nuke.handle(e(1), guild); await bot.nuke.handle(e(2), guild);
    const t = process.hrtime.bigint();
    await bot.nuke.handle(e(3), guild);
    if (hit) lat.push(Number(hit - t) / 1000);
  }
  lat.sort((a, b) => a - b);
  console.log(`${'anti-nuke: audit entry -> ban request issued'.padEnd(46)} ${' '.repeat(18)}p50 ${lat[Math.floor(lat.length * 0.5)].toFixed(0).padStart(7)} us   p99 ${lat[Math.floor(lat.length * 0.99)].toFixed(0).padStart(8)} us   (n=${lat.length})`);
  console.log('\nThe request itself then travels to Discord; that network time (typically tens of ms) is outside the code.');
  process.exit(0);
}
void main();
