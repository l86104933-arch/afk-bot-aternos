'use strict';

function normalizePublicChatMessage(value) {
  const message = String(value == null ? '' : value)
    .replace(/[\r\n§]/g, ' ')
    .trim()
    .slice(0, 180);
  if (!message) throw new Error('Message is empty.');
  if (message.startsWith('/')) {
    throw new Error('Public messages cannot start with "/" or execute server commands.');
  }
  return message;
}

module.exports = { normalizePublicChatMessage };
