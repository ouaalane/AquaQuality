// AQua Quality dashboard runtime configuration.
// deploy/install.sh regenerates this file on the VPS from /etc/aqua/aqua.env.
//
// NOTE: MQTT credentials delivered to a browser are NOT secrets. The dashboard
// broker identity is restricted by the Mosquitto ACL to READ-ONLY access on
// aqua/+/live/#. Leave mqttPassword empty to have the dashboard ask for it once
// (it is then kept in this browser's localStorage).
window.AQUA_CONFIG = {
  deviceId: 'aqua-01',
  apiBase: '/api',
  // null = same origin: wss://<host>/mqtt (ws:// only when the page itself is http, e.g. local dev)
  mqttUrl: null,
  mqttPath: '/mqtt',
  mqttUsername: 'aqua-dashboard',
  mqttPassword: '',
  // Freshness thresholds (seconds). Telemetry is produced every 60 s, forecasts every 15 min.
  staleTelemetrySec: 180,
  staleForecastSec: 2700,
  deviceOfflineSec: 300,
};
