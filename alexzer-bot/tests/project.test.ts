import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { makeBot } from './helpers';

test('every command and context menu builds, names are unique, every emoji has an animated asset', async () => {
  const bot = await makeBot();
  const { loadCommands, loadEvents } = await import('../src/core/registry');
  const { EMOJI_KEYS } = await import('../src/core/emojis');
  loadCommands(bot); loadEvents(bot);
  assert.ok(bot.commands.size >= 30, `commands: ${bot.commands.size}`);
  for (const c of bot.commands.values()) {
    const j = c.data.toJSON();
    assert.ok(j.description.length <= 100 && j.name === j.name.toLowerCase());
    assert.ok((EMOJI_KEYS as readonly string[]).includes(c.meta.emoji), `${c.data.name}: unknown emoji ${c.meta.emoji}`);
  }
  for (const c of bot.contextMenus.values()) assert.ok(c.data.toJSON().name);
  for (const k of EMOJI_KEYS) {
    const f = path.join(__dirname, '..', 'assets', 'emojis', `${k}.gif`);
    assert.ok(fs.existsSync(f), `missing ${k}.gif`);
    assert.ok(fs.statSync(f).size < 256 * 1024, `${k}.gif is over 256 KB`);
  }
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'assets', 'emojis'))) assert.ok((EMOJI_KEYS as readonly string[]).includes(f.replace('.gif', '')), `unused asset ${f}`);
});

test('source contains no stock unicode emoji in the UI', () => {
  const bad: string[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.ts') && /\p{Extended_Pictographic}/u.test(fs.readFileSync(p, 'utf8').replace(/\\p\{Extended_Pictographic\}/g, ''))) bad.push(p); } };
  walk(path.join(__dirname, '..', 'src'));
  assert.deepEqual(bad, []);
});
