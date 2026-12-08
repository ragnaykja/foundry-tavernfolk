export const MODULE_ID = "tavernfolk";

/** Localize a key from this module's namespace. */
export function t(key, data) {
  const full = `TAVERNFOLK.${key}`;
  return data ? game.i18n.format(full, data) : game.i18n.localize(full);
}

/** Random integer in [min, max]. */
export function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** Pick a random element of an array (undefined if empty). */
export function pick(arr) {
  if ( !arr?.length ) return undefined;
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Pick n distinct random elements. */
export function pickMany(arr, n) {
  const copy = [...arr];
  const out = [];
  while ( copy.length && (out.length < n) ) out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  return out;
}

/** Weighted pick: entries need a numeric `weight` (default 1). */
export function pickWeighted(arr, weightFn = e => e.weight ?? 1) {
  const total = arr.reduce((s, e) => s + Math.max(0, weightFn(e)), 0);
  if ( total <= 0 ) return pick(arr);
  let roll = Math.random() * total;
  for ( const e of arr ) {
    roll -= Math.max(0, weightFn(e));
    if ( roll <= 0 ) return e;
  }
  return arr.at(-1);
}

/** Roll 4d6, drop the lowest. */
export function roll4d6DropLowest() {
  const dice = [randInt(1, 6), randInt(1, 6), randInt(1, 6), randInt(1, 6)].sort((a, b) => a - b);
  return dice[1] + dice[2] + dice[3];
}

export function abilityMod(score) {
  return Math.floor((score - 10) / 2);
}

/** Escape text for safe use in HTML. */
export function esc(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Fetch a JSON data file from this module. */
export async function loadJSON(path) {
  const url = `modules/${MODULE_ID}/${path}`;
  const response = await fetch(url);
  if ( !response.ok ) throw new Error(`${MODULE_ID} | Could not load ${url} (${response.status})`);
  return response.json();
}

/** Find or create a (possibly nested) actor folder by path segments. */
export async function ensureFolder(segments) {
  let parent = null;
  for ( const name of segments.filter(Boolean) ) {
    let folder = game.folders.find(f => (f.type === "Actor") && (f.name === name)
      && ((f.folder?.id ?? null) === (parent?.id ?? null)));
    if ( !folder ) folder = await Folder.create({ name, type: "Actor", folder: parent?.id ?? null });
    parent = folder;
  }
  return parent;
}
