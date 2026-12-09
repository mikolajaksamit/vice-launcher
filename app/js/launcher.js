/*
 * Vice Launcher — interfejs: rzędy kafelków, ulubione, ostatnio używane,
 * wejścia HDMI, edycja z pilota, ustawienia, wygaszacz, wysyłanie z telefonu.
 */
(function () {
  'use strict';

  /* =================== stan (zapisywany w TV) =================== */
  var STORE_KEY = 'vicelauncher.v1';
  var DEFAULT_SETTINGS = { sounds: true, saver: 5, ps5: 'KEY_HDMI2', weatherFx: true, autostart: false, effects: Platform.isTV ? 'lite' : 'full',
    background: Platform.isTV ? 'static' : 'live' };
  var state = { favorites: null, recent: [], hidden: [], settings: {} };
  try {
    var saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (saved) for (var k in saved) state[k] = saved[k];
  } catch (e) {}
  state.settings = Object.assign({}, DEFAULT_SETTINGS, state.settings || {});
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {} }

  /* =================== wygląd aplikacji =================== */
  // [regex nazwy, kolor od, kolor do, znak, podpis]
  var BRANDS = [
    [/tizentube/i, '#ff3d8b', '#5a0b3a', '▶', 'YouTube bez reklam'],
    [/netflix/i, '#ff4f4f', '#4a0d1e', 'N', 'Filmy i seriale'],
    [/prime/i, '#00c2ff', '#0b2f5c', '◆', 'Amazon'],
    [/hbo|^max$/i, '#9b4dff', '#2a0b52', 'H', 'Seriale i filmy HBO'],
    [/disney/i, '#5a7bff', '#1a1a5e', '✦', 'Disney, Marvel, Star Wars'],
    [/canal/i, '#ff8a3d', '#4a1a10', '+', 'Canal+ Online'],
    [/spotify/i, '#2ee6a6', '#0b3d33', '♫', 'Muzyka i podcasty'],
    [/^youtube$/i, '#ffb347', '#5a2a10', '▷', 'Oficjalna aplikacja'],
    [/twitch/i, '#a970ff', '#2b1052', '◉', 'Transmisje na żywo'],
    [/skyshowtime/i, '#3f6bff', '#121a4a', 'S', 'Filmy i seriale'],
    [/player/i, '#2ee6ff', '#0b2f3d', 'P', 'TVN, seriale, filmy'],
    [/tidal|open fm|deezer/i, '#ffd166', '#4a3a10', '♪', 'Muzyka'],
    [/apple tv/i, '#cfcfd6', '#2a2a33', 'A', 'Apple TV+'],
    [/internet|browser/i, '#7ff3ff', '#103a4a', '🌐', 'Przeglądarka'],
    [/galeria|gallery/i, '#ff9a5a', '#4a2010', '🖼', 'Zdjęcia i filmy'],
    [/smartthings/i, '#2fd1c5', '#0b3a3a', '⌂', 'Dom']
  ];
  var PALETTE = [['#ff3d8b', '#5a0b3a'], ['#ff8a3d', '#4a1a10'], ['#00c2ff', '#0b2f5c'],
                 ['#9b4dff', '#2a0b52'], ['#2ee6a6', '#0b3d33'], ['#ffd166', '#4a3a10']];

  function look(name) {
    for (var i = 0; i < BRANDS.length; i++) {
      if (BRANDS[i][0].test(name)) return { c: [BRANDS[i][1], BRANDS[i][2]], glyph: BRANDS[i][3], sub: BRANDS[i][4] };
    }
    var h = 0; for (var j = 0; j < name.length; j++) h = (h * 31 + name.charCodeAt(j)) | 0;
    return { c: PALETTE[Math.abs(h) % PALETTE.length], glyph: name.charAt(0).toUpperCase(), sub: '' };
  }

  // Domyślne ulubione — dopasowanie po nazwie do aplikacji zainstalowanych w TV,
  // więc nie trzeba znać ich ID (HBO Max, Canal+ mają różne ID w regionach).
  var DEFAULT_FAVS = [
    { key: 'mod:npm/@foxreis/tizentube' },
    { match: /netflix/i, id: '3201907018807' },
    { match: /prime video/i, id: '3201910019365' },
    { match: /hbo|^max$/i },
    { match: /disney/i, id: '3201901017640' },
    { match: /canal/i },
    { match: /spotify/i, id: '3201606009684' },
    { key: 'input:ps5' },
    { match: /^youtube$/i, id: '111299001912' }
  ];
  var KNOWN = { '3201907018807': 'Netflix', '3201910019365': 'Prime Video', '3201901017640': 'Disney+',
                '3201606009684': 'Spotify', '111299001912': 'YouTube' };

  var INPUTS = {
    ps5:   { name: 'PlayStation 5', sub: 'Konsola', glyph: '🎮', c: ['#00e5ff', '#0a2a5a'] },
    hdmi1: { name: 'HDMI 1', sub: 'Wejście HDMI 1', glyph: '⎘', key: 'KEY_HDMI1', c: ['#7ff3ff', '#103a4a'] },
    hdmi2: { name: 'HDMI 2', sub: 'Wejście HDMI 2', glyph: '⎘', key: 'KEY_HDMI2', c: ['#7ff3ff', '#103a4a'] },
    hdmi3: { name: 'HDMI 3', sub: 'Wejście HDMI 3', glyph: '⎘', key: 'KEY_HDMI3', c: ['#7ff3ff', '#103a4a'] },
    tv:    { name: 'Telewizja', sub: 'Kanały naziemne', glyph: '📺', key: 'KEY_TV', c: ['#ffd166', '#4a3a10'] }
  };
  function inputKey(id) { return id === 'ps5' ? state.settings.ps5 : INPUTS[id].key; }

  /* =================== dane z TV =================== */
  var apps = [], appsById = {}, modules = [], modsByName = {};

  function resolve(key) {
    var p = key.indexOf(':'), type = key.slice(0, p), ref = key.slice(p + 1), L;
    if (type === 'app') {
      var a = appsById[ref], name = a ? a.name : (KNOWN[ref] || 'Aplikacja');
      L = look(name);
      return { key: key, type: 'app', id: ref, name: name, sub: L.sub, c: L.c, glyph: L.glyph,
               icon: a && a.icon ? Platform.iconUrl(a.icon) : '' };
    }
    if (type === 'mod') {
      var m = modsByName[ref], mname = m ? m.appName : (/tizentube/i.test(ref) ? 'TizenTube' : ref.split('/').pop());
      L = look(mname);
      return { key: key, type: 'mod', ref: ref, name: mname, sub: L.sub || 'Moduł TizenBrew', c: L.c, glyph: L.glyph };
    }
    var inp = INPUTS[ref] || { name: ref, sub: '', glyph: '?', c: PALETTE[0] };
    var sub = ref === 'ps5' ? 'Konsola • ' + state.settings.ps5.replace('KEY_HDMI', 'HDMI ') : inp.sub;
    return { key: key, type: 'input', ref: ref, name: inp.name, sub: sub, c: inp.c, glyph: inp.glyph };
  }

  function initFavorites() {
    if (state.favorites) return;
    var favs = [];
    DEFAULT_FAVS.forEach(function (d) {
      if (d.key) return favs.push(d.key);
      var found = apps.filter(function (a) { return d.match.test(a.name); })[0];
      if (found) favs.push('app:' + found.id);
      else if (d.id && !apps.length) favs.push('app:' + d.id);  // lista jeszcze niedostępna
    });
    state.favorites = favs;
    save();
  }

  /* =================== rzędy =================== */
  var CATS = [
    ['stream', 'Filmy i seriale', /netflix|prime|hbo|^max$|disney|canal|player|skyshowtime|apple tv|polsat|tvp|viaplay|youtube|twitch|cda/i],
    ['music', 'Muzyka', /spotify|tidal|deezer|open fm|radio|music|muzyka/i]
  ];
  var rows = [];

  function buildRows() {
    rows = [];
    rows.push({ id: 'fav', label: 'Ulubione', items: state.favorites.map(resolve) });
    if (state.recent.length) rows.push({ id: 'recent', label: 'Ostatnio używane', items: state.recent.map(resolve) });
    rows.push({ id: 'inputs', label: 'Wejścia', items: ['ps5', 'hdmi1', 'hdmi2', 'hdmi3', 'tv'].map(function (i) { return resolve('input:' + i); }) });
    if (modules.length) rows.push({ id: 'mods', label: 'Moduły TizenBrew', items: modules.map(function (m) { return resolve('mod:' + m.fullName); }) });
    var visible = apps.filter(function (a) { return state.hidden.indexOf('app:' + a.id) === -1; });
    var used = {};
    CATS.forEach(function (c) {
      var list = visible.filter(function (a) { return c[2].test(a.name); });
      list.forEach(function (a) { used[a.id] = true; });
      if (list.length) rows.push({ id: c[0], label: c[1], items: list.map(function (a) { return resolve('app:' + a.id); }) });
    });
    var rest = visible.filter(function (a) { return !used[a.id]; });
    if (rest.length) rows.push({ id: 'apps', label: 'Pozostałe aplikacje', items: rest.map(function (a) { return resolve('app:' + a.id); }) });
    rows = rows.filter(function (r) { return r.items.length || r.id === 'fav'; });
  }

  /* =================== renderowanie =================== */
  var $ = function (id) { return document.getElementById(id); };
  var stage = $('stage'), rowsEl = $('rows');
  var ROW_H = 300, TILE_STEP = 360;
  var focus = { area: 'rows', row: 0, col: 0, top: 0 };
  var colMemory = {};
  var reorder = false;

  function tileHTML(item, isFav) {
    var visual = item.icon
      ? '<img class="img" src="' + item.icon + '" onerror="this.style.display=\'none\';this.nextSibling.style.display=\'block\'">' +
        '<div class="glyph" style="display:none">' + item.glyph + '</div>'
      : '<div class="glyph">' + item.glyph + '</div>';
    return '<div class="tile" style="background:linear-gradient(145deg,' + item.c[0] + ',' + item.c[1] + ')">' +
      visual + (isFav ? '<div class="pin">★</div>' : '') + '<div class="label"></div></div>';
  }

  function render() {
    buildRows();
    var favSet = {};
    state.favorites.forEach(function (k) { favSet[k] = true; });
    var html = '';
    rows.forEach(function (r) {
      html += '<div class="row"><div class="row-label"></div><div class="row-tiles">';
      r.items.forEach(function (it) { html += tileHTML(it, r.id !== 'fav' && favSet[it.key]); });
      if (!r.items.length) html += '<div class="tile" style="background:rgba(20,6,31,.5)"><div class="glyph">★</div><div class="label">Pusto</div></div>';
      html += '</div></div>';
    });
    rowsEl.innerHTML = html;
    var rowEls = rowsEl.querySelectorAll('.row');
    rows.forEach(function (r, i) {
      rowEls[i].querySelector('.row-label').textContent = r.label;
      var labels = rowEls[i].querySelectorAll('.label');
      r.items.forEach(function (it, j) { labels[j].textContent = it.name; });
    });
    if (focus.row >= rows.length) focus.row = rows.length - 1;
    updateFocus();
  }

  function currentRow() { return rows[focus.row]; }
  function currentItem() { var r = currentRow(); return r && r.items[focus.col]; }

  function updateFocus() {
    var rowEls = rowsEl.querySelectorAll('.row');
    var r = currentRow();
    if (focus.col >= r.items.length) focus.col = Math.max(0, r.items.length - 1);
    for (var i = 0; i < rowEls.length; i++) {
      rowEls[i].className = 'row ' + (i < focus.row ? 'above' : i === focus.row ? 'current' : 'below');
      var tiles = rowEls[i].querySelectorAll('.tile');
      var col = i === focus.row ? focus.col : (colMemory[rows[i].id] || 0);
      for (var t = 0; t < tiles.length; t++) {
        tiles[t].classList.toggle('focus', t === col && focus.area === 'rows');
        tiles[t].classList.toggle('moving', reorder && i === focus.row && t === focus.col);
      }
      var shift = Math.max(0, Math.min(col - 3, tiles.length - 4)) * TILE_STEP;
      rowEls[i].querySelector('.row-tiles').style.transform = 'translateX(' + (-Math.max(0, shift)) + 'px)';
    }
    rowsEl.style.transform = 'translateY(' + (-focus.row * ROW_H) + 'px)';

    var tb = document.querySelectorAll('.tb-btn');
    for (var b = 0; b < tb.length; b++) tb[b].classList.toggle('focus', focus.area === 'top' && b === focus.top);

    var it = currentItem();
    if (focus.area === 'top') {
      $('title').textContent = focus.top === 0 ? 'Ustawienia' : 'Wyślij z telefonu';
      $('subtitle').textContent = focus.top === 0 ? 'Dźwięki, wygaszacz, konsola, ukryte aplikacje' : 'Zeskanuj kod i wyślij link na telewizor';
    } else if (it) {
      $('title').textContent = it.name;
      $('subtitle').textContent = reorder ? '◀ ▶ przesuń  •  OK zakończ' : (it.sub || r.label);
      stage.style.setProperty('--accent', it.c[0]);
    } else {
      $('title').textContent = r.label;
      $('subtitle').textContent = 'Przypnij coś czerwonym przyciskiem';
    }
    $('lg-red').textContent = it && state.favorites.indexOf(it.key) !== -1 ? 'Odepnij' : 'Przypnij';
    $('lg-yellow').textContent = r.id === 'fav' ? 'Kolejność' : (it && it.type === 'app' ? 'Ukryj' : '—');
  }

  /* =================== akcje =================== */
  var toastTimer = null;
  function toast(msg, ms) {
    $('toast').textContent = msg;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').classList.remove('show'); }, ms || 2800);
  }

  function pushRecent(key) {
    state.recent = [key].concat(state.recent.filter(function (k) { return k !== key; })).slice(0, 10);
    save();
  }

  function launch(item) {
    Sounds.play('ok');
    pushRecent(item.key);
    var p;
    if (item.type === 'app') p = Platform.launchApp(item.id);
    else if (item.type === 'input') p = Platform.sendKey(inputKey(item.ref));
    else {
      var mod = modsByName[item.ref];
      p = mod ? Platform.launchModule(mod) : Promise.reject(new Error('Moduł nie jest zainstalowany w TizenBrew'));
    }
    p.then(function (r) {
      if (r === 'mock') toast('Podgląd: uruchomiłbym „' + item.name + '”');
      else if (item.type === 'input') { toast('Przełączam na ' + item.name + '…'); watchRemote(); }
      render();
    }, function (e) {
      Sounds.play('error');
      toast('Nie udało się: ' + item.name + (e && e.message ? ' (' + e.message + ')' : ''), 4000);
      render();
    });
  }

  // Pierwsze przełączenie wejścia wymaga zgody w okienku telewizora — pokaż, co się dzieje.
  function watchRemote() {
    var tries = 0;
    (function check() {
      Platform.remoteStatus().then(function (st) {
        if (st.state === 'waiting') {
          toast('Zatwierdź na telewizorze dostęp dla „Vice Launcher” (okienko u góry/dole ekranu)', 4500);
          if (++tries < 15) setTimeout(check, 3000);
        } else if (st.state === 'denied') {
          Sounds.play('error');
          toast('Telewizor nie dał dostępu. Ustawienia → Ogólne → Menedżer urządzeń zewnętrznych → Menedżer połączeń urządzeń', 9000);
        }
      }, function () {});
    })();
  }

  function togglePin(item) {
    var i = state.favorites.indexOf(item.key);
    if (i === -1) { state.favorites.push(item.key); toast('★ Przypięto „' + item.name + '” do ulubionych'); }
    else { state.favorites.splice(i, 1); toast('Odpięto „' + item.name + '”'); }
    Sounds.play('pin');
    save(); render();
  }

  function hideApp(item) {
    state.hidden.push(item.key);
    var f = state.favorites.indexOf(item.key);
    if (f !== -1) state.favorites.splice(f, 1);
    save(); Sounds.play('back');
    toast('Ukryto „' + item.name + '” — przywrócisz w Ustawieniach');
    render();
  }

  function refresh() {
    toast('Odświeżam…', 1500);
    loadData();
    loadWeather();
  }

  /* =================== panele: ustawienia, telefon, link =================== */
  var panel = null;   // { opts, idx, onKey }

  function openPanel(html, opts, onKey) {
    $('panel').innerHTML = html;
    $('panel-wrap').classList.add('show');
    panel = { opts: opts || [], idx: 0, onKey: onKey };
    drawOpts();
  }
  function closePanel() { $('panel-wrap').classList.remove('show'); panel = null; updateFocus(); }

  function drawOpts() {
    var els = $('panel').querySelectorAll('.opt');
    panel.opts.forEach(function (o, i) {
      if (!els[i]) return;
      els[i].classList.toggle('focus', i === panel.idx);
      var v = els[i].querySelector('.val');
      v.textContent = o.value ? o.value() : (o.armed ? 'Naciśnij OK ponownie' : o.actionLabel || 'OK');
    });
  }

  function cycle(o, dir) {
    var vals = o.values, cur = vals.map(String).indexOf(String(state.settings[o.key]));
    state.settings[o.key] = vals[(cur + dir + vals.length) % vals.length];
    save(); applySettings();
    if (o.onChange) o.onChange();
  }

  function openSettings() {
    var opts = [
      { label: 'Uruchamiaj przy starcie TizenBrew', key: 'autostart', values: [true, false],
        value: function () { return state.settings.autostart ? 'Tak' : 'Nie'; },
        onChange: function () {
          var on = state.settings.autostart;
          Platform.setAutoLaunch(on).then(function (r) {
            toast(r === 'mock' ? 'Podgląd: ustawiłbym autostart' : on ? 'Vice Launcher będzie uruchamiany automatycznie' : 'Wyłączono autostart', 3500);
          }, function (e) { toast('Nie udało się: ' + e.message, 4000); });
        } },
      { label: 'Dźwięki', key: 'sounds', values: [true, false], value: function () { return state.settings.sounds ? 'Włączone' : 'Wyłączone'; } },
      { label: 'Wygaszacz ekranu', key: 'saver', values: [5, 10, 15, 0], value: function () { return state.settings.saver ? 'Po ' + state.settings.saver + ' min' : 'Wyłączony'; } },
      { label: 'PlayStation 5 podłączone do', key: 'ps5', values: ['KEY_HDMI1', 'KEY_HDMI2', 'KEY_HDMI3', 'KEY_HDMI4'], value: function () { return state.settings.ps5.replace('KEY_HDMI', 'HDMI '); } },
      { label: 'Tło', key: 'background', values: ['static', 'live'],
        value: function () { return state.settings.background === 'static' ? 'Stały zachód słońca' : 'Żywe niebo (pora dnia, pogoda)'; } },
      { label: 'Efekty (płynność)', key: 'effects', values: ['lite', 'full'],
        value: function () { return state.settings.effects === 'lite' ? 'Lekkie — szybsze' : 'Pełne'; } },
      { label: 'Pogoda na niebie', key: 'weatherFx', values: [true, false], value: function () { return state.settings.weatherFx ? 'Włączona' : 'Wyłączona'; } },
      { label: 'Ukryte aplikacje (' + state.hidden.length + ')', action: function () {
          state.hidden = []; save(); render(); toast('Przywrócono ukryte aplikacje'); closePanel(); }, actionLabel: 'Pokaż wszystkie' },
      { label: 'Wyczyść „Ostatnio używane”', action: function () {
          state.recent = []; save(); render(); toast('Wyczyszczono'); closePanel(); }, actionLabel: 'Wyczyść' },
      { label: 'Przywróć domyślne ulubione', confirm: true, action: function () {
          state.favorites = null; initFavorites(); render(); toast('Przywrócono domyślne ulubione'); closePanel(); }, actionLabel: 'Przywróć' }
    ];
    var html = '<h2>⚙ Ustawienia</h2>' + opts.map(function (o) {
      return '<div class="opt' + (o.action ? ' action' : '') + '"><span>' + o.label + '</span><span class="val"></span></div>';
    }).join('') + '<div class="panel-hint">▲▼ wybierz  •  ◀ ▶ zmień  •  OK zatwierdź  •  Wstecz zamknij</div>';
    openPanel(html, opts, function (code) {
      var o = panel.opts[panel.idx];
      if (code === 38 || code === 40) {
        panel.opts.forEach(function (x) { x.armed = false; });
        panel.idx = (panel.idx + (code === 40 ? 1 : -1) + panel.opts.length) % panel.opts.length;
        Sounds.play('move');
      } else if ((code === 37 || code === 39) && o.values) { cycle(o, code === 39 ? 1 : -1); Sounds.play('move'); }
      else if (code === 13) {
        if (o.values) { cycle(o, 1); Sounds.play('ok'); }
        else if (o.confirm && !o.armed) { o.armed = true; Sounds.play('edge'); }
        else { Sounds.play('ok'); o.action(); return; }
      }
      if (panel) drawOpts();
    });
  }

  function openPhone() {
    Platform.serviceInfo().then(function (info) {
      if (!info.ip) throw new Error('brak IP');
      var url = 'http://' + info.ip + ':' + info.port + '/#' + info.pin;
      var qr = qrcode(0, 'M'); qr.addData(url); qr.make();
      openPanel('<h2>📱 Wyślij z telefonu</h2><div class="phone-box"><div class="qr">' + qr.createSvgTag(8, 0) + '</div>' +
        '<div class="phone-text">Zeskanuj kod telefonem<br>(ten sam Wi-Fi co telewizor)<br><br>albo wejdź na<br>' +
        '<span class="url">' + url.split('#')[0] + '</span><br><br>PIN: <span class="big">' + info.pin + '</span></div></div>' +
        '<div class="panel-hint">Wklej link na telefonie — telewizor zapyta, czy go otworzyć  •  Wstecz zamknij</div>');
    }).catch(function () {
      openPanel('<h2>📱 Wyślij z telefonu</h2><div class="phone-text">Serwis launchera nie działa.<br>' +
        (Platform.isTV ? 'Uruchom launcher ponownie z TizenBrew.' : 'W podglądzie uruchom go poleceniem:<br><span class="url">node service/service.js</span>') +
        '</div><div class="panel-hint">Wstecz zamknij</div>');
    });
  }

  var pendingLinks = [];
  var YT_RE = /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i;

  function tizenTubeModule() {
    if (modsByName['npm/@foxreis/tizentube']) return modsByName['npm/@foxreis/tizentube'];
    return modules.filter(function (m) { return /tizentube/i.test(m.fullName); })[0];
  }

  // Film z YouTube → TizenTube (YouTube TV obsługuje adres #/watch?v=ID)
  function openInTizenTube(videoId) {
    var mod = tizenTubeModule();
    if (!mod) {
      toast('TizenTube nie jest zainstalowany — otwieram YouTube', 3500);
      return Platform.launchApp('111299001912');
    }
    var copy = Object.assign({}, mod, { appPath: String(mod.appPath).split('#')[0] + '#/watch?v=' + videoId });
    pushRecent('mod:' + mod.fullName);
    return Platform.launchModule(copy).then(function (r) {
      if (r === 'mock') toast('Podgląd: otworzyłbym film ' + videoId + ' w TizenTube', 3500);
    });
  }

  function showLink() {
    if (panel || !pendingLinks.length) return;
    var link = pendingLinks[0], m = YT_RE.exec(link.value);
    if (saving) wakeUp();
    Sounds.play('pin');
    function next() { pendingLinks.shift(); closePanel(); setTimeout(showLink, 400); }
    var opts = [];
    if (m) opts.push({ label: '▶  Otwórz w TizenTube', actionLabel: 'film YouTube', action: function () {
      next(); openInTizenTube(m[1]).catch(function () { toast('Nie udało się otworzyć filmu'); });
    } });
    opts.push({ label: '🌐  Otwórz w przeglądarce TV', actionLabel: '', action: function () {
      next(); Platform.openInBrowser(link.value).catch(function () { toast('Nie udało się otworzyć linku'); });
    } });
    opts.push({ label: '✕  Odrzuć', actionLabel: '', action: next });
    openPanel('<h2>📱 Link z telefonu</h2><div class="link-box"></div>' + opts.map(function () {
      return '<div class="opt action"><span></span><span class="val"></span></div>';
    }).join('') + '<div class="panel-hint">▲▼ wybierz  •  OK zatwierdź  •  Wstecz odrzuć</div>', opts, function (code) {
      if (code === 38 || code === 40) { panel.idx = (panel.idx + (code === 40 ? 1 : -1) + opts.length) % opts.length; Sounds.play('move'); drawOpts(); }
      else if (code === 13) { Sounds.play('ok'); opts[panel.idx].action(); }
    });
    $('panel').querySelector('.link-box').textContent = link.value;
    var spans = $('panel').querySelectorAll('.opt span:first-child');
    opts.forEach(function (o, i) { spans[i].textContent = o.label; });
    panel.onBack = function () { pendingLinks.shift(); setTimeout(showLink, 300); };
  }

  // W podglądzie serwis przekazuje przyciski z pilota w telefonie do launchera
  // (na TV idą prosto do telewizora i działają w każdej aplikacji).
  var PHONE_TO_CODE = { KEY_UP: 38, KEY_DOWN: 40, KEY_LEFT: 37, KEY_RIGHT: 39, KEY_ENTER: 13, KEY_RETURN: 10009,
                        KEY_RED: 403, KEY_GREEN: 404, KEY_YELLOW: 405, KEY_CYAN: 406, KEY_CHUP: 427, KEY_CHDOWN: 428 };
  function pollInbox() {
    Platform.inbox().then(function (items) {
      items.forEach(function (it) {
        if (it.type === 'url') pendingLinks.push(it);
        else if (it.type === 'key') {
          if (PHONE_TO_CODE[it.value]) onKey({ keyCode: PHONE_TO_CODE[it.value], preventDefault: function () {} });
          else toast('📱 Pilot: ' + it.value.replace('KEY_', ''), 1500);
        } else if (it.type === 'text') toast('📱 Tekst z telefonu: „' + it.value + '”', 3000);
      });
      showLink();
    }, function () {});
  }

  /* =================== wygaszacz =================== */
  var lastInput = Date.now(), saving = false;
  function enterSaver() {
    if (saving) return;
    saving = true; stage.classList.add('saving');
  }
  function wakeUp() { saving = false; stage.classList.remove('saving'); lastInput = Date.now(); }
  setInterval(function () {
    var mins = state.settings.saver;
    if (mins && !panel && !saving && Date.now() - lastInput > mins * 60000) enterSaver();
  }, 5000);

  /* =================== zegar i pogoda =================== */
  var DAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
  var MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function tickClock() {
    var d = Clock.now(), h = d.getHours();
    var t = h + ':' + pad(d.getMinutes());
    var date = DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
    $('clock').textContent = t; $('saver-clock').textContent = t;
    $('date').textContent = date; $('saver-date').textContent = date;
    $('greeting').textContent = h < 5 ? 'Dobranoc' : h < 12 ? 'Dzień dobry' : h < 18 ? 'Miłego dnia' : 'Dobry wieczór';
  }

  var weather = null, weatherMock = -1;
  function showWeather(w) {
    weather = w;
    var line = w ? w.icon + '  ' + w.temp + '°C  •  ' + w.text : '';
    $('weather-line').textContent = line;
    $('saver-weather').textContent = line;
    var fc = '';
    ((w && w.forecast) || []).forEach(function (f) {
      fc += '<span class="fc">' + f.label + '  ' + f.icon + '<b>' + f.temp + '</b></span>';
    });
    $('forecast').innerHTML = fc; $('saver-forecast').innerHTML = fc;
    Sky.setWeather(w ? w.fx : 'clear', w ? w.cloud : 0);
  }
  function loadWeather() {
    if (weatherMock >= 0) return showWeather(Weather.mock(weatherMock));
    Weather.fetchNow().then(showWeather, function () { $('weather-line').textContent = ''; });
  }

  function applySettings() {
    stage.classList.toggle('lite', state.settings.effects === 'lite');
    Sky.setStatic(state.settings.background === 'static');
    if (weather) showWeather(weather);
    Sounds.setEnabled(state.settings.sounds);
    Sky.setEnabled(state.settings.weatherFx);
    render();
  }

  /* =================== dane =================== */
  function loadData() {
    Platform.listApps().then(function (list) {
      apps = list; appsById = {};
      list.forEach(function (a) { appsById[a.id] = a; });
      initFavorites(); render();
    }, function () {
      initFavorites(); render();
      toast('Nie mogę odczytać listy aplikacji z TV', 4000);
    });
    Platform.listModules().then(function (mods) {
      modules = mods; modsByName = {};
      mods.forEach(function (m) { modsByName[m.fullName] = m; });
      render();
    });
  }

  /* =================== pilot =================== */
  // Kody TV: kolory 403–406, CH± 427/428, Wstecz 10009.
  var PREVIEW_KEYS = { 82: 403, 71: 404, 89: 405, 66: 406, 33: 427, 34: 428, 27: 10009, 8: 10009 };
  var backArmed = 0;

  function onKey(e) {
    var code = e.keyCode;
    if (!Platform.isTV) {
      if (previewKey(code)) { e.preventDefault(); return; }
      if (PREVIEW_KEYS[code]) code = PREVIEW_KEYS[code];
    }
    lastInput = Date.now();
    if (saving) { wakeUp(); e.preventDefault(); return; }

    if (panel) {
      e.preventDefault();
      if (code === 10009) { Sounds.play('back'); var ob = panel.onBack; closePanel(); if (ob) ob(); return; }
      if (panel.onKey) panel.onKey(code);
      return;
    }

    var r = currentRow(), it = currentItem();

    if (reorder) {
      e.preventDefault();
      var f = state.favorites;
      if ((code === 37 && focus.col > 0) || (code === 39 && focus.col < f.length - 1)) {
        var to = focus.col + (code === 39 ? 1 : -1), tmp = f[to];
        f[to] = f[focus.col]; f[focus.col] = tmp; focus.col = to;
        Sounds.play('move'); save(); render();
      } else if (code === 13 || code === 405 || code === 10009) {
        reorder = false; Sounds.play('ok'); toast('Zapisano kolejność'); updateFocus();
      }
      return;
    }

    if (focus.area === 'top') {
      if (code === 37 || code === 39) { focus.top = code === 39 ? 1 : 0; Sounds.play('move'); }
      else if (code === 40 || code === 10009) { focus.area = 'rows'; Sounds.play('row'); }
      else if (code === 13) { Sounds.play('ok'); if (focus.top === 0) openSettings(); else openPhone(); }
      updateFocus(); e.preventDefault(); return;
    }

    switch (code) {
      case 37:
        if (focus.col > 0) { focus.col--; Sounds.play('move'); } else Sounds.play('edge');
        break;
      case 39:
        if (focus.col < r.items.length - 1) { focus.col++; Sounds.play('move'); } else Sounds.play('edge');
        break;
      case 38: case 427:
        colMemory[r.id] = focus.col;
        if (focus.row > 0) { focus.row--; focus.col = colMemory[rows[focus.row].id] || 0; Sounds.play('row'); }
        else if (code === 38) { focus.area = 'top'; Sounds.play('row'); }
        break;
      case 40: case 428:
        colMemory[r.id] = focus.col;
        if (focus.row < rows.length - 1) { focus.row++; focus.col = colMemory[rows[focus.row].id] || 0; Sounds.play('row'); }
        else Sounds.play('edge');
        break;
      case 13: if (it) launch(it); break;
      case 403: if (it) togglePin(it); break;                                  // czerwony
      case 404: Sounds.play('ok'); openSettings(); break;                      // zielony
      case 405:                                                                // żółty
        if (r.id === 'fav' && it) { reorder = true; Sounds.play('pin'); }
        else if (it && it.type === 'app') hideApp(it);
        break;
      case 406: refresh(); break;                                              // niebieski
      case 10009:
        if (focus.row !== 0 || focus.col !== 0) { focus.row = 0; focus.col = 0; Sounds.play('back'); }
        else if (Date.now() - backArmed < 3000) { Platform.exit(); }
        else { backArmed = Date.now(); toast('Naciśnij Wstecz ponownie, aby wyjść'); }
        break;
      default: return;
    }
    e.preventDefault();
    updateFocus();
  }
  document.addEventListener('keydown', onKey);

  /* =================== tylko podgląd na laptopie =================== */
  var simulating = false, simTimer = null;
  function simLabel() {
    var p = Sky.position(), d = Clock.now();
    if (!simulating && !Clock.offset && weatherMock < 0) { $('sim').className = ''; return; }
    $('sim').textContent = 'PODGLĄD  •  ' + d.getHours() + ':' + pad(d.getMinutes()) + '  •  słońce ' + p.elev.toFixed(1) + '°' +
      (weatherMock >= 0 ? '  •  pogoda testowa' : '') + '  •  0 = reset';
    $('sim').className = 'on';
  }
  function previewKey(code) {
    switch (code) {
      case 83: // S — symulacja doby
        simulating = !simulating; clearInterval(simTimer);
        if (simulating) simTimer = setInterval(function () { Clock.offset += 180000; Sky.update(); tickClock(); simLabel(); }, 50);
        break;
      case 187: case 107: Clock.offset += 3600e3; break;   // +
      case 189: case 109: Clock.offset -= 3600e3; break;   // -
      case 48: Clock.offset = 0; weatherMock = -1; if (simulating) { simulating = false; clearInterval(simTimer); } loadWeather(); break;
      case 87: weatherMock = (weatherMock + 1) % Weather.mockCount; loadWeather(); toast('Pogoda testowa: ' + weather.text, 1500); break; // W
      case 90: enterSaver(); break;                        // Z — wygaszacz
      case 72: toast('Strzałki • Enter=OK • Esc=Wstecz • R G Y B = kolory • S doba • +/- godzina • W pogoda • Z wygaszacz • 0 reset', 7000); break; // H
      default: return false;
    }
    lastInput = Date.now();
    Sky.update(); tickClock(); simLabel();
    return true;
  }

  function fit() {
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.transform = 'translate(' + (window.innerWidth - 1920 * s) / 2 + 'px,' + (window.innerHeight - 1080 * s) / 2 + 'px) scale(' + s + ')';
  }
  if (!Platform.isTV) {
    window.addEventListener('resize', fit); fit();
    // auto-odświeżanie podglądu po zmianie plików
    if (location.protocol.indexOf('http') === 0) {
      var files = ['index.html', 'style.css', 'js/sky.js', 'js/weather.js', 'js/sounds.js', 'js/platform.js', 'js/launcher.js'];
      var last = null;
      setInterval(function () {
        Promise.all(files.map(function (f) { return fetch(f, { cache: 'no-store' }).then(function (r) { return r.text(); }); }))
          .then(function (all) { var sig = all.join('\u0000'); if (last && sig !== last) location.reload(); last = sig; })
          .catch(function () {});
      }, 1000);
    }
    setTimeout(function () { toast('Podgląd: naciśnij H, żeby zobaczyć klawisze', 4000); }, 800);
    // parametry podglądu, np. ?h=+10&wx=2&panel=phone
    var q = {}; location.search.slice(1).split('&').forEach(function (kv) { var a = kv.split('='); if (a[0]) q[a[0]] = decodeURIComponent(a[1] || ''); });
    if (q.h) Clock.offset = parseFloat(q.h) * 3600e3;
    if (q.wx) weatherMock = +q.wx;
    if (q.bg) { state.settings.background = q.bg; Sky.setStatic(q.bg === 'static'); }
    if (q.panel || q.saver) setTimeout(function () {
      if (q.panel === 'phone') openPhone(); else if (q.panel === 'settings') openSettings();
      if (q.saver) enterSaver();
    }, 600);
  }

  /* =================== start =================== */
  Sky.init();
  stage.classList.toggle('lite', state.settings.effects === 'lite');
  Sky.setStatic(state.settings.background === 'static');
  Sounds.setEnabled(state.settings.sounds);
  Sky.setEnabled(state.settings.weatherFx);
  tickClock();
  loadData();
  loadWeather();
  setInterval(function () { tickClock(); if (!simulating) Sky.update(); }, 10000);
  setInterval(loadWeather, 15 * 60000);
  setInterval(pollInbox, Platform.isTV ? 3000 : 400);
})();
