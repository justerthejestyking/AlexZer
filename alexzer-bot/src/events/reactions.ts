import { Events } from 'discord.js';
import { on } from '../types';

export const events = [
  on(Events.MessageReactionAdd, (bot, r, u) => bot.rroles.onReaction(r, u, true)),
  on(Events.MessageReactionRemove, (bot, r, u) => bot.rroles.onReaction(r, u, false)),
  on(Events.VoiceStateUpdate, (bot, o, n) => { void bot.logs.voice(o, n); }),
];
