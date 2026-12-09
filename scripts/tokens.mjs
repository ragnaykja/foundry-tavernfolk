import { MODULE_ID, pick, loadJSON } from "./util.mjs";

/**
 * Token and portrait art for generated NPCs.
 *
 * File names follow `<key>-<m|f>[-<species>]-<n>.<ext>`, e.g. `innkeeper-f-1.webp` or `smith-m-dwarf-2.webp`.
 * `key` is the occupation id (Volk) or class identifier (Kampf-Ready). Several numbered variants are picked at random.
 *
 * Lookup order (first hit wins; custom folder before bundled art at every step):
 *   1. key + gender + species
 *   2. key + gender, art without species
 *   3. same key, other gender (steps 1-2 again); art for a different species is never used
 *   4. caller-supplied fallback keys (e.g. a similar occupation)
 *   5. caller-supplied fallback image (e.g. the class icon), then Foundry's default
 */

const BUNDLED_ROOT = `modules/${MODULE_ID}/assets/tokens`;
const FILE_PATTERN = /^([a-z0-9_]+)-([mf])(?:-([a-z0-9_-]+?))?-(\d+)\.(webp|png|jpe?g|svg|avif)$/i;
const DEFAULT_IMG = "icons/svg/mystery-man.svg";

/** Occupations without own art fall back to these, in order. */
const VOLK_FALLBACK = ["guest", "traveler", "servant"];

let bundledCache = null;
let customCache = null;
let customCacheFolder = null;

/** Parse a list of file paths into an index: kind -> key -> [{ gender, species, path }]. */
function buildIndex(entries) {
  const index = { volk: {}, kampf: {} };
  for ( const { kind, path } of entries ) {
    const file = decodeURIComponent(path.split("/").pop());
    const match = file.match(FILE_PATTERN);
    if ( !match || !index[kind] ) continue;
    const [, key, gender, species] = match;
    (index[kind][key.toLowerCase()] ??= []).push({ gender, species: species?.toLowerCase() ?? null, path });
  }
  return index;
}

/** The art shipped with the module, listed in assets/tokens/index.json. */
async function bundledIndex() {
  if ( bundledCache ) return bundledCache;
  try {
    const list = await loadJSON("assets/tokens/index.json");
    const entries = [];
    for ( const kind of ["volk", "kampf"] ) {
      for ( const file of list[kind] ?? [] ) entries.push({ kind, path: `${BUNDLED_ROOT}/${kind}/${file}` });
    }
    bundledCache = buildIndex(entries);
  } catch(err) {
    console.warn(`${MODULE_ID} | Could not load bundled token index`, err);
    bundledCache = buildIndex([]);
  }
  return bundledCache;
}

/** The world's custom token folder: files in `volk/` and `kampf/` subfolders, or flat in the folder itself. */
async function customIndex() {
  const folder = String(game.settings.get(MODULE_ID, "tokenFolder") ?? "").trim().replace(/\/+$/, "");
  if ( !folder ) return null;
  if ( customCache && (customCacheFolder === folder) ) return customCache;

  const FP = foundry.applications.apps.FilePicker.implementation;
  const source = (typeof ForgeVTT !== "undefined") && ForgeVTT.usingTheForge ? "forgevtt" : "data";
  const browse = async dir => {
    try { return (await FP.browse(source, dir)).files ?? []; } catch { return []; }
  };

  const entries = [];
  for ( const kind of ["volk", "kampf"] ) {
    for ( const path of await browse(`${folder}/${kind}`) ) entries.push({ kind, path });
  }
  // Flat folder: a file counts for both kinds, the key decides which one actually matches.
  for ( const path of await browse(folder) ) {
    entries.push({ kind: "volk", path }, { kind: "kampf", path });
  }
  customCache = buildIndex(entries);
  customCacheFolder = folder;
  return customCache;
}

/** Forget cached file lists (after the custom folder changed). */
export function resetTokenCache() {
  bundledCache = null;
  customCache = null;
  customCacheFolder = null;
}

/**
 * Find variants for one key and gender. Art for the right species wins over generic art (in any index);
 * art made for a different species is never used.
 */
function candidates(indices, kind, key, gender, species) {
  const tests = species ? [e => e.species === species, e => !e.species] : [e => !e.species];
  for ( const test of tests ) {
    for ( const index of indices ) {
      const found = (index?.[kind]?.[key] ?? []).filter(e => (e.gender === gender) && test(e));
      if ( found.length ) return found;
    }
  }
  return [];
}

/**
 * Pick token art for a generated NPC.
 * @param {object} options
 * @param {"volk"|"kampf"} options.kind
 * @param {string} options.key                 Occupation id or class identifier.
 * @param {"m"|"f"} options.gender
 * @param {string} [options.species]           Species key (name set id such as "dwarf").
 * @param {string[]} [options.fallbackKeys]    Further keys to try when `key` has no art at all.
 * @param {string} [options.fallbackImg]       Image to use when nothing matched.
 * @returns {Promise<{src: string, bundled: boolean, matched: boolean}>}
 */
export async function pickTokenArt({ kind, key, gender, species, fallbackKeys = [], fallbackImg }) {
  const fallback = { src: fallbackImg || DEFAULT_IMG, bundled: false, matched: false };
  if ( !game.settings.get(MODULE_ID, "tokenArt") ) return fallback;

  const indices = [await customIndex(), await bundledIndex()].filter(Boolean);
  const other = gender === "f" ? "m" : "f";
  const keys = [key, ...fallbackKeys].filter(Boolean).map(k => String(k).toLowerCase());
  species = species?.toLowerCase();

  for ( const k of keys ) {
    let found = candidates(indices, kind, k, gender, species);
    if ( !found.length ) found = candidates(indices, kind, k, other, species);
    if ( found.length ) {
      const choice = pick(found);
      return { src: choice.path, bundled: choice.path.startsWith(BUNDLED_ROOT), matched: true };
    }
  }
  return fallback;
}

/** Fallback occupation keys for Volk art. */
export function volkFallbackKeys(occupationId) {
  return VOLK_FALLBACK.filter(k => k !== occupationId);
}

/**
 * Token data for a portrait: busts look best inside Foundry's dynamic token ring, which also
 * shows the disposition colour. Plain icons (fallbacks) keep the normal square texture.
 */
export function tokenTextureData(art) {
  const ring = art.matched && game.settings.get(MODULE_ID, "tokenRing");
  return {
    texture: { src: art.src },
    ring: ring
      ? { enabled: true, subject: { texture: art.src, scale: 1 } }
      : { enabled: false }
  };
}
