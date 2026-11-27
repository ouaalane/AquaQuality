# Deployment — native Ubuntu 24.04 VPS

> **Status:** these scripts and configs have been syntax-checked (`bash -n`, ShellCheck) on a
> development machine only. They have **not** been run against a real VPS, and the stack is a
> **prototype, not production-ready**. Review every step before using it on a server you care about.

## 1. What gets installed

| Component | Source | Binding |
|---|---|---|
| Node.js 24 LTS | NodeSource apt repo (`deb.nodesource.com/node_24.x`) | — |
| MongoDB 8.0 | official MongoDB apt repo | `127.0.0.1:27017`, authentication enabled |
| Mosquitto 2.x | Ubuntu archive | `127.0.0.1:1883` (backend), `127.0.0.1:9001` WebSocket (Nginx), `0.0.0.0:8883` TLS (ESP32) |
| Nginx | Ubuntu archive | `:80` (ACME + redirect), `:443` (dashboard, `/api`, `/mqtt`) |
| AQua backend | this repo, `systemd` unit `aqua-backend` | `127.0.0.1:3000` |
| certbot | Ubuntu archive | webroot challenge in `/var/www/letsencrypt` |

Layout on the server:

```
/opt/aqua/{backend,dashboard,contracts,deploy,docs}   application (root-owned, read-only to the service)
/etc/aqua/aqua.env                                    backend environment (0640 root:aqua) — contains secrets
/etc/aqua/credentials/<mqtt-user>.pw                  generated MQTT passwords (0600; dashboard 0644, not secret)
/var/lib/aqua                                         service state dir (user aqua)
/var/backups/aqua                                     MongoDB backups (0700)
/etc/mosquitto/{conf.d/aqua.conf,conf.d/aqua-tls.conf,aqua.passwd,aqua.acl,certs/}
/etc/nginx/sites-available/aqua.conf
```

No Docker, no custom WebSocket server: the browser speaks MQTT over WebSocket to Mosquitto through Nginx.

## 2. Prerequisites

1. An Ubuntu 24.04 LTS VPS with a public IP and SSH access as a sudo user.
2. A DNS `A`/`AAAA` record (e.g. `aqua.example.org`) pointing at the VPS — required for Let's Encrypt.
3. The CIDR(s) of the trusted network(s) from which configuration changes and water resets may be
   requested (e.g. your home/lab public IP `/32`, or a VPN range). Application login is deferred,
   so mutating API routes are protected by **both** this Nginx allow-list **and** the admin token.
4. A copy of this repository on the server (`git clone` or `rsync`), including `backend/package-lock.json`.

## 3. Install

```bash
cd ~/aqua-quality            # repository checkout
sudo AQUA_DOMAIN=aqua.example.org \
     AQUA_CERT_EMAIL=ops@example.org \
     AQUA_ADMIN_ALLOW="203.0.113.7/32" \
     AQUA_DEVICE_IDS=aqua-01 \
     ./deploy/install.sh
```

The values may instead be kept in `/etc/aqua/install.conf` (shell `KEY=value` lines) so re-runs need no
arguments. The script is idempotent: re-running it upgrades application files and configs but keeps
generated secrets, MQTT users, the MongoDB user and certificates.

What it does, in order: base packages → Node.js → MongoDB (loopback bind, create `aqua` DB user, enable
`authorization`) → `aqua` system user and directories → `/etc/aqua/aqua.env` (from
`backend/.env.example`, falling back to `deploy/aqua.env.example`; generates `AQUA_ADMIN_TOKEN`) → copies the
app to `/opt/aqua`, `npm ci` + build + `npm prune --omit=dev` (requires the lockfile) → Mosquitto
listeners, ACL (`deploy/scripts/render-acl.sh`) and users (`deploy/scripts/create-mqtt-users.sh`) →
dashboard `config.js` → Nginx bootstrap site, certbot, full TLS site → systemd units → ufw → health check.

### Environment variables (`/etc/aqua/aqua.env`)

| Variable | Meaning |
|---|---|
| `MONGO_URL` | generated, `mongodb://aqua:<pw>@127.0.0.1:27017/aqua?authSource=aqua` |
| `MONGO_DB` | `aqua` (the database the generated MongoDB user is scoped to) |
| `MQTT_URL` / `MQTT_USERNAME` / `MQTT_PASSWORD` | `mqtt://127.0.0.1:1883`, `aqua-backend`, generated |
| `AQUA_ADMIN_TOKEN` | generated; required in header `X-Aqua-Admin-Token` for `POST /api/config` and `POST /api/reset` |
| `AQUA_DEVICE_IDS` | comma-separated device ids |
| `AQUA_PROFILES_PATH` | `/opt/aqua/contracts/profiles.json` |
| `HTTP_HOST` / `HTTP_PORT` | `127.0.0.1` / `3000` (never expose the backend directly) |
| `AQUA_BACKEND_ENTRY` | absolute path of the built entry (from `backend/package.json` `main`) |
| `AQUA_DOMAIN` | used by the health check |

Read the admin token with `sudo grep AQUA_ADMIN_TOKEN /etc/aqua/aqua.env`. Give it only to operators.

## 4. TLS certificates

* Nginx uses `/etc/letsencrypt/live/<domain>/`. install.sh first serves an HTTP-only bootstrap site,
  runs `certbot certonly --webroot -w /var/www/letsencrypt`, then installs the TLS site.
* Mosquitto cannot read `/etc/letsencrypt/live` as user `mosquitto`; the deploy hook
  `/etc/letsencrypt/renewal-hooks/deploy/aqua-mosquitto.sh` copies `fullchain.pem`/`privkey.pem` to
  `/etc/mosquitto/certs/` (0640 root:mosquitto), enables `aqua-tls.conf` (listener 8883) and restarts
  Mosquitto. certbot's systemd timer renews automatically; test with `sudo certbot renew --dry-run`.
* Bring-your-own certificate: run with `AQUA_SKIP_CERTBOT=1`, place the files under
  `/etc/letsencrypt/live/<domain>/` (or adapt the paths), re-run install.sh. Until a certificate exists
  HTTPS, WSS and the ESP32 TLS listener stay **disabled** — the script never falls back to plaintext on
  public interfaces.
* ESP32: the firmware must verify the broker certificate. For Let's Encrypt include the **ISRG Root X1**
  root CA in the firmware CA bundle; never use `setInsecure()`.

## 5. Firewall

`ufw` is configured to deny inbound by default and allow only **22/tcp** (OpenSSH), **80/tcp** (ACME +
redirect), **443/tcp** (dashboard, API, WSS) and **8883/tcp** (ESP32 MQTT/TLS). MongoDB (27017), the
backend (3000) and the plain/WebSocket broker listeners (1883/9001) are bound to loopback and are not
opened. Check with `sudo ufw status verbose` and `sudo ss -ltnp`. Set `AQUA_SKIP_UFW=1` if the provider's
firewall is managed elsewhere — then replicate the same rules there.

## 6. MQTT identities

| User | Rights (ACL) | Password |
|---|---|---|
| `aqua-backend` | read device topics, write `ack`/`config`/`reset`/`live/#` | `/etc/aqua/credentials/aqua-backend.pw` → `MQTT_PASSWORD` |
| `aqua-dashboard` | **read-only** `aqua/+/live/#` | embedded in `/opt/aqua/dashboard/config.js` — not a secret by design |
| `aqua-device-<id>` | write own `telemetry`/`sync`/`forecast`/`status`/`config/ack`/`reset/ack`, read own `ack`/`config`/`reset` | `/etc/aqua/credentials/aqua-device-<id>.pw` |

Add a device: append it to `AQUA_DEVICE_IDS` (and `AQUA_DEVICE_IDS`) and re-run install.sh.
Rotate a password: `sudo /opt/aqua/deploy/scripts/create-mqtt-users.sh --rotate aqua-device-aqua-01 aqua-01`
(then reflash the device secrets; rotating `aqua-backend` also needs `sudo systemctl restart aqua-backend`;
rotating `aqua-dashboard` needs a re-run of install.sh to regenerate `config.js`).
Copy device credentials into `firmware/AQuaQuality/secrets.h` on the build machine only — never commit them.

## 7. Operations

* Logs: `journalctl -u aqua-backend -f`, `journalctl -u mosquitto`, `journalctl -u mongod`,
  `/var/log/nginx/{access,error}.log`.
* Service control: `sudo systemctl {status,restart} aqua-backend`.
* Health check: `sudo /opt/aqua/deploy/scripts/healthcheck.sh` — services active, internal listeners on
  loopback only, TLS listener present, `GET /api/health`, `nginx -t`, certificate validity > 14 days,
  disk usage. Non-zero exit on failure, so it can be called from cron or external monitoring.
* Backups: `aqua-backup.timer` runs `deploy/scripts/backup.sh` daily (mongodump gzip archive to
  `/var/backups/aqua`, 14-day retention via `AQUA_BACKUP_KEEP_DAYS`). Run once manually:
  `sudo systemctl start aqua-backup.service`. Restore:
  `mongorestore --uri "<MONGO_URL>" --gzip --archive=<file> --drop` (stop `aqua-backend` first).
  Copy backups off the host. **Note:** a confirmed *Water replaced* reset deletes history from MongoDB
  and the ESP32 only; it does not delete earlier backup archives (external backup deletion is out of
  scope). Remove old archives manually if pre-reset data must not be retained.
* Upgrade: `git pull` in the checkout, then re-run `sudo ./deploy/install.sh` (it rebuilds the backend
  from the lockfile and restarts the service). Check `healthcheck.sh` afterwards.

## 8. Dashboard runtime config

`/opt/aqua/dashboard/config.js` is generated: device id (first of `AQUA_DEVICE_IDS`), `wss://<domain>/mqtt`,
the read-only dashboard broker credentials and freshness thresholds. The MQTT.js browser bundle is vendored
in `dashboard/vendor/mqtt.min.js` (pinned by `dashboard/fetch-vendor.mjs`, SHA-256 in
`vendor/VERSION.txt`); no CDN is used at runtime and the CSP allows scripts only from the site itself.

Local development (no server): `node dashboard/serve-dev.mjs 8088` then open
`http://127.0.0.1:8088/?demo=1` for the clearly labelled **DEMO – synthetic data** mode, or
`node dashboard/serve-dev.mjs 8088 http://127.0.0.1:3000` to proxy `/api` to a locally running backend.

## 9. Security notes and known limitations

* No application login/roles (deferred). Mutating routes rely on the Nginx allow-list + admin token over
  HTTPS. Do not widen `AQUA_ADMIN_ALLOW` to `0.0.0.0/0`.
* Broker: no anonymous access, per-identity least-privilege ACLs, TLS for the only public MQTT port.
* MongoDB: loopback only, SCRAM authentication, least-privilege `readWrite` user on `aqua`.
* The scripts were not executed on Ubuntu; package names/repos reflect Ubuntu 24.04 (noble), NodeSource
  `node_24.x` and MongoDB `8.0` at the time of writing — verify they are still current.
* Single host, no HA, no off-site backup automation, no intrusion detection. Not production-ready.
