# Tavernfolk

**NPCs auf Knopfdruck für Foundry VTT und D&D 5e.**

Tavernfolk bietet zwei Arten von NPCs:

| Typ | Wofür | Was entsteht |
|---|---|---|
| **Volk** | Räume füllen: Wirt, Gäste, Händler, Wachen … | Einfache NPC-Akteure mit passendem Wertekasten, Beruf, Aussehen, Wesen, Eigenart, Ziel, Geheimnis und Gerücht. Mehrere auf einmal. |
| **Kampf-Ready** | Gegner und Verbündete, die sofort kämpfen können | Vollständige Charaktere mit Klasse, Subklasse, Stufe 1–20, Spezies, Hintergrund, allen Klassen-Features, Fertigkeiten, Attributserhöhungen, Trefferpunkten, Zaubern und Ausrüstung. |

## Bedienung

1. Modul aktivieren und den Tab **Akteure** öffnen.
2. Oben auf **Tavernfolk** klicken.
3. Im Tab **Volk** Anzahl und Szene wählen (z. B. *Taverne*: Der erste NPC ist dann der Wirt). Optional Beruf, Spezies und Geschlecht festlegen.
4. Im Tab **Kampf-Ready** Klasse, Subklasse, Stufe, Spezies und Hintergrund wählen oder auf *Zufällig* lassen.

Die NPCs landen im Ordner `Tavernfolk/Volk/<Szene>` bzw. `Tavernfolk/Kampf-Ready`.

## Regelwerk (2014 / 2024)

Tavernfolk liest die dnd5e-Einstellung **Regelversion** der Welt aus und nimmt nur Inhalte, die dazu passen (`system.source.rules` bzw. das Regelwerk-Flag des Kompendiums). In den Modul-Einstellungen lässt sich das auch fest auf 2014, 2024 oder „beide mischen“ stellen.

## Kompendien wählen

Unter **Einstellungen → Tavernfolk → Kompendien auswählen** werden alle Item-Kompendien mit ihrem Inhalt aufgelistet (Klassen, Subklassen, Spezies, Hintergründe, Zauber, Ausrüstung). Nur markierte Kompendien werden verwendet. *Nur passendes Regelwerk* markiert automatisch alle passenden Kompendien.

Gibt es eine Klasse oder Spezies in mehreren Kompendien (z. B. SRD und das Spielerhandbuch-Modul), gewinnt das Kompendium, das nicht vom System selbst stammt.

Alle Zuordnungen laufen über sprachunabhängige Kennungen (`identifier`, `baseItem`). Übersetzte Kompendien (z. B. über Babele) funktionieren deshalb ebenfalls.

## So entsteht ein Kampf-NPC

Tavernfolk lässt das **Advancement-System von dnd5e** ohne Dialog durchlaufen, also genau das, was beim Hochleveln eines Spielercharakters passiert. Alle Auswahlen werden dabei automatisch getroffen:

- **Attributswerte:** Standard-Array oder 4W6, verteilt nach den Prioritäten der Klasse.
- **Attributserhöhungen:** gehen in die Hauptattribute der Klasse (inklusive Hintergrund-Boni bei 2024).
- **Fertigkeiten und Proficiencies:** klassentypische Wahl, sonst zufällig.
- **Wahl-Features** (z. B. Kampfstil, Elfenlinie): zufällig aus den gültigen Optionen.
- **Zauber:** Zaubertricks und vorbereitete Zauber aus der Klassen-Zauberliste, bevorzugt aus den höchsten verfügbaren Graden.
- **Ausrüstung:** klassentypische Waffen und Rüstung, mit der Stufe besser werdend (Kettenhemd → Schienenpanzer → Plattenpanzer).

Kampf-NPCs werden als Akteurtyp *Charakter* angelegt, damit Klassen-Features, Zauberplätze und Trefferpunkte vom System berechnet werden. Ihre Tokens sind trotzdem wie NPC-Tokens eingestellt: nicht verknüpft, Haltung wählbar, ohne eigene Sicht.

## Namen

Für jedes Volk gibt es eine eigene Namensliste mit 50 männlichen, 50 weiblichen und 40 Familien- bzw. Clan-Namen: Mensch, Zwerg, Elf, Halbling, Gnom, Drachenblütige, Tiefling, Ork, Goliath und Aasimar. Halbelfen und Halborks mischen die Listen ihrer Eltern.

Die Listen liegen in `data/names/*.json` und lassen sich leicht erweitern.

## Porträts & Tokens

Tavernfolk bringt 100 Porträts mit: jeder der 37 Volk-Berufe und jede der 13 Klassen je einmal männlich und weiblich. Die Bilder liegen als 384-px-WebP in `assets/tokens/` (zusammen ca. 2,4 MB) und werden im dynamischen Token-Ring von Foundry angezeigt, eingefärbt nach Gesinnung.

**Eigene Bilder:** In den Einstellungen lässt sich ein eigener Token-Ordner wählen. Bilder dort haben Vorrang. Dateinamen:

```text
<beruf|klasse>-<m|f>[-<spezies>]-<nr>.webp
innkeeper-f-1.webp
smith-m-dwarf-2.webp
paladin-m-3.png
```

Die Dateien können direkt im Ordner oder in den Unterordnern `volk/` und `kampf/` liegen. Mehrere Nummern pro Beruf werden zufällig verteilt.

**Fallback**, wenn kein passendes Bild existiert:

1. eigener Ordner, dann mitgelieferte Bilder: Beruf/Klasse + Geschlecht + Spezies, dann ohne Spezies
2. dasselbe mit dem anderen Geschlecht
3. Volk: ähnlicher Beruf (Gast, Reisender, Diener) · Kampf-Ready: Klassen-Icon aus dem Kompendium (z. B. für Homebrew-Klassen)
4. Foundry-Standardbild

Ohne Treffer bleibt der Token-Ring aus, damit Icons nicht abgeschnitten werden. Porträts und Ring lassen sich in den Einstellungen abschalten.

Die Porträts wurden von Ragna mit KI erstellt und dürfen zusammen mit dem Modul verwendet werden.

## Makro-API

```js
const tf = game.modules.get("tavernfolk").api;
tf.open();
await tf.createVolk({ count: 8, scene: "tavern" });
await tf.createCombatant({ level: 7 });          // komplett zufällig
await tf.createCombatants({ count: 4, level: 3 }); // eine kleine Gruppe
```

Szenen: `any`, `tavern`, `market`, `street`, `temple`, `harbor`, `manor`, `road`.

## Voraussetzungen

- Foundry VTT v13 oder v14
- dnd5e 5.3 oder neuer (getestet gegen den Code von dnd5e 6.1)

## Contributors

- Ragna
- [ragnaykja](https://github.com/ragnaykja)
