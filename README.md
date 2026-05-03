# FaceAttend – AI Face Recognition Attendance System

A full-stack, secure, real-time attendance system using face recognition.

---

## 📁 Folder Structure

```
face-attendance/
├── backend/
│   ├── main.py                  # FastAPI app entry point
│   ├── requirements.txt         # Python dependencies
│   ├── .env.example             # Environment variable template
│   ├── models/
│   │   └── database.py          # SQLite schema + connection
│   └── routes/
│       ├── auth.py              # JWT login/logout
│       ├── students.py          # Student CRUD
│       ├── attendance.py        # Attendance log + CSV export
│       └── face.py              # Face registration + scan
├── frontend/
│   ├── index.html               # Student scan page
│   ├── dashboard.html           # Teacher dashboard
│   ├── register.html            # Face registration wizard
│   ├── css/
│   │   └── main.css             # Full stylesheet (dark futuristic theme)
│   ├── js/
│   │   ├── api.js               # API client (all fetch calls)
│   │   ├── camera.js            # Webcam utilities
│   │   ├── particles.js         # Animated background
│   │   ├── scan.js              # Scan page logic
│   │   ├── dashboard.js         # Dashboard logic + charts
│   │   └── register.js          # Registration wizard logic
│   └── assets/
│       ├── success.mp3          # (optional) success sound
│       └── error.mp3            # (optional) error sound
└── data/
    └── attendance.db            # Auto-created SQLite database
```

---

## ⚙️ Prerequisites

| Requirement | Version |
|---|---|
| Python | 3.10+ |
| pip | Latest |
| CMake | (for dlib/face_recognition) |
| A webcam | Required |

---

## 🚀 Local Setup

### Step 1 – Clone / Download

```bash
git clone <your-repo-url>
cd face-attendance
```

### Step 2 – Install System Dependencies

**Ubuntu / Debian:**
```bash
sudo apt update
sudo apt install -y cmake build-essential libopenblas-dev liblapack-dev \
    libx11-dev libgtk-3-dev python3-dev
```

**macOS (Homebrew):**
```bash
brew install cmake
```

**Windows:**
- Install Visual Studio Build Tools (C++ components)
- Install CMake from https://cmake.org

### Step 3 – Create Python Virtual Environment

```bash
cd backend
python -m venv venv

# Linux/macOS
source venv/bin/activate

# Windows
venv\Scripts\activate
```

### Step 4 – Install Python Packages

```bash
pip install -r requirements.txt
```

> ⚠️ `face_recognition` and `dlib` can take 5–15 minutes to compile. This is normal.

### Step 5 – Configure Environment Variables

```bash
cp .env.example .env
```

Edit `.env`:
```env
# Generate a strong JWT secret:
# python -c "import secrets; print(secrets.token_hex(32))"
JWT_SECRET=your_generated_secret_here

# Generate Fernet key for embedding encryption (optional but recommended):
# python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
EMBEDDING_KEY=your_fernet_key_here

JWT_EXPIRE_HOURS=8
FACE_TOLERANCE=0.55
RATE_LIMIT=20
RATE_WINDOW_SECONDS=60
```

### Step 6 – Start the Backend

```bash
cd backend
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

The server will:
- Create the SQLite database at `data/attendance.db`
- Seed a default teacher account: **admin / admin123**
- Serve the frontend from the `frontend/` directory

### Step 7 – Open the App

Visit: **http://localhost:8000**

---

## 👤 Default Credentials

| Role | Username | Password |
|---|---|---|
| Teacher | `admin` | `admin123` |

> **⚠️ Change the password in production!** Use the DB directly:
> ```python
> import bcrypt, sqlite3
> conn = sqlite3.connect('data/attendance.db')
> h = bcrypt.hashpw(b'NewStrongPassword!', bcrypt.gensalt()).decode()
> conn.execute("UPDATE teachers SET password=? WHERE username='admin'", (h,))
> conn.commit()
> ```

---

## 🧪 Testing the System

### 1. Add a Student
- Go to **Dashboard** → Login → **+ ADD STUDENT**
- Enter: ID = `STU-001`, Name = `John Doe`, Class = `Class 10-A`

### 2. Register Face
- Go to **Register** → Select `STU-001`
- Allow camera access → Capture 5–8 frames
- Click **SAVE FACE DATA**

### 3. Mark Attendance
- Go to **Scan** (home page)
- Click **SCAN FACE** while facing the camera
- Successful match → "Attendance Marked Successfully"

### 4. View Reports
- Go to **Dashboard** → Attendance Log
- Filter by date, export as CSV

---

## 🔒 Security Features

| Feature | Implementation |
|---|---|
| Password hashing | bcrypt (salted) |
| Authentication | JWT Bearer tokens (8h expiry) |
| Rate limiting | Sliding window (20 req/min per IP) |
| Input validation | Pydantic schemas, regex checks |
| XSS prevention | DOM text nodes (no innerHTML with user data) |
| SQL injection | Parameterised queries only |
| Security headers | X-Frame-Options, CSP, XSS-Protection |
| Face data | Encrypted with Fernet (AES-128) if key set |
| CORS | Restricted to configured origins |
| Error handling | Safe messages (no stack traces exposed) |

---

## 🌐 Production Deployment

### Using Nginx + Gunicorn

```bash
pip install gunicorn

# Run backend
gunicorn main:app -w 4 -k uvicorn.workers.UvicornWorker --bind 127.0.0.1:8000
```

**Nginx config** (`/etc/nginx/sites-available/faceattend`):
```nginx
server {
    listen 80;
    server_name yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

### Docker (optional)

```dockerfile
FROM python:3.11-slim
RUN apt-get update && apt-get install -y cmake build-essential libopenblas-dev
WORKDIR /app
COPY backend/ .
RUN pip install -r requirements.txt
COPY frontend/ ../frontend/
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
```

```bash
docker build -t faceattend .
docker run -p 8000:8000 --env-file backend/.env faceattend
```

---

## 📊 API Reference

### Auth
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/login` | None | Login, get JWT |
| GET | `/api/auth/me` | JWT | Get current teacher |

### Students
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/api/students/` | JWT | List all students |
| POST | `/api/students/` | JWT | Create student |
| DELETE | `/api/students/{id}` | JWT | Deactivate student |

### Attendance
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/api/attendance/summary` | JWT | Daily summary |
| GET | `/api/attendance/history` | JWT | Date range history |
| GET | `/api/attendance/export/csv` | JWT | Export CSV |

### Face
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/face/register` | JWT | Register face |
| POST | `/api/face/scan` | None | Scan & mark attendance |
| DELETE | `/api/face/register/{id}` | JWT | Clear face data |

---

## ⚠️ Troubleshooting

**`face_recognition` install fails:**
```bash
pip install dlib --verbose  # Check CMake is installed
pip install face-recognition
```

**Camera not working:**
- Use HTTPS in production (getUserMedia requires it)
- Allow camera permissions in browser

**"No face detected":**
- Improve lighting (avoid backlighting)
- Face the camera directly
- Lower `FACE_TOLERANCE` to 0.65 for less strict matching

**SQLite lock errors:**
- WAL mode is enabled by default for concurrency
- For high-traffic, migrate to PostgreSQL

---

## 📝 License

MIT – Free to use and modify.
