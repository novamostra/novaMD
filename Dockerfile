FROM nginx:alpine

# Copy custom nginx configuration with 400-404 error page setup
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy static assets into nginx web root
COPY . /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
