# Handbuch: Super-Admin Bereich

Willkommen im Super-Admin Handbuch. Dieser Bereich ist exklusiv für Hauptadministratoren gedacht und bietet zentrale Werkzeuge zur Verwaltung aller angeschlossenen Vereine (Mandanten).

## Der Reiter "Allgemein"
Hier findest du alle im System registrierten Vereine in einer übersichtlichen Liste.
- Du kannst auf einen Blick sehen, wie viele aktive Benutzer oder Administratoren ein Verein hat.
- Direkt unter jeder **Vereins-ID** steht platzsparend die erwartete **Live-URL** beim Netlify-Hosting ohne Umleitung (z. B. `freiplatz.netlify.app/sv-neuhausen`). Mit dem kleinen Kopier-Symbol daneben übernimmst du die vollständige Adresse direkt in die Zwischenablage.
- Das **Link-Symbol** in der Spalte *Aktionen* öffnet immer exakt diesen Verein (auch dann, wenn ein Benutzer bei mehreren Vereinen angemeldet ist). Hat das aktuelle Konto keinen Zugang zu diesem Verein, erscheint dort sauber die Anmeldeseite dieses Vereins — die Anmeldung im anderen Tab bleibt erhalten.
- Über das Sperrschloss-Symbol in der Spalte "Aktionen" kannst du einen Verein sofort **sperren** (niemand aus diesem Verein kann sich dann noch einloggen) oder wieder **entsperren**.
- Ebenso kannst du über das Mülleimer-Symbol einen Verein in den Papierkorb verschieben (Soft-Delete).

### Firebase-Kontingent (Speicherplatz & Tageszugriffe)
- Die Box **Firebase-Kontingent** liest den zuletzt gespeicherten Stand direkt aus Firestore — sie funktioniert deshalb auch beim Hosting auf **Netlify** ohne eigenen Server.
- Mit **„Sofort abrufen“** werden Anzahl der Dokumente und geschätzter Speicherplatz live neu gezählt. Im Ausklappmenü **Details** siehst du die Aufschlüsselung nach einzelnen Sammlungen.
- Die offiziellen Tageszähler für Lese-, Schreib- und Löschzugriffe kannst du nicht direkt aus dem Browser abfragen; über **„In Firebase Console öffnen“** landest du mit einem Klick bei den exakten Live-Zahlen.

## Der Reiter "Zugangsdaten"
In diesem Bereich verwaltest du die Administratoren jedes einzelnen Vereins.
- Wähle links in der Liste den gewünschten Verein aus.
- Rechts werden dir dann alle Administratoren für diesen Verein angezeigt.
- Du kannst neue Administratoren anlegen (mit Login-Namen und einem Erstlogin-Passwort) oder bestehenden Administratoren die Rechte entziehen.
- **NEU: Proxy-Funktion (Handeln als):** Beim initialen System-Admin eines Mandanten gibt es nun einen Button "Handeln als". Klickst du darauf, meldest du dich als dieser Administrator direkt im Mandanten-Modus an. So kannst du Einstellungen im Verein direkt aus Sicht des Admins prüfen. Über einen roten Button oben auf der Seite kannst du jederzeit mit einem Klick in deine Super-Admin-Ansicht zurückkehren.
- *Hinweis: Der initiale System-Admin kann nicht gelöscht werden, um zu garantieren, dass es immer mindestens einen Verantwortlichen gibt.*

## Der Reiter "Backup"
Sollte es einmal zu Problemen kommen (z.B. versehentlich gelöschte Buchungen), kann hier der Zustand eines Vereins wiederhergestellt werden.
- Wähle wie gewohnt links den betreffenden Verein aus.
- Das System erstellt im Hintergrund automatisch vollständige Sicherungen (Backups).
- Du kannst jederzeit manuell eine Sicherung erstellen oder eine ältere Sicherung per Knopfdruck wiederherstellen ("Rollback"). 

## Der Reiter "Papierkorb"
Hier landen Vereine, die du gelöscht hast.
- Sie bleiben dort für 30 Tage als Sicherheitsnetz liegen.
- Innerhalb dieser 30 Tage kannst du sie mit einem Klick vollständig wiederherstellen.
- Nach Ablauf der Frist werden sie automatisch und für immer aus dem System entfernt.

## Sicherheitshinweis zu Passwörtern & Bestätigungen
- Wenn du für ein Konto ein neues Passwort vergibst oder zurücksetzt, wird es direkt serverseitig verschlüsselt und niemals im Klartext in der Datenbank oder im Browser-Speicher abgelegt.
- Kritische Aktionen (wie das Ändern einer Vereins-ID oder das Überschreiben eines Vereins) öffnen ein einheitliches Bestätigungsfenster direkt innerhalb der Oberfläche.

## Anmeldung als Super-Admin einrichten
Aus Sicherheitsgründen steht das Super-Admin-Passwort **niemals** im Quellcode – weder im Klartext noch als gespeicherter Hash. Die Anmeldung wird direkt über Firebase Authentication geprüft.
- **Umgebungsvariablen (Server):** Trage in den Einstellungen unter *Environment Variables / Secrets* die Werte `SERVER_SUPERADMIN_EMAIL` (z. B. `superadmin@system.local`) und `SERVER_SUPERADMIN_PASSWORD` (dein gewähltes Passwort) ein.
- **Firebase-Benutzerkonto:** Prüfe in der Firebase Console unter *Authentication → Users*, dass das Konto `superadmin@system.local` vorhanden ist und dasselbe Passwort besitzt. Bei Bedarf kannst du es dort direkt neu setzen.
- **Tipp:** Wähle für den Live-Betrieb ein langes, sicheres Passwort. Nach der Anmeldung kannst du im Reiter [Zugangsdaten](#der-reiter-zugangsdaten) weitere Vereins-Administratoren verwalten.
- **Zu viele Versuche:** Nach mehreren fehlgeschlagenen Anmeldungen pausiert Firebase das Konto automatisch für einige Minuten. In diesem Fall erscheint eine entsprechende Meldung – warte kurz und melde dich danach einmalig mit den korrekten Daten an.

## Dubletten-Prävention & Rohdaten-Scanner
Um doppelte Konten und Anmeldekonflikte dauerhaft zu verhindern, gilt ab sofort: **Jeder Benutzername ist über alle Vereine hinweg genau einmal vergeben.** Eine Person kann mit genau einem Konto Mitglied in beliebig vielen Vereinen sein.

### 1. Einheitliche Übersicht statt getrennter Unterseiten
Im Bereich **Doppelte Konten & Aufräumen** siehst du ab sofort **alle Prüfungen auf einen Blick** – du musst nicht mehr zwischen verschiedenen Unterseiten wechseln:
- Oben findest du zwei klar getrennte Schaltflächen mit kurzer Erklärung direkt darunter:
  - **„Login-Namen abgleichen“:** Erstellt nur eine sichere *Vorschau*, ob jeder Login-Name eindeutig vergeben ist — es wird noch nichts verändert.
  - **„Alle Konten durchsuchen“:** Sucht tief in allen gespeicherten Konten nach versteckten Altkonten, Konflikten und verwaisten Einträgen.
- Direkt darunter liegen **sechs anklickbare Filter-Kacheln** jeweils mit kurzer Erklärzeile (*Alle Probleme*, *Gleicher Login-Name*, *Ähnliche Personen*, *Problem beim Login*, *Fehlerhafte Verweise*, *Alte Übergangskonten*). Ein Klick filtert die Liste sofort nach genau dieser Kategorie.
- Über die **Suchzeile** findest du gezielt einzelne Namen, Benutzernamen, E-Mail-Adressen oder Vereine. Bei ähnlichen Personen stehen zusätzlich die Filter für Relevanz, Typ sowie **„Alle ähnlichen markieren“** und **„Markierte zusammenlegen“** direkt bereit.

### 2. Kompakte, aufklappbare Zeilen (weniger Scrollen)
Jedes Problem erscheint zuerst als **eine kompakte Zeile** mit Name, Kategorie, Anzahl der betroffenen Einträge und direktem Aktionsknopf:
- **„Prüfen & zusammenlegen“:** Öffnet die Vorschau bzw. legt doppelte Konten sicher zu einem Hauptkonto zusammen.
- **„Keine Dublette“:** Merkt sich bei ähnlichen Personen, dass es sich um zwei verschiedene Menschen handelt.
- **„Hinweis abhaken“:** Schließt eine Login-Meldung, **ohne** ein Konto zu verändern.
- **„Rest-Eintrag löschen“ / „Hilfskonto löschen“:** Entfernt gezielt eine verwaiste Mitgliedschaft ohne Konto bzw. ein altes Übergangskonto.
- Klicke auf eine Zeile (oder auf **„Alle aufklappen“**), um Details in einer platzsparenden, **scrollbaren Tabelle** zu öffnen.

### 3. Sicher zusammenlegen (mit kompakter Vorschau)
Klicke bei einer doppelten Gruppe auf **„Prüfen & zusammenlegen“**. Im Vorschau-Fenster wählst du per Auswahlpunkt genau das **Hauptkonto**, das bestehen bleibt. Erst nach Klick auf **„Zusammenlegen & aufräumen“** werden Vereine, Rollen, Buchungen, Arbeitseinsätze und Ligaspiele übertragen, der Login-Name fest verknüpft, offene Hinweise abgehakt und alte Einträge entfernt.

### 4. Login-Namen abgleichen & fest speichern
Über **„Login-Namen abgleichen“** siehst du eine Vorschau, wie viele eindeutige Login-Namen neu gespeichert oder korrigiert werden können. Erst mit **„Eindeutige Namen fest speichern“** wird die Zuordnung übernommen; doppelte Namen werden bewusst übersprungen, bis du sie manuell zusammengelegt hast.

### 5. Konflikte beim Anlegen neuer Benutzer
Wenn du oder ein Vereins-Administrator einen Benutzernamen vergibst, der schon existiert (auch versteckt als Altkonto oder in einem anderen Verein), erscheint ein klares Warnfenster statt einer stillen Neuanlage oder Nummerierung (wie `name2`). Dort kannst du das bestehende Konto direkt übernehmen oder direkt **„Im Scanner prüfen“** öffnen. Hinweise für Vereins-Administratoren findest du in der [Hilfe-Seite](./help-seite.md#eindeutige-benutzernamen--schutz-vor-doppelkonten).

## Der Reiter "Optionen" — E-Mail-Service global steuern
Im Reiter **Optionen** findest du zentrale Schalter, die sofort für **alle Vereine** gleichzeitig gelten.

- **E-Mail-Service global für alle Vereine aktivieren:** Entfernst du hier den Haken, werden systemweit **keine E-Mails** über den externen Versanddienst (Resend) verschickt — auch dann nicht, wenn kein API-Schlüssel hinterlegt ist oder er abgelaufen ist.
- **Keine Daten gehen verloren:** Alle Vorlagen, Benachrichtigungsregeln und persönlichen Wünsche der Mitglieder in den einzelnen Vereinen bleiben gespeichert. Vereins-Administratoren sehen im Bereich *Benachrichtigungen* lediglich einen gelben Hinweis, dass der Versand global abgeschaltet ist.
- **Unterschied zum Vereins-Schalter:** Jeder Verein hat weiterhin seinen eigenen Not-Aus-Schalter für seinen Verein. Der Schalter im Super-Admin-Menü steht darüber und gilt für das ganze System.
- **Optionaler E-Mail-API-Schlüssel:** `RESEND_API_KEY` wird bewusst nicht in `.env.example` abgefragt, damit beim Start kein Pflicht-Eingabefeld erscheint. Ohne Schlüssel läuft die App fehlerfrei im Simulationsmodus (oder mit global abgeschaltetem E-Mail-Service); für echten Versand im Live-Betrieb kann der Schlüssel jederzeit optional in den Server-Umgebungsvariablen gesetzt werden.
- **Hosting-Basis-URL (Netlify):** Hier ist standardmäßig `https://freiplatz.netlify.app` voreingestellt. Falls sich die Hosting-Adresse einmal ändert, kannst du sie hier anpassen — die angezeigten Live-URLs unter [Allgemein](#der-reiter-allgemein) werden sofort automatisch aktualisiert.

