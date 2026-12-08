import { loadJSON, pick, randInt, esc, t } from "./util.mjs";

let contentPromise = null;

/** Load the flavour content (occupations, traits...) for the current language, falling back to German. */
export function loadContent() {
  contentPromise ??= (async () => {
    try {
      return await loadJSON(`data/volk/${game.i18n.lang}.json`);
    } catch {
      return loadJSON("data/volk/de.json");
    }
  })();
  return contentPromise;
}

/** Simple stat block templates for everyday folk. */
export const TEMPLATES = {
  commoner: { abilities: [10, 10, 10, 10, 10, 10], hd: 1, cr: 0 },
  laborer: { abilities: [13, 10, 12, 9, 10, 10], hd: 2, cr: 0 },
  performer: { abilities: [9, 13, 10, 10, 10, 14], hd: 1, cr: 0 },
  scholar: { abilities: [8, 10, 10, 14, 12, 10], hd: 1, cr: 0 },
  acolyte: { abilities: [10, 10, 10, 10, 14, 11], hd: 2, cr: 0.25 },
  guard: { abilities: [13, 12, 12, 10, 11, 10], hd: 2, cr: 0.125 },
  bandit: { abilities: [11, 12, 12, 10, 10, 10], hd: 2, cr: 0.125 },
  scout: { abilities: [11, 14, 12, 11, 13, 11], hd: 3, cr: 0.5 },
  noble: { abilities: [11, 12, 11, 12, 14, 16], hd: 2, cr: 0.125 },
  thug: { abilities: [15, 11, 14, 10, 10, 11], hd: 5, cr: 0.5 },
  veteran: { abilities: [16, 13, 14, 10, 11, 10], hd: 9, cr: 3 }
};

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];

/** Rough maximum ages per name set, used to pick a believable age. */
const MAX_AGE = {
  human: 80, dwarf: 350, elf: 700, halfling: 150, gnome: 400, dragonborn: 80,
  tiefling: 100, orc: 60, goliath: 80, aasimar: 160
};
const ADULT_AGE = {
  human: 18, dwarf: 50, elf: 100, halfling: 20, gnome: 40, dragonborn: 15,
  tiefling: 18, orc: 14, goliath: 18, aasimar: 18
};

/** Roll an age and its label for a species name set. */
export function rollAge(nameSet, labels) {
  const adult = ADULT_AGE[nameSet] ?? 18;
  const max = MAX_AGE[nameSet] ?? 80;
  const span = max - adult;
  const roll = Math.random();
  let key;
  let age;
  if ( roll < 0.15 ) { key = "young"; age = randInt(Math.round(adult * 0.85), adult + Math.round(span * 0.05)); }
  else if ( roll < 0.6 ) { key = "adult"; age = randInt(adult, adult + Math.round(span * 0.3)); }
  else if ( roll < 0.85 ) { key = "middle"; age = randInt(adult + Math.round(span * 0.3), adult + Math.round(span * 0.6)); }
  else if ( roll < 0.97 ) { key = "old"; age = randInt(adult + Math.round(span * 0.6), adult + Math.round(span * 0.85)); }
  else { key = "venerable"; age = randInt(adult + Math.round(span * 0.85), max); }
  return { age, label: labels[key] ?? key };
}

/** Roll the personal details shared by Volk and Kampf-Ready NPCs. */
export function rollPersona(content) {
  return {
    build: pick(content.build),
    appearance: pick(content.appearance),
    hair: pick(content.hair),
    clothing: pick(content.clothing),
    personality: pick(content.personality),
    mannerism: pick(content.mannerism),
    motivation: pick(content.motivation),
    secret: pick(content.secret),
    mood: pick(content.mood),
    rumor: pick(content.rumor)
  };
}

/** Build the biography HTML for an NPC. */
export function biographyHTML({ name, role, speciesName, age, persona, pronoun, extra = [] }) {
  const row = (label, value) => value ? `<li><strong>${esc(label)}:</strong> ${esc(value)}</li>` : "";
  return `
<h2>${esc(name)}</h2>
<p><em>${esc([role, speciesName, age ? `${age.label} (${age.age})` : ""].filter(Boolean).join(" · "))}</em></p>
<h3>${t("Bio.Look")}</h3>
<p>${esc(t("Bio.LookText", {
    pronoun, build: persona.build, appearance: persona.appearance, hair: persona.hair, clothing: persona.clothing
  }))}</p>
<h3>${t("Bio.Roleplay")}</h3>
<ul>
  ${row(t("Bio.Personality"), persona.personality)}
  ${row(t("Bio.Mannerism"), persona.mannerism)}
  ${row(t("Bio.Mood"), persona.mood)}
  ${row(t("Bio.Motivation"), persona.motivation)}
</ul>
<h3>${t("Bio.GMOnly")}</h3>
<ul>
  ${row(t("Bio.Secret"), persona.secret)}
  ${row(t("Bio.Rumor"), persona.rumor)}
  ${extra.map(([l, v]) => row(l, v)).join("")}
</ul>`.trim();
}
