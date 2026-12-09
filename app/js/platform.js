/*
 * Warstwa TV. TizenBrew serwuje moduł przez http, a taka strona nie ma API
 * `tizen` — dlatego lista aplikacji, uruchamianie, klawisze pilota (HDMI)
 * i ikony idą przez nasz serwis (service/service.js, port 8086).
 * Moduły TizenBrew (np. TizenTube) — przez gniazdo TizenBrew ws://localhost:8081.
 * W przeglądarce na laptopie: dane przykładowe.
 * Podejście wzorowane na TVDeck (MIT, Malek Bsaissa).
 */
var Platform = (function () {
  'use strict';

  var HAS_TIZEN = typeof tizen !== 'undefined' && !!tizen.application;
  var IS_TV = HAS_TIZEN || /Tizen|SMART-TV/i.test(navigator.userAgent);
  var SERVICE = 'http://127.0.0.1:8086';
  var TB_SOCKET = 'ws://localhost:8081';
  var TB = { GetModules: 4, LaunchModule: 5, ModuleAction: 10 };
  var serviceUp = false;

  // Aplikacje widoczne dla użytkownika: ID ze sklepu (10 znaków + nazwa),
  // numeryczne ID sklepu Samsunga oraz kilka wbudowanych.
  var STORE_ID = /^([A-Za-z0-9]{10}\.[A-Za-z0-9_-]+|\d{9,13})$/;
  var BUILT_IN = { 'org.tizen.browser': true, 'com.samsung.tv.store': true, 'com.samsung.tv.gallery': true,
                   'org.tizen.netflix-app': true, 'com.samsung.tv.cobalt-yt': true, 'org.tizen.primevideo': true };
  var NEVER = { 'xvvl3S1bvH.TizenBrewStandalone': true };

  var MOCK_APPS = [
    { id: '3201907018807', name: 'Netflix' }, { id: '111299001912', name: 'YouTube' },
    { id: '3201910019365', name: 'Prime Video' }, { id: '3201601007230', name: 'HBO Max' },
    { id: '3201901017640', name: 'Disney+' }, { id: 'mockCanal0.CanalPlus', name: 'CANAL+ online' },
    { id: '3201606009684', name: 'Spotify' }, { id: 'mockPlayer.Player', name: 'Player' },
    { id: 'mockSkySho.SkyShowtime', name: 'SkyShowtime' }, { id: 'mockTidal0.Tidal', name: 'TIDAL' },
    { id: 'mockApple0.AppleTV', name: 'Apple TV' }, { id: 'org.tizen.browser', name: 'Internet' },
    { id: 'com.samsung.tv.gallery', name: 'Galeria' }, { id: 'mockSmartT.SmartThings', name: 'SmartThings' },
    { id: 'mockTwitch.Twitch', name: 'Twitch' }, { id: 'mockOpenFM.OpenFM', name: 'Open FM' }
  ];
  var MOCK_MODULES = [
    { fullName: 'npm/@foxreis/tizentube', appName: 'TizenTube', appPath: '#', keys: [], packageType: 'mods' }
  ];

  function shortName(name) { return String(name).split(/\s+[-:–|]\s+/)[0].trim(); }

  function tidy(infos) {
    return infos.filter(function (i) {
      return i.name && !NEVER[i.id] && (BUILT_IN[i.id] || (i.show !== false && STORE_ID.test(i.id)));
    }).map(function (i) {
      return { id: i.id, name: shortName(i.name), icon: i.icon || i.iconPath || '' };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function service(path, body) {
    var opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) };
    return fetch(SERVICE + path, opt).then(function (res) {
      serviceUp = true;
      return res.json().then(function (j) { if (!res.ok) throw new Error(j.error || 'HTTP ' + res.status); return j; });
    }, function (e) { serviceUp = false; throw e; });
  }

  function listApps() {
    if (!IS_TV) return Promise.resolve(MOCK_APPS.slice());
    return service('/api/apps').then(function (r) { return tidy(r.apps); });
  }

  function launchApp(id) {
    if (!IS_TV) return Promise.resolve('mock');
    return service('/api/launch', { id: id });
  }

  function sendKey(key) {
    if (!IS_TV) return Promise.resolve('mock');
    return service('/api/key', { key: key });
  }

  function remoteStatus() {
    if (!IS_TV) return Promise.resolve({ state: 'ready' });
    return service('/api/remote-status');
  }

  function openInBrowser(url) {
    if (!IS_TV) { window.open(url, '_blank'); return Promise.resolve(); }
    return service('/api/open', { url: url });
  }

  function iconUrl(path) {
    if (!path) return '';
    if (path.charAt(0) !== '/') return path;
    return SERVICE + '/api/icon?path=' + encodeURIComponent(path);
  }

  // Info dla telefonu (IP, port, PIN). Działa też na laptopie, jeśli
  // serwis uruchomiono lokalnie: node service/service.js
  function serviceInfo() { return service('/api/info'); }
  function inbox() { return service('/api/inbox').then(function (r) { return r.items || []; }); }

  function tbSocket(onOpen, onMessage, timeoutMs) {
    return new Promise(function (resolve) {
      var s, done = false;
      function finish(v) { if (done) return; done = true; try { s.close(); } catch (e) {} resolve(v); }
      try { s = new WebSocket(TB_SOCKET); } catch (e) { return resolve(null); }
      s.onopen = function () { onOpen(s, finish); };
      s.onmessage = function (ev) { if (onMessage) onMessage(JSON.parse(ev.data), s, finish); };
      s.onerror = function () { finish(null); };
      setTimeout(function () { finish(null); }, timeoutMs || 8000);
    });
  }

  function listModules() {
    if (!IS_TV) return Promise.resolve(MOCK_MODULES.slice());
    return tbSocket(function (s) {
      s.send(JSON.stringify({ type: TB.GetModules }));
    }, function (data, s, finish) {
      if (data.type !== TB.GetModules) return;
      if (data.payload === null) {   // TizenBrew jeszcze ładuje listę
        setTimeout(function () { try { s.send(JSON.stringify({ type: TB.GetModules })); } catch (e) {} }, 500);
        return;
      }
      finish(data.payload.filter(function (m) { return m.appPath && m.fullName.indexOf('vice-launcher') === -1; }));
    }).then(function (mods) { return mods || []; });
  }

  function launchModule(mod) {
    if (!IS_TV) return Promise.resolve('mock');
    return tbSocket(function (s, finish) {
      s.send(JSON.stringify({ type: TB.LaunchModule, payload: mod }));
      if (!mod.evaluateScriptOnDocumentStart) location.href = mod.appPath;
      finish(true);
    }, null, 5000).then(function (ok) { if (!ok) throw new Error('TizenBrew nie odpowiada'); });
  }

  // np. "gh/mikolajaksamit/vice-launcher" — z adresu, pod którym TizenBrew serwuje moduł
  function selfModuleName() {
    var m = /\/module\/([^/]+)\//.exec(location.pathname);
    return m ? decodeURIComponent(m[1]) : 'gh/mikolajaksamit/vice-launcher';
  }

  // Ustawia (lub czyści) moduł uruchamiany automatycznie przez TizenBrew.
  function setAutoLaunch(on) {
    if (!IS_TV) return Promise.resolve('mock');
    return tbSocket(function (s, finish) {
      s.send(JSON.stringify({ type: TB.ModuleAction, payload: { action: 'autolaunch', module: on ? selfModuleName() : '' } }));
      setTimeout(function () { finish(true); }, 500);
    }, null, 5000).then(function (ok) { if (!ok) throw new Error('TizenBrew nie odpowiada'); });
  }

  function exit() {
    if (!IS_TV) return;
    try { window.close(); } catch (e) {}
    setTimeout(function () { location.replace('/tizenbrew-ui/dist/index.html'); }, 600);
  }

  return {
    isTV: IS_TV, listApps: listApps, launchApp: launchApp, sendKey: sendKey, remoteStatus: remoteStatus,
    openInBrowser: openInBrowser, iconUrl: iconUrl, serviceInfo: serviceInfo, inbox: inbox,
    listModules: listModules, launchModule: launchModule, exit: exit, setAutoLaunch: setAutoLaunch,
    serviceUp: function () { return serviceUp; }
  };
})();
