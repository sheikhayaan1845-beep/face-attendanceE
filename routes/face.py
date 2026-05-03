"""
Face recognition routes.
- Register face: Extract embedding and save to DB.
- Scan face: Compare live image against DB and mark attendance.
- Clear face data.
"""

import os
import base64
import logging
import pickle
import numpy as np
import cv2
import face_recognition
from fastapi import APIRouter, Depends, HTTPException
from typing import List
from pydantic import BaseModel
from cryptography.fernet import Fernet

from models.database import get_connection
from routes.auth import verify_token
from routes.attendance import _do_mark

logger = logging.getLogger(__name__)
router = APIRouter()

# ── Configuration ─────────────────────────────────────────────────────
# Encryption key for face embeddings (from .env)
# Stored as b'key...' in .env; we strip the b' and ' if present.
RAW_KEY = os.getenv("EMBEDDING_KEY", "")
if RAW_KEY.startswith("b'") and RAW_KEY.endswith("'"):
    RAW_KEY = RAW_KEY[2:-1]
elif RAW_KEY.startswith("'") and RAW_KEY.endswith("'"):
    RAW_KEY = RAW_KEY[1:-1]

cipher_suite = Fernet(RAW_KEY.encode()) if RAW_KEY else None

FACE_TOLERANCE = float(os.getenv("FACE_TOLERANCE", "0.55"))


# ── Schemas ───────────────────────────────────────────────────────────
class RegisterFaceRequest(BaseModel):
    student_id: str
    images: List[str]  # List of base64 data-URLs

class ScanFaceRequest(BaseModel):
    image: str         # Single base64 data-URL


# ── Helpers ───────────────────────────────────────────────────────────
def _base64_to_image(base64_str: str):
    """Convert base64 data-URL to RGB numpy array for face_recognition."""
    try:
        if "," in base64_str:
            base64_str = base64_str.split(",")[1]
        img_data = base64.b64decode(base64_str)
        nparr = np.frombuffer(img_data, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img is None:
            return None
        # face_recognition expects RGB; OpenCV gives BGR
        return cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    except Exception as e:
        logger.error("Error decoding image: %s", e)
        return None


# ── Routes ────────────────────────────────────────────────────────────

@router.post("/register")
def register_face(body: RegisterFaceRequest, payload: dict = Depends(verify_token)):
    """
    Extract face embeddings from multiple images, average them, 
    and save to the student's record.
    """
    student_id = body.student_id.strip().upper()
    
    encodings = []
    for img_base64 in body.images:
        img = _base64_to_image(img_base64)
        if img is None:
            continue
        
        # Detect face encodings (128D vector)
        # Note: We assume one face per image for registration
        fe = face_recognition.face_encodings(img)
        if fe:
            encodings.append(fe[0])
            
    if not encodings:
        raise HTTPException(
            status_code=400, 
            detail="No clear faces detected. Please ensure you are in a well-lit area."
        )
    
    # Average multiple frames to create a robust embedding
    mean_encoding = np.mean(encodings, axis=0)
    
    # Serialize to bytes
    encoding_bytes = pickle.dumps(mean_encoding)
    
    # Encrypt if key is provided
    if cipher_suite:
        encoding_bytes = cipher_suite.encrypt(encoding_bytes)
        
    conn = get_connection()
    try:
        # Verify student exists
        student = conn.execute("SELECT id FROM students WHERE id = ?", (student_id,)).fetchone()
        if not student:
            raise HTTPException(status_code=404, detail="Student record not found.")
            
        conn.execute(
            "UPDATE students SET face_embedding = ? WHERE id = ?",
            (encoding_bytes, student_id)
        )
        conn.commit()
    finally:
        conn.close()
        
    logger.info("Face registration successful for %s", student_id)
    return {"message": f"Biometric data registered successfully for {student_id}."}


@router.post("/scan")
def scan_face(body: ScanFaceRequest):
    """
    Scan a live frame, identify the student, and mark attendance.
    """
    img = _base64_to_image(body.image)
    if img is None:
        raise HTTPException(status_code=400, detail="Invalid image data received.")
        
    # Detect face in the live frame
    scan_encodings = face_recognition.face_encodings(img)
    if not scan_encodings:
        raise HTTPException(status_code=400, detail="No face detected. Please face the camera.")
    
    scan_encoding = scan_encodings[0]
    
    # Load all registered face embeddings
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, name, face_embedding FROM students WHERE face_embedding IS NOT NULL AND is_active = 1"
        ).fetchall()
    finally:
        conn.close()
        
    if not rows:
        raise HTTPException(status_code=404, detail="No students are registered for face recognition.")
        
    known_encodings = []
    known_ids = []
    
    for r in rows:
        try:
            data = r["face_embedding"]
            if cipher_suite:
                data = cipher_suite.decrypt(data)
            encoding = pickle.loads(data)
            known_encodings.append(encoding)
            known_ids.append(r["id"])
        except Exception as e:
            logger.warning("Skipping corrupted embedding for %s: %s", r["id"], e)
            continue
            
    if not known_encodings:
        raise HTTPException(status_code=404, detail="No valid biometric data found in database.")
        
    # Perform face comparison
    # distance = 0 means exact match, higher means less similar
    distances = face_recognition.face_distance(known_encodings, scan_encoding)
    best_match_idx = np.argmin(distances)
    
    if distances[best_match_idx] <= FACE_TOLERANCE:
        matched_id = known_ids[best_match_idx]
        # Call the internal attendance marking logic
        return _do_mark(matched_id)
    else:
        logger.info("Scan failed: Face not recognized (min distance: %.3f)", distances[best_match_idx])
        raise HTTPException(status_code=404, detail="Face not recognized. Please try again or contact admin.")


@router.delete("/register/{student_id}")
def delete_face(student_id: str, payload: dict = Depends(verify_token)):
    """Clear a student's face data."""
    student_id = student_id.strip().upper()
    conn = get_connection()
    try:
        conn.execute("UPDATE students SET face_embedding = NULL WHERE id = ?", (student_id,))
        conn.commit()
    finally:
        conn.close()
    return {"message": f"Biometric data deleted for {student_id}."}
