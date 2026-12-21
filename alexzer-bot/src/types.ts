import type {
  ActionRowBuilder, AttachmentBuilder, AutocompleteInteraction, ChatInputCommandInteraction, ClientEvents, EmbedBuilder,
  Guild, GuildMember, MessageComponentInteraction, MessageMentionOptions, ModalSubmitInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { Bot } from './client';
import type { ColorKey } from './core/config';
import type { EmojiKey } from './core/emojis';
import type { GuildSettings } from './core/settings';
import type { CardOptions } from './core/ui';

export type Category = 'moderation' | 'security' | 'server' | 'utility';

export interface CommandMeta {
  category: Category;
  emoji: EmojiKey;
  color?: ColorKey;
  usage?: string[];
  /** seconds, default 3 */
  cooldown?: number;
  /** Discord permission the invoker must hold (also set as the command's default). */
  perms?: bigint;
  /** Permissions AlexZer itself needs for this command. */
  botPerms?: bigint;
  /** 'security' = server owner / trusted admins only. 'owner' = bot owners only. */
  access?: 'security' | 'ownerlevel' | 'owner';
}

export interface Reply {
  content?: string;
  embeds?: EmbedBuilder[];
  components?: ActionRowBuilder<any>[];
  files?: AttachmentBuilder[];
  ephemeral?: boolean;
  allowedMentions?: MessageMentionOptions;
}

export interface Ctx {
  bot: Bot;
  i: ChatInputCommandInteraction<'cached'>;
  guild: Guild;
  member: GuildMember;
  cmd: Command;
  readonly settings: GuildSettings;
  defer(ephemeral?: boolean): Promise<void>;
  send(reply: Reply): Promise<unknown>;
  ok(text: string, ephemeral?: boolean): Promise<unknown>;
  fail(text: string): Promise<unknown>;
  /** Card pre-themed with this command's emoji + colour. */
  card(o: CardOptions & { ephemeral?: boolean; components?: ActionRowBuilder<any>[]; files?: AttachmentBuilder[] }): Promise<unknown>;
}

export interface Command {
  data: { name: string; description: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  meta: CommandMeta;
  execute(ctx: Ctx): Promise<unknown>;
  autocomplete?(i: AutocompleteInteraction, bot: Bot): Promise<unknown>;
}

export type ComponentInteraction = MessageComponentInteraction | ModalSubmitInteraction;
export type ComponentHandler = (bot: Bot, i: ComponentInteraction, parts: string[]) => Promise<unknown>;

export interface EventDef {
  name: keyof ClientEvents;
  once: boolean;
  run: (bot: Bot, ...args: any[]) => unknown;
}

export function on<K extends keyof ClientEvents>(name: K, run: (bot: Bot, ...args: ClientEvents[K]) => unknown, once = false): EventDef {
  return { name, once, run: run as EventDef['run'] };
}

/** The bits of a discord.js audit-log entry AlexZer relies on (discord.js' generic type is far too wide to work with). */
export interface AuditEntry {
  id: string;
  action: number;
  executorId: string | null;
  targetId: string | null;
  reason: string | null;
  changes: { key: string; old?: unknown; new?: unknown }[];
  extra: any;
}

/** A detected rule break. Detection is synchronous (microseconds); enforcement then runs its actions in parallel. */
export interface Violation {
  kind: 'scam' | 'iplogger' | 'spam' | 'mentions' | 'automod' | 'invite';
  reason: string;
  action: import('./core/settings').PunishAction;
  minutes?: number;
  severity: 'low' | 'high';
  burst?: { channelId: string; id: string }[];
}
