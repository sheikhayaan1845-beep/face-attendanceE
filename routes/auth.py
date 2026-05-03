"""
Auth routes – teacher login / logout / me
JWT-based authentication, bcrypt password hashing.
"""

import os
import logging
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import APIRouter, HTTPException, Depends, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, field_validator
import re

from models.database import get_connection

logger = logging.getLogger(__name__)
router = APIRouter()
bearer_scheme = HTTPBearer()

# ── Secrets – NEVER hardcode; always from env ──────────────────────────
JWT_SECRET    = os.getenv("JWT_SECRET", "CHANGE_ME_IN_PRODUCTION_USE_ENV_VAR")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = int(os.getenv("JWT_EXPIRE_HOURS", "8"))


# ── Input schema with strict validation ───────────────────────────────
class LoginRequest(BaseModel):
    username: str
    password: str

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        v = v.strip()
        if not 3 <= len(v) <= 50:
            raise ValueError("Username must be 3–50 characters.")
        if not re.match(r"^[a-zA-Z0-9_\-]+$", v):
            raise ValueError("Username may only contain letters, digits, _ or -.")
        return v

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        if not 6 <= len(v) <= 128:
            raise ValueError("Password must be 6–128 characters.")
        return v


# ── Token helpers ─────────────────────────────────────────────────────
def create_token(teacher_id: int, username: str) -> str:
    payload = {
        "sub": str(teacher_id),
        "username": username,
        "exp": datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRE_HOURS),
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def verify_token(credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme)) -> dict:
    """Dependency: validate Bearer JWT and return decoded payload."""
    token = credentials.credentials
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired.")
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token.")


# ── Routes ────────────────────────────────────────────────────────────
@router.post("/login")
def login(body: LoginRequest):
    """Authenticate teacher and return JWT."""
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT id, password, name FROM teachers WHERE username = ?",
            (body.username,)
        ).fetchone()
    finally:
        conn.close()

    if not row:
        # Constant-time response to prevent user-enumeration
        bcrypt.checkpw(b"dummy", bcrypt.hashpw(b"dummy", bcrypt.gensalt()))
        raise HTTPException(status_code=401, detail="Invalid credentials.")

    if not bcrypt.checkpw(body.password.encode(), row["password"].encode()):
        raise HTTPException(status_code=401, detail="Invalid credentials.")

    token = create_token(row["id"], body.username)
    logger.info("Teacher '%s' logged in.", body.username)
    return {"access_token": token, "token_type": "bearer", "name": row["name"]}


@router.get("/me")
def me(payload: dict = Depends(verify_token)):
    """Return authenticated teacher info."""
    return {"username": payload["username"], "teacher_id": payload["sub"]}
