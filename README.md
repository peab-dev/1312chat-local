<p align="center">
  <a href="https://1312chat.org"><img src="docs/bilder/logo.png" width="560" alt="1312chat: So sicher wie ein 4-Augen-Gespräch."></a>
</p>

<p align="center"><a href="https://1312chat.org"><strong>1312chat.org öffnen / open</strong></a></p>

<h3 align="center">🇩🇪 So funktioniert 1312chat</h3>

https://github.com/user-attachments/assets/ab342c96-0d04-4448-b917-c6c9e54db690

<p align="center"><a href="#so-gehts">Kurz erklärt</a> · <a href="docs/bilder/erklaervideo.mp4">Videodatei</a></p>

<h3 align="center">🇬🇧 How 1312chat works</h3>

https://github.com/user-attachments/assets/aaaf5e72-256d-43be-b6d5-88fd4c4548eb

<p align="center"><a href="#english">In short</a> · <a href="docs/bilder/erklaervideo-en.mp4">Video file</a></p>

## So geht’s

Verschlüsselt zu zweit chatten oder eine Nachricht schicken, die sich genau einmal öffnen lässt. Ohne Konto, ohne Datenbank, ohne Installation. Auf Deutsch und Englisch.

**Chat:** Starte ein Gespräch und schick den Einladungslink privat weiter. Tippt beide auf dieselbe vereinbarte Zahl und schreibt los. Nach dem Beenden, spätestens nach 1 Stunde, ist der Verlauf vom Server gelöscht.

**1-Time:** Schreib eine Nachricht und schick den 1-Time-Link privat weiter. Beim Öffnen wird sie vom Server gelöscht, ungelesen nach 5 Minuten bis 7 Tagen.

## Sicherheit

- Dein Browser verschlüsselt jede Nachricht vor dem Senden mit AES-256-GCM. Der Server sieht den Text nie.
- Im Chat entstehen die Schlüssel mit X-Wing (X25519 und ML-KEM-768), das auch Angriffen mit Quantencomputern standhalten soll.
- Der Server hält verschlüsselte Inhalte nur im Arbeitsspeicher.

> [!WARNING]
> 1312chat ist ein Prototyp ohne unabhängige Sicherheitsprüfung. Dein Gegenüber kann Inhalte kopieren, und der Server sieht Verbindungsdaten wie IP-Adressen. Nutze für besonders schützenswerte Kommunikation eine geprüfte Lösung.

Mehr dazu: [Bedienung und Sicherheitsmodell](docs/SICHERHEIT.md) · [Sicherheitslücke melden](SECURITY.md)

## Selbst starten

Du brauchst nur [Node.js](https://nodejs.org) ab Version 22:

```sh
git clone https://github.com/peab-dev/1312chat-local.git
cd 1312chat-local
npm start
```

Öffne dann <http://127.0.0.1:1312>. Die Links funktionieren nur auf diesem Rechner. Für andere Geräte brauchst du eine HTTPS-Adresse, zum Beispiel über einen [Cloudflare Tunnel](docs/CLOUDFLARE-TUNNEL.md).

Tests: `npm ci`, dann `npm test` und `npm run test:browser`.

## Lizenz

[MIT](LICENSE). Für die mitgelieferten Kryptobibliotheken gelten [eigene Lizenzen](public/vendor/hpke.js.LEGAL.txt).

---

## English

Chat in private with one other person, or send a message that can be opened exactly once. Encrypted, with no account, no database and nothing to install. Open [1312chat.org](https://1312chat.org) and switch between DE and EN at the top.

**Chat:** Start a conversation and share the invitation link privately. Both tap the number you agreed on, then write. Once the chat ends, after 1 hour at the latest, the history is deleted from the server.

**1-Time:** Write a message and share the 1-Time link privately. Opening it deletes it from the server; unread messages expire after 5 minutes to 7 days.

**Security:** Your browser encrypts every message with AES-256-GCM before sending, so the server never sees the text. Chat keys are created with X-Wing (X25519 and ML-KEM-768), which is designed to resist quantum computers too. The server keeps encrypted content in memory only.

> [!WARNING]
> 1312chat is a prototype without an independent security audit. The other person can copy what they see, and the server sees connection data such as IP addresses. Use an audited solution for highly sensitive communication.

**Run it yourself:** With [Node.js](https://nodejs.org) 22 or later, run the three commands [above](#selbst-starten) and open <http://127.0.0.1:1312>. Links only work on that computer; other devices need an HTTPS address, for example through a [Cloudflare Tunnel](docs/CLOUDFLARE-TUNNEL.md) (guide in German).

Licensed under [MIT](LICENSE). More details, in German: [usage and security model](docs/SICHERHEIT.md), [reporting vulnerabilities](SECURITY.md).
