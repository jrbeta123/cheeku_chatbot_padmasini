
import os
import sqlite3

from pathlib import Path
from werkzeug.security import (
    generate_password_hash,
    check_password_hash
)

BASE_DIR = Path(__file__).resolve().parent

DB_PATH = Path(
    os.getenv("ADMIN_DB_PATH", "admin.db")
)

if not DB_PATH.is_absolute():
    DB_PATH = BASE_DIR / DB_PATH


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_admin_db():
    with get_db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS admins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'ADMIN',
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)


def create_admin(username, password):
    if not username or not password:
        raise ValueError("Username and password are required")

    password_hash = generate_password_hash(
        password,
        method="scrypt"
    )

    try:
        with get_db() as conn:
            conn.execute("""
                INSERT INTO admins (
                    username,
                    password_hash,
                    role
                )
                VALUES (?, ?, 'ADMIN')
            """, (username, password_hash))

        return True

    except sqlite3.IntegrityError:
        raise ValueError("Admin username already exists")


def authenticate_admin(username, password):
    with get_db() as conn:
        admin = conn.execute("""
            SELECT *
            FROM admins
            WHERE username = ?
            AND role = 'ADMIN'
            AND is_active = 1
        """, (username,)).fetchone()

    if not admin:
        return None

    if not check_password_hash(
        admin["password_hash"],
        password
    ):
        return None

    return {
        "id": admin["id"],
        "username": admin["username"],
        "role": admin["role"]
    }
