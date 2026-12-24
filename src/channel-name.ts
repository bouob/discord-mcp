import { ChannelFlags, type ChannelFlagsBitField } from 'discord.js';

type FlaggedChannel = { flags?: Readonly<ChannelFlagsBitField> | null };

// The Gateway sends channels the bot cannot view under a placeholder name; only the flag identifies them
export function isHiddenChannel(channel: FlaggedChannel): boolean {
  return channel.flags?.has(ChannelFlags.ChannelObfuscated) ?? false;
}

export function displayChannelName(channel: FlaggedChannel & { name: string }): string {
  return isHiddenChannel(channel) ? '(hidden from this bot)' : channel.name;
}
