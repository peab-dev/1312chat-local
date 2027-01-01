# Bedienung und Sicherheitsmodell im Detail

[Zurück zur README](../README.md)

## Bedienung

1. Gespräch erstellen und den Link privat weitergeben. Die Einladung lässt genau einen Beitritt zu; die andere Person klickt bewusst auf „Gespräch beitreten“.
2. Beide Browser handeln die Schlüssel automatisch aus und bestätigen gegenseitig deren Besitz. Anschließend sehen beide dieselben fünf verschiedenen Zufallszahlen zwischen 1 und 99. Vereinbart außerhalb des Chats eine davon, etwa telefonisch, und klickt beide darauf. Erst dann werden Verlauf und Schreibfeld freigegeben. Bei verschiedenen Zahlen erscheint eine neue Auswahl; beide müssen erneut wählen. Der Button „Infos“, im Gespräch das runde „i“, bündelt alle Zusatzinformationen in den Tabs „Chat“, „1-Time“ und „Technologie“. Im Tab „Chat“ steht unter „Mehr“ auch der lange Vergleichscode für eine zusätzliche freiwillige Prüfung. Die automatische Schlüsselbestätigung allein prüft keine persönliche Identität.
3. Nachrichten mit Enter oder „Verschlüsselt senden“ abschicken. Umschalt+Enter fügt einen Zeilenumbruch ein. Über das Smiley-Symbol lässt sich ein Emoji an der Cursorposition einfügen. Gesendete und empfangene Nachrichten erscheinen im gemeinsamen Verlauf. Ein unveränderter Entwurf wird nach erfolgreicher Verschlüsselung entfernt, auch wenn die anschließende Zustellung unklar bleibt. Kein automatischer erneuter Versand.
4. Das Auge ersetzt den Inhalt für beide durch acht Sterne oder blendet ihn wieder ein. Beide können eigene und empfangene Nachrichten für beide löschen. Der Server entfernt den verschlüsselten Inhalt. An derselben Stelle bleibt eine leere, gestrichelte Blase. Hat ein Browser die Nachricht schon angezeigt, behält er ihre Breite und Höhe. Für eine zuvor ungesehene Nachricht zeigt er einen Platzhalter in Standardgröße.
5. Der Verlauf wird bei bestehender Verbindung etwa alle zwei Sekunden abgeglichen. Ein offline befindliches Gerät übernimmt Löschungen beim Wiederverbinden. Tabwechsel oder das Lesen selbst löschen keine Nachrichten. Es gibt weder das frühere 30-Sekunden-Leselimit noch den 15-Minuten-Nachrichtenverfall.
6. Oben zählt eine kleine Anzeige mit blinkenden Sekunden die verbleibende Raumzeit herunter. Warteanimationen zeigen den ausstehenden Beitritt und die ausstehende Zahlenauswahl an. Bei aktivierter Einstellung für reduzierte Bewegung sind diese Anzeigen ruhig. Der Ablauf des Raums wird weiterhin vom Server durchgesetzt.
7. Das runde X oben rechts öffnet einen Countdown, der „6 sek“ anzeigt und 6,5 Sekunden bis zum Beenden lässt. Ab drei verbleibenden Sekunden blinken die Anzeige und „Sofort beenden“ einmal pro Sekunde. Bei reduzierter Bewegung bleiben sie statisch. „Chat erhalten“ oder Escape bricht den Countdown ab. Nach Ablauf werden beide Zugänge und der vollständige Verlauf entfernt. Beim Verlassen oder Neuladen versucht der Browser ebenfalls, den Raum zu beenden. Die Raumfrist beträgt eine Stunde ab Erstellung.

Maximal 256 nicht gelöschte Nachrichten pro Raum, 4.096 Verlaufseinträge einschließlich leerer Blasen und 4.000 Zeichen je Nachricht. Ein globales 64-MiB-Limit begrenzt den gespeicherten Ciphertext. Löschen gibt den Speicher für neue Inhalte wieder frei; die leere Blase bleibt bestehen. Schlüssel und Sitzungstoken werden nicht in Cookies, Local Storage, Session Storage, IndexedDB oder einer Service-Worker-Ablage gespeichert. Nur ein Klick auf DE oder EN legt die gewählte Sprache im Local Storage ab (Eintrag `sprache`); sie wird nicht an den Server übertragen. Ohne Auswahl ist die Website deutsch. Englisch erscheint, wenn die Zeitzone des Geräts außerhalb des deutschen Sprachraums liegt und der Browser nicht auf Deutsch eingestellt ist. Diese Prüfung läuft nur im Browser. Neuladen verliert den Zugang. Nur Text; keine Dateien, Gruppen, Push-Mitteilungen oder Suchfunktion.

## 1-Time-Message

Unter `/1time` lässt sich eine private Textnachricht mit einer Gültigkeit von 5 Minuten, 15 Minuten, 1 Stunde, 4 Stunden, 12 Stunden, 1 Tag oder 7 Tagen erstellen. Der 1-Time-Link enthält den Schlüssel im URL-Fragment. Der Browser verschlüsselt den Text vor dem Senden. Eine Vorschau oder der Aufruf des 1-Time-Links allein verbraucht die Nachricht noch nicht. Erst „Nachricht öffnen“ ruft den Inhalt einmalig ab.

Den Zerstörungslink behält die erstellende Person. Sein Aufruf löscht den Inhalt sofort, solange er nicht geöffnet wurde. Bis zum regulären Ablauf zeigt der 1-Time-Link dann „Dein Gesprächspartner hat die 1-Time-Message bereits zerstört.“ Der Server hält verschlüsselte Nachrichten und ihren Status nur im Arbeitsspeicher. Bei einem Serverneustart werden alle Links ungültig.

## Sicherheitsmodell und Grenzen

**Gelöschte Inhalte sind über die Anwendung nicht erneut abrufbar. Eine garantierte physische, unwiederbringliche Löschung auf allen beteiligten Geräten ist nicht möglich.**

- Der automatische Schlüsselaustausch verwendet HPKE mit X-Wing (X25519 + ML-KEM-768), HKDF-SHA256 und AES-256-GCM. Die HPKE-Exporter-Schnittstelle erzeugt getrennte, nicht exportierbar importierte AES-256-Schlüssel für beide Nachrichtenrichtungen, einen getrennten HMAC-SHA256-Schlüssel für die automatische Schlüsselbestätigung und einen 96-Bit-Vergleichscode. Der HPKE-Kontext ist an Protokollversion, Verfahren und Raum-ID gebunden. AES-256-GCM verschlüsselt und authentifiziert jeden Text mit frischer zufälliger 96-Bit-IV. Raum-ID, Empfängerrolle, Protokollversion und Nachrichten-ID werden als authentifizierte Zusatzdaten gebunden. Die verwendete Browser-Schnittstelle ist die [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API).
- Alle Nachrichten werden vor dem Verschlüsseln auf 16 KiB aufgefüllt. Das versteckt die genaue Textlänge, aber nicht Kommunikationszeitpunkte, Teilnehmeradressen und Anzahl der Anfragen.
- Einladungen in Protokollversion 2 enthalten ausschließlich Raum-ID, einmaliges Zugangstoken und den SHA-256-Prüfabdruck des öffentlichen X-Wing-Schlüssels. Es gibt keinen gemeinsamen Nachrichtenschlüssel im Link. Der Prüfabdruck wird vor dem Beitritt kontrolliert. Alte Einladungen mit einem enthaltenen Nachrichtenschlüssel werden abgewiesen; es gibt keinen Rückfall auf Version 1. Das URL-Fragment wird nicht in HTTP-Anfragen geschickt und sofort aus der aktuellen Adresszeile entfernt. Der Zugang bleibt trotzdem vertraulich: Einladungslinks können in Zwischenablagen, Messenger-Verläufen, Browser-Verlauf, Synchronisation, Erweiterungen oder früheren Speicherständen verbleiben.
- Der Server hält den verschlüsselten Verlauf in einer prozesslokalen Map. Berechtigungen sind getrennte zufällige 256-Bit-Token; der Server speichert ihre SHA-256-Hashes. Einladungs- und Sitzungstoken sind verschieden. Es gibt weder automatische Backups noch eine Datenbank. Ciphertext-Puffer werden beim Löschen, beim Ablauf des Raums und beim Beenden überschrieben; JavaScript-Strings und Netzwerkpuffer lassen sich dadurch nicht zuverlässig überschreiben.
- Beide authentifizierten Teilnehmer dürfen sämtliche Nachrichten desselben Raums löschen. Die Löschung ist synchron und wiederholbar, ohne den ursprünglichen Inhalt zurückzugeben. Auf dem Server bleiben nur Nachrichten-ID, Senderrolle und Löschkennzeichen zurück. Zeitstempel werden nicht gespeichert. Bereits verwendete Nachrichten-IDs können auch nach der Löschung nicht erneut eingespeist werden.
- Die Browser entfernen bei einer bestätigten Löschung Text und Löschknopf aus dem DOM. Ein lokal geführtes Set gelöschter IDs verhindert, dass eine verspätete Verlaufsantwort den Inhalt wieder einblendet. Der Verlauf wird nur bei Änderungen erneut übertragen. Bereits übertragene oder aufgezeichnete Kopien können dadurch nicht zurückgerufen werden; auch eine lokale Löschung auf einem offline befindlichen Gegenüber kann nicht erzwungen werden.
- Nachrichtentexte werden als Text, niemals als HTML, angezeigt. Strenge Content Security Policy, Origin-/Host-Prüfung, gleiche Herkunft, kein CORS, `no-store` (ausgenommen nur die öffentlichen Erklärvideos und ihre Vorschaubilder), `no-referrer` und gesperrte Einbettung in andere Websites für alle Seiten und Antworten (CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`). Mengen- und Größenlimits begrenzen die Speicherbelegung; dies ist kein umfassender Schutz vor gezielten Internetangriffen.
- Wer den Einladungslink zuerst benutzt, ist die zweite Person. Es gibt keine Konten, verifizierten Identitäten oder separate Authentifizierung. Der Link muss über einen vertrauenswürdigen Kanal übermittelt werden.
- Der Ersteller verwendet pro Raum ein neues kurzlebiges X-Wing-Schlüsselpaar. Der beitretende Browser kapselt ein eigenes frisches hybrides Geheimnis ein. Beide leiten daraus dieselben Sitzungsschlüssel ab und prüfen rollen- und raumgebundene HMAC-Bestätigungen. Der Ersteller verwirft danach seine Referenz auf den privaten Angebotsschlüssel. Das verhindert nicht zuverlässig dessen physische Wiederherstellung aus JavaScript-Speicherresten.
- **Keine Double/Triple Ratchet und kein Signal-Protokoll:** Die Nachrichtenschlüssel werden nicht nach jeder Nachricht gewechselt. Ein später bekannt gewordener Einladungslink allein reicht nicht zum Entschlüsseln aufgezeichneter Nachrichten. Eine Kompromittierung der laufenden Sitzungsschlüssel kann dagegen alle damit aufgezeichneten Nachrichten offenlegen. Noch sichtbarer Klartext im Verlauf bleibt bei einem Geräteangriff ebenfalls lesbar.
- Die Zahlenauswahl ist eine zusätzliche Zustimmungshürde, keine starke Authentifizierung: Bei fünf Möglichkeiten ist eine zufällige Übereinstimmung mit 20 % Wahrscheinlichkeit möglich. Der Server erzwingt vor dem Nachrichtenversand zwei gleiche, an Raum, Auswahlrunde und Zahlenliste gebundene HMAC-Werte. Die gewählte Zahl selbst wird nicht übertragen. Die andere Person erhält vor ihrer eigenen Auswahl weder die Zahl noch den Vergleichswert. Eine Auswahl ist pro Runde fest; bei einer Abweichung wird die Runde mit fünf neuen Zufallszahlen erneuert. Veraltete Anfragen können die neue Runde nicht freigeben.
- Der freiwillige Vergleichscode ist kein Pflichtschritt. Ohne Abgleich über einen unabhängigen Kanal gibt es keine verifizierte persönliche Identität. Ein gestohlener Einladungslink kann weiterhin zum vorzeitigen Beitritt missbraucht werden. Ein manipulierter Server kann den Austausch stören oder versuchen, sich als Teilnehmer auszugeben; besonders bei manipuliertem ausgeliefertem JavaScript sind die Schlüssel gefährdet.
- Screenshots, Kopieren/Abschreiben, Browser-Erweiterungen, Entwicklertools, manipulierte Browser/Server, TLS-Vermittler mit verändertem Anwendungscode, System-Swap, Ruhezustandsabbilder, Absturzberichte und forensische Speicherreste sind nicht verhindert. Die andere Person kann Inhalte behalten.

Die Anwendung ist ein funktionsfähiger Prototyp, kein unabhängig auditiertes Sicherheitsprodukt. Für besonders schützenswerte Kommunikation eine etablierte, unabhängig geprüfte Lösung verwenden.

## Kryptobibliotheken und Protokoll

Der Browser verwendet das lokal erzeugte Bundle `public/vendor/hpke.js`, gebaut aus den fest angehefteten Paketen `@hpke/core@1.10.1` und `@hpke/hybridkem-x-wing@0.7.1` sowie den im Lockfile fixierten Abhängigkeiten. Das Bundle enthält die HPKE-/X-Wing-/ML-KEM-Implementierung und die zugehörigen Lizenzhinweise. HPKE basiert auf [RFC 9180](https://www.rfc-editor.org/rfc/rfc9180.html); die X-Wing-Erweiterung orientiert sich an dem von der Bibliothek dokumentierten [X-Wing-Entwurf](https://www.ietf.org/archive/id/draft-connolly-cfrg-xwing-kem-06.html). Diese Integration ist kein unabhängig auditiertes Gesamtprotokoll und keine FIPS-Zertifizierung.

Nach bewusstem Ändern von Kryptopaketen das Browserbundle neu bauen und prüfen:

```sh
npm ci
npm run build:crypto
npm run check
npm test
npm run test:browser
```

Der Server vermittelt nur öffentliche Schlüssel, KEM-Kapselung und Bestätigungswerte. Private Schlüssel und die abgeleiteten Sitzungsschlüssel werden nicht an ihn übertragen. Der Prüfabdruck im vertraulich übermittelten Link bindet das angebotene öffentliche Schlüsselmaterial. Die automatische Bestätigung schützt gegen inkonsistente Schlüssel, ersetzt jedoch keinen persönlichen Codevergleich.

Nach Änderungen am Serverprotokoll oder an der Zahlenauswahl den laufenden Server neu starten und neue Einladungen erzeugen. Bestehende Prozesse übernehmen keine Änderungen am Serverprotokoll.

## Prüfen

Die Anwendung benötigt keine Paketinstallation zum Start. Nur die Browserprüfungen verwenden Playwright als Entwicklungsabhängigkeit:

```sh
npm ci
npm run check
npm test
npm run test:browser
```

Ist Google Chrome auf dem Mac installiert, verwendet der Browserlauf es. Sonst einmal `npx playwright install chromium` ausführen.

Die automatisierten Sicherheitsprüfungen testen den hybriden Schlüsselaustausch, Richtungstrennung, Schlüsselbestätigung, falsche Prüfabdrücke, manipulierte Kapselungen, Raum-/Rollenbindung, Ablehnung alter Einladungen, Kompatibilität des Browserbundles mit der angehefteten Bibliothek, Verschlüsselung und Manipulationserkennung, zufällige IVs, konstante Paketgröße, einmalige Einladungen, Zugriffstrennung, wiederholt abrufbaren Verlauf, beidseitiges Löschen eigener und empfangener Nachrichten, gleichzeitige Löschungen, inhaltsfreie Platzhalter, Replay-Abwehr, Raumfrist, Beenden, Größenlimits, Origin-/Host-Prüfungen und Sicherheitsheader. Der Browserlauf prüft den automatischen Schlüsselaustausch ohne lange Code-Bestätigung, fünf Zahlen von 1 bis 99, gesperrtes Schreiben vor der gemeinsamen Auswahl, neue Runden bei abweichenden Zahlen, den Abbruch bei manipulierten Schlüsseln/Bestätigungen, die Ablehnung alter Serverantworten und den Ablauf in getrennten Browserkontexten einschließlich beidseitigem Löschen, leeren gestrichelten Blasen ohne Metadaten, verspäteten Verlaufsantworten, Abgleich nach einer Offlinephase, Text-statt-HTML-Darstellung, erhaltenem Verlauf nach Tabwechsel und mobiler Breite. Außerdem prüft der Browserlauf Warteanimationen, den Countdown, das Infos-Modal einschließlich Tabwechsel, Fokusführung, Escape und Klick auf den Hintergrund sowie die Bereinigung beim Beenden. Ein Browserlauf ersetzt kein Sicherheits-Audit.

Optional dieselbe Browserprüfung gegen einen selbst gestarteten, ausschließlich zum Testen verwendeten Internetserver:

```sh
CHAT_TEST_ORIGIN=https://chat.example.org npm run test:browser
```

Dabei werden nur erzeugte Testnachrichten gesendet und alle Testgespräche anschließend beendet. Screenshots der Startseite und des Verlaufs mit ausschließlich gelöschten Blasen liegen unter `.runtime/`, ohne Einladungslinks oder Nachrichtentexte.
