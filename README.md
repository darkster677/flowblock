# FlowBlock (persönliche Version)

Elastische Tagesplanung mit Plan-B-Button. Läuft als Web-App (PWA) und lässt sich auf Android
wie eine normale App installieren. Kein Konto, kein Abo, kein Server: alle Daten bleiben auf deinem Handy.

## Auf dem Handy installieren

Eine PWA muss einmal über eine https-Adresse geladen werden. Der einfachste Weg:

### Variante A: GitHub Pages (kostenlos, dauerhaft)
1. Auf github.com ein Konto anlegen und ein neues **öffentliches** Repository erstellen (z. B. `flowblock`).
2. „Add file → Upload files“: den Inhalt dieses Ordners hochladen (alle Dateien, nicht den Ordner selbst).
3. Settings → Pages → Source: „Deploy from a branch“, Branch `main`, Ordner `/ (root)` → Save.
4. Nach ca. 1 Minute ist die App unter `https://DEINNAME.github.io/flowblock/` erreichbar.
   Öffentlich ist nur der Programmcode. Deine Aufgaben und Termine landen nie dort.

### Variante B: Netlify Drop
Auf app.netlify.com/drop den entpackten Ordner ins Fenster ziehen. Du bekommst sofort eine https-Adresse.
(Mit Konto bleibt sie dauerhaft bestehen.)

### Dann in Android
1. Adresse in **Chrome** öffnen.
2. Menü (⋮) → „Zum Startbildschirm hinzufügen“ bzw. „App installieren“.
3. Fertig: FlowBlock startet jetzt als eigene App ohne Browserleiste und funktioniert auch offline.

## Kalender verknüpfen (ein Kalender)

### Google Kalender (empfohlen, deckt auch den Android-Kalender ab)
Die App liest deinen Kalender nur (Leserechte) und lädt die Termine der nächsten ca. 6 Monate.
Einmalige Einrichtung, ca. 5 Minuten, kostenlos:
1. console.cloud.google.com öffnen, neues Projekt anlegen.
2. „APIs & Dienste“ → **Google Calendar API** aktivieren.
3. OAuth-Zustimmungsbildschirm einrichten (Nutzertyp „Extern“, Status „Test“) und dein eigenes
   Google-Konto als **Testnutzer** eintragen. Veröffentlichen musst du nichts.
4. „Anmeldedaten“ → OAuth-Client-ID erstellen, Typ „Webanwendung“. Bei „Autorisierte JavaScript-Quellen“
   die Adresse deiner App eintragen, z. B. `https://DEINNAME.github.io` (nur Domain, ohne Pfad).
5. Client-ID kopieren, in FlowBlock ⚙ einfügen und „Mit Google verbinden / synchronisieren“ tippen.
   Danach genügt das ↻ oben rechts.

Hinweise: Google fragt bei jeder Synchronisation kurz in einem Fenster nach (in der App wird das
Zugriffstoken nur im Speicher gehalten). Beim ersten Mal erscheint der Hinweis „Nicht verifizierte App“.
Das ist bei einer eigenen App im Testmodus normal. Ganztägige Termine und Termine mit „Frei“ werden ignoriert.
Der Android-Kalender ist abgedeckt, sofern er mit diesem Google-Konto synchronisiert ist. Kalender anderer
Anbieter (z. B. nur lokal auf dem Gerät) kann eine Web-App nicht lesen.

### Alternativ: .ics-Datei
⚙ → „Kalenderdatei wählen“. Exportierbar aus Google Kalender, Outlook und Apple Kalender.
Serientermine sowie verschobene und gelöschte Einzeltermine werden berücksichtigt.

## Bedienung
- Oben die Wochenleiste: Tag antippen, mit ‹ › die Woche wechseln.
- **＋** neue Aufgabe: Dauer, Energiebedarf, Ort, Priorität, Tag.
- **↻ Tag neu sortieren** (Plan-B): Hohe Priorität bleibt heute, der Rest rückt in freie Zeit der nächsten Arbeitstage.
- **☀ Fokus**: bis zu zwei Kernprioritäten für heute. **🌙 Abend**: Rückblick und „Rest auf morgen“.
- ▶ bei Fokus-Aufgaben startet einen Timer, der den Bildschirm wach hält.
- Offene Aufgaben vergangener Tage rutschen still auf heute, ohne Überfällig-Zähler.

## Grenzen dieser Version
- Der Kalender wird per Tipp auf ↻ synchronisiert, nicht automatisch im Hintergrund.
- „Nicht stören“ kann eine Web-App nicht selbst schalten. Der Fokus-Timer erinnert dich daran.
- Keine Push-Erinnerungen und keine wiederkehrenden Routine-Anker.
- Browserdaten löschen = Daten weg. Darum ⚙ → „Sichern“ ab und zu nutzen.

## Dateien
`index.html`, `style.css`, `app.js` (Oberfläche), `core.js` (Planer + .ics-Import), `sw.js` (Offline),
`manifest.webmanifest` und Icons.
