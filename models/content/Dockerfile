FROM python:3.12-slim
WORKDIR /app
COPY models/content/requirements.txt requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY models/runtime.py ./models/
COPY models/content/api.py models/content/model.sqlite3 ./models/content/
COPY data/MovieLens-README.txt ./data/
EXPOSE 8012
CMD ["uvicorn","models.content.api:app","--host","0.0.0.0","--port","8012"]
