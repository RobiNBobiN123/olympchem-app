"""Russian Chemistry Olympiad Knowledge Base & Course Dataset package."""

from .schema import DB_DEFAULT_PATH, get_connection, init_db

__all__ = ["DB_DEFAULT_PATH", "get_connection", "init_db"]
