### Multi-Tenant System
Die Anzeige des Vereinsnamens wird erst dann geladen, wenn der echte Name aus der Datenbank geladen wurde, um ein Flackern des Standardwerts (früher SV Neuhausen) während der kurzen Ladezeit zu verhindern. Somit wird sichergestellt, dass Mitglieder anderer Vereine nicht den falschen Standard-Vereinsnamen sehen.

### URL-Zugang
Die Mandantenstruktur erkennt den Verein anhand der eigenen Internetadresse (Subdomain) oder – auf neutralen Vorschau-Adressen – über den URL-Parameter. Jede Vereins-Subdomain (z. B. *platz.sv-neuhausen.de*) ist fest an genau diesen Verein gebunden: Wird dort ein fremder Vereins-Zusatz wie `?tenant=...` oder ein fremder Vereinspfad aufgerufen, wird dieser automatisch entfernt, sodass immer nur der eigene Verein angezeigt wird.

### Lade- & Anmeldebildschirm (Vereinslogo & Begrüßung)
- **Heller Ladebildschirm:** Beim Öffnen der App oder beim Vereinswechsel erscheint ein heller Ladebildschirm mit einem dezenten Lichtschein in der Vereinsfarbe. In der Mitte wird das Vereinslogo sanft eingeblendet; ist kein Logo hinterlegt, erscheint automatisch ein Tennisball-Symbol.
- **Logo-Auswahl & Fallback:** Für den Ladebildschirm, die Haupt-Anmeldeseite und das [Mitglieder-Onboarding](#mitglieder-onboarding-begrüßungsfenster) wird immer zuerst das in den Einstellungen unter **Logo Anmelde- und Ladebildschirm** gespeicherte Bild verwendet (mit dem kleineren Kopfzeilen-Logo als Fallback). Im kompakten Anmeldedialog auf farbiger Kachel wird hingegen zuerst das kleine Kopfzeilen-Logo angezeigt.

### Veranstaltungen & Events (Turniere)
Die Erstellung und Verwaltung von Veranstaltungen und Turnieren ist direkt auf der Veranstaltungs-Seite (nicht mehr in den System-Einstellungen) möglich.

- **Event erstellen/bearbeiten:** Administratoren können direkt auf der Veranstaltungs-Seite neue Events anlegen oder bearbeiten. Es öffnet sich hierfür ein praktischer Slider, wie man ihn von der Platzreservierung kennt.
  - *Archivierung nach Ablauf der Veranstaltung:* Hierüber lässt sich präzise festlegen, ob abgelaufene Events archiviert und ausgeblendet werden sollen.
  - *Kommentarfeld bei Anmeldung anzeigen?:* Ermöglicht es Mitgliedern, bei der Anmeldung zu einem Event optional einen Kommentar (z. B. für Essenswünsche oder Spielstärken) zu hinterlassen.
- **Audit-Log (Verlauf):** Neben dem Bearbeiten-Knopf gibt es einen "Audit"-Knopf. Hierüber können Administratoren genau nachvollziehen, wann sich welches Mitglied für das Event an- oder abgemeldet hat.
- **Papierkorb:** Gelöschte Events werden in einen Papierkorb verschoben und tauchen unten auf der Veranstaltungs-Seite auf. Dort können diese bei Bedarf wiederhergestellt werden. Der Papierkorb wird automatisch aufgeräumt – Events, die länger als 30 Tage gelöscht sind, werden endgültig entfernt.

### Buchungs- & Reservierungs-System
- **Standardansicht nach Gerät (Mobil vs. Desktop):** Auf mobilen Endgeräten (Smartphones und Bildschirmen unter 1024px) öffnet sich die Reservierungsübersicht standardmäßig als übersichtlicher **Tagesplan** mit direkter Stundeneinteilung und Platzspalten. Auf Desktop-Computern bleibt die Standardansicht wie gewohnt der **Wochenplan** mit der gesamten Wochenübersicht. Über die Navigationsleiste kann der Nutzer jederzeit frei zwischen Tages- und Wochenansicht wechseln.
- **Klarname statt Benutzername:** Im gesamten Buchungs- und Reservierungssystem (inklusive Kalender-Raster, Detail-Overlays und der Buchungslisten im Administrationsbereich) wird für die Darstellung der Spieler und Buchenden primär der echte Name in der gut lesbaren Formatierung "Nachname, Vorname" verwendet, sofern diese Angaben im Benutzerprofil ausgefüllt sind. Der interne Benutzername dient nur noch als automatisches Fallback, falls kein echter Name existiert.
- **Reservierung bearbeiten oder löschen (Mobil & Desktop):** Beim Klick auf eine eigene Buchung öffnet sich das Bearbeitungsfenster. Oben rechts schließt die Schaltfläche *„Zurück“* bzw. *„×“* die Ansicht ohne Speichern. Auf dem Smartphone schließt außerdem jeder Tipp auf **Tag**, **Woche**, **Datum** oder **Weiteres** in der unteren Leiste das geöffnete Buchungsfenster sofort und wechselt direkt zur gewählten Ansicht. Unten befinden sich der Speichern-Knopf sowie rechts daneben der rote Papierkorb-Knopf zum vollständigen Löschen der Reservierung.
- **Direkte Anmeldung am Zeitslot:** Meldet sich ein Mitglied direkt über das Anmeldefenster eines gewählten Zeitslots an, öffnet sich unmittelbar das passende Buchungsfenster ohne kurzes Aufblitzen des Kalenders dazwischen.
- **Änderungs-E-Mail an Mitspieler:** Ist im Verein das [Benachrichtigungs-System](#benachrichtigungs-system--e-mail-verwaltung) für Buchungsänderungen aktiv, erscheint beim Bearbeiten ein Häkchenfeld zum Benachrichtigen der Mitspieler. Sind Benachrichtigungen im Verein deaktiviert oder global pausiert, wird dieses Feld automatisch ausgeblendet.
- **Gastgebühr & Hinweis zur Zahlungsweise:** Administratoren können unter **Einstellungen** ➔ **Buchungsregeln** im Bereich der Gastspielgebührenordnung optional einen eigenen **Hinweis zur Zahlungsweise** hinterlegen (z. B. *„Bitte bei nächster Gelegenheit beim Vorstand zahlen“*). Ist ein Text eingetragen, erscheint dieser bei der Platzbuchung direkt unterhalb der berechneten Gastgebühr sowie in der Übersicht **Gastspiele**, solange noch offene Posten vorliegen. Bleibt das Feld leer, wird kein Hinweis angezeigt.
- **Ausrüstung reservieren:** Der Abschnitt **Ausrüstung** im Buchungsfenster, die Ausrüstungs-Auswertung im Bereich Berichte, die Spalte *„Mit Ballmaschine“* im CSV-Export sowie passende Hinweise bei Buchungsregeln und im Vereins-Assistenten erscheinen nur, wenn für deinen Verein unter **Einstellungen** ➔ **Buchungsregeln** tatsächlich Ausrüstung eingetragen ist. Ist die Liste leer, werden alle Ausrüstungs-Bereiche und -Hinweise automatisch ausgeblendet.

### Schnittstellen (Öffentliche Feeds)
- **Zugriffsschutz bei Inaktivität:** Wird ein öffentlicher Buchungs-Feed deaktiviert, so verweigert der Server den Abruf mit einem sauberen Fehlercode (Status 403 Forbidden - Verboten), statt unautorisierte Aufrufer fälschlicherweise zur Login-Seite des Systems weiterzuleiten. Ist der Feed aktiv, bleibt er ohne Anmeldung erreichbar.

### Öffentlicher Wochenplan & Schnellbuchungs-Trichter
Für Partnervereine (wie z. B. die **DJK Furth**) steht eine optimierte, öffentlich zugängliche Ansicht zur Verfügung.
- **Öffentlicher Zugang:** Über die spezielle Internetadresse [/public/wochenplan](/public/wochenplan) können auch nicht angemeldete Besucher den aktuellen Belegungsplan einsehen. Auf dieser Seite ist die normale Hauptnavigation komplett ausgeblendet, um eine übersichtliche Ansicht zu gewährleisten.
- **Vollständige Klarnamen:** In allen bestehenden Buchungen werden die vollen Namen der spielenden Mitglieder (Format: "Nachname, Vorname") ausgeschrieben angezeigt.
- **Schnellbuchung (Slider):** Klickt ein nicht angemeldetes Mitglied auf einen freien Zeitslot, öffnet sich ein seitlicher Schiebe-Slider mit einem kompakten Anmeldeformular. Nach der schnellen Passworteingabe wird die Anmeldung im Hintergrund durchgeführt. Der Slider wechselt sofort und ohne Neuladen der Seite direkt zum eigentlichen Buchungsformular für den ausgewählten Platz, um die Reservierung abzuschließen.

### Hobbyliga-Spiele
- **Buchung im Slider:** Neben der regulären "Platzbuchung" gibt es im Buchungs-Slider (mobil und am Computer) nun einen separaten Bereich (Reiter/Tab) namens "Hobbyliga-Spiel".
- **Sichtbarkeit:** Der Reiter "Hobbyliga-Spiel" wird nur angezeigt, wenn der Verein die Hobbyliga in den Einstellungen aktiviert hat UND der Benutzer in seinem Profil der Hobbyliga beigetreten ist.
- **Suchfunktion:** Findet man im normalen Tab "Platzbuchung" keinen Mitspieler (weil dieser nur Hobbyliga-Mitglied ist), wird ein Hinweis eingeblendet, um direkt zur Hobbyliga-Buchung zu wechseln.
- **Rangliste:** Die reguläre Vereins-Rangliste ist streng von der Hobbyliga getrennt. Hobbyliga-Filter und der Punkteverlauf erscheinen ausschließlich auf der dedizierten Hobbyliga-Seite.

### Mitglieder-Onboarding (Begrüßungsfenster)
Administratoren können im Menübereich **Einstellungen** unter dem Reiter **Mitglieder-Onboarding** (gestaltet im einheitlichen Design und voller Seitenbreite wie die Mitgliederverwaltung) festlegen, was Mitglieder beim ersten oder nächsten Einloggen sehen.
- **Volle Seitenbreite & Übersicht:** Die Verwaltungsseite nutzt die gesamte Breite des Bildschirms mit dem gewohnten Header-Karten-Design, Status-Pillen und direkter Vorschau-Möglichkeit.
- **Hauptschalter:** Bestimmt, ob das Begrüßungsfenster für Mitglieder beim regulären Einloggen überhaupt aufgerufen wird. Meldet sich ein Mitglied dagegen direkt über ein freies Zeitfenster im Belegungsplan an, um sofort einen Platz zu buchen, öffnet sich direkt das Buchungsfenster ohne Onboarding-Unterbrechung; das Begrüßungsfenster erscheint dann erst beim nächsten regulären Login.
- **Felder anpassen:** Für jedes persönliche Profilfeld (wie Vorname, Nachname, Telefon, Geschlecht, Geburtsdatum, Passwort) kann der Verein einstellen, ob das Feld frei bearbeitbar, nur lesbar oder komplett ausgeblendet sein soll.
- **Schreibgeschützte Felder:** Wenn Stammdaten (z. B. Geburtsdatum oder Geschlecht zur Liga-Einteilung) im Admin-Menü auf schreibgeschützt gesetzt sind, werden die Eingabefelder mit einem sanft abgedunkelten Hintergrund (`bg-slate-100`) und gesperrtem Mauszeiger dargestellt, während das Kachellayout ohne überflüssige Badges oder Hinweistexte maximal sauber und aufgeräumt bleibt.
- **Klare Formular-Hierarchie & volle Breite:** Die Bereiche sind logisch nach Relevanz von oben nach unten geordnet:
  1. *Persönlicher Name* (Vorname und Nachname)
  2. *Demographie* (Geburtsdatum und Geschlecht in voller Breite ohne Abschneiden von Datumswerten)
  3. *Passwort festlegen (Optional)* (sicherheitsrelevante Einstellungen mit 8 Zeichen Mindestanforderung)
  4. *Profilbild & Avatar* (optische Personalisierung im aufgeräumten Design vor dem Bestätigen)
- **Hintergrund-Scrollsperre:** Bei geöffnetem Onboarding-Fenster wird das Scrollen des Seitenhintergrunds im Browser gesperrt, sodass das Scrollrad ausschließlich innerhalb der Onboarding-Karte wirkt.
- **Modernes Split-Design:** Auf Computern und Bildschirmen ab Desktop-Größe erscheint das Begrüßungsfenster in einem luftigen zweigeteilten Layout. Links begrüßt direkt über der Hauptüberschrift eine lebendige Tennis-Lottie-Animation im Hochkontrast-Look das Mitglied. Rechts befinden sich die persönlichen Datenfelder in kompakten Kacheln, die auf Standard-Desktop-Displays ohne internen Scrollbalken vollständig überblickbar sind.
- **Smartphone-Optimierung:** Auf mobilen Geräten scrollen Vereinswappen, Begrüßungstext und alle Formularfelder gemeinsam in einem durchgehenden Bereich, während die Schaltflächen *„Später anzeigen“* und *„Bestätigen“* unten fest erreichbar bleiben. So steht beim Ausfüllen der Felder der gesamte Bildschirm zur Verfügung.
- **Passwort-Sicherheit:** Wird im Onboarding die Vergabe eines neuen Passworts genutzt, gilt eine barrierefreie Mindestanforderung von 8 Zeichen (mit passendem Hilfetext und Eingabeüberprüfung).
- **Klares Avatar-Design:** Der Bereich für das persönliche Profilbild zeigt eine kompakte Kachel ohne doppelte Überschriftenzeilen.
- **Bestätigen oder Später anzeigen:** Am unteren Rand des Formulars befindet sich links neben dem Button *„Bestätigen“* ein dezenter Textlink *„Später anzeigen“*. Klickt das Mitglied auf *„Später anzeigen“*, schließt sich das Fenster für die laufende Sitzung, ohne die Stammdaten oder die Kennzeichnung „Onboarding ausstehend“ in der Datenbank zu verändern. Beim nächsten Anmelden wird das Begrüßungsfenster automatisch erneut angezeigt. Erst mit Klick auf *„Bestätigen“* werden die aktualisierten Daten in der Datenbank gespeichert und das Onboarding gilt dauerhaft als abgeschlossen.
- **Stapelverarbeitung: Onboarding-Status (Selektive Steuerung & Schnellsuche):** Im unteren Bereich der Einstellungen steht eine flexible Verwaltungskarte für alle Mitglieder bereit:
  - *Schnellsuche:* Durchsuche die Mitgliederliste in Echtzeit nach Vorname, Nachname, Benutzername oder E-Mail-Adresse.
  - *Schnellfilter (Pills):* Wechsle mit einem Klick zwischen *„Alle“*, *„Ausstehend“* (Onboarding offen) und *„Erledigt“* (bereits bestätigt).
  - *Einzelauswahl & Mehrfachauswahl (Bulk):* Über die Checkbox im Tabellenkopf („Mitglied“) lassen sich alle aktuell gefilterten oder sämtliche Vereinsmitglieder mit einem Klick markieren bzw. abwählen. Zudem kann jedes Mitglied über die linke Checkbox einzeln ausgewählt werden.
  - *Aktionsleiste für Markierte:* Sobald Mitglieder markiert sind, erscheint automatisch die Aktionsleiste mit den Schaltflächen *„Onboarding aktivieren“* (setzt den Status auf ausstehend) und *„Als erledigt markieren“*. So lässt sich das Onboarding sowohl für gezielte Gruppen als auch für alle Mitglieder einheitlich steuern.
  - *Direkt-Umschalter:* Jedes Mitglied besitzt in der Liste ganz rechts einen Schnell-Knopf (*„Aktivieren“* bzw. *„Erledigt“*), um den Status sofort ohne Umwege umzuschalten.
- **Erfolgs- und Fehlermeldungen:** Nach dem Speichern oder Ausführen einer Stapelaktion zeigt ein klarer Infobalken direkt an, ob die Aktion erfolgreich war oder ob ein Fehler aufgetreten ist.

### Benachrichtigungs-System & E-Mail-Verwaltung
Administratoren können im Menübereich **Einstellungen** unter dem Reiter **Benachrichtigungen** (Glocken-Symbol 🔔) alle Benachrichtigungs-Vorlagen verwalten, globale Vereinsvorgaben steuern und den E-Mail-Versand über Master-Schalter kontrollieren:

- **Klare Strukturierung in zwei Haupt-Reiter:**
  - **1. E-Mail-Einstellungen (Standardmäßig aktiv):** Aufgeteilt in zwei übersichtliche Bento-Bereiche: die globalen Vereinseinstellungen samt Not-Aus-Schalter und die schlanke Spieler-Massenverwaltung.
  - **2. Nachrichtenvorlagen:** Die Vorlagen-Bibliothek mit strukturierter Übersichtstabelle aller erstellten Designs, 30-Tage-Papierkorb und dem visuellen modularen Block-Editor.

- **Reiter „E-Mail-Einstellungen“ (Zwei klare Bento-Bereiche):**
  - **Bereich 1 (oben): Globale E-Mail-Einstellungen:**
    - *Globaler Not-Aus-Schalter („E-Mail-Versand global pausieren“):* Platziert oben rechts im Kopfbereich. Nach einer Sicherheits-Rückfrage lässt sich der gesamte E-Mail-Versand des Vereins sofort stoppen. Bei aktivem Not-Aus werden sämtliche E-Mail-Vorgänge pausiert und die darunterliegende E-Mail-Matrix wird ausgegraut. Auch für die erneute Reaktivierung des Versands ist aus Sicherheitsgründen eine Bestätigungsabfrage vorgeschaltet.
    - *Schlanke 4-spaltige Matrix:* Übersichtliche Tabelle aller 5 System-Events:
      1. **Buchungsbestätigung**
      2. **Buchungsstornierung**
      3. **Buchungsänderung**
      4. **Neuer Hobbyliga-Beitrag**
      5. **Match-Ergebnis eingetragen**
    - *Spalte 2 („Versand systemweit aktiv“):* Schlichte Checkbox, um einzelne E-Mail-Typen klubweit als Master-Schalter zu steuern.
    - *Spalte 3 („Standard bei Registrierung“):* Schlichte Checkbox, ob neue Mitglieder dieses Event automatisch voreingestellt abonniert haben.
    - *Spalte 4 („Aktive Vorlage“):* Dropdown zur 1:1 Zuweisung des Designs aus der Bibliothek samt Direktlink zum visuellen Editor.
    - *Speichern-Schaltfläche:* Änderungen an der Systemaktivität, den Registrierungsstandards oder der Vorlagenzuweisung werden per Klick auf die Schaltfläche *„Speichern“* dauerhaft gesichert.
  - **Bereich 2 (darunter): Individuelle Spieler-Benachrichtigungen:**
    - *Großes Suchfeld & Schnell-Leeren:* Griffiges Suchfeld zur Echtzeit-Filterung nach Namen oder E-Mail-Adresse inklusive „✕“-Schaltfläche zum schnellen Zurücksetzen.
    - *Auswahlanzeige & Speichern-Button:* Neben dem Suchfeld befindet sich die Zähler-Info („X von Y markiert“) und der Button *„Speichern“*, mit dem vorgenommene Änderungen an den Berechtigungen dauerhaft in die Datenbank übernommen werden.
    - *Spieler-Tabelle (Höhenstabilität & Leerraum):* Eine Zeile pro Mitglied mit Name, E-Mail und 5 separaten Spalten mit schlichten Checkboxen für die 5 E-Mail-Typen. Die Tabelle besitzt eine feste Mindesthöhe: Wird durch eine Suche nur ein Spieler gefunden, bleibt der Tabellenbereich unten sauber und leer, wodurch die Seitenhöhe nicht mehr springt.
    - *Paginierung (30 Spieler pro Seite):* Es werden maximal 30 Spieler pro Seite angezeigt. Überschreitet die Anzahl 30 Mitglieder (z. B. bei größeren Vereinen), erscheint am Fuß der Tabelle eine Paginierungsleiste zum Blättern zwischen den Seiten.
    - *„Alle auswählen“-Checkbox:* Die Checkbox im Tabellenkopf neben „Mitglied“ wählt alle aktuell sichtbaren bzw. gefilterten Spieler mit einem Klick an oder ab.
    - *Direktklick & Master-Abhängigkeit:* Die Checkboxen in den Zeilen lassen sich für jeden Spieler direkt anklicken und umschalten; die Änderungen werden beim Klick auf *„Speichern“* übernommen. Ist ein E-Mail-Typ in den globalen Einstellungen deaktiviert oder der Not-Aus aktiv, wird die entsprechende Checkbox automatisch gesperrt („Global aus“).

- **Vorlagen-Bibliothek (Reiter „Nachrichtenvorlagen“):**
  - *Übersichtstabelle aller Vereins-Vorlagen:* Eine aufgeräumte Tabelle listet alle für den Verein erstellten E-Mail-Designs auf:
    - **Name der Vorlage:** Individuelle Bezeichnung (z. B. *„Standard Buchungsbestätigung 2026“* oder *„Sommer-Turnier Sonderdesign“*).
    - **Event-Typ:** Der fest zugeordnete Anwendungsfall (z. B. Buchungsbestätigung, Stornierung, Pinnwand-Post). Nach der Erstellung bleibt dieser Typ unveränderlich, damit Platzhalter und Daten immer 100 % zueinander passen.
    - **Status:** Grünes Badge *„Aktiv zugewiesen“*, falls diese Vorlage im Reiter *„E-Mail-Einstellungen“* aktuell für den Live-Versand ausgewählt ist; andernfalls *„Bereit“*.
    - **Aktionen:** 
      - *„Bearbeiten“:* Lädt das Design und klappt den visuellen Block-Editor darunter sanft und ohne störendes Springen der Ansicht auf.
      - *„Löschen“ (Papierkorb):* Verschiebt nicht mehr benötigte Vorlagen in den Soft-Delete. *Schutzregel:* Eine Vorlage, die aktuell einem Event aktiv zugewiesen ist, kann nicht gelöscht werden, bevor nicht eine andere Vorlage als aktiv hinterlegt wurde.
  - *„Neue Vorlage anlegen“:* Über den Button oben rechts öffnet sich ein schlankes Fenster zur Eingabe des Namens, Auswahl des Event-Typs und Duplizieren bestehender Bausteine.
  - *30-Tage-Papierkorb (Soft Delete):*
    - Über die Schaltfläche *„Papierkorb anzeigen“* lassen sich gelöschte Vorlagen einsehen, wiederherstellen oder endgültig löschen.
    - Vorlagen, die länger als 30 Tage im Papierkorb liegen, werden automatisch bereinigt.
  - *Strikter Vereinsbezug:* Vorlagen werden für den jeweiligen Verein in der Datenbank gespeichert – alle Administratoren desselben Vereins sehen denselben Stand, ohne dass Daten vereinsübergreifend vermischt werden.
  - *Visueller Block-Editor & Spalten-Layout:*
    - **Betreffzeile im Canvas-Kopf mit direkter Badge-Darstellung:** Direkt über der visuellen E-Mail-Vorschau befindet sich das Feld *„Posteingang Betreffzeile“*. Platzhalter wie `[Platz-Bezeichnung]`, `[Datum]` oder `[Uhrzeit]` werden direkt im Eingabekasten als konsistente Badges mit Rahmen und Kursivschrift dargestellt – exakt so wie im Mail-Template.
    - **Direkte Inline-Bearbeitung per Klick:** Ein Klick in das Feld öffnet die Texteingabe zum Tippen. Bei Klick außerhalb oder Drücken der Eingabetaste werden die Badges wieder direkt gerendert.
    - **Variablen per Klick einfügen:** Wählt man in der rechten Seitenleiste unter *„Verfügbare dynamische Variablen“* einen Chip (z. B. `+[Platz-Bezeichnung]`), wird dieser direkt in den Betreff eingefügt.
    - **Kopfzeile (Wappen/Logo & 2 getrennte Textfelder):**
      - Über das „+“-Menü kann der Baustein *„Kopfzeile“* eingefügt werden (im Canvas mit der klaren Plakette *„KOPFZEILE“* gekennzeichnet).
      - **Feste 2-Spalten-Struktur:**
        - *Links (Wappen/Logo):* Ein dezentes Platzhalterfeld für das Vereins-Wappen bzw. Logo mit der Aufschrift *„Wappen/Logo – Klicken zum Hochladen“*. Das Logo ist innerhalb seines Blockabschnitts immer horizontal und vertikal zentriert.
        - *Rechts (2 getrennte Eingabefelder):*
          1. *Vereinsname:* Oben platziertes Eingabefeld (groß & fett formatiert) mit Platzhalter *„Vereinsname“*.
          2. *Untertitel:* Darunter platziertes Eingabefeld (dezenter formatiert) mit Platzhalter *„Untertitel“*.
      - **Klare, ruhige Gestaltung:** Sämtliche Hilfstexte wie *„Spalte 1“* oder *„Spalte 2“* sowie störende gestrichelte Umrandungen wurden entfernt. Der eingegebene Text erscheint direkt im Eingabefeld ohne doppelte Anzeige darunter.
      - **Fester Spaltenabstand (0 px):** Der Abstand zwischen Wappen und Text ist fest auf 0 px definiert, um einen nahtlosen, bündigen Übergang zu gewährleisten.
      - **Geschützte Struktur:** Die Option zum Hinzufügen weiterer Unterelemente oder 3. Spalten wurde entfernt, sodass das Kopfzeilen-Layout auf allen Geräten dauerhaft stabil und professionell bleibt.
      - **Seitenleiste (Inspector):**
        - *Spaltenbreite / Verteilung:* Über einen stufenlosen Schieberegler kann das Breitenverhältnis direkt justiert werden (z. B. *„Wappen/Logo (25%) • Text (75%)“* im Bereich von 15% bis 85%).
        - *Hintergrundbild:* Über den Button *„Hintergrundbild hochladen“* kann ein eigenes Banner bzw. Motiv eingebunden werden (`cover`-Füllung). Die Hintergrundfarbe bleibt darunter als Tönung/Fallback wählbar.
        - *Feste Zentrierung:* Wappen/Logo und Textzeilen sind immer fest vertikal zentriert – ein manueller Auswahlschalter ist nicht mehr erforderlich.
        - *Getrennte Text-Formatierung (Vereinsname & Untertitel):* Für beide Zeilen stehen separate Werkzeuge zur Verfügung:
          - *Schriftart:* System Sans, Arial, Trebuchet MS, Georgia, Times New Roman, Courier New, Verdana.
          - *Schriftgröße:* Feine Justierung per Stepper (+ / -).
          - *Textfarbe:* Color-Picker, Hex-Eingabe sowie dynamische Farbfelder direkt aus den im Admin-Bereich hinterlegten Vereinsfarben.
        - *Innenabstand:* Schieberegler für den oberen und unteren Abstand der Kopfzeile.
    - **Aufgeräumte Seitenleiste (Inspector):** Die rechte Leiste konzentriert sich bei Vorlageneinstellungen auf globale Schriftarten und Event-Ziele bzw. auf die Eigenschaften des jeweils ausgewählten Blocks, ohne redundante Betreffeingabefelder.

### Persönliche Benachrichtigungs-Einstellungen (Spieler-Profil)
Jedes Vereinsmitglied kann seine Benachrichtigungen im persönlichen Profil selbstständig verwalten:
- **Profil aufrufen:** Klick auf den eigenen Benutzernamen bzw. Avatar in der oberen Navigationsleiste öffnet das Fenster *„Profil bearbeiten“*.
- **Einklappbare Sektion „Benachrichtigungen“:**
  - Standardmäßig eingeklappt, um das Profil kompakt zu halten. Ein Klick auf das Akkordeon klappt die 5 Kategorien auf.
  - Zeigt auf einen Blick die Anzahl der aktiven Benachrichtigungen (z. B. *„5 von 5 E-Mail-Kategorien aktiv“*).
  - Jede Kategorie kann einzeln per Checkbox aktiviert oder abbestellt werden:
    1. *Buchungsbestätigung*
    2. *Buchungsstornierung*
    3. *Buchungsänderung*
    4. *Neuer Hobbyliga-Beitrag*
    5. *Match-Ergebnis eingetragen*
- **Abhängigkeit zum Vereins-Master-Schalter & Not-Aus:**
  - Ist der gesamte E-Mail-Versand vom Verein über den Not-Aus pausiert, werden alle Checkboxen im Profil mit dem Hinweis *„(Der E-Mail-Versand ist vom Verein derzeit vollständig pausiert)“* gesperrt.
  - Hat der Administrator ein einzelnes Event über den Master-Kill-Switch deaktiviert, wird die entsprechende Checkbox im Profil mit dem Hinweis *„(Vom Verein derzeit global deaktiviert)“* gesperrt.
- **Persistente Speicherung:** Die getroffenen Auswahlen werden beim Speichern des Profils direkt im Benutzerkonto hinterlegt.

- **Spezifische Event-Logik & Empfänger-Filterung:**
  - *`HOBBYLIGA_NEW_POST` (Hobbyliga: Neuer Beitrag):* Broadcast-Benachrichtigung an alle aktiven Teilnehmer der Hobbyliga, sobald ein neuer Pinnwand-Beitrag erstellt wird. Der Verfasser des Beitrags wird automatisch und strikt aus dem Empfängerkreis ausgeschlossen.
  - *`MATCH_RESULT_SUBMITTED` (Match-Ergebnis eingetragen):* Geht nach der Ergebniseingabe eines Matches strikt und ausschließlich an den gegnerischen Spieler. Der eintragende Spieler selbst erhält niemals eine redundante E-Mail.
  - *`RESERVATION_CONFIRMED` / `RESERVATION_CANCELLED`:* Bestätigungs- und Stornierungs-E-Mails bei Buchungsvorgängen.

### Globale Erfassungsrichtlinien (Mitgliederdaten im Profil)
Administratoren können in den Systemeinstellungen unter **Einstellungen** ➔ **Allgemein** im Bereich **Globale Erfassungsrichtlinien** für vier Datenfelder getrennt festlegen, ob sie im Profil erfasst und angezeigt werden sollen:
- **E-Mail-Adressen erfassen:** Schaltet die Erfassung von E-Mail-Adressen ein oder aus.
- **Telefonnummern erfassen:** Schaltet die Erfassung von Telefonnummern ein oder aus.
- **Geschlecht erfassen:** Schaltet das Feld *Geschlecht* im Fenster [Profil bearbeiten](#persönliche-benachrichtigungs-einstellungen-spieler-profil) ein oder aus.
- **Geburtsdatum erfassen:** Schaltet das Feld *Geburtsdatum* im Fenster [Profil bearbeiten](#persönliche-benachrichtigungs-einstellungen-spieler-profil) ein oder aus.
- **Nur für reguläre Mitglieder ausgeblendet:** Wird *Geschlecht* oder *Geburtsdatum* ausgeschaltet, verschwinden die entsprechenden Felder ausschließlich im persönlichen Profil normaler Mitglieder. Für Administratoren bleiben die Felder weiterhin sichtbar, damit Stammdaten bei Bedarf eingesehen und gepflegt werden können.
- **Keine Datenverluste:** Bereits gespeicherte Angaben (z. B. ein früher eingetragenes Geburtsdatum) werden beim Ausschalten **nicht** aus der Datenbank gelöscht und beim Speichern anderer Profiländerungen unverändert im Hintergrund behalten.

### Vereinsmeisterschaft (Modul)
Das offizielle Vereinsmeisterschafts-Modul ermöglicht die Austragung von Sommer- und Wintermeisterschaften mit automatischer Tabellen- und Turnierbaumberechnung.

- **Zugang & Turnierauswahl für alle Mitglieder:**
  - *Am Computer (Desktop):* Direkt in der oberen Menüleiste über den Reiter **Meisterschaft** (gekennzeichnet durch das Pokal-Symbol 🏆 / `Trophy`). Zur klaren Unterscheidung nutzt die Hobby-Liga das Wappen-Symbol 🛡️ / `Shield`.
  - *Am Smartphone (Mobil):* Über das Menü **Weiteres / Mehr** (Drei-Punkte-Symbol) aufrufbar.
  - *Laufende & archivierte Wettbewerbe:* In der Turnierauswahl oben stehen ausschließlich laufende Meisterschaften. Ältere, abgeschlossene Meisterschaften lassen sich rechts daneben über das dezente Dropdown **Archiv** aufrufen. Für Mitglieder sind archivierte Turniere schreibgeschützt (nur Ansicht und Export), während Administratoren bei Bedarf weiterhin Korrekturen vornehmen können.
- **Persönliche Status-Kachel ("Mein Status"):**
  - Sobald ein Mitglied eingeloggt ist und an einer laufenden Meisterschaft teilnimmt, sieht es ganz oben seine persönliche Spielübersicht:
    - Nächster ausstehender Gegner inklusive Frist (Deadline) für die aktuelle Runde.
    - Schnelleingabe-Knopf *„Ergebnis eintragen“*, um das Match ohne Suchen direkt zu erfassen.
    - Direkte Verknüpfung *„Freies Spiel reservieren“*, um zu freien Buchungszeiten einen Platz zu sichern.
- **Unabhängige Platzbuchung:**
  - Spieler reservieren für Meisterschaftsspiele ganz normal einen freien Platz im Buchungssystem (freies Spiel). Es ist keine starre Vorbefüllung nötig. Der Eintrag des Spielergebnisses erfolgt völlig unabhängig von der Platzbuchung direkt in der Meisterschaftsansicht.
- **Gruppenphase & Live-Tabellen:**
  - Zeigt alle Gruppen der Vorrunde (z. B. Gruppe A & B mit je 4 Spielern) inklusive kompakter Legende unterhalb der Tabellen (*Qualifiziert*, *SP*, *S*, *N*).
  - *Faire Tie-Break-Rangfolge:* Bei Punktgleichheit entscheidet automatisch die eingestellte Tie-Break-Kaskade des Turniers (einsehbar über das Fragezeichen-Symbol neben *Top X qualifizieren sich*):
    1. Anzahl Siege
    2. Direkter Vergleich *(nur wenn im Turnier „Direkter Vergleich“ gewählt wurde und exakt 2 Spieler punktgleich sind)*
    3. Satzdifferenz
    4. Spiel- bzw. Gamedifferenz
    5. Erzielte Games
  - Klickt man auf einen Spieler in der Tabelle, filtert die Begegnungsliste automatisch nach allen Spielen dieser Person.
- **K.-o.-Turnierbaum (Endrunde):**
  - Zeigt Halbfinale und Finale (bzw. Endrunde) mit grafischen Verbindungslinien.
  - Auf Desktop-Bildschirmen als mehrspaltiger Baum dargestellt; auf Smartphones als umschaltbare Phasen-Reiter, damit nichts abgeschnitten wird.
  - Gewinner ziehen nach Eintragen des Ergebnisses automatisch in die nächste Runde ein. Offene Paarungen, deren Teilnehmer noch feststehen müssen, sind klar als *„Teilnehmer offen“* markiert.
- **Ergebniseingabe & Walkover (w/o):**
  - Reguläre Eingabe von 2 Gewinnsätzen inklusive Champions-Tiebreak im 3. Satz (Hinweistext *„2 Gewinnsätze · 3. Satz bis 10“* im Eingabefenster; die Zahlenfelder starten bewusst leer) und Speichern über *„Ergebnis speichern“* (schließen über *„×“* oben rechts).
  - *Automatische Verletzungs-/Ausfall-Wertung (Rückzug):* Scheidet ein Spieler verletzungsbedingt aus und wird als „Zurückgezogen“ markiert, greift die für das Turnier eingestellte **Rückzugsregel**:
    - *Gespielte behalten · Offene 6:0 / 6:0 w/o (Standard):* Bereits regulär gespielte Partien bleiben mit ihrem echten Ergebnis erhalten; alle noch offenen Partien werden automatisch mit 6:0, 6:0 w/o für den Gegner gewertet.
    - *Alle Spiele als 6:0 / 6:0 w/o werten:* Sowohl offene als auch bereits gespielte Partien des Spielers werden als 6:0, 6:0 w/o für den jeweiligen Gegner gewertet (alte Ergebnisse werden sicher zwischengespeichert, falls der Spieler später wieder aktiviert wird).
  - *Audit-Log je Spiel (Für Administratoren):* Rechts neben *„Ergebnis eintragen“* bzw. dem Spielergebnis erscheint für Administratoren der Button *„Audit“*, über den der Änderungsverlauf dieser Partie eingesehen werden kann.
- **Turnier-Verwaltung & Vorlagen (Für Administratoren):**
  - *Aktivierung in den Systemeinstellungen:* Unter **Einstellungen** ➔ **Allgemein** im Bereich **Module aktivieren** lässt sich die **Meisterschaft** (platziert direkt nach der Rangliste und vor den Gastspielen) für den Verein global ein- oder ausschalten. Standardmäßig ist die Meisterschaft deaktiviert. Erst nach der Aktivierung wird der Reiter in der oberen Kopfleiste für Mitglieder sichtbar.
  - *Eigenständiger Admin-Reiter:* In der horizontalen Menüleiste der System-Einstellungen steht Administratoren der eigenständige Reiter **Meisterschaft** (Trophäen-Icon 🏆) zur Verfügung.
  - *Zwei getrennte Verwaltungsbereiche:*
    - **Turniere:** Übersicht aller aktiven, archivierten und gelöschten Meisterschaften (standardmäßig wird *Aktiv* angezeigt). Über den Button *„Neue Meisterschaft“* führt ein komfortabler Einrichtungsassistent in drei Schritten (Auswahl der Vorlage, Festlegung von Namen und Fristen sowie Zuweisung der Spieler zu Gruppen und Setzplätzen) durch den Turnierstart.
      - *Laufende Meisterschaften sicher nachbearbeiten:* Direkt auf den Turnierkarten (*„Bearbeiten“*) sowie in der Meisterschaftsansicht oben rechts (*„Turnier bearbeiten“*) können Administratoren auch nach Turnierstart sicher Anpassungen vornehmen:
        1. **Grunddaten:** Turniernamen, Start-/Enddatum, Punktgleichstand-Regel, Ranglisten-Anzeige und Rückzugsregel ändern.
        2. **Phasen & Daten:** Fristen/Spieltage aller Phasen anpassen. Phasen, in denen noch **kein** Spiel gewertet wurde, lassen sich außerdem strukturell ändern, neu hinzufügen oder entfernen. Sobald in einer Phase mindestens ein Ergebnis vorliegt, bleibt ihre Spielstruktur geschützt (nur Name, Datum und Aufsteigerzahl bleiben änderbar).
        3. **Spieler-Rückzug:** Teilnehmer können per Klick (mit optionaler Begründung) zurückgezogen oder bei Bedarf wieder aktiviert werden. Offene bzw. alle Spiele werden entsprechend der Rückzugsregel automatisch aktualisiert und in der nächste Runde fortgeschrieben.
      - *Erst archivieren, dann löschen:* Laufende (aktive) Turniere lassen sich nicht direkt löschen – sie müssen zunächst über *„Archivieren“* in das Archiv verschoben werden. Erst auf archivierten Turnierkarten steht das Papierkorb-Symbol zur Verfügung, mit dem das Turnier ohne zusätzliche Sicherheitsabfrage sofort in den 30-Tage-Papierkorb verschoben wird.
    - **Turniervorlagen:** Übersicht aller gespeicherten Spielformate, aufgeteilt in *Aktiv* und *Papierkorb* (30 Tage Aufbewahrungsfrist).
      - *Schlanker zweispaltiger Editor:* Beim Klick auf *„Neue Vorlage“* oder das Bearbeiten-Symbol öffnet sich das Editor-Formular direkt auf der Admin-Seite. Links stehen kompakt die **Grunddaten** (Titel, Disziplin *„Einzel (1 vs. 1)“* bzw. *„Doppel (2 vs. 2)“*, *„Regel bei Punktgleichstand“*, *„Wertung bei Spielerrückzug“* sowie der Hinweis auf das feste Best-of-3-Satzformat mit Match-Tiebreak). Rechts liegt die **Phasenpipeline** samt kompaktem Prüfhinweis in der Kopfzeile (*„Phasenübergänge schlüssig“* bzw. Warnung bei Abweichungen). Alle Aktions-Buttons (*Abbrechen*, *Vorlage speichern* bzw. *Als neue Vorlage duplizieren* bei gesperrten Vorlagen) sitzen gebündelt in der oberen Kopfzeile.
      - *Chronologische Phasen-Pipeline:* Die einzelnen Stufen des Turniers (Gruppenphase, K.-o.-Runde, Finaltag / Event) sind von oben nach unten geordnet und über dezente Pfeile verknüpft. Über die Pfeiltasten (nach oben / unten) in der jeweiligen Phasen-Kopfzeile lässt sich die Reihenfolge flexibel anpassen; über die Leiste *„Phase hinzufügen“* am Ende lassen sich weitere Phasen anfügen.
      - *Strikte Trennung von K.-o.-Runden:* Jede K.-o.-Karte repräsentiert genau eine konkrete Stufe (*Achtelfinale: 16 Spieler / 8 Matches*, *Viertelfinale: 8 Spieler / 4 Matches*, *Halbfinale: 4 Spieler / 2 Matches*, *Finale: 2 Spieler / 1 Match*). Beim Ändern der Stufe synchronisiert sich der Phasentitel automatisch mit der gewählten Rundenbezeichnung, bleibt aber frei anpassbar.
      - *Modulare Platzierungsspiele am Finaltag (Ausspielungs-Tiefe):* Über die Einstellung *„Ausspielung der Plätze bis:“* berechnen sich die möglichen Platzierungsspiele automatisch anhand der Teilnehmerzahl in 2er-Schritten (*„Nur Finale (Platz 1 & 2)“*, *„+ Spiel um Platz 3“* usw.) und zeigen direkt an, wie viele Matches am Finaltag gespielt werden.
      - *Vorlagen-Schutz & Papierkorb:* Vorlagen, die in aktiven oder archivierten Meisterschaften verwendet werden, zeigen oben rechts ein dezentes Schlosssymbol und sind schreibgeschützt (über *„Als neue Vorlage duplizieren“* oder das Kopier-Symbol lässt sich jedoch sofort eine bearbeitbare Kopie erstellen). Ungesperrte Vorlagen können über das Papierkorb-Symbol ohne Rückfrage sofort in den 30-Tage-Papierkorb verschoben und dort bei Bedarf mit einem Klick wiederhergestellt werden.
- **Turnier-Fortschrittsdiagramm ("Turnier-Reise"):**
  - Oben in der Meisterschaftsansicht visualisiert ein interaktiver Stepper den gesamten Turnierablauf von der ersten Gruppenphase bis zum Finale.
  - Jede Phase zeigt ihren aktuellen Bearbeitungsstand (z. B. *„6 / 12 Spiele absolviert“* mit Fortschrittsbalken), den Phasenstatus (*Abgeschlossen*, *Aktiv*, *Bevorstehend*) sowie Fristen oder Event-Termine.
  - Mit einem Klick auf eine Phase im Diagramm springt die Ansicht direkt zum passenden Reiter (z. B. Gruppenphase oder K.-o.-Baum).
  - *Papierkorb mit 30-Tage-Frist:* Sowohl gelöschte Meisterschaften (nach vorheriger Archivierung) als auch gelöschte ungesperrte Vorlagen verbleiben 30 Tage lang im jeweiligen Papierkorb und können mit einem Klick samt aller zugehörigen Daten wiederhergestellt werden, bevor sie automatisch endgültig bereinigt werden.

### Passwörter, Mitglieder-Bearbeitung & CSV-Export
Zum Schutz aller Konten werden Passwörter ausschließlich verschlüsselt gespeichert und niemals im Klartext angezeigt oder exportiert:
- **Mitgliederliste & Bearbeitung:** In der Mitgliederverwaltung erscheint beim Passwort nur noch ein Platzhalter (`••••••••`). Wenn du die Daten eines bestehenden Mitglieds bearbeitest, bleibt das Feld **Passwort** bewusst leer – nur wenn du dort ein neues Passwort einträgst, wird das bestehende Passwort überschrieben.
- **CSV-Export:** Beim Herunterladen der Mitgliederliste als CSV-Datei werden nur Stammdaten und Rollen exportiert – bestehende Passwörter sind aus Sicherheitsgründen nicht enthalten. Beim Neu-Import über die CSV-Vorlage lassen sich weiterhin Startpasswörter vergeben, die beim Speichern sofort verschlüsselt werden.
- **Bestätigungsdialoge:** Kritische Aktionen (z. B. das Löschen von Terminen, Kategorien oder Turnieren) fragen nun über ein einheitliches Hinweisfenster direkt in der App nach deiner Bestätigung, statt Browser-Systemfenster zu öffnen.

### Eindeutige Benutzernamen & Schutz vor Doppelkonten
Jeder Benutzername darf im gesamten System (über alle Vereine hinweg) **genau einmal** vorkommen. So kann eine Person mit einem einzigen Login in mehreren Vereinen spielen, ohne dass es zu Verwechslungen oder Anmeldeproblemen kommt.
- **Beim Anlegen eines Mitglieds:** Existiert der gewünschte Benutzername bereits (z. B. in einem anderen Verein oder als älterer Alt-Eintrag), hängt das System keine Zahl mehr automatisch an (kein stilles `name2`). Stattdessen erscheint ein übersichtliches Hinweisfenster.
  - *Bestehendes Konto übernehmen:* Handelt es sich um dieselbe Person aus einem anderen Verein, kannst du sie direkt mit der gewünschten Rolle deinem Verein hinzufügen.
  - *Alt-Eintrag vorhanden:* Zeigt der Hinweis einen älteren oder doppelten Eintrag an, bitte den Super-Admin um Prüfung und Bereinigung im [Rohdaten- & Altartefakt-Scanner](./super-admin.md#dubletten-prävention--rohdaten-scanner).
- **Bei der Anmeldung:** Erkennt das System beim Login einen Konflikt mit einem älteren Anmeldekonto, wird bewusst kein zusätzliches Zweitkonto erstellt. Du erhältst eine klare Meldung und der Administrator sieht den Fall sofort in der Bereinigungs-Übersicht.
- **Anmeldung nur beim eigenen Verein:** Du kannst dich ausschließlich auf der Seite eines Vereins anmelden, in dem dein Konto als Spieler oder Administrator hinterlegt ist (Ausnahme: Super-Admins). Bei einem fremden Verein bleibt die Anmeldung geschlossen, ohne automatisch umzuschalten. Wenn du in mehreren Vereinen Mitglied bist, kannst du dich bei jedem deiner Vereine anmelden oder nach dem Einloggen oben über den Vereinswechsler umschalten.
- **Sichtbarkeit in mehreren Vereinen:** Die Spielerliste eines Vereins zeigt alle Mitglieder, die diesem Verein aktiv zugeordnet sind – auch dann, wenn ihr Hauptkonto ursprünglich in einem anderen Verein angelegt wurde. Wird eine Vereinsmitgliedschaft entfernt, verschwindet die Person dort sofort aus der Liste.

