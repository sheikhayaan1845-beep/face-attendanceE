"""
Student management routes (teacher-only).
Add, list, activate/deactivate students.
"""

import logging
import re
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator

from models.database import get_connection
from routes.auth import verify_token

logger = logging.getLogger(__name__)
router = APIRouter()


# ── Validation schemas ────────────────────────────────────────────────
class CreateStudentRequest(BaseModel):
    id: str
    name: str
    class_name: str

    @field_validator("id")
    @classmethod
    def validate_id(cls, v: str) -> str:
        v = v.strip().upper()
        if not re.match(r"^STU-\d{3,6}$", v):
            raise ValueError("ID must match pattern STU-XXX (3–6 digits).")
        return v

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        v = v.strip()
        if not 2 <= len(v) <= 100:
            raise ValueError("Name must be 2–100 characters.")
        if not re.match(r"^[a-zA-Z\s\-'.]+$", v):
            raise ValueError("Name contains invalid characters.")
        return v

    @field_validator("class_name")
    @classmethod
    def validate_class(cls, v: str) -> str:
        v = v.strip()
        if not 1 <= len(v) <= 50:
            raise ValueError("Class name must be 1–50 characters.")
        return v


# ── Routes ────────────────────────────────────────────────────────────
@router.get("/")
def list_students(payload: dict = Depends(verify_token)):
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, name, class_name, registered_at, is_active FROM students ORDER BY name"
        ).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


@router.post("/", status_code=201)
def create_student(body: CreateStudentRequest, payload: dict = Depends(verify_token)):
    conn = get_connection()
    try:
        existing = conn.execute("SELECT id FROM students WHERE id = ?", (body.id,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail=f"Student ID {body.id} already exists.")
        conn.execute(
            "INSERT INTO students (id, name, class_name) VALUES (?,?,?)",
            (body.id, body.name, body.class_name),
        )
        conn.commit()
    finally:
        conn.close()
    logger.info("Student %s (%s) created.", body.id, body.name)
    return {"message": "Student created.", "id": body.id}


@router.delete("/{student_id}")
def deactivate_student(student_id: str, payload: dict = Depends(verify_token)):
    student_id = student_id.strip().upper()
    if not re.match(r"^STU-\d{3,6}$", student_id):
        raise HTTPException(status_code=400, detail="Invalid student ID format.")
    conn = get_connection()
    try:
        row = conn.execute("SELECT id FROM students WHERE id = ?", (student_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Student not found.")
        conn.execute("UPDATE students SET is_active = 0 WHERE id = ?", (student_id,))
        conn.commit()
    finally:
        conn.close()
    return {"message": "Student deactivated."}


@router.get("/{student_id}")
def get_student(student_id: str, payload: dict = Depends(verify_token)):
    student_id = student_id.strip().upper()
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT id, name, class_name, registered_at, is_active FROM students WHERE id = ?",
            (student_id,)
        ).fetchone()
    finally:
        conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="Student not found.")
    return dict(row)
