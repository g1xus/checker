import * as db from '../database.js';

// Статусы "не является участником"
const NOT_MEMBER = new Set(['left', 'kicked']);
// Статусы "является участником (или администратором)"
const JOINED = new Set(['member', 'administrator', 'creator', 'restricted']);
// Статусы администратора
const ADMIN = new Set(['administrator', 'creator']);

export function setupTracking(bot) {
  // Пользователь вступил в канал (IS_NOT_MEMBER >> MEMBER | ADMINISTRATOR)
  bot.on('chat_member', (ctx) => {
    const upd = ctx.chatMember;
    const oldStatus = upd.old_chat_member.status;
    const newStatus = upd.new_chat_member.status;

    if (!NOT_MEMBER.has(oldStatus) || !JOINED.has(newStatus)) return;

    const channelId = upd.chat.id;
    if (!db.isTracked(channelId)) return;

    const user = upd.new_chat_member.user;
    const invite = upd.invite_link ?? null;
    const firstName = [user.first_name, user.last_name].filter(Boolean).join(' ');

    db.recordJoin(
      channelId,
      user.id,
      user.username ?? null,
      firstName,
      invite?.invite_link ?? null,
      invite?.name ?? null,
      upd.date,
    );
  });

  // Бот добавлен как администратор (IS_NOT_MEMBER >> ADMINISTRATOR)
  bot.on('my_chat_member', (ctx) => {
    const upd = ctx.myChatMember;
    const oldStatus = upd.old_chat_member.status;
    const newStatus = upd.new_chat_member.status;

    if (NOT_MEMBER.has(oldStatus) && ADMIN.has(newStatus)) {
      const chat = upd.chat;
      db.addChannel(chat.id, chat.title ?? null, chat.username ?? null);
    } else if (ADMIN.has(oldStatus) && NOT_MEMBER.has(newStatus)) {
      // Бота удалили из канала — убираем из отслеживания (данные сохраняются)
      db.removeChannel(upd.chat.id);
    }
  });
}
