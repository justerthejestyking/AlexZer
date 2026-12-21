import { ActivityType, Events } from 'discord.js';
import { config } from '../core/config';
import { createLogger } from '../core/logger';
import { registerCommands } from '../core/registry';
import { card } from '../core/ui';
import { errMsg, sleep } from '../core/util';
import { on } from '../types';

const log = createLogger('ready');

export const events = [
  on(Events.ClientReady, async (bot, client) => {
    log.info(`${client.user.tag} online | ${client.guilds.cache.size} servers | database: ${bot.db.driver}`);
    await registerCommands(bot).catch((e) => log.error(`command registration failed: ${errMsg(e)}`));
    bot.scheduler.start();
    const updatePresence = () => client.user.setPresence({ activities: [{ name: `${client.guilds.cache.size} servers | /help`, type: ActivityType.Watching }], status: 'online' });
    updatePresence();
    setInterval(updatePresence, 600_000).unref();
    log.info(`invite: https://discord.com/oauth2/authorize?client_id=${client.user.id}&permissions=8&scope=bot%20applications.commands`);

    // Warm-up work never blocks the gateway handlers.
    void (async () => {
      if (config.emojiSync) await bot.icons.sync().catch((e) => log.warn(`emoji sync failed: ${errMsg(e)}`));
      await bot.antiscam.loadFeed();
      for (const g of client.guilds.cache.values()) {
        try {
          if (!bot.recovery.getSnapshot(g.id)) await bot.recovery.take(g);
          await bot.vault.heal(g, true);
          await bot.verification.ensurePanel(g);
          await bot.tickets.ensurePanel(g);
        } catch (e) {
          log.debug(`warm-up for ${g.id}: ${errMsg(e)}`);
        }
        await sleep(300);
      }
      log.info('warm-up finished');
    })();
  }, true),

  on(Events.GuildCreate, async (bot, guild) => {
    if (!bot.settings.isNew(guild.id)) return;
    bot.settings.save(guild.id);
    const ch = guild.systemChannel ?? guild.channels.cache.find((c) => c.isSendable() && c.permissionsFor(guild.members.me ?? '')?.has('SendMessages'));
    if (ch?.isSendable()) {
      await ch.send({ embeds: [card(bot, { emoji: 'setup', title: `${config.brand} is here`, color: 'brand', desc: 'Run **/setup** (server owner) to switch on every protection in one go: anti-nuke, anti-raid, anti-spam, anti-scam, verification, log vault and auto-recovery.' })] }).catch(() => undefined);
    }
    void bot.recovery.take(guild);
  }),

  on(Events.GuildDelete, (bot, guild) => { bot.settings.forget(guild.id); }),
  on(Events.Error, (_bot, err) => log.error('client error', err)),
  on(Events.Warn, (_bot, msg) => log.warn(msg)),
  on(Events.ShardDisconnect, () => log.warn('gateway disconnected, discord.js will reconnect')),
];
