"""Saved prompt-based Bangladesh Bangla narrators for this local studio."""
import os
from pathlib import Path
import sqlite3
import uuid

import bangladesh_voice


def parameters(data):
    if not isinstance(data, dict):
        raise ValueError("Choose a voice design.")
    base, description, seed = (data.get(key) for key in ("base", "description", "seed"))
    if not isinstance(base, str) or base not in bangladesh_voice.PRESETS:
        raise ValueError("Choose a Bangladesh Bangla speaker.")
    if not isinstance(description, str) or not 1 <= len(description.strip()) <= 400:
        raise ValueError("Describe the delivery in up to 400 characters.")
    if type(seed) is not int or not 0 <= seed <= 2147483647:
        raise ValueError("Choose a valid voice variation.")
    return {"base": base, "description": description.strip(), "seed": seed}


def database():
    root = Path(os.environ.get("SHOR_VOICE_DESIGN_DIR", Path.home() / "Library/Application Support/Shor Studio/Voice Designs"))
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(root / "designs.sqlite3")
    db.row_factory = sqlite3.Row
    db.execute("CREATE TABLE IF NOT EXISTS designs (id TEXT PRIMARY KEY, name TEXT, base TEXT, description TEXT, seed INTEGER)")
    return db


def save(data):
    spec = parameters(data)
    name = data.get("name")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 64:
        raise ValueError("Name the voice using up to 64 characters.")
    item = dict(spec, id="bn-bd-design-" + uuid.uuid4().hex, name=name.strip())
    db = database()
    try:
        with db:
            db.execute("INSERT INTO designs VALUES (:id,:name,:base,:description,:seed)", item)
    finally:
        db.close()
    return item


def library():
    db = database()
    try:
        return [dict(row, detail="Designed · Bangladesh Bangla") for row in db.execute("SELECT * FROM designs ORDER BY rowid DESC")]
    finally:
        db.close()


def lookup(key):
    db = database()
    try:
        row = db.execute("SELECT base,description,seed FROM designs WHERE id=?", (key,)).fetchone()
        if not row:
            raise ValueError("This saved voice is unavailable.")
        return dict(row)
    finally:
        db.close()
