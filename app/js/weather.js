/* Pogoda z Open-Meteo (bez klucza API, bez śledzenia). Warszawa. */
var Weather = (function () {
  'use strict';
  var URL = 'https://api.open-meteo.com/v1/forecast?latitude=52.23&longitude=21.01' +
    '&current=temperature_2m,weather_code,cloud_cover,is_day' +
    '&hourly=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min' +
    '&forecast_days=3&timezone=Europe%2FWarsaw';

  // kod WMO → opis po polsku, ikona, efekt na niebie
  function describe(code, isDay) {
    var c = +code;
    if (c === 0) return { text: 'Bezchmurnie', icon: isDay ? '☀️' : '🌙', fx: 'clear' };
    if (c === 1) return { text: 'Przeważnie słonecznie', icon: isDay ? '🌤️' : '🌙', fx: 'partly' };
    if (c === 2) return { text: 'Częściowe zachmurzenie', icon: '⛅', fx: 'partly' };
    if (c === 3) return { text: 'Pochmurno', icon: '☁️', fx: 'clouds' };
    if (c === 45 || c === 48) return { text: 'Mgła', icon: '🌫️', fx: 'fog' };
    if (c >= 51 && c <= 57) return { text: 'Mżawka', icon: '🌦️', fx: 'rain' };
    if (c >= 61 && c <= 67) return { text: 'Deszcz', icon: '🌧️', fx: 'rain' };
    if (c >= 71 && c <= 77) return { text: 'Śnieg', icon: '🌨️', fx: 'snow' };
    if (c >= 80 && c <= 82) return { text: 'Przelotny deszcz', icon: '🌦️', fx: 'rain' };
    if (c === 85 || c === 86) return { text: 'Przelotny śnieg', icon: '🌨️', fx: 'snow' };
    if (c >= 95) return { text: 'Burza', icon: '⛈️', fx: 'storm' };
    return { text: '', icon: '', fx: 'clear' };
  }

  function fetchNow() {
    return fetch(URL, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      var cur = j.current;
      var d = describe(cur.weather_code, cur.is_day);
      return { temp: Math.round(cur.temperature_2m), code: cur.weather_code, cloud: cur.cloud_cover,
               text: d.text, icon: d.icon, fx: d.fx, forecast: forecast(j) };
    });
  }

  // za 3, 6 i 9 godzin + jutro (min/max)
  function forecast(j) {
    var out = [], h = j.hourly, now = Date.now();
    if (h && h.time) {
      [3, 6, 9].forEach(function (ahead) {
        var target = now + ahead * 3600e3, best = -1, bestDiff = 1e15;
        for (var i = 0; i < h.time.length; i++) {
          var diff = Math.abs(new Date(h.time[i]).getTime() - target);
          if (diff < bestDiff) { bestDiff = diff; best = i; }
        }
        if (best >= 0) out.push({ label: h.time[best].slice(11, 16), icon: describe(h.weather_code[best], h.is_day[best]).icon,
                                  temp: Math.round(h.temperature_2m[best]) + '°' });
      });
    }
    var dl = j.daily;
    if (dl && dl.time && dl.time.length > 1) {
      out.push({ label: 'Jutro', icon: describe(dl.weather_code[1], 1).icon,
                 temp: Math.round(dl.temperature_2m_min[1]) + '° / ' + Math.round(dl.temperature_2m_max[1]) + '°' });
    }
    return out;
  }

  // do testów w podglądzie
  var MOCKS = [
    { temp: 24, cloud: 0, code: 0 }, { temp: 12, cloud: 95, code: 3 }, { temp: 8, cloud: 100, code: 63 },
    { temp: -3, cloud: 100, code: 73 }, { temp: 19, cloud: 100, code: 95 }, { temp: 4, cloud: 70, code: 45 }
  ];
  function mock(i) {
    var m = MOCKS[i % MOCKS.length], d = describe(m.code, true);
    return { temp: m.temp, code: m.code, cloud: m.cloud, text: d.text, icon: d.icon, fx: d.fx,
             forecast: [{ label: '15:00', icon: d.icon, temp: (m.temp + 1) + '°' }, { label: '18:00', icon: d.icon, temp: m.temp + '°' },
                        { label: '21:00', icon: d.icon, temp: (m.temp - 2) + '°' }, { label: 'Jutro', icon: '⛅', temp: (m.temp - 4) + '° / ' + (m.temp + 2) + '°' }] };
  }

  return { fetchNow: fetchNow, describe: describe, mock: mock, mockCount: MOCKS.length };
})();
