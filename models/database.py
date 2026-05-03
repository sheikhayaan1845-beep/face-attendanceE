"""
Database layer – SQLite via Python's built-in sqlite3.
Stores: teachers, students (with face embeddings), attendance logs.
"""

import sqlite3
import os
import logging
from pathlib import Path

logger = logging.getLogger(__name__)

# DB file lives next to this module unless overridden by env
DB_PATH = os.getenv("DB_PATH", str(Path(__file__).parent.parent / "data" / "attendance.db"))


def get_connection() -> sqlite3.Connection:
    """Return a thread-safe DB connection with row_factory."""
    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")   # better concurrency
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    """Create all tables if they don't exist and seed a default teacher."""
    conn = get_connection()
    cur = conn.cursor()

    # ── Teachers ──────────────────────────────────────────────────────
    cur.execute("""
        CREATE TABLE IF NOT EXISTS teachers (
            id        INTEGER PRIMARY KEY AUTOINCREMENT,
            username  TEXT UNIQUE NOT NULL,
            password  TEXT NOT NULL,          -- bcrypt hash
            name      TEXT NOT NULL,
            created_at TEXT DEFAULT (datetime('now'))
        )
    """)

    # ── Students ──────────────────────────────────────────────────────
    # face_embedding stored as BLOB (pickled numpy array, encrypted at rest)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS students (
            id           TEXT PRIMARY KEY,     -- e.g. "STU-001"
            name         TEXT NOT NULL,
            class_name   TEXT NOT NULL,
            face_embedding BLOB,              -- encrypted numpy array
            registered_at TEXT DEFAULT (datetime('now')),
            is_active    INTEGER DEFAULT 1
        )
    """)

    # ── Attendance log ────────────────────────────────────────────────
    cur.execute("""
        CREATE TABLE IF NOT EXISTS attendance (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id   TEXT NOT NULL REFERENCES students(id),
            date         TEXT NOT NULL,        -- YYYY-MM-DD
            time         TEXT NOT NULL,        -- HH:MM:SS
            status       TEXT NOT NULL DEFAULT 'PRESENT',
            UNIQUE(student_id, date)           -- ONE DAY ONE ATTENDANCE
        )
    """)

    conn.commit()

    # Seed default teacher if none exists
    _seed_default_teacher(conn)
    conn.close()
    logger.info("Database initialised at %s", DB_PATH)


def _seed_default_teacher(conn: sqlite3.Connection):
    """Create admin/admin123 if no teacher account exists yet."""
    import bcrypt
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM teachers")
    if cur.fetchone()[0] == 0:
        hashed = bcrypt.hashpw(b"admin123", bcrypt.gensalt()).decode()
        cur.execute(
            "INSERT INTO teachers (username, password, name) VALUES (?,?,?)",
            ("admin", hashed, "Administrator"),
        )
        conn.commit()
        logger.info("Default teacher created  →  username: admin  |  password: admin123")
