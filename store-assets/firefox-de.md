# Firefox Add-ons (AMO) — GitSyncMarks (Deutsch)
<!-- See firefox-meta.md for Privacy, Test Instructions, and Distribution -->

### Name
GitSyncMarks

### Summary (max 250 characters)
Lesezeichen-Sync zu Ihrem Git-Repository. Linkwarden, Smart Search, Bitwarden-Backup, Setup-Assistent. Bidirektional, sicher, privat. Volle Firefox-Unterstützung. Ohne Mittelsmann.

### Detailed Description
GitSyncMarks synchronisiert Ihre Lesezeichen bidirektional mit Ihrem eigenen Git-Repository — große Hosting-Plattformen und selbst gehostete Git-Server. Ohne Mittelsmann, ohne Drittserver – Ihre Daten bleiben vollständig unter Ihrer Kontrolle.

Highlights

- Multi-Provider Git-Sync: Verbinden Sie Ihren Git-Host oder selbst gehosteten Server — jedes Profil nutzt eigenen Anbieter und URL. Vollständige Anbieterliste: https://github.com/d0dg3r/GitSyncMarks/blob/main/docs/PROVIDERS.md
- Profil-Transfer & Push-Mirrors: Lesezeichen zwischen Profilen kopieren (ersetzen oder zusammenführen); optionale Push-only-Backup-Remotes nach jedem Sync.
- Live-Sync-Fortschritt: Schritttext beim Push, Pull und Profilwechsel (z. B. `3 / 12 Dateien` oder `1 von 3` Schritte).
- Bitwarden-kompatibles Vault-Backup zu Git: Passwortgeschützte Vault-Exporte im Repo speichern, optional extra verschlüsselt; Remote-Backups auflisten, herunterladen oder löschen.
- Neue Startseite: Status, Ablauf und alle Einstellungen als Kacheln, dazu ein Popup mit Profilwechsel.
- Sync-Verlauf & Wiederherstellung: Vergangene Commits durchsuchen, Änderungen per Diff-Vorschau prüfen und jeden früheren Lesezeichen-Stand mit einem Klick wiederherstellen.
- Remote-Waisen bereinigen: Remote-Lesezeichendateien in der Vorschau anzeigen und löschen, die lokal nicht mehr existieren.
- Linkwarden-Synergie: Seiten oder Links direkt in Ihre Linkwarden-Instanz speichern — Viewport-Screenshots, Kollektions-Sync und vordefinierte Tags.
- Smart Search: Dedizierte, blitzschnelle Lesezeichen-Suche mit Hell/Dunkel-Themes und vollständiger Tastaturbedienung.
- Geführter Setup-Assistent: Verbindungstest prüft nur den Zugriff; Sie wählen Pull, Merge/Sync, Push, Ordner-Setup oder Überspringen — mit Bestätigung vor jedem Schreibzugriff aufs Repository.
- Self-Hosted-Git-Performance: Schnelle Git-Tree- und Blob-Lesevorgänge sowie Single-Commit-Pushes auf kompatiblen Hosts (Contents-API-Fallback bei Bedarf).
- Kontextmenü: Schnellordner, Lesezeichen-Suche-Popup, Alle aus Ordner öffnen, Favicon kopieren/herunterladen und Profilaktionen per Rechtsklick.
- Einstellungs-Sync zu Git: Verschlüsseltes Einstellungs-Backup (`settings.enc`) im Repository — Konfiguration geräteübergreifend teilen.

Kernfunktionen

- Private-by-Design: Direkte Kommunikation mit der Git-Provider-API. Keine Dritten sehen Ihre Daten.
- Firefox-optimiert: Unterstützt native Lesezeichenstrukturen (Symbolleiste, Menü, Andere).
- Three-Way-Merge: Industrietauglicher Sync behandelt gleichzeitige Änderungen auf mehreren Geräten automatisch.
- Einzeldatei-Speicherung: Jedes Lesezeichen ist eine lesbare JSON-Datei – ideal für Versionierung und manuelle Bearbeitung im Git-Repo.
- Multiple Profile: Bis zu 10 getrennte Profile für Beruf, Privatleben oder Projekte, jeweils mit eigenem Repository.
- Automatisierung: Lesezeichen-JSON per git oder mit der enthaltenen GitHub-Action-Vorlage zum Repo hinzufügen; die Erweiterung importiert sie beim nächsten Sync.
- Generierte Dateien: README.md (Übersicht), bookmarks.html (Import-Datei), RSS-Feed und dashy-conf.yml — optional pro Datei.
- Design & i18n: Hell-, Dunkel- und Auto-Themes; einstellbare UI-Dichte (kompakt / mittel / groß); 12 Sprachen.

Begleit-App
Nutzen Sie die GitSyncMarks-App (mobil und Desktop), um Ihre Lesezeichen direkt aus Ihrem Git-Repository zu verwalten. (Hinweis: Firefox für Android unterstützt keinen direkten Lesezeichen-Sync via Erweiterungen – nutzen Sie die App dafür.)

GitSyncMarks ist Open Source: https://github.com/d0dg3r/GitSyncMarks

### Categories
Lesezeichen

### Tags
lesezeichen, sync, github, gitlab, backup, automatisierung
