# Optional: über das Internet erreichbar mit Cloudflare Tunnel

[Zurück zur README](../README.md)

1312chat läuft standardmäßig nur auf deinem Rechner. Soll eine zweite Person von einem anderen Gerät aus mitschreiben, braucht der Server eine öffentliche HTTPS-Adresse. Ein Cloudflare Tunnel stellt sie bereit, ohne dass du am Router einen Port öffnest.

Das Projekt richtet keinen Tunnel ein und startet auch keinen. Alle Schritte führst du selbst aus.

**Vorher wissen:**

- Dein Server ist damit öffentlich erreichbar. Jede Person mit der Adresse kann dort eigene Gespräche beginnen.
- Cloudflare sieht IP-Adressen, Zeitpunkte, Größen, Zugangstoken und verschlüsselte Inhalte, aber keine Nachrichtentexte.
- Der Rechner muss wach und online bleiben. Endet der Server, enden alle Gespräche und 1-Time-Links werden ungültig.

## Variante A: vorübergehende Adresse ohne Konto

Gut zum Ausprobieren. Die Adresse ist zufällig und ändert sich bei jedem Start.

**1. `cloudflared` installieren**

Auf macOS mit Homebrew:

```sh
brew install cloudflared
```

Für andere Systeme siehe die [Downloads von Cloudflare](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).

**2. Tunnel starten**

```sh
cloudflared tunnel --config /dev/null --url http://127.0.0.1:1312
```

In der Ausgabe erscheint eine Adresse wie `https://zufaellige-woerter.trycloudflare.com`. Lass dieses Terminal geöffnet. Bis zum nächsten Schritt meldet der Tunnel, dass der Server noch nicht erreichbar ist.

**3. Server mit dieser Adresse starten**

In einem zweiten Terminal im Projektordner, mit deiner Adresse aus Schritt 2:

```sh
APP_ORIGIN=https://zufaellige-woerter.trycloudflare.com npm start
```

`APP_ORIGIN` muss genau übereinstimmen, ohne Schrägstrich am Ende. Sonst weist der Server Anfragen ab.

**4. Chatten**

Öffne die HTTPS-Adresse, starte ein Gespräch und schicke den Einladungslink vertraulich weiter. Auch du selbst benutzt dabei die HTTPS-Adresse, nicht `127.0.0.1`.

**5. Beenden**

Drücke in beiden Terminals Ctrl+C.

## Variante B: feste Adresse mit eigener Domain

Dafür brauchst du ein Cloudflare-Konto und eine Domain, die dort verwaltet wird. Ersetze `chat.example.org` überall durch deine Adresse.

**1. Anmelden**

```sh
cloudflared tunnel login
```

Der Browser öffnet sich. Wähle dort deine Domain aus.

**2. Tunnel anlegen**

```sh
cloudflared tunnel create 1312chat
```

**3. Adresse mit dem Tunnel verbinden**

```sh
cloudflared tunnel route dns 1312chat chat.example.org
```

**4. Server starten**

```sh
APP_ORIGIN=https://chat.example.org npm start
```

**5. Tunnel starten**

In einem zweiten Terminal:

```sh
cloudflared tunnel run --url http://127.0.0.1:1312 1312chat
```

Danach ist der Chat unter `https://chat.example.org` erreichbar.

`cloudflared` legt Zugangsdaten in `~/.cloudflared` ab. Gib diese Dateien nicht weiter und nimm sie nicht in ein Repository auf.

## Wenn etwas nicht klappt

| Anzeige | Ursache |
|---|---|
| „Diese Serveradresse ist nicht freigegeben.“ | `APP_ORIGIN` fehlt oder weicht von der geöffneten Adresse ab. |
| „Die Anfrage stammt nicht aus dieser Anwendung.“ | `APP_ORIGIN` stimmt nicht genau, zum Beispiel wegen `http` statt `https`. |
| Fehler 502 von Cloudflare | Der Server läuft nicht oder benutzt einen anderen Port als `1312`. |
