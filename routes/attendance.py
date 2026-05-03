"""
Attendance routes.
- Get daily summary
- Get history (filterable by date)
- Export CSV
- Manual mark (teacher only)
- One-day-one-attendance enforced at DB level (UNIQUE constraint) and here
"""

import io
import csv
import logging
import re
from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse

from models.database import get_connection
from routes.auth import verify_token

logger = logging.getLogger(__name__)
router = APIRouter()

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _valid_date(d: str) -> bool:
    if not DATE_RE.match(d):
        return False
    try:
        datetime.strptime(d, "%Y-%m-%d")
        return True
    except ValueError:
        return False


# ── Daily summary ─────────────────────────────────────────────────────
@router.get("/summary")
def daily_summary(
    target_date: Optional[str] = Query(default=None, description="YYYY-MM-DD"),
    payload: dict = Depends(verify_token),
):
    d = target_date or date.today().isoformat()
    if not _valid_date(d):
        raise HTTPException(status_code=400, detail="Invalid date format.")

    conn = get_connection()
    try:
        total_active = conn.execute(
            "SELECT COUNT(*) FROM students WHERE is_active = 1"
        ).fetchone()[0]
        present_rows = conn.execute(
            """SELECT a.student_id, s.name, s.class_name, a.time, a.status
               FROM attendance a JOIN students s ON a.student_id = s.id
               WHERE a.date = ? ORDER BY a.time""",
            (d,)
        ).fetchall()
    finally:
        conn.close()

    present = [dict(r) for r in present_rows]
    return {
        "date": d,
        "total_students": total_active,
        "present": len(present),
        "absent": total_active - len(present),
        "records": present,
    }


# ── History (filter by date range) ───────────────────────────────────
@router.get("/history")
def attendance_history(
    from_date: Optional[str] = Query(default=None),
    to_date:   Optional[str] = Query(default=None),
    payload:   dict = Depends(verify_token),
):
    fd = from_date or date.today().isoformat()
    td = to_date   or date.today().isoformat()
    if not (_valid_date(fd) and _valid_date(td)):
        raise HTTPException(status_code=400, detail="Invalid date format.")
    if fd > td:
        raise HTTPException(status_code=400, detail="from_date must be ≤ to_date.")

    conn = get_connection()
    try:
        rows = conn.execute(
            """SELECT a.student_id, s.name, s.class_name, a.date, a.time, a.status
               FROM attendance a JOIN students s ON a.student_id = s.id
               WHERE a.date BETWEEN ? AND ?
               ORDER BY a.date DESC, a.time DESC""",
            (fd, td)
        ).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


# ── Export CSV ────────────────────────────────────────────────────────
@router.get("/export/csv")
def export_csv(
    from_date: Optional[str] = Query(default=None),
    to_date:   Optional[str] = Query(default=None),
    payload:   dict = Depends(verify_token),
):
    fd = from_date or date.today().isoformat()
    td = to_date   or date.today().isoformat()
    if not (_valid_date(fd) and _valid_date(td)):
        raise HTTPException(status_code=400, detail="Invalid date format.")

    conn = get_connection()
    try:
        rows = conn.execute(
            """SELECT a.student_id, s.name, s.class_name, a.date, a.time, a.status
               FROM attendance a JOIN students s ON a.student_id = s.id
               WHERE a.date BETWEEN ? AND ?
               ORDER BY a.date, a.time""",
            (fd, td)
        ).fetchall()
    finally:
        conn.close()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Student ID", "Name", "Class", "Date", "Time", "Status"])
    for r in rows:
        writer.writerow([r["student_id"], r["name"], r["class_name"],
                         r["date"], r["time"], r["status"]])

    output.seek(0)
    filename = f"attendance_{fd}_to_{td}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ── Mark attendance manually (teacher) ───────────────────────────────
@router.post("/mark/{student_id}")
def mark_attendance(student_id: str, payload: dict = Depends(verify_token)):
    student_id = student_id.strip().upper()
    if not re.match(r"^STU-\d{3,6}$", student_id):
        raise HTTPException(status_code=400, detail="Invalid student ID format.")
    return _do_mark(student_id)


def _do_mark(student_id: str) -> dict:
    """Core attendance-marking logic (used by face recognition too)."""
    now = datetime.now()
    today = now.date().isoformat()
    current_time = now.strftime("%H:%M:%S")

    conn = get_connection()
    try:
        student = conn.execute(
            "SELECT id, name FROM students WHERE id = ? AND is_active = 1",
            (student_id,)
        ).fetchone()
        if not student:
            raise HTTPException(status_code=404, detail="Student not found or inactive.")

        existing = conn.execute(
            "SELECT id FROM attendance WHERE student_id = ? AND date = ?",
            (student_id, today)
        ).fetchone()

        if existing:
            return {
                "status": "already_marked",
                "message": "Attendance already marked today.",
                "student_id": student_id,
                "name": student["name"],
                "date": today,
            }

        conn.execute(
            "INSERT INTO attendance (student_id, date, time, status) VALUES (?,?,?,?)",
            (student_id, today, current_time, "PRESENT"),
        )
        conn.commit()
        logger.info("Attendance marked for %s on %s", student_id, today)
        return {
            "status": "success",
            "message": "Attendance Marked Successfully.",
            "student_id": student_id,
            "name": student["name"],
            "date": today,
            "time": current_time,
        }
    finally:
        conn.close()
