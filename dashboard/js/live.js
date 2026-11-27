// Live updates via MQTT.js over WebSocket (through Nginx at /mqtt).
// The dashboard identity is READ-ONLY: it only subscribes to aqua/<dev>/live/#.
// Retained messages describe the last committed state, not current connectivity.

const PW_KEY = 'aqua.mqttPassword';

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
 * @param {{onState:(s:string, detail?:string)=>void, onMessage:(kind:string, payload:object, retained:boolean)=>void}} handlers
 */
export function connectLive(cfg, password, handlers) {
  const lib = window.mqtt;
  if (!lib || typeof lib.connect !== 'function') {
    handlers.onState('error', 'MQTT.js bundle missing (dashboard/vendor/mqtt.min.js)');
    return { close() {} };
  }
  const prefix = `aqua/${cfg.deviceId}/live/`;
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
    client.subscribe(`${prefix}#`, { qos: 1 }, (err) => {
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
  client.on('message', (topic, buf, packet) => {
    if (!topic.startsWith(prefix)) return;
    const kind = topic.slice(prefix.length); // telemetry | forecast | status | reset
    if (!buf || buf.length === 0) return; // cleared retained message
    let payload;
    try { payload = JSON.parse(new TextDecoder().decode(buf)); } catch { return; }
    if (!payload || typeof payload !== 'object' || payload.v !== 1) return;
    if (payload.deviceId && payload.deviceId !== cfg.deviceId) return;
    handlers.onMessage(kind, payload, Boolean(packet?.retain));
  });

  return {
    close() { closed = true; try { client.end(true); } catch { /* ignore */ } },
  };
}
