<p align="center">
  <a href="https://1312chat.org"><img src="docs/bilder/logo.png" width="640" alt="1312chat: So sicher wie ein 4-Augen-Gespräch."></a>
</p>

<p align="center">
  Verschlüsselte 1:1-Gespräche und Nachrichten, die sich genau einmal öffnen lassen.<br>
  Ohne Konto, ohne Datenbank, ohne Installation.
</p>

<p align="center"><a href="https://1312chat.org"><strong>1312chat.org öffnen</strong></a></p>

<p align="center">🇩🇪 Deutsch &nbsp;|&nbsp; <a href="#english">🇬🇧 English version</a></p>

![Startseite mit der Auswahl zwischen Chat und 1-Time](docs/bilder/auswahl.png)

| | Chat | 1-Time |
|---|---|---|
| **Wofür** | Gespräch zu zweit | Eine einzelne Nachricht |
| **Zugang** | Einladungslink für genau einen Beitritt | 1-Time-Link, einmal lesbar |
| **Dauer** | Höchstens 1 Stunde | 5 Minuten bis 7 Tage, Standard 1 Tag |
| **Danach** | Verlauf vom Server entfernt | Beim Öffnen vom Server gelöscht |

> [!WARNING]
> 1312chat ist ein funktionsfähiger Prototyp ohne unabhängige Sicherheitsprüfung. Für besonders schützenswerte Kommunikation eignet sich eine etablierte, geprüfte Lösung besser.

## Chat

1. Gespräch starten und den Einladungslink privat weitergeben.
2. Außerhalb des Chats eine der fünf Zahlen vereinbaren. Beide tippen auf dieselbe.
3. Schreiben. Jede Person kann Nachrichten für beide ausblenden oder löschen.
4. Beenden. Der Verlauf verschwindet für beide, spätestens nach 1 Stunde.

![Ein Gespräch mit Beispielnachrichten](docs/bilder/chat.png)

| Auswahl | Gemeinsame Zahl | Gespräch |
|:---:|:---:|:---:|
| <img src="docs/bilder/auswahl-mobil.png" width="240" alt="Auswahl am Handy"> | <img src="docs/bilder/zahlen-mobil.png" width="240" alt="Fünf Zahlen zur Auswahl am Handy"> | <img src="docs/bilder/chat-mobil.png" width="240" alt="Gespräch am Handy"> |

## 1-Time-Message

Nachricht schreiben, Gültigkeit wählen und den 1-Time-Link privat verschicken. Erst „Nachricht öffnen“ ruft den Inhalt ab und löscht ihn vom Server. Eine Linkvorschau im Messenger zählt nicht als Öffnen. Mit dem Zerstörungslink lässt sich eine ungelesene Nachricht vorzeitig löschen.

| Schreiben | Links kopieren | Einmal lesen |
|:---:|:---:|:---:|
| <img src="docs/bilder/1time-schreiben.png" width="240" alt="1-Time-Message schreiben"> | <img src="docs/bilder/1time-links.png" width="240" alt="1-Time-Link und Zerstörungslink kopieren"> | <img src="docs/bilder/1time-lesen.png" width="240" alt="Geöffnete 1-Time-Message"> |

## Verschlüsselung

- **Nachrichten:** AES-256-GCM, verschlüsselt im Browser vor dem Senden.
- **Schlüsselaustausch im Chat:** HPKE mit X-Wing, einer Kombination aus X25519 und dem Post-Quanten-Verfahren ML-KEM-768. Der Einladungslink enthält keinen Nachrichtenschlüssel.
- **1-Time:** Der Schlüssel steckt im Fragment des 1-Time-Links. Der Browser überträgt ihn nicht an den Server.
- **Speicherung:** Der Server hält nur verschlüsselte Inhalte, ausschließlich im Arbeitsspeicher. Ein Neustart beendet alle Chats und macht 1-Time-Links ungültig.

**Grenzen:** Dein Gegenüber kann Inhalte kopieren oder abfotografieren. Server und Transportanbieter sehen Verbindungsdaten wie IP-Adressen und Zeitpunkte. Wer den ausgelieferten Programmcode verändert, könnte Schlüssel auslesen.

Alle Einzelheiten stehen in [Bedienung und Sicherheitsmodell](docs/SICHERHEIT.md).

## Schnellstart

Zum Schreiben musst du nichts installieren: [1312chat.org](https://1312chat.org) öffnen genügt.

Für einen eigenen Server brauchst du nur [Node.js](https://nodejs.org) ab Version 22. `npm install` ist dafür nicht nötig.

```sh
git clone https://github.com/peab-dev/1312chat-local.git
cd 1312chat-local
npm start
```

Danach <http://127.0.0.1:1312> öffnen. Der Server läuft nur lokal: Links funktionieren in Browsern auf demselben Rechner. Zum Ausprobieren öffnest du den Einladungslink einfach in einem zweiten Fenster.

**Mit einem zweiten Gerät:** Dafür braucht der Server eine öffentliche HTTPS-Adresse. Wie du sie selbst einrichtest, beschreibt [Schritt für Schritt: Cloudflare Tunnel](docs/CLOUDFLARE-TUNNEL.md). Das ist optional und kein Teil des Programms.

## Entwickeln und prüfen

```sh
npm ci
npm run check
npm test
npm run test:browser
```

Die Browsertests verwenden Playwright. Die Oberfläche liegt als HTML, CSS und JavaScript ohne Build-Schritt in `public/`.

| Pfad | Inhalt |
|---|---|
| `server.mjs` | Webserver, Räume und 1-Time-Messages |
| `public/` | Oberfläche und Verschlüsselung im Browser |
| `public/vendor/` | Gebündelte HPKE-Bibliothek mit Lizenzhinweisen |
| `test/` | Sicherheits-, Protokoll- und Browsertests |

Sicherheitslücken bitte vertraulich melden, siehe [SECURITY.md](SECURITY.md).

## Lizenz

[MIT](LICENSE). Die mitgelieferten Kryptobibliotheken stehen unter ihren eigenen Lizenzen, siehe [Lizenzhinweise](public/vendor/hpke.js.LEGAL.txt).

---

## English

<p><a href="#readme">🇩🇪 Zur deutschen Fassung</a></p>

Encrypted one-to-one chats and messages that can be opened exactly once. No account, no database, nothing to install. The interface and the detailed documentation are in German.

| | Chat | 1-Time |
|---|---|---|
| **Purpose** | A conversation between two people | A single message |
| **Access** | Invitation link that admits one person | 1-Time link, readable once |
| **Duration** | 1 hour at most | 5 minutes to 7 days, 1 day by default |
| **Afterwards** | History removed from the server | Deleted from the server when opened |

> [!WARNING]
> 1312chat is a working prototype that has not been independently audited. For highly sensitive communication, use an established, audited solution.

### How a chat works

1. Start a conversation and share the invitation link privately.
2. Agree on one of the five numbers outside the chat. Both of you tap the same one.
3. Write. Either person can hide or delete messages for both.
4. End the chat. The history disappears for both, after 1 hour at the latest.

### How a 1-Time message works

Write a message, choose how long it stays valid and send the 1-Time link privately. Only the “Nachricht öffnen” (open message) button retrieves the content and deletes it from the server. A link preview in a messenger does not count as opening. The destroy link deletes an unread message early.

### Encryption

- **Messages:** AES-256-GCM, encrypted in the browser before sending.
- **Key exchange in chats:** HPKE with X-Wing, which combines X25519 with the post-quantum algorithm ML-KEM-768. The invitation link contains no message key.
- **1-Time:** The key is part of the 1-Time link’s fragment. The browser does not send it to the server.
- **Storage:** The server only holds encrypted content, and only in memory. A restart ends all chats and invalidates 1-Time links.

**Limits:** The other person can copy or photograph what they see. The server and network providers see connection data such as IP addresses and times. Anyone who can alter the delivered code could read keys.

More detail (in German): [usage and security model](docs/SICHERHEIT.md).

### Quick start

To write, you do not need to install anything: just open [1312chat.org](https://1312chat.org).

To run your own server, you only need [Node.js](https://nodejs.org) 22 or later. `npm install` is not required.

```sh
git clone https://github.com/peab-dev/1312chat-local.git
cd 1312chat-local
npm start
```

Then open <http://127.0.0.1:1312>. The server runs locally only: links work in browsers on the same computer. To try it out, open the invitation link in a second window.

**With a second device:** The server then needs a public HTTPS address. The [Cloudflare Tunnel guide](docs/CLOUDFLARE-TUNNEL.md) (in German) explains step by step how to set one up. This is optional and not part of the program.

### Development and tests

```sh
npm ci
npm run check
npm test
npm run test:browser
```

The browser tests use Playwright. The interface in `public/` is plain HTML, CSS and JavaScript without a build step.

Please report vulnerabilities privately through the repository’s **Security** tab, see [SECURITY.md](SECURITY.md) (in German).

### License

[MIT](LICENSE). The bundled cryptography libraries have their own licenses, see the [license notices](public/vendor/hpke.js.LEGAL.txt).
