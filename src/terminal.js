'use strict';

const readline = require('readline');

// Lets you talk through the bot's account from the terminal:
// any typed line is sent as chat (plain text or /commands), while lines
// starting with ':' are local controls that never reach the server.

function createTerminalInput({ getBot, logger, onLocal }) {
  if (!process.stdin.isTTY) {
    return { start() {}, stop() {} };
  }

  let rl = null;

  return {
    start() {
      if (rl) return;
      rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: false,
      });
      rl.on('line', (line) => {
        const text = line.trim();
        if (!text) return;
        if (text.startsWith(':')) {
          onLocal(text.slice(1).trim());
          return;
        }
        const bot = getBot();
        if (!bot || !bot.entity) {
          logger.warn('bot is not connected yet');
          return;
        }
        try {
          bot.chat(text);
        } catch (err) {
          logger.warn(`could not send message: ${err.message}`);
        }
      });
      logger.info('terminal input ready: type text to send it as chat, :q to quit, :status for stats');
    },
    stop() {
      if (rl) rl.close();
      rl = null;
    },
  };
}

module.exports = { createTerminalInput };
