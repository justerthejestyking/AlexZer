import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type APIEmbedField } from 'discord.js';
import type { Bot } from '../client';
import { Colors, config, type ColorKey } from './config';
import type { EmojiKey } from './emojis';
import { clip } from './util';

export interface CardOptions {
  emoji?: EmojiKey;
  title?: string;
  desc?: string;
  color?: ColorKey | number;
  fields?: APIEmbedField[];
  footer?: string;
  /** false = no thumbnail, EmojiKey = that animated emoji, string = image URL. Defaults to the card emoji. */
  thumb?: boolean | EmojiKey | string;
  timestamp?: boolean;
}

/** The one embed factory every command card goes through (consistent colours, animated icon, footer). */
export function card(bot: Bot, o: CardOptions): EmbedBuilder {
  const e = new EmbedBuilder().setColor(typeof o.color === 'number' ? o.color : Colors[o.color ?? 'brand']);
  const icon = o.emoji ? bot.icons.str(o.emoji) : '';
  if (o.title) e.setTitle(clip(`${icon} ${o.title}`.trim(), 256));
  if (o.desc) e.setDescription(clip(o.desc, 4000));
  if (o.fields?.length) {
    e.addFields(o.fields.slice(0, 25).map((f) => ({ name: clip(f.name || '\u200b', 256), value: clip(f.value || '—', 1024), inline: f.inline })));
  }
  if (o.thumb !== false) {
    let url: string | undefined;
    if (typeof o.thumb === 'string') url = o.thumb.startsWith('http') ? o.thumb : bot.icons.url(o.thumb as EmojiKey);
    else if (o.emoji) url = bot.icons.url(o.emoji);
    if (url) e.setThumbnail(url);
  }
  e.setFooter({ text: o.footer ?? config.brand, iconURL: bot.user?.displayAvatarURL() });
  if (o.timestamp !== false) e.setTimestamp();
  return e;
}

const slim = (bot: Bot, emoji: EmojiKey, color: ColorKey, text: string, title?: string) =>
  card(bot, { emoji, title, desc: title ? text : `${bot.icons.str(emoji)} ${text}`.trim(), color, thumb: false, timestamp: false });

export const ui = {
  ok: (bot: Bot, text: string, title?: string) => slim(bot, 'success', 'success', text, title),
  fail: (bot: Bot, text: string, title?: string) => slim(bot, 'error', 'danger', text, title),
  warn: (bot: Bot, text: string, title?: string) => slim(bot, 'warning', 'warning', text, title),
  info: (bot: Bot, text: string, title?: string) => slim(bot, 'info', 'info', text, title),
};

export function button(bot: Bot, customId: string, label: string, style: ButtonStyle = ButtonStyle.Secondary, emoji?: EmojiKey): ButtonBuilder {
  const b = new ButtonBuilder().setCustomId(customId).setStyle(style);
  if (label) b.setLabel(label);
  const em = emoji ? bot.icons.comp(emoji) : undefined;
  if (em) b.setEmoji(em);
  return b;
}

export const rowOf = <T extends ButtonBuilder>(...items: T[]) => new ActionRowBuilder<T>().addComponents(items);

export const onOff = (bot: Bot, on: boolean) => `${bot.icons.str(on ? 'online' : 'offline')} ${on ? 'Enabled' : 'Disabled'}`.trim();
