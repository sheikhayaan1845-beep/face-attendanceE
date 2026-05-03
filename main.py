"""
Face Recognition Attendance System - Backend
FastAPI + OpenCV + face_recognition + SQLite
Security: JWT Auth, Rate Limiting, Input Validation, CORS, bcrypt
"""

import os
import sys
import logging
import time
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

# Configure logging (no stack traces exposed to users)
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger(__name__)

# Import routes
from routes.auth import router as auth_router
from routes.students import router as students_router
from routes.attendance import router as attendance_router
from routes.face import router as face_router
from models.database import init_db

# ──────────────────────────────────────────────────────────────────────
# In-memory rate limiter (use Redis in production)
# ──────────────────────────────────────────────────────────────────────
request_counts: dict[str, list[float]] = {}

RATE_LIMIT = int(os.getenv("RATE_LIMIT", "20"))          # requests
RATE_WINDOW = int(os.getenv("RATE_WINDOW_SECONDS", "60")) # per second window


def is_rate_limited(ip: str) -> bool:
    """Sliding-window rate limiter keyed on client IP."""
    now = time.time()
    window_start = now - RATE_WINDOW
    hits = request_counts.get(ip, [])
    # Keep only hits inside the current window
    hits = [t for t in hits if t > window_start]
    hits.append(now)
    request_counts[ip] = hits
    return len(hits) > RATE_LIMIT


# ──────────────────────────────────────────────────────────────────────
# App lifecycle
# ──────────────────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialise DB on startup."""
    logger.info("Initialising database …")
    init_db()
    logger.info("Database ready.")
    yield
    logger.info("Shutting down.")


app = FastAPI(
    title="Face Attendance API",
    version="1.0.0",
    docs_url=None,   # Disable Swagger in production; set to "/docs" for dev
    redoc_url=None,
    lifespan=lifespan,
)

# ──────────────────────────────────────────────────────────────────────
# CORS – restrict origins in production via env var
# ──────────────────────────────────────────────────────────────────────
allowed_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:8000,http://127.0.0.1:8000").split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


# ──────────────────────────────────────────────────────────────────────
# Global middleware – security headers + rate limiting
# ──────────────────────────────────────────────────────────────────────
@app.middleware("http")
async def security_middleware(request: Request, call_next):
    client_ip = request.client.host if request.client else "unknown"

    # Rate limit all API paths
    if request.url.path.startswith("/api/"):
        if is_rate_limited(client_ip):
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please slow down."},
                headers={"Retry-After": str(RATE_WINDOW)},
            )

    response = await call_next(request)

    # OWASP security headers
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=self"
    response.headers["Cache-Control"] = "no-store"
    return response


# ──────────────────────────────────────────────────────────────────────
# Routers
# ──────────────────────────────────────────────────────────────────────
app.include_router(auth_router,       prefix="/api/auth",       tags=["auth"])
app.include_router(students_router,   prefix="/api/students",   tags=["students"])
app.include_router(attendance_router, prefix="/api/attendance", tags=["attendance"])
app.include_router(face_router,       prefix="/api/face",       tags=["face"])

# Serve the frontend from /frontend directory
# Serving frontend is disabled here because it's hosted on Netlify
# FRONTEND_DIR = os.path.join(os.path.dirname(__file__), "..", "frontend")
# if os.path.isdir(FRONTEND_DIR):
#     app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


# ──────────────────────────────────────────────────────────────────────
# Global error handler – never leak internal details
# ──────────────────────────────────────────────────────────────────────
@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled exception: %s", exc, exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal error occurred. Please try again."},
    )


if __name__ == "__main__":
    import uvicorn
    # Use PORT from environment (required by Railway/Render) or default to 8000
    port = int(os.getenv("PORT", "8000"))
    # Disable reload in production for better performance
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=False)
