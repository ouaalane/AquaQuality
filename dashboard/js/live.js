// Live updates via MQTT.js over WebSocket (through Nginx at /mqtt).
// The dashboard identity is READ-ONLY: it subscribes to the device topics
// aqua/<dev>/telemetry, aqua/<dev>/forecast and aqua/<dev>/status (contracts/README.md).
// Retained messages (forecast, status) describe the last known state, not current connectivity.

const PW_KEY = 'aqua.mqttPassword';
const KINDS = ['telemetry', 'forecast', 'status'];

export function storedMqttPassword() {
  try { return localStorage.getItem(PW_KEY) || ''; } catch { return ''; }
}
export function storeMqttPassword(pw) {
  try { if (pw) localStorage.setItem(PW_KEY, pw); else localStorage.removeItem(PW_KEY); } catch { /* ignore */ }
}

export function brokerUrl(cfg) {
  if (cfg.mqttUrl) return cfg.mqttUrl;
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${location.host}${cfg.mqttPath || '/mqtt'}`;
}

/**
 * @param {object} cfg runtime config
 * @param {{onState:(s:string, detail?:string)=>void, onMessage:(kind:string, msg:object)=>void}} handlers
 */
export function connectLive(cfg, password, handlers) {
  const lib = window.mqtt;
  if (!lib || typeof lib.connect !== 'function') {
    handlers.onState('error', 'MQTT.js bundle missing (dashboard/vendor/mqtt.min.js)');
    return { close() {} };
  }
  const prefix = `aqua/${cfg.deviceId}/`;
  let attempt = 0;
  let closed = false;
  handlers.onState('connecting');
  const client = lib.connect(brokerUrl(cfg), {
    username: cfg.mqttUsername,
    password,
    clientId: `aqua-dash-${Math.random().toString(16).slice(2, 10)}`,
    clean: true,
    keepalive: 30,
    connectTimeout: 10000,
    reconnectPeriod: 3000,
    protocolVersion: 4,
  });

  client.on('connect', () => {
    attempt = 0;
    client.subscribe(KINDS.map((k) => prefix + k), { qos: 1 }, (err) => {
      if (err) handlers.onState('error', `Subscription refused: ${err.message}`);
      else handlers.onState('connected');
    });
  });
  client.on('reconnect', () => {
    attempt += 1;
    // Bounded backoff: 3 s, 6 s, 12 s … capped at 60 s.
    client.options.reconnectPeriod = Math.min(60000, 3000 * 2 ** Math.min(attempt, 5));
    handlers.onState('connecting');
  });
  client.on('offline', () => { if (!closed) handlers.onState('offline'); });
  client.on('close', () => { if (!closed) handlers.onState('offline'); });
  client.on('error', (err) => {
    const msg = String(err?.message || err);
    const auth = /not authori[sz]ed|bad user ?name or password|connection refused/i.test(msg);
    handlers.onState(auth ? 'auth_error' : 'error', msg);
  });
  client.on('message', (topic, buf) => {
    const kind = topic.slice(prefix.length);
    if (!topic.startsWith(prefix) || !KINDS.includes(kind)) return;
    if (!buf || buf.length === 0) return; // cleared retained message
    let msg;
    try { msg = JSON.parse(new TextDecoder().decode(buf)); } catch { return; }
    if (!msg || typeof msg !== 'object' || msg.deviceId !== cfg.deviceId) return;
    handlers.onMessage(kind, msg);
  });

  return {
    close() { closed = true; try { client.end(true); } catch { /* ignore */ } },
  };
}
