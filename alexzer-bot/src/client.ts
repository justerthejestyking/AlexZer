import { Client, Collection, GatewayIntentBits as I, Options, Partials } from 'discord.js';
import { Access } from './core/access';
import { config } from './core/config';
import { Db } from './core/database';
import { EmojiManager } from './core/emojis';
import { createLogger } from './core/logger';
import { Metrics } from './core/metrics';
import { ActionQueue, CommandLimiter, KeyedQueue } from './core/ratelimit';
import type { ContextCmd } from './core/registry';
import { Scheduler } from './core/scheduler';
import { SettingsStore } from './core/settings';
import { AntiAltService } from './modules/antialt/service';
import { AntiNukeService } from './modules/antinuke/service';
import { AntiRaidService } from './modules/antiraid/service';
import { AntiScamService } from './modules/antiscam/service';
import { AntiSpamService } from './modules/antispam/service';
import { AutoModService } from './modules/automod/service';
import { LogService } from './modules/logging/service';
import { VaultService } from './modules/logging/vault';
import { ModerationService } from './modules/moderation/service';
import { ReactionRoleService } from './modules/reactionroles/service';
import { MessageVault } from './modules/recovery/messages';
import { RecoveryService } from './modules/recovery/service';
import { SetupService } from './modules/setup/service';
import { TicketService } from './modules/tickets/service';
import { UnNsfwService } from './modules/unnsfw/service';
import { VerificationService } from './modules/verification/service';
import type { Command, ComponentHandler } from './types';

const log = createLogger('bot');

export class Bot extends Client {
  readonly db = new Db(config.dbPath);
  readonly settings = new SettingsStore(this.db);
  readonly metrics = new Metrics();
  readonly limiter = new CommandLimiter();
  readonly queue = new ActionQueue(4, 25);
  readonly keyed = new KeyedQueue();
  readonly commands = new Collection<string, Command>();
  readonly contextMenus = new Collection<string, ContextCmd>();
  readonly components = new Collection<string, ComponentHandler>();
  readonly icons = new EmojiManager(this);
  readonly access = new Access(this);
  readonly mod = new ModerationService(this);
  readonly logs = new LogService(this);
  readonly vault = new VaultService(this);
  readonly msgs = new MessageVault(this);
  readonly recovery = new RecoveryService(this);
  readonly nuke = new AntiNukeService(this);
  readonly antiraid = new AntiRaidService(this);
  readonly antispam = new AntiSpamService(this);
  readonly antiscam = new AntiScamService(this);
  readonly antialt = new AntiAltService(this);
  readonly verification = new VerificationService(this);
  readonly automod = new AutoModService(this);
  readonly unnsfw = new UnNsfwService(this);
  readonly tickets = new TicketService(this);
  readonly rroles = new ReactionRoleService(this);
  readonly setup = new SetupService(this);
  readonly scheduler = new Scheduler(this);

  constructor() {
    super({
      intents: [I.Guilds, I.GuildMembers, I.GuildModeration, I.GuildMessages, I.MessageContent, I.GuildMessageReactions, I.GuildVoiceStates],
      partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User, Partials.GuildMember],
      allowedMentions: { parse: [], repliedUser: false },
      makeCache: Options.cacheWithLimits({
        ...Options.DefaultMakeCacheSettings,
        MessageManager: 50,
        PresenceManager: 0,
        ReactionManager: 0,
        GuildScheduledEventManager: 0,
        StageInstanceManager: 0,
        ThreadMemberManager: 0,
      }),
      sweepers: { ...Options.DefaultSweeperSettings, messages: { interval: 300, lifetime: 1800 } },
      rest: { timeout: 10_000, retries: 3 },
    });
    this.rest.on('rateLimited', (info) => log.debug(`rate limited on ${info.method} ${info.route}: retry in ${info.timeToReset}ms`));
  }

  /** Periodic memory hygiene for the small hosting plans. */
  sweep(): void {
    this.limiter.sweep();
    this.nuke.sweep();
    this.antispam.sweep();
    this.antiraid.sweep();
  }

  async shutdown(): Promise<void> {
    this.scheduler.stop();
    this.msgs.flush();
    await this.destroy();
    this.db.close();
  }
}
