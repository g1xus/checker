import { Bot } from 'grammy';
import { BOT_TOKEN, PROXY_URL } from './config.js';
import { initDb } from './database.js';
import { setupTracking } from './handlers/tracking.js';
import { setupCommands } from './handlers/commands.js';

if (PROXY_URL) {
  const { ProxyAgent, setGlobalDispatcher } = await import('undici');
  setGlobalDispatcher(new ProxyAgent(PROXY_URL));
  console.log(`[proxy] ${PROXY_URL}`);
}

initDb();

const bot = new Bot(BOT_TOKEN);

setupTracking(bot);
setupCommands(bot);

bot.catch((err) => {
  console.error('[bot error]', err);
});

bot.start({
  allowed_updates: ['chat_member', 'my_chat_member', 'message', 'callback_query'],
  onStart: (info) => console.log(`Bot started: @${info.username}`),
});
