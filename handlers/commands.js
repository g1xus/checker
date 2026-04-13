import { InlineKeyboard } from 'grammy';
import * as db from '../database.js';
import { ADMIN_IDS } from '../config.js';

// МСК = UTC+3
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;

function fmtTime(joinedAt) {
  // joinedAt — строка "2024-01-15T10:30:00Z"
  const utcMs = new Date(joinedAt).getTime();
  const mskDate = new Date(utcMs + MSK_OFFSET_MS);
  const dd = String(mskDate.getUTCDate()).padStart(2, '0');
  const mm = String(mskDate.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = mskDate.getUTCFullYear();
  const hh = String(mskDate.getUTCHours()).padStart(2, '0');
  const min = String(mskDate.getUTCMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} ${hh}:${min} МСК`;
}

function isAdmin(userId) {
  return ADMIN_IDS.has(userId);
}

function fmtLink(inviteLink, inviteLinkName) {
  if (!inviteLink) return 'Direct / Unknown';
  const code = `<code>${inviteLink}</code>`;
  return inviteLinkName ? `${inviteLinkName}  (${code})` : code;
}

function mainKeyboard() {
  return new InlineKeyboard()
    .text('📋 Список каналов', 'show_channels').row()
    .text('🔍 Проверить подписчика', 'ask_check').row()
    .text('📊 Статистика', 'ask_stats').row()
    .text('🕐 Последние вступления', 'ask_recent');
}

function backKeyboard() {
  return new InlineKeyboard().text('‹ Назад', 'back_to_menu');
}

function channelsKeyboard(prefix) {
  const channels = db.getChannels();
  if (!channels.length) return null;
  const kb = new InlineKeyboard();
  for (const ch of channels) {
    let label = ch.title || String(ch.channel_id);
    if (ch.username) label += `  (@${ch.username})`;
    kb.text(label, `${prefix}${ch.channel_id}`).row();
  }
  kb.text('‹ Назад', 'back_to_menu');
  return kb;
}

// ---------------------------------------------------------------------------
// Простой in-memory FSM
// ---------------------------------------------------------------------------

/** @type {Map<number, { state: string, data: Record<string, unknown> }>} */
const userStates = new Map();

function getState(userId) {
  return userStates.get(userId) ?? null;
}

function setState(userId, state, data = {}) {
  userStates.set(userId, { state, data });
}

function clearState(userId) {
  userStates.delete(userId);
}

// ---------------------------------------------------------------------------
// Хелперы отправки меню
// ---------------------------------------------------------------------------

async function showMenu(ctx) {
  clearState(ctx.from.id);
  const text = '<b>Главное меню</b>\n\nВыберите действие:';
  if (ctx.callbackQuery) {
    await ctx.editMessageText(text, { reply_markup: mainKeyboard(), parse_mode: 'HTML' });
    await ctx.answerCallbackQuery();
  } else {
    await ctx.reply(text, { reply_markup: mainKeyboard(), parse_mode: 'HTML' });
  }
}

async function noChannels(ctx) {
  await ctx.editMessageText(
    'Нет отслеживаемых каналов.\n\nДобавь бота как администратора в канал — он появится автоматически.',
    { reply_markup: backKeyboard(), parse_mode: 'HTML' },
  );
  await ctx.answerCallbackQuery();
}

// ---------------------------------------------------------------------------
// Регистрация обработчиков
// ---------------------------------------------------------------------------

export function setupCommands(bot) {
  // /start
  bot.command('start', async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.reply('Unauthorized.');
      return;
    }
    await showMenu(ctx);
  });

  // /cancel
  bot.command('cancel', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    await showMenu(ctx);
  });

  // /channels — текстовая команда (для совместимости)
  bot.command('channels', async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.reply('Unauthorized.');
      return;
    }
    const channels = db.getChannels();
    if (!channels.length) {
      await ctx.reply(
        'Нет отслеживаемых каналов.\n\nДобавь бота как администратора в канал — он появится автоматически.',
        { reply_markup: mainKeyboard(), parse_mode: 'HTML' },
      );
      return;
    }
    const lines = ['<b>Отслеживаемые каналы:</b>\n'];
    for (const ch of channels) {
      const name = ch.title || '—';
      const uname = ch.username ? `@${ch.username}` : 'приватный';
      lines.push(`• <b>${name}</b> (${uname})\n  ID: <code>${ch.channel_id}</code>`);
    }
    await ctx.reply(lines.join('\n'), { reply_markup: mainKeyboard(), parse_mode: 'HTML' });
  });

  // ---------------------------------------------------------------------------
  // ‹ Назад
  // ---------------------------------------------------------------------------

  bot.callbackQuery('back_to_menu', async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCallbackQuery();
      return;
    }
    await showMenu(ctx);
  });

  // ---------------------------------------------------------------------------
  // 📋 Список каналов
  // ---------------------------------------------------------------------------

  bot.callbackQuery('show_channels', async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCallbackQuery();
      return;
    }
    const channels = db.getChannels();
    if (!channels.length) {
      await noChannels(ctx);
      return;
    }
    const lines = ['<b>Отслеживаемые каналы:</b>\n'];
    for (const ch of channels) {
      const name = ch.title || '—';
      const uname = ch.username ? `@${ch.username}` : 'приватный';
      lines.push(`• <b>${name}</b> (${uname})\n  ID: <code>${ch.channel_id}</code>`);
    }
    await ctx.editMessageText(lines.join('\n'), { reply_markup: backKeyboard(), parse_mode: 'HTML' });
    await ctx.answerCallbackQuery();
  });

  // ---------------------------------------------------------------------------
  // 🔍 Проверить подписчика
  // ---------------------------------------------------------------------------

  bot.callbackQuery('ask_check', async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCallbackQuery();
      return;
    }
    const kb = channelsKeyboard('check_chan:');
    if (!kb) {
      await noChannels(ctx);
      return;
    }
    clearState(ctx.from.id);
    await ctx.editMessageText('Выберите канал для проверки:', { reply_markup: kb });
    await ctx.answerCallbackQuery();
  });

  bot.callbackQuery(/^check_chan:(-?\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCallbackQuery();
      return;
    }
    const channelId = Number(ctx.match[1]);
    setState(ctx.from.id, 'waiting_user_id', { channelId });
    await ctx.editMessageText(
      'Введите <b>Telegram ID</b> пользователя:\n\n<code>123456789</code>',
      { reply_markup: backKeyboard(), parse_mode: 'HTML' },
    );
    await ctx.answerCallbackQuery();
  });

  // ---------------------------------------------------------------------------
  // 📊 Статистика
  // ---------------------------------------------------------------------------

  bot.callbackQuery('ask_stats', async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCallbackQuery();
      return;
    }
    const kb = channelsKeyboard('stats_chan:');
    if (!kb) {
      await noChannels(ctx);
      return;
    }
    await ctx.editMessageText('Выберите канал:', { reply_markup: kb });
    await ctx.answerCallbackQuery();
  });

  bot.callbackQuery(/^stats_chan:(-?\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCallbackQuery();
      return;
    }
    const channelId = Number(ctx.match[1]);
    const stats = db.getStats(channelId);
    if (!stats.length) {
      await ctx.editMessageText('Нет данных для этого канала.', { reply_markup: backKeyboard() });
      await ctx.answerCallbackQuery();
      return;
    }
    const total = stats.reduce((sum, s) => sum + s.count, 0);
    const lines = ['<b>Статистика по ссылкам:</b>\n'];
    stats.forEach((s, i) => {
      const linkStr = fmtLink(s.invite_link, s.invite_link_name);
      lines.push(`${i + 1}. ${linkStr} — <b>${s.count}</b> вступлений`);
    });
    lines.push(`\n<b>Итого:</b> ${total}`);
    await ctx.editMessageText(lines.join('\n'), { reply_markup: backKeyboard(), parse_mode: 'HTML' });
    await ctx.answerCallbackQuery();
  });

  // ---------------------------------------------------------------------------
  // 🕐 Последние вступления
  // ---------------------------------------------------------------------------

  bot.callbackQuery('ask_recent', async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCallbackQuery();
      return;
    }
    const kb = channelsKeyboard('recent_chan:');
    if (!kb) {
      await noChannels(ctx);
      return;
    }
    await ctx.editMessageText('Выберите канал:', { reply_markup: kb });
    await ctx.answerCallbackQuery();
  });

  bot.callbackQuery(/^recent_chan:(-?\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCallbackQuery();
      return;
    }
    const channelId = Number(ctx.match[1]);
    const joins = db.getRecentJoins(channelId, 20);
    if (!joins.length) {
      await ctx.editMessageText('Нет данных для этого канала.', { reply_markup: backKeyboard() });
      await ctx.answerCallbackQuery();
      return;
    }
    const lines = [`<b>Последние ${joins.length} вступлений:</b>\n`];
    for (const j of joins) {
      const uname = j.username ? `@${j.username}` : j.first_name;
      const linkStr = fmtLink(j.invite_link, j.invite_link_name);
      lines.push(`• ${j.joined_at}  |  ${uname}  (<code>${j.user_id}</code>)  |  ${linkStr}`);
    }
    await ctx.editMessageText(lines.join('\n'), { reply_markup: backKeyboard(), parse_mode: 'HTML' });
    await ctx.answerCallbackQuery();
  });

  // ---------------------------------------------------------------------------
  // FSM: ввод user_id (обрабатываем текстовые сообщения в личке)
  // ---------------------------------------------------------------------------

  bot.on('message:text', async (ctx) => {
    // Только личка
    if (ctx.chat.type !== 'private') return;
    if (!isAdmin(ctx.from.id)) return;

    const st = getState(ctx.from.id);
    if (!st || st.state !== 'waiting_user_id') return;

    const raw = (ctx.message.text || '').trim();
    const userId = Number(raw);
    if (!Number.isInteger(userId) || isNaN(userId) || String(userId) !== raw) {
      await ctx.reply('ID должен быть числом.', { reply_markup: backKeyboard(), parse_mode: 'HTML' });
      return;
    }

    const { channelId } = st.data;
    clearState(ctx.from.id);

    const joins = db.getJoinsForUser(channelId, userId);
    if (!joins.length) {
      await ctx.reply(
        `Нет записей о вступлении пользователя <code>${userId}</code> в этот канал.`,
        { reply_markup: mainKeyboard(), parse_mode: 'HTML' },
      );
      return;
    }

    const lines = [`<b>Вступления пользователя <code>${userId}</code>:</b>\n`];
    for (const j of joins) {
      const uname = j.username ? `@${j.username}` : j.first_name;
      const linkStr = fmtLink(j.invite_link, j.invite_link_name);
      lines.push(`🕐 ${fmtTime(j.joined_at)}\n👤 ${uname}\n🔗 ${linkStr}`);
    }
    await ctx.reply(lines.join('\n\n'), { reply_markup: mainKeyboard(), parse_mode: 'HTML' });
  });
}
