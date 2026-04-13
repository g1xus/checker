from aiogram import Router
from aiogram.filters.chat_member_updated import (
    ChatMemberUpdatedFilter,
    IS_NOT_MEMBER,
    MEMBER,
    ADMINISTRATOR,
)
from aiogram.types import ChatMemberUpdated

import database

router = Router()

# Статусы, при которых считаем что пользователь "вступил"
JOINED = MEMBER | ADMINISTRATOR


@router.chat_member(ChatMemberUpdatedFilter(IS_NOT_MEMBER >> JOINED))
async def on_user_join(event: ChatMemberUpdated) -> None:
    channel_id = event.chat.id

    if not database.is_tracked(channel_id):
        return

    user = event.new_chat_member.user
    invite = event.invite_link

    invite_link_url: str | None = invite.invite_link if invite else None
    invite_link_name: str | None = invite.name if invite else None

    database.record_join(
        channel_id=channel_id,
        user_id=user.id,
        username=user.username,
        first_name=user.full_name,
        invite_link=invite_link_url,
        invite_link_name=invite_link_name,
        joined_at=event.date,
    )


@router.my_chat_member(ChatMemberUpdatedFilter(IS_NOT_MEMBER >> ADMINISTRATOR))
async def on_bot_added(event: ChatMemberUpdated) -> None:
    """Бот добавлен как администратор — регистрируем канал."""
    chat = event.chat
    database.add_channel(
        channel_id=chat.id,
        title=chat.title,
        username=chat.username,
    )


@router.my_chat_member(ChatMemberUpdatedFilter(ADMINISTRATOR >> IS_NOT_MEMBER))
async def on_bot_removed(event: ChatMemberUpdated) -> None:
    """Бота удалили из канала — убираем из отслеживания (данные сохраняются)."""
    database.remove_channel(event.chat.id)
