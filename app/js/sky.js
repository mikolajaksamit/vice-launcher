/*
 * Niebo: prawdziwe położenie słońca dla Warszawy, pora dnia, gwiazdy,
 * księżyc (uproszczony) i efekty pogody (chmury, deszcz, śnieg, mgła, burza).
 * ES5 — stary silnik przeglądarki w TV.
 */
var Clock = {
  offset: 0,
  now: function () { return new Date(Date.now() + Clock.offset); }
};

var Sky = (function () {
  'use strict';

  var LAT = 52.23, LON = 21.01;   // Warszawa
  var HORIZON_Y = 907;
  var MAX_ELEV = 62;              // najwyżej w Polsce (czerwiec) ≈ 61°

  var $ = function (id) { return document.getElementById(id); };
  var weatherFx = 'clear', cloudAmount = 0, fxEnabled = true;

  function sunPosition(date, lat, lon) {
    var rad = Math.PI / 180;
    var n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
    var L = (280.460 + 0.9856474 * n) % 360;
    var g = ((357.528 + 0.9856003 * n) % 360) * rad;
    var lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
    var eps = (23.439 - 0.0000004 * n) * rad;
    var ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
    var dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
    var gmst = (280.46061837 + 360.98564736629 * n) % 360;
    var H = (gmst + lon) * rad - ra;
    var phi = lat * rad;
    var elev = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
    var az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
    return { elev: elev / rad, az: ((az / rad) + 360) % 360 };
  }

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function azToX(az) { return (az - 50) / 260 * 1920; }          // NE..NW → 0..1920
  function elevToY(el) { return HORIZON_Y - el / MAX_ELEV * (HORIZON_Y - 120); }

  function buildStars() {
    var box = $('stars'), seed = 7;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    for (var i = 0; i < 110; i++) {
      var s = document.createElement('div');
      s.className = 'star';
      s.style.left = (rnd() * 1920) + 'px';
      s.style.top = (rnd() * 820) + 'px';
      s.style.opacity = (0.3 + rnd() * 0.7).toFixed(2);
      if (rnd() > 0.8) { s.style.width = s.style.height = '4px'; }
      box.appendChild(s);
    }
  }

  function buildClouds() {
    var box = $('clouds');
    var spec = [ // [top, szerokość, czas przelotu s, opóźnienie s]
      [90, 620, 160, 0], [170, 480, 210, -60], [60, 760, 240, -130],
      [260, 540, 190, -20], [130, 700, 260, -190], [330, 460, 170, -100], [210, 820, 300, -240]
    ];
    spec.forEach(function (c) {
      var d = document.createElement('div');
      d.className = 'cloud';
      d.style.top = c[0] + 'px';
      d.style.width = c[1] + 'px';
      d.style.height = Math.round(c[1] * 0.32) + 'px';
      d.style.animationDuration = c[2] + 's';
      d.style.animationDelay = c[3] + 's';
      box.appendChild(d);
    });
  }

  var last = null, staticMode = false;

  // Stałe tło: zachód słońca w jednym miejscu, bez animacji i bez przeliczeń
  function setStatic(on) {
    staticMode = on;
    document.getElementById('stage').classList.toggle('static-bg', on);
    if (!on) return update();
    ['sun', 'sun-glow'].forEach(function (id) {
      var el = $(id);
      el.style.left = '1290px'; el.style.top = '790px';
      el.style.width = el.style.height = '380px';
      el.style.marginLeft = el.style.marginTop = '-190px';
      el.style.opacity = 1; el.style.filter = '';
    });
  }

  function update() {
    var p = sunPosition(Clock.now(), LAT, LON);
    last = p;
    if (staticMode) return p;
    var high = clamp(p.elev / 30, 0, 1);
    var size = 360 - high * 140;
    var x = azToX(p.az), y = elevToY(p.elev);
    // pod horyzontem: przy 0° widać połowę tarczy, przy -1.5° całe słońce już zaszło
    if (p.elev < 0) y = HORIZON_Y + size / 2 * clamp(-p.elev / 1.5, 0, 1) + (p.elev < -1.5 ? 400 : 0);
    ['sun', 'sun-glow'].forEach(function (id) {
      var el = $(id);
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.style.width = el.style.height = size + 'px';
      el.style.marginLeft = el.style.marginTop = (-size / 2) + 'px';
    });
    $('sun').style.filter = 'saturate(' + (1 - high * 0.5) + ') brightness(' + (1 + high * 0.3) + ')';

    var day = clamp((p.elev - 2) / 12, 0, 1);
    var night = clamp((-p.elev - 2) / 8, 0, 1);
    $('sky-day').style.opacity = day;  $('sea-day').style.opacity = day;
    $('sky-night').style.opacity = night; $('sea-night').style.opacity = night;

    // pogoda: zachmurzenie przygasza słońce, gwiazdy i księżyc
    var cover = fxEnabled ? cloudAmount : 0;
    var sunVis = 1 - cover * 0.75;
    $('sun').style.opacity = sunVis;
    $('sun-glow').style.opacity = (1 - night) * sunVis;
    $('stars').style.opacity = 1 - cover;

    var moonAz = (p.az + 180) % 360;
    $('moon').style.left = azToX(moonAz < 50 ? moonAz + 360 : moonAz) + 'px';
    $('moon').style.top = elevToY(-p.elev) + 'px';
    $('moon').style.opacity = night * (1 - cover * 0.8);

    // kolor chmur zależny od pory dnia
    var golden = 1 - day - night;
    var cr = Math.round(255 * day + 255 * golden + 70 * night);
    var cg = Math.round(255 * day + 160 * golden + 60 * night);
    var cb = Math.round(255 * day + 200 * golden + 110 * night);
    document.getElementById('stage').style.setProperty('--cloud', 'rgb(' + cr + ',' + cg + ',' + cb + ')');
    $('clouds').style.opacity = cover;
    $('overcast').style.opacity = fxEnabled ? Math.max(0, cover - 0.5) * 0.9 : 0;
    return p;
  }

  // fx: clear | partly | clouds | fog | rain | snow | storm
  function setWeather(fx, cloud) {
    weatherFx = fx || 'clear';
    if (staticMode) { cloudAmount = 0; return; }
    cloudAmount = cloud == null ? 0 : clamp(cloud / 100, 0, 1);
    if (weatherFx === 'fog') cloudAmount = Math.max(cloudAmount, 0.6);
    if (weatherFx === 'rain' || weatherFx === 'snow' || weatherFx === 'storm') cloudAmount = Math.max(cloudAmount, 0.8);
    var stage = document.getElementById('stage');
    ['rain', 'snow', 'storm', 'fog'].forEach(function (k) {
      stage.classList.toggle('wx-' + k, fxEnabled && weatherFx === k);
    });
    if (fxEnabled && weatherFx === 'storm') stage.classList.add('wx-rain');
    update();
  }

  function setEnabled(on) { fxEnabled = on; setWeather(weatherFx, cloudAmount * 100); }

  function buildSnow() {
    var box = $('snow'), seed = 3;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    for (var i = 0; i < 90; i++) {
      var f = document.createElement('div');
      var size = 3 + rnd() * 6;
      f.className = 'flake';
      f.style.left = (rnd() * 1960 - 20) + 'px';
      f.style.width = f.style.height = size + 'px';
      f.style.opacity = (0.5 + rnd() * 0.5).toFixed(2);
      f.style.animationDuration = (7 + rnd() * 9).toFixed(1) + 's';
      f.style.animationDelay = (-rnd() * 16).toFixed(1) + 's';
      box.appendChild(f);
    }
  }

  function init() { buildStars(); buildClouds(); buildSnow(); update(); }

  return { init: init, update: update, setWeather: setWeather, setEnabled: setEnabled, setStatic: setStatic,
           position: function () { return last; } };
})();
