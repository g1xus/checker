from aiogram import Router, F
from aiogram.filters import Command, StateFilter
from aiogram.fsm.context import FSMContext
from aiogram.fsm.state import State, StatesGroup
from aiogram.types import (
    Message,
    CallbackQuery,
    InlineKeyboardMarkup,
    InlineKeyboardButton,
)
from datetime import datetime, timezone, timedelta

import database
from config import ADMIN_IDS

MSK = timezone(timedelta(hours=3))


def _fmt_time(joined_at: str) -> str:
    dt = datetime.strptime(joined_at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    dt_msk = dt.astimezone(MSK)
    return dt_msk.strftime("%d.%m.%Y %H:%M МСК")

router = Router()
router.message.filter(F.chat.type == "private")
router.callback_query.filter(F.message.chat.type == "private")


# ---------------------------------------------------------------------------
# FSM States
# ---------------------------------------------------------------------------

class Form(StatesGroup):
    waiting_user_id = State()   # ввод user_id после выбора канала


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _is_admin(user_id: int) -> bool:
    return user_id in ADMIN_IDS


def _fmt_link(invite_link: str | None, invite_link_name: str | None) -> str:
    if not invite_link:
        return "Direct / Unknown"
    link_code = f"<code>{invite_link}</code>"
    if invite_link_name:
        return f"{invite_link_name}  ({link_code})"
    return link_code


def _main_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text="📋 Список каналов",       callback_data="show_channels")],
        [InlineKeyboardButton(text="🔍 Проверить подписчика", callback_data="ask_check")],
        [InlineKeyboardButton(text="📊 Статистика",           callback_data="ask_stats")],
        [InlineKeyboardButton(text="🕐 Последние вступления", callback_data="ask_recent")],
    ])


def _back_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text="‹ Назад", callback_data="back_to_menu")],
    ])


def _channels_keyboard(prefix: str) -> InlineKeyboardMarkup | None:
    """Клавиатура выбора канала. prefix определяет действие после выбора."""
    channels = database.get_channels()
    if not channels:
        return None
    buttons = []
    for ch in channels:
        label = ch["title"] or str(ch["channel_id"])
        if ch["username"]:
            label += f"  (@{ch['username']})"
        buttons.append([
            InlineKeyboardButton(
                text=label,
                callback_data=f"{prefix}{ch['channel_id']}",
            )
        ])
    buttons.append([InlineKeyboardButton(text="‹ Назад", callback_data="back_to_menu")])
    return InlineKeyboardMarkup(inline_keyboard=buttons)


async def _show_menu(target: Message | CallbackQuery, state: FSMContext) -> None:
    await state.clear()
    text = "<b>Главное меню</b>\n\nВыберите действие:"
    if isinstance(target, CallbackQuery):
        await target.message.edit_text(text, reply_markup=_main_keyboard())
    else:
        await target.answer(text, reply_markup=_main_keyboard())


async def _no_channels(callback: CallbackQuery) -> None:
    await callback.message.edit_text(
        "Нет отслеживаемых каналов.\n\n"
        "Добавь бота как администратора в канал — он появится автоматически.",
        reply_markup=_back_keyboard(),
    )
    await callback.answer()


# ---------------------------------------------------------------------------
# /start
# ---------------------------------------------------------------------------

@router.message(Command("start"))
async def cmd_start(message: Message, state: FSMContext) -> None:
    if not _is_admin(message.from_user.id):
        await message.answer("Unauthorized.")
        return
    await _show_menu(message, state)


# ---------------------------------------------------------------------------
# /cancel — сброс состояния
# ---------------------------------------------------------------------------

@router.message(Command("cancel"), StateFilter("*"))
async def cmd_cancel(message: Message, state: FSMContext) -> None:
    if not _is_admin(message.from_user.id):
        return
    await _show_menu(message, state)


# ---------------------------------------------------------------------------
# Callback: ‹ Назад
# ---------------------------------------------------------------------------

@router.callback_query(F.data == "back_to_menu")
async def cb_back(callback: CallbackQuery, state: FSMContext) -> None:
    if not _is_admin(callback.from_user.id):
        await callback.answer()
        return
    await _show_menu(callback, state)
    await callback.answer()


# ---------------------------------------------------------------------------
# Callback: 📋 Список каналов
# ---------------------------------------------------------------------------

@router.callback_query(F.data == "show_channels")
async def cb_channels(callback: CallbackQuery) -> None:
    if not _is_admin(callback.from_user.id):
        await callback.answer()
        return

    channels = database.get_channels()
    if not channels:
        await _no_channels(callback)
        return

    lines = ["<b>Отслеживаемые каналы:</b>\n"]
    for ch in channels:
        name = ch["title"] or "—"
        uname = f"@{ch['username']}" if ch["username"] else "приватный"
        lines.append(f"• <b>{name}</b> ({uname})\n  ID: <code>{ch['channel_id']}</code>")

    await callback.message.edit_text("\n".join(lines), reply_markup=_back_keyboard())
    await callback.answer()


# ---------------------------------------------------------------------------
# Callback: 🔍 Проверить подписчика → выбор канала → ввод user_id
# ---------------------------------------------------------------------------

@router.callback_query(F.data == "ask_check")
async def cb_ask_check(callback: CallbackQuery, state: FSMContext) -> None:
    if not _is_admin(callback.from_user.id):
        await callback.answer()
        return

    kb = _channels_keyboard("check_chan:")
    if not kb:
        await _no_channels(callback)
        return

    await state.clear()
    await callback.message.edit_text(
        "Выберите канал для проверки:",
        reply_markup=kb,
    )
    await callback.answer()


@router.callback_query(F.data.startswith("check_chan:"))
async def cb_check_chan(callback: CallbackQuery, state: FSMContext) -> None:
    if not _is_admin(callback.from_user.id):
        await callback.answer()
        return

    channel_id = int(callback.data.removeprefix("check_chan:"))
    await state.set_state(Form.waiting_user_id)
    await state.update_data(channel_id=channel_id)

    await callback.message.edit_text(
        "Введите <b>Telegram ID</b> пользователя:\n\n"
        "<code>123456789</code>",
        reply_markup=_back_keyboard(),
    )
    await callback.answer()


@router.message(Form.waiting_user_id)
async def process_user_id(message: Message, state: FSMContext) -> None:
    try:
        user_id = int((message.text or "").strip())
    except ValueError:
        await message.answer("ID должен быть числом.", reply_markup=_back_keyboard())
        return

    data = await state.get_data()
    channel_id: int = data["channel_id"]
    await state.clear()

    joins = database.get_joins_for_user(channel_id, user_id)
    if not joins:
        await message.answer(
            f"Нет записей о вступлении пользователя <code>{user_id}</code> в этот канал.",
            reply_markup=_main_keyboard(),
        )
        return

    lines = [f"<b>Вступления пользователя <code>{user_id}</code>:</b>\n"]
    for j in joins:
        uname = f"@{j['username']}" if j["username"] else j["first_name"]
        link_str = _fmt_link(j["invite_link"], j["invite_link_name"])
        lines.append(f"🕐 {_fmt_time(j['joined_at'])}\n👤 {uname}\n🔗 {link_str}")

    await message.answer("\n\n".join(lines), reply_markup=_main_keyboard())


# ---------------------------------------------------------------------------
# Callback: 📊 Статистика → выбор канала → результат
# ---------------------------------------------------------------------------

@router.callback_query(F.data == "ask_stats")
async def cb_ask_stats(callback: CallbackQuery) -> None:
    if not _is_admin(callback.from_user.id):
        await callback.answer()
        return

    kb = _channels_keyboard("stats_chan:")
    if not kb:
        await _no_channels(callback)
        return

    await callback.message.edit_text("Выберите канал:", reply_markup=kb)
    await callback.answer()


@router.callback_query(F.data.startswith("stats_chan:"))
async def cb_stats_chan(callback: CallbackQuery) -> None:
    if not _is_admin(callback.from_user.id):
        await callback.answer()
        return

    channel_id = int(callback.data.removeprefix("stats_chan:"))
    stats = database.get_stats(channel_id)

    if not stats:
        await callback.message.edit_text(
            "Нет данных для этого канала.",
            reply_markup=_back_keyboard(),
        )
        await callback.answer()
        return

    total = sum(s["count"] for s in stats)
    lines = ["<b>Статистика по ссылкам:</b>\n"]
    for i, s in enumerate(stats, 1):
        link_str = _fmt_link(s["invite_link"], s["invite_link_name"])
        lines.append(f"{i}. {link_str} — <b>{s['count']}</b> вступлений")
    lines.append(f"\n<b>Итого:</b> {total}")

    await callback.message.edit_text("\n".join(lines), reply_markup=_back_keyboard())
    await callback.answer()


# ---------------------------------------------------------------------------
# Callback: 🕐 Последние вступления → выбор канала → результат
# ---------------------------------------------------------------------------

@router.callback_query(F.data == "ask_recent")
async def cb_ask_recent(callback: CallbackQuery) -> None:
    if not _is_admin(callback.from_user.id):
        await callback.answer()
        return

    kb = _channels_keyboard("recent_chan:")
    if not kb:
        await _no_channels(callback)
        return

    await callback.message.edit_text("Выберите канал:", reply_markup=kb)
    await callback.answer()


@router.callback_query(F.data.startswith("recent_chan:"))
async def cb_recent_chan(callback: CallbackQuery) -> None:
    if not _is_admin(callback.from_user.id):
        await callback.answer()
        return

    channel_id = int(callback.data.removeprefix("recent_chan:"))
    joins = database.get_recent_joins(channel_id, limit=20)

    if not joins:
        await callback.message.edit_text(
            "Нет данных для этого канала.",
            reply_markup=_back_keyboard(),
        )
        await callback.answer()
        return

    lines = [f"<b>Последние {len(joins)} вступлений:</b>\n"]
    for j in joins:
        uname = f"@{j['username']}" if j["username"] else j["first_name"]
        link_str = _fmt_link(j["invite_link"], j["invite_link_name"])
        lines.append(
            f"• {j['joined_at']}  |  {uname}  (<code>{j['user_id']}</code>)  |  {link_str}"
        )

    await callback.message.edit_text("\n".join(lines), reply_markup=_back_keyboard())
    await callback.answer()


# ---------------------------------------------------------------------------
# /channels — текстовая команда (для совместимости)
# ---------------------------------------------------------------------------

@router.message(Command("channels"))
async def cmd_channels(message: Message) -> None:
    if not _is_admin(message.from_user.id):
        await message.answer("Unauthorized.")
        return
    channels = database.get_channels()
    if not channels:
        await message.answer(
            "Нет отслеживаемых каналов.\n\nДобавь бота как администратора в канал — он появится автоматически.",
            reply_markup=_main_keyboard(),
        )
        return
    lines = ["<b>Отслеживаемые каналы:</b>\n"]
    for ch in channels:
        name = ch["title"] or "—"
        uname = f"@{ch['username']}" if ch["username"] else "приватный"
        lines.append(f"• <b>{name}</b> ({uname})\n  ID: <code>{ch['channel_id']}</code>")
    await message.answer("\n".join(lines), reply_markup=_main_keyboard())
