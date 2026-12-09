/* Dźwięki interfejsu syntezowane przez Web Audio — bez plików audio. */
var Sounds = (function () {
  'use strict';
  var ctx = null, enabled = true;

  function audio() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // krótki „neonowy” ton z szybkim wygaszeniem
  function tone(freq, start, dur, vol, type) {
    var a = audio(); if (!a) return;
    var t = a.currentTime + start;
    var osc = a.createOscillator(), gain = a.createGain(), filt = a.createBiquadFilter();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    filt.type = 'lowpass'; filt.frequency.value = 3200;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(filt); filt.connect(gain); gain.connect(a.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  var SOUNDS = {
    move:  function () { tone(1320, 0, 0.07, 0.05); },
    row:   function () { tone(990, 0, 0.09, 0.05); },
    ok:    function () { tone(880, 0, 0.09, 0.07); tone(1320, 0.07, 0.16, 0.07); },
    back:  function () { tone(660, 0, 0.09, 0.06); tone(440, 0.06, 0.14, 0.05); },
    error: function () { tone(220, 0, 0.18, 0.07, 'square'); },
    pin:   function () { tone(1046, 0, 0.08, 0.06); tone(1568, 0.06, 0.2, 0.06); },
    edge:  function () { tone(330, 0, 0.06, 0.04); }
  };

  return {
    play: function (name) { if (enabled && SOUNDS[name]) { try { SOUNDS[name](); } catch (e) {} } },
    setEnabled: function (on) { enabled = on; }
  };
})();
