import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommandLimiter, KeyedQueue, SlidingWindow, TokenBucket } from '../src/core/ratelimit';
import { FIELDS, formatValue, getPath, parseValue, setPath } from '../src/core/schema';
import { defaultSettings, deepMerge } from '../src/core/settings';
import { collapseRepeats, deobfuscate, foldText, formatDuration, joinRisk, joinSpaced, parseDuration } from '../src/core/util';

test('durations parse and format', () => {
  assert.equal(parseDuration('90s'), 90_000);
  assert.equal(parseDuration('1d2h30m'), 95_400_000);
  assert.equal(parseDuration('nope'), null);
  assert.equal(parseDuration('0m'), null);
  assert.equal(formatDuration(3_725_000), '1h 2m 5s');
});

test('sliding window counts only inside the window', () => {
  const w = new SlidingWindow();
  assert.equal(w.hit('k', 1000, 0), 1); assert.equal(w.hit('k', 1000, 500), 2); assert.equal(w.hit('k', 1000, 1600), 1);
});

test('token bucket refills', () => {
  const b = new TokenBucket(2, 1);
  assert.ok(b.take('a', 1, 0).ok); assert.ok(b.take('a', 1, 0).ok); assert.ok(!b.take('a', 1, 0).ok); assert.ok(b.take('a', 1, 1100).ok);
});

test('command limiter: cooldown, burst, penalty box, owner bypass', () => {
  const l = new CommandLimiter();
  assert.ok(l.check('u', 'x', 5, false, 100_000).ok);
  const r = l.check('u', 'x', 5, false, 101_000);
  assert.ok(!r.ok && r.reason === 'cooldown');
  assert.ok(l.check('u', 'x', 5, true, 101_001).ok);
  let last: ReturnType<CommandLimiter['check']> = { ok: true };
  for (let i = 0; i < 30; i++) last = l.check('spam', `c${i % 2}`, 60, false, 200_000 + i);
  assert.ok(!last.ok && last.reason === 'penalty');
});

test('keyed queue keeps order per key', async () => {
  const q = new KeyedQueue(); const out: number[] = [];
  await Promise.all([1, 2, 3].map((n) => q.run('k', async () => { out.push(n); }, 1)));
  assert.deepEqual(out, [1, 2, 3]);
});

test('anti-bypass text normalisation', () => {
  assert.equal(foldText('fu\u200bck'), 'fuck');
  assert.equal(foldText('ＦＵＣＫ'), 'fuck');
  assert.equal(collapseRepeats('fuuuuck'), 'fuck');
  assert.equal(joinSpaced('f u c k you'), 'fuck you');
  assert.equal(joinSpaced('f.u.c.k'), 'fuck');
  assert.equal(deobfuscate('hxxps://discord[.]gg/abc'), 'https://discord.gg/abc');
  assert.equal(deobfuscate('discord . gg / abc'), 'discord.gg/abc');
  assert.equal(deobfuscate('discord dot gg/abc'), 'discord.gg/abc');
});

test('join risk', () => {
  assert.ok(joinRisk(Date.now() - 3_600_000, false) >= 35);
  assert.equal(joinRisk(Date.now() - 400 * 86_400_000, true), 0);
});

test('settings merge keeps new defaults', () => {
  const merged = deepMerge(defaultSettings(), { antiSpam: { maxMentions: 3 }, trustedUsers: ['1'] });
  assert.equal(merged.antiSpam.maxMentions, 3);
  assert.equal(merged.antiSpam.windowSec, defaultSettings().antiSpam.windowSec);
  assert.deepEqual(merged.trustedUsers, ['1']);
});

test('every schema field resolves in the defaults and validates input', () => {
  const s = defaultSettings();
  for (const f of FIELDS) {
    const v = getPath(s, f.path);
    assert.ok(v !== undefined || f.type === 'channel' || f.type === 'role', `missing default for ${f.path}`);
  }
  const f = FIELDS.find((x) => x.path === 'antiSpam.maxMentions')!;
  assert.ok(!parseValue(f, '999').ok); assert.ok(parseValue(f, '5').ok);
  const list = FIELDS.find((x) => x.path === 'autoMod.words')!;
  setPath(s, list.path, (parseValue(list, 'Bad, WORD*') as { value: string[] }).value);
  assert.deepEqual(s.autoMod.words, ['bad', 'word*']);
  assert.match(formatValue(FIELDS.find((x) => x.path === 'antiNuke.enabled')!, true), /on/);
});
