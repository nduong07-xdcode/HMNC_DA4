FROM nginx:stable-alpine
COPY frontend/public/ /usr/share/nginx/html/
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
RUN echo 'window.MOVIEMATCH_API_URL = window.location.origin;' > /usr/share/nginx/html/config.js
EXPOSE 80
