# Use Python 3.10 (Best for dlib stability)
FROM python:3.10-slim

# 1. Install system-level dependencies for Face Recognition & OpenCV
RUN apt-get update && apt-get install -y \
    build-essential \
    cmake \
    libopenblas-dev \
    liblapack-dev \
    libx11-dev \
    libgtk-3-dev \
    libboost-python-dev \
    python3-dev \
    libgl1-mesa-glx \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# 2. Set working directory
WORKDIR /app

# 3. Copy requirements and install
# We copy specifically to backend/ to maintain path compatibility
COPY backend/requirements.txt ./backend/
RUN pip install --no-cache-dir cmake
RUN pip install --no-cache-dir dlib==19.22.99
RUN pip install --no-cache-dir -r ./backend/requirements.txt

# 4. Copy the rest of the application
COPY backend/ ./backend/
COPY data/ ./data/

# 5. Set Environment Variables
ENV PORT=8000
ENV DB_PATH=/app/data/attendance.db
ENV PYTHONUNBUFFERED=1

# 6. Expose the port
EXPOSE 8000

# 7. Start the application
# We run from the backend directory to ensure relative imports work
WORKDIR /app/backend
CMD ["python", "main.py"]
