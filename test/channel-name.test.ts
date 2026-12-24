import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelFlags, ChannelFlagsBitField } from 'discord.js';
import { displayChannelName, isHiddenChannel } from '../src/channel-name.js';

const flags = (bits: number) => new ChannelFlagsBitField(bits);

test('a channel flagged as obfuscated is shown as hidden', () => {
  const channel = { name: '___hidden___', flags: flags(ChannelFlags.ChannelObfuscated) };
  assert.equal(isHiddenChannel(channel), true);
  assert.equal(displayChannelName(channel), '(hidden from this bot)');
});

test('the flag decides, not the name', () => {
  assert.equal(displayChannelName({ name: '___hidden___', flags: flags(0) }), '___hidden___');
  assert.equal(displayChannelName({ name: 'general', flags: null }), 'general');
  assert.equal(displayChannelName({ name: 'general' }), 'general');
});
