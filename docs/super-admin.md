# Handbuch: Super-Admin Bereich

Willkommen im Super-Admin Handbuch. Dieser Bereich ist exklusiv für Hauptadministratoren gedacht und bietet zentrale Werkzeuge zur Verwaltung aller angeschlossenen Vereine (Mandanten).

## Der Reiter "Allgemein"
Hier findest du alle im System registrierten Vereine in einer übersichtlichen Liste.
- Du kannst auf einen Blick sehen, wie viele aktive Benutzer oder Administratoren ein Verein hat.
- Über das Sperrschloss-Symbol in der Spalte "Aktionen" kannst du einen Verein sofort **sperren** (niemand aus diesem Verein kann sich dann noch einloggen) oder wieder **entsperren**.
- Ebenso kannst du über das Mülleimer-Symbol einen Verein in den Papierkorb verschieben (Soft-Delete).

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


