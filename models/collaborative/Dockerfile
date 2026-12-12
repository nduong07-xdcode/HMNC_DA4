FROM python:3.12-slim
WORKDIR /app
COPY models/collaborative/requirements.txt requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY models/runtime.py ./models/
COPY models/collaborative/api.py models/collaborative/model.sqlite3 ./models/collaborative/
COPY data/MovieLens-README.txt ./data/
EXPOSE 8011
CMD ["uvicorn","models.collaborative.api:app","--host","0.0.0.0","--port","8011"]
