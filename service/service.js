/*
 * Vice Launcher — serwis w tle.
 *
 * TizenBrew uruchamia ten plik w Node.js (sandbox vm) na telewizorze. Dostępne
 * są tylko wbudowane moduły Node i API `tizen`, którego sama strona launchera
 * nie ma. Node na TV bywa stary, więc czyste ES5.
 *
 * Klient WebSocket do pilota (wss://127.0.0.1:8002) wzorowany na TVDeck
 * (MIT, © 2026 Malek Bsaissa).
 *
 * Na laptopie do testów:  node service/service.js
 *
 * Port 8086:
 *   telefon (wymaga PIN-u z ekranu TV):
 *     GET  /              strona telefonu: pilot, wpisywanie tekstu, wysyłanie linku
 *     GET  /api/check?pin=
 *     POST /api/send      { pin, url }
 *     POST /api/remote    { pin, key: "up" | "ok" | "volup" ... }
 *     POST /api/text      { pin, text }
 *   launcher (tylko z 127.0.0.1):
 *     GET  /api/info      { ip, port, pin }
 *     GET  /api/inbox     linki z telefonu (czyści kolejkę)
 *     GET  /api/apps      zainstalowane aplikacje
 *     POST /api/launch    { id }
 *     POST /api/key       { key: "KEY_HDMI2" }
 *     POST /api/open      { url }  → przeglądarka TV
 *     GET  /api/icon?path=  ikona aplikacji z systemu plików TV
 */
function viceService() {
  'use strict';

  var http = require('http');
  var tls = require('tls');
  var crypto = require('crypto');
  var urlLib = require('url');
  var fs = require('fs');
  var os = require('os');

  var HAS_TIZEN = typeof tizen !== 'undefined' && !!tizen.application;
  var PORT = 8086;
  var SHARE = '/home/owner/share';
  var CONFIG_FILE = fs.existsSync(SHARE) ? SHARE + '/vice-launcher.json' : __dirname + '/.vice-launcher.json';
  var ICON_ROOTS = ['/opt/', '/usr/'];
  var ICON_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

  function buf(data, enc) { return Buffer.from ? Buffer.from(data, enc) : new Buffer(data, enc); }
  function zeros(n) { return Buffer.alloc ? Buffer.alloc(n) : new Buffer(n).fill(0); }

  var pin = String(1000 + Math.floor(Math.random() * 9000));
  var pinFail = { count: 0, until: 0 };
  var inbox = [];
  var config = {};
  try { config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (e) { config = {}; }
  function saveConfig() { try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(config)); } catch (e) {} }

  /* ---------- IP urządzenia ---------- */
  var deviceIP = null;
  function lanIP() {
    var nets = os.networkInterfaces();
    Object.keys(nets).forEach(function (n) {
      nets[n].forEach(function (a) {
        if (!deviceIP && (a.family === 'IPv4' || a.family === 4) && !a.internal) deviceIP = a.address;
      });
    });
  }
  if (HAS_TIZEN) {
    http.get('http://127.0.0.1:8001/api/v2/', function (res) {
      var b = ''; res.on('data', function (c) { b += c; });
      res.on('end', function () { try { deviceIP = JSON.parse(b).device.ip; } catch (e) { lanIP(); } });
    }).on('error', lanIP);
  } else lanIP();

  /* ---------- pilot TV: minimalny WebSocket po TLS (:8002) ---------- */
  function wsConnect(url, h) {
    var p = urlLib.parse(url), key = crypto.randomBytes(16).toString('base64');
    var data = zeros(0), upgraded = false;
    var sock = tls.connect({ host: p.hostname, port: +p.port, rejectUnauthorized: false }, function () {
      sock.write('GET ' + p.path + ' HTTP/1.1\r\nHost: ' + p.host + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        'Sec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\n\r\n');
    });
    function frame(payload, op) {
      var len = payload.length, head;
      if (len < 126) { head = zeros(2); head[1] = 0x80 | len; }
      else { head = zeros(4); head[1] = 0x80 | 126; head.writeUInt16BE(len, 2); }
      head[0] = 0x80 | op;
      var mask = crypto.randomBytes(4), body = zeros(len);
      for (var i = 0; i < len; i++) body[i] = payload[i] ^ mask[i % 4];
      sock.write(Buffer.concat([head, mask, body]));
    }
    function read() {
      while (data.length >= 2) {
        var len = data[1] & 127, off = 2;
        if (len === 126) { if (data.length < 4) return; len = data.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (data.length < 10) return; len = data.readUInt32BE(6); off = 10; }
        if (data[1] & 128) off += 4;
        if (data.length < off + len) return;
        var op = data[0] & 15, payload = data.slice(off, off + len);
        data = data.slice(off + len);
        if (op === 1 && h.message) h.message(payload.toString('utf8'));
        else if (op === 8) sock.end();
        else if (op === 9) frame(payload, 10);
      }
    }
    sock.on('data', function (chunk) {
      data = Buffer.concat([data, chunk]);
      if (!upgraded) {
        var end = data.toString('binary').indexOf('\r\n\r\n');
        if (end === -1) return;
        if (!/^HTTP\/1\.1 101/.test(data.slice(0, end).toString())) return sock.destroy();
        upgraded = true; data = data.slice(end + 4);
        if (h.open) h.open();
      }
      read();
    });
    sock.on('close', function () { if (h.close) h.close(); });
    sock.on('error', function () {});
    return { send: function (t) { frame(buf(String(t), 'utf8'), 1); }, close: function () { sock.end(); } };
  }

  // state: idle | waiting (TV pyta o zgodę) | ready | denied | error
  var remote = { sock: null, ready: false, queue: [], state: 'idle', since: 0 };
  function remoteUrl() {
    var u = 'wss://127.0.0.1:8002/api/v2/channels/samsung.remote.control?name=' + buf('Vice Launcher').toString('base64');
    return config.remoteToken ? u + '&token=' + config.remoteToken : u;
  }
  function flush() {
    while (remote.ready && remote.queue.length) {
      remote.sock.send(JSON.stringify({ method: 'ms.remote.control', params: remote.queue.shift() }));
    }
  }
  function sendKey(k) { sendRemote({ Cmd: 'Click', DataOfCmd: k, Option: 'false', TypeOfRemote: 'SendRemoteKey' }); }
  // Tekst trafia do aktywnego pola (np. wyszukiwarka YouTube) — klawiatura TV musi być otwarta.
  function sendText(t) {
    sendRemote({ Cmd: buf(t, 'utf8').toString('base64'), DataOfCmd: 'base64', TypeOfRemote: 'SendInputString' });
    sendRemote({ TypeOfRemote: 'SendInputEnd' });
  }
  // Przy pierwszym użyciu TV zapyta „Zezwolić Vice Launcher?” — wystarczy raz.
  function sendRemote(params) {
    remote.queue.push(params);
    if (remote.queue.length > 20) remote.queue.shift();
    if (remote.ready) return flush();
    if (remote.sock) return;
    remote.state = 'waiting'; remote.since = Date.now();
    var sock = wsConnect(remoteUrl(), {
      message: function (raw) {
        var m; try { m = JSON.parse(raw); } catch (e) { return; }
        if (m.event === 'ms.channel.connect') {
          if (m.data && m.data.token && String(m.data.token) !== config.remoteToken) { config.remoteToken = String(m.data.token); saveConfig(); }
          remote.ready = true; remote.state = 'ready'; flush();
        } else if (m.event === 'ms.channel.unauthorized' || m.event === 'ms.channel.timeOut') {
          remote.state = 'denied'; remote.queue = []; sock.close();
        }
      },
      close: function () {
        if (remote.sock === sock) { remote.sock = null; remote.ready = false; }
        if (remote.state === 'ready' || remote.state === 'waiting') remote.state = 'idle';
      }
    });
    remote.sock = sock;
    // bez odpowiedzi przez 45 s — porzuć próbę, żeby następne kliknięcie zaczęło od nowa
    setTimeout(function () {
      if (remote.sock === sock && !remote.ready) { remote.state = 'denied'; remote.queue = []; sock.close(); remote.sock = null; }
    }, 45000);
  }

  /* ---------- aplikacje (tizen API) ---------- */
  var appsCache = null, appsAt = 0, appsPending = null;
  function fetchApps() {
    if (appsPending) return appsPending;
    appsPending = new Promise(function (resolve, reject) {
      tizen.application.getAppsInfo(function (infos) {
        appsCache = infos.map(function (i) {
          return { id: i.id, name: i.name, icon: i.iconPath || '', show: i.show !== false };
        });
        appsAt = Date.now(); appsPending = null; resolve(appsCache);
      }, function (e) { appsPending = null; reject(e); });
    });
    return appsPending;
  }
  function listApps() {
    if (!HAS_TIZEN) return Promise.reject(new Error('Brak API tizen (tryb testowy)'));
    if (appsCache) { if (Date.now() - appsAt > 60000) fetchApps().catch(function () {}); return Promise.resolve(appsCache); }
    return fetchApps();
  }
  function launchApp(id) {
    if (!HAS_TIZEN) return Promise.reject(new Error('Brak API tizen (tryb testowy)'));
    return new Promise(function (ok, fail) { tizen.application.launch(id, ok, fail); });
  }
  function openUrl(u) {
    if (!HAS_TIZEN) return Promise.reject(new Error('Brak API tizen (tryb testowy)'));
    return new Promise(function (ok, fail) {
      var c = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/view', u);
      tizen.application.launchAppControl(c, 'org.tizen.browser', ok, function () {
        tizen.application.launchAppControl(c, null, ok, fail);
      });
    });
  }

  /* ---------- HTTP ---------- */
  function send(res, code, body) {
    var isStr = typeof body === 'string';
    res.writeHead(code, {
      'Content-Type': isStr ? 'text/html; charset=utf-8' : 'application/json',
      'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end(isStr ? body : JSON.stringify(body));
  }
  function readBody(req) {
    return new Promise(function (ok, fail) {
      var b = '';
      req.on('data', function (c) { b += c; if (b.length > 16384) { fail(new Error('Za duże')); req.destroy(); } });
      req.on('end', function () { try { ok(b ? JSON.parse(b) : {}); } catch (e) { fail(e); } });
    });
  }
  function isLocal(req) { var a = req.socket.remoteAddress || ''; return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; }
  function checkPin(p) {
    if (Date.now() < pinFail.until) return false;
    if (String(p) === pin) { pinFail.count = 0; return true; }
    if (++pinFail.count >= 5) { pinFail.until = Date.now() + 60000; pinFail.count = 0; }
    return false;
  }
  function fail(res) { return function (e) { send(res, 502, { error: (e && e.message) || String(e) }); }; }

  function handle(req, res) {
    var u = urlLib.parse(req.url, true), route = req.method + ' ' + u.pathname;
    if (req.method === 'OPTIONS') return send(res, 204, '');

    if (route === 'GET /') return send(res, 200, PHONE_PAGE);
    if (route === 'POST /api/send') {
      return readBody(req).then(function (b) {
        if (!checkPin(b.pin)) return send(res, 403, { error: 'Zły PIN' });
        var v = String(b.url || '').trim();
        if (!/^https?:\/\/\S+$/i.test(v)) return send(res, 400, { error: 'To nie jest link http(s)' });
        inbox.push({ type: 'url', value: v.slice(0, 2000), at: Date.now() });
        if (inbox.length > 10) inbox.shift();
        send(res, 200, { ok: true });
      }).catch(fail(res));
    }

    if (route === 'POST /api/remote') {
      return readBody(req).then(function (b) {
        if (!checkPin(b.pin)) return send(res, 403, { error: 'Zły PIN' });
        var key = PHONE_KEYS[b.key];
        if (!key) return send(res, 400, { error: 'Nieznany przycisk' });
        if (HAS_TIZEN) sendKey(key);
        else { inbox.push({ type: 'key', value: key, at: Date.now() }); if (inbox.length > 30) inbox.shift(); } // podgląd
        send(res, 200, { ok: true });
      }).catch(fail(res));
    }
    if (route === 'POST /api/text') {
      return readBody(req).then(function (b) {
        if (!checkPin(b.pin)) return send(res, 403, { error: 'Zły PIN' });
        var t = String(b.text || '').slice(0, 200);
        if (!t) return send(res, 400, { error: 'Pusty tekst' });
        if (HAS_TIZEN) sendText(t); else inbox.push({ type: 'text', value: t, at: Date.now() });
        send(res, 200, { ok: true });
      }).catch(fail(res));
    }
    if (route === 'GET /api/check') {
      var good = checkPin(u.query.pin);
      return send(res, good ? 200 : 403, good ? { ok: true } : { error: 'Zły PIN' });
    }

    if (!isLocal(req)) return send(res, 403, { error: 'Tylko lokalnie' });

    if (route === 'GET /api/info') return send(res, 200, { ip: deviceIP, port: PORT, pin: pin, tizen: HAS_TIZEN });
    if (route === 'GET /api/remote-status') return send(res, 200, { state: remote.state, waitingFor: remote.state === 'waiting' ? Date.now() - remote.since : 0 });
    if (route === 'GET /api/inbox') { var items = inbox; inbox = []; return send(res, 200, { items: items }); }
    if (route === 'GET /api/apps') return listApps().then(function (a) { send(res, 200, { apps: a }); }, fail(res));
    if (route === 'POST /api/launch') return readBody(req).then(function (b) { return launchApp(String(b.id)); })
      .then(function () { send(res, 200, { ok: true }); }, fail(res));
    if (route === 'POST /api/open') return readBody(req).then(function (b) { return openUrl(String(b.url)); })
      .then(function () { send(res, 200, { ok: true }); }, fail(res));
    if (route === 'POST /api/key') return readBody(req).then(function (b) {
      if (!/^KEY_[A-Z0-9_]+$/.test(b.key || '')) return send(res, 400, { error: 'Zły klawisz' });
      if (!HAS_TIZEN) return send(res, 503, { error: 'Brak TV (tryb testowy)' });
      sendKey(b.key); send(res, 200, { ok: true });
    }).catch(fail(res));
    if (route === 'GET /api/icon') {
      var p = String(u.query.path || ''), ext = (p.match(/\.[a-z]+$/i) || [''])[0].toLowerCase();
      var allowed = ICON_TYPES[ext] && p.indexOf('..') === -1 && ICON_ROOTS.some(function (r) { return p.indexOf(r) === 0; });
      if (!allowed) return send(res, 400, { error: 'Zła ścieżka' });
      return fs.readFile(p, function (err, data) {
        if (err) return send(res, 404, { error: 'Brak pliku' });
        res.writeHead(200, { 'Content-Type': ICON_TYPES[ext], 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=86400' });
        res.end(data);
      });
    }
    send(res, 404, { error: 'Nie ma takiej ścieżki' });
  }

  var PHONE_KEYS = {
    up: 'KEY_UP', down: 'KEY_DOWN', left: 'KEY_LEFT', right: 'KEY_RIGHT', ok: 'KEY_ENTER', back: 'KEY_RETURN',
    home: 'KEY_HOME', volup: 'KEY_VOLUP', voldown: 'KEY_VOLDOWN', mute: 'KEY_MUTE', play: 'KEY_PLAY', pause: 'KEY_PAUSE',
    rew: 'KEY_REWIND', ff: 'KEY_FF', red: 'KEY_RED', green: 'KEY_GREEN', yellow: 'KEY_YELLOW', blue: 'KEY_CYAN',
    chup: 'KEY_CHUP', chdown: 'KEY_CHDOWN'
  };

  var PHONE_PAGE = [
    '<!doctype html><html lang="pl"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">',
    '<meta name="apple-mobile-web-app-capable" content="yes"><title>Pilot TV</title><style>',
    '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}',
    'body{margin:0;min-height:100vh;font-family:-apple-system,system-ui,sans-serif;color:#fff;user-select:none;-webkit-user-select:none;',
    'background:linear-gradient(180deg,#1a0533,#5a0f5e 45%,#c22c6e 80%,#ff7a45)}',
    '.wrap{max-width:440px;margin:0 auto;padding:18px 18px 40px}',
    'h1{margin:6px 0 16px;font-style:italic;font-weight:900;font-size:28px;text-shadow:0 0 16px #ff3d8b}',
    '.tabs{display:flex;background:rgba(20,6,31,.6);border-radius:14px;padding:4px;margin-bottom:18px}',
    '.tabs div{flex:1;text-align:center;padding:11px;border-radius:11px;font-weight:700;opacity:.7}',
    '.tabs div.on{background:linear-gradient(90deg,#ffb347,#ff3d8b);color:#12041f;opacity:1}',
    '.pad{position:relative;width:260px;height:260px;margin:10px auto 22px;border-radius:50%;background:rgba(20,6,31,.65);',
    'box-shadow:0 0 0 2px rgba(255,79,160,.6),0 0 40px rgba(255,61,139,.35)}',
    '.pad b{position:absolute;width:80px;height:80px;display:flex;align-items:center;justify-content:center;font-size:30px;border-radius:50%}',
    '.pad b:active,.btn:active{background:rgba(255,61,139,.55)}',
    '.u{top:4px;left:90px}.d{bottom:4px;left:90px}.l{left:4px;top:90px}.r{right:4px;top:90px}',
    '.pad .ok{top:75px;left:75px;width:110px;height:110px;background:linear-gradient(135deg,#ffb347,#ff3d8b);color:#12041f;font-weight:900;font-size:24px}',
    '.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:10px}',
    '.btn{background:rgba(20,6,31,.65);border-radius:14px;padding:15px 0;text-align:center;font-size:20px;font-weight:700}',
    '.colors{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:6px 0 10px}.colors .btn{padding:12px 0}',
    '.c1{background:#e53935}.c2{background:#2fb14f}.c3{background:#e5b800;color:#12041f}.c4{background:#2f6fe0}',
    'label{display:block;font-size:14px;opacity:.85;margin:14px 0 6px}',
    'input,textarea{width:100%;font-size:17px;padding:13px 14px;border-radius:12px;border:2px solid #ff4fa0;background:#12041f;color:#fff;-webkit-user-select:text;user-select:text}',
    '.go{margin-top:14px;width:100%;font-size:18px;font-weight:800;padding:15px;border:0;border-radius:12px;color:#12041f;',
    'background:linear-gradient(90deg,#ffb347,#ff3d8b)}',
    '#msg{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:rgba(20,6,31,.92);padding:10px 18px;',
    'border-radius:12px;color:#7ff3ff;opacity:0;transition:opacity .3s;white-space:nowrap}',
    '.hint{font-size:13px;opacity:.7;margin-top:8px;line-height:1.4}.hide{display:none}',
    '</style></head><body><div class="wrap">',
    '<h1>Vice Launcher</h1>',
    '<div id="login"><label for="pin">PIN z ekranu telewizora</label><input id="pin" inputmode="numeric" maxlength="4">',
    '<button class="go" id="enter">Połącz</button></div>',
    '<div id="app" class="hide"><div class="tabs"><div data-t="remote" class="on">🎮 Pilot</div><div data-t="text">⌨️ Tekst</div><div data-t="link">🔗 Link</div></div>',
    '<div id="t-remote">',
    '<div class="grid"><div class="btn" data-k="back">↩ Wstecz</div><div class="btn" data-k="home">⌂ Home</div><div class="btn" data-k="mute">🔇</div></div>',
    '<div class="pad"><b class="u" data-k="up">▲</b><b class="l" data-k="left">◀</b><b class="ok" data-k="ok">OK</b>',
    '<b class="r" data-k="right">▶</b><b class="d" data-k="down">▼</b></div>',
    '<div class="grid"><div class="btn" data-k="voldown">🔉 −</div><div class="btn" data-k="play">▶ / ⏸</div><div class="btn" data-k="volup">🔊 +</div>',
    '<div class="btn" data-k="rew">⏪</div><div class="btn" data-k="pause">⏸</div><div class="btn" data-k="ff">⏩</div></div>',
    '<div class="colors"><div class="btn c1" data-k="red"></div><div class="btn c2" data-k="green"></div>',
    '<div class="btn c3" data-k="yellow"></div><div class="btn c4" data-k="blue"></div></div></div>',
    '<div id="t-text" class="hide"><label for="txt">Tekst do wpisania na TV</label>',
    '<input id="txt" placeholder="np. tytuł filmu" autocomplete="off">',
    '<button class="go" id="sendTxt">Wpisz na telewizorze</button>',
    '<div class="hint">Najpierw otwórz na TV pole wyszukiwania (np. w YouTube), żeby pojawiła się klawiatura.</div></div>',
    '<div id="t-link" class="hide"><label for="url">Link</label><input id="url" type="url" placeholder="https://..." autocomplete="off">',
    '<button class="go" id="sendUrl">Wyślij na TV</button>',
    '<div class="hint">Linki z YouTube otworzą się w TizenTube, pozostałe w przeglądarce TV.</div></div></div>',
    '<div id="msg"></div></div><script>',
    'var $=function(i){return document.getElementById(i)},pin="",mt;',
    'function msg(t){$("msg").textContent=t;$("msg").style.opacity=1;clearTimeout(mt);mt=setTimeout(function(){$("msg").style.opacity=0},1800)}',
    'function post(p,b){b.pin=pin;return fetch(p,{method:"POST",headers:{"Content-Type":"text/plain"},body:JSON.stringify(b)})',
    '.then(function(r){return r.json()}).then(function(j){if(j.error){msg(j.error);if(j.error=="Zły PIN")logout()}return j})',
    '.catch(function(){msg("Brak połączenia z TV")})}',
    'function login(p){fetch("/api/check?pin="+encodeURIComponent(p)).then(function(r){if(!r.ok)throw 0;pin=p;',
    'try{localStorage.vlpin=p}catch(e){}$("login").className="hide";$("app").className=""}).catch(function(){msg("Zły PIN")})}',
    'function logout(){$("app").className="hide";$("login").className=""}',
    '$("enter").onclick=function(){login($("pin").value)};',
    'var start=(location.hash||"").slice(1);try{start=start||localStorage.vlpin||""}catch(e){}if(start){$("pin").value=start;login(start)}',
    'document.querySelectorAll("[data-k]").forEach(function(b){b.addEventListener("click",function(){',
    'if(navigator.vibrate)navigator.vibrate(15);post("/api/remote",{key:b.getAttribute("data-k")})})});',
    'document.querySelectorAll("[data-t]").forEach(function(t){t.onclick=function(){',
    'document.querySelectorAll("[data-t]").forEach(function(x){x.className=x==t?"on":"";',
    '$("t-"+x.getAttribute("data-t")).className=x==t?"":"hide"})}});',
    '$("sendTxt").onclick=function(){post("/api/text",{text:$("txt").value}).then(function(j){if(j&&j.ok){msg("Wpisano");$("txt").value=""}})};',
    '$("sendUrl").onclick=function(){post("/api/send",{url:$("url").value}).then(function(j){if(j&&j.ok){msg("Wysłane — zatwierdź na TV");$("url").value=""}})};',
    '</script></body></html>'
  ].join('');

  if (HAS_TIZEN) fetchApps().catch(function () {});
  http.createServer(function (req, res) {
    try { handle(req, res); } catch (e) { send(res, 500, { error: e.message }); }
  }).listen(PORT, '0.0.0.0', function () {
    console.log('[vice-launcher] serwis na porcie ' + PORT + ', PIN ' + pin);
  });
}

/*
 * Samoaktualizacja: TizenBrew podaje ten plik spod adresu bez wersji, który
 * jsDelivr długo trzyma w pamięci. Dlatego przy starcie pobieramy serwis
 * z najnowszego taga (adres niezmienny) i uruchamiamy go zamiast tej kopii.
 * Jeśli coś zawiedzie w 10 s — uruchamia się ta kopia. Na laptopie: od razu lokalnie.
 */
(function () {
  if (typeof tizen === 'undefined' || typeof VL_SERVICE_FRESH !== 'undefined') return viceService();
  var https = require('https');
  var started = false;
  function runLocal() { if (!started) { started = true; viceService(); } }
  function get(url) {
    return new Promise(function (ok, fail) {
      var req = https.get(url, { headers: { 'User-Agent': 'vice-launcher' } }, function (res) {
        var b = []; res.on('data', function (c) { b.push(c); });
        res.on('end', function () { if (res.statusCode === 200) ok(Buffer.concat(b).toString('utf8')); else fail(new Error('HTTP ' + res.statusCode)); });
      });
      req.on('error', fail);
      req.setTimeout(6000, function () { req.abort(); fail(new Error('timeout')); });
    });
  }
  function ver(t) { return t.replace(/^v/, '').split('.').map(function (n) { return +n || 0; }); }
  function newer(a, b) { for (var i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; }
  setTimeout(runLocal, 10000);
  get('https://api.github.com/repos/mikolajaksamit/vice-launcher/tags').then(function (body) {
    var tags = JSON.parse(body).map(function (t) { return t.name; }).filter(function (n) { return /^v\d+\.\d+\.\d+$/.test(n); })
      .sort(function (a, b) { return newer(ver(a), ver(b)) ? -1 : 1; }).slice(0, 3);
    function tryNext() {
      if (!tags.length) throw new Error('brak wersji');
      return get('https://cdn.jsdelivr.net/gh/mikolajaksamit/vice-launcher@' + tags.shift() + '/service/service.js')
        .catch(tryNext);
    }
    return tryNext();
  }).then(function (code) {
    if (started) return;
    started = true;
    VL_SERVICE_FRESH = true;
    try { Function('require', code)(require); } catch (e) { started = false; runLocal(); }
  }).catch(runLocal);
})();
