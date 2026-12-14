FROM python:3.11-slim

WORKDIR /app

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ .

CMD ["sh", "-c", "gunicorn fatwa_api_server:app --bind 0.0.0.0:${PORT:-10000} --workers 1 --timeout 120"]
