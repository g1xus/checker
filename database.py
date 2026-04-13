import sqlite3
from datetime import datetime, timezone
from config import DB_PATH


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    with _connect() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS channels (
                channel_id  INTEGER PRIMARY KEY,
                title       TEXT,
                username    TEXT,
                added_at    TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS joins (
                id               INTEGER PRIMARY KEY AUTOINCREMENT,
                channel_id       INTEGER NOT NULL REFERENCES channels(channel_id) ON DELETE CASCADE,
                user_id          INTEGER NOT NULL,
                username         TEXT,
                first_name       TEXT NOT NULL,
                invite_link      TEXT,
                invite_link_name TEXT,
                joined_at        TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_joins_channel_user ON joins(channel_id, user_id);
            CREATE INDEX IF NOT EXISTS idx_joins_invite_link  ON joins(invite_link);
        """)


def add_channel(channel_id: int, title: str | None, username: str | None) -> None:
    added_at = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO channels (channel_id, title, username, added_at) VALUES (?, ?, ?, ?)",
            (channel_id, title, username, added_at),
        )


def update_channel(channel_id: int, title: str | None, username: str | None) -> None:
    with _connect() as conn:
        conn.execute(
            "UPDATE channels SET title = ?, username = ? WHERE channel_id = ?",
            (title, username, channel_id),
        )


def remove_channel(channel_id: int) -> None:
    with _connect() as conn:
        conn.execute("DELETE FROM channels WHERE channel_id = ?", (channel_id,))


def get_channels() -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT channel_id, title, username, added_at FROM channels ORDER BY added_at"
        ).fetchall()
    return [dict(r) for r in rows]


def is_tracked(channel_id: int) -> bool:
    with _connect() as conn:
        row = conn.execute(
            "SELECT 1 FROM channels WHERE channel_id = ?", (channel_id,)
        ).fetchone()
    return row is not None


def record_join(
    channel_id: int,
    user_id: int,
    username: str | None,
    first_name: str,
    invite_link: str | None,
    invite_link_name: str | None,
    joined_at: datetime,
) -> None:
    joined_at_str = joined_at.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    with _connect() as conn:
        conn.execute(
            """INSERT INTO joins
               (channel_id, user_id, username, first_name, invite_link, invite_link_name, joined_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (channel_id, user_id, username, first_name, invite_link, invite_link_name, joined_at_str),
        )


def get_joins_for_user(channel_id: int, user_id: int) -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            """SELECT id, username, first_name, invite_link, invite_link_name, joined_at
               FROM joins
               WHERE channel_id = ? AND user_id = ?
               ORDER BY joined_at DESC""",
            (channel_id, user_id),
        ).fetchall()
    return [dict(r) for r in rows]


def get_stats(channel_id: int) -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            """SELECT invite_link, invite_link_name, COUNT(*) AS count
               FROM joins
               WHERE channel_id = ?
               GROUP BY invite_link, invite_link_name
               ORDER BY count DESC""",
            (channel_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_recent_joins(channel_id: int, limit: int = 20) -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            """SELECT user_id, username, first_name, invite_link, invite_link_name, joined_at
               FROM joins
               WHERE channel_id = ?
               ORDER BY joined_at DESC
               LIMIT ?""",
            (channel_id, limit),
        ).fetchall()
    return [dict(r) for r in rows]
