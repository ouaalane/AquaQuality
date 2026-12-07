# AQua Quality — dashboard, REST API and MQTT-over-WebSocket locations (template).
# install.sh renders it to /etc/nginx/snippets/aqua-app.conf; included by the HTTPS server and,
# with AQUA_PUBLIC_IP, by the plain-HTTP server of the IP address (aqua-http-ip.conf).

root /opt/aqua/dashboard;
index index.html;

location = /config.js {
    # "expires" (not add_header) so the server-level security headers stay inherited.
    expires -1;
    try_files $uri =404;
}
location ~ ^/(fetch-vendor|serve-dev)\.mjs$ { return 404; }
location / {
    try_files $uri $uri/ =404;
}

# REST API. Reads are public on this host; mutating methods (POST profile / water-replaced) need no token
# and are limited only by this allow-list (AQUA_ADMIN_ALLOW).
location /api/ {
    limit_req zone=aqua_api burst=40 nodelay;
    limit_except GET HEAD {
__ADMIN_ALLOW__
        deny all;
    }
    client_max_body_size 16k;
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 30s;
}

# MQTT over WebSocket for the read-only dashboard identity (Mosquitto listener 127.0.0.1:9001).
location = /mqtt {
    proxy_pass http://127.0.0.1:9001;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    proxy_buffering off;
}
