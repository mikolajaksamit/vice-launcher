# Vice Launcher

Ekran startowy dla telewizorów Samsung (Tizen) w klimacie Vice City, działający jako moduł
[TizenBrew](https://github.com/reisxd/TizenBrew).

- Prawdziwe położenie słońca dla Warszawy: wschód, zachód, noc z gwiazdami
- Pogoda i prognoza z Open-Meteo, widoczne też na niebie (chmury, deszcz, śnieg, burza, mgła)
- Rzędy: Ulubione, Ostatnio używane, Wejścia (HDMI / PS5), moduły TizenBrew, aplikacje z TV
- Edycja pilotem: 🔴 przypnij, 🟡 kolejność / ukryj, 🟢 ustawienia, 🔵 odśwież
- Wygaszacz z dużym zegarem, dźwięki interfejsu
- Pilot w telefonie: krzyżak, głośność, wpisywanie tekstu, wysyłanie linków (YouTube → TizenTube)

## Instalacja na TV

1. Zainstaluj TizenBrew (Developer Mode włączony, Host PC IP = `127.0.0.1`).
2. TizenBrew → **Module Manager** → **Add GitHub module** → wpisz `mikolajaksamit/vice-launcher`.
3. Opcjonalnie ustaw Vice Launcher jako moduł uruchamiany automatycznie.
4. Przy pierwszym przełączeniu HDMI telewizor zapyta o zgodę dla „Vice Launcher” — zaakceptuj.

## Podgląd na komputerze

```bash
python3 -m http.server 8765 --directory app   # launcher: http://127.0.0.1:8765
node service/service.js                       # opcjonalnie: serwis telefonu
```

Klawisz **H** w podglądzie pokazuje skróty.
