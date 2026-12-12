FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DB_PATH=/data/links.sqlite
WORKDIR /app
COPY hosted/requirements.txt /app/hosted/
RUN pip install --no-cache-dir -r hosted/requirements.txt && mkdir /data && chown 10001:10001 /data
COPY index.html /app/
COPY sync/bridge.py /app/sync/
COPY hosted/engine.py hosted/server.py hosted/portal.html hosted/__init__.py /app/hosted/
USER 10001:10001
EXPOSE 8080
CMD ["python","-m","hosted.server"]
