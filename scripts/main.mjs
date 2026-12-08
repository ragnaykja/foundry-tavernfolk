import { MODULE_ID, t } from "./util.mjs";
import { registerSettings } from "./settings.mjs";
import { Library } from "./library.mjs";
import { GeneratorApp } from "./generator-app.mjs";
import { createVolk } from "./volk.mjs";
import { createCombatant, createCombatants } from "./combat.mjs";

let app = null;

/** Open (or bring to front) the Tavernfolk window. */
function openGenerator() {
  app ??= new GeneratorApp();
  app.render({ force: true });
  return app;
}

Hooks.once("init", () => {
  registerSettings();
});

Hooks.once("ready", () => {
  if ( game.system.id !== "dnd5e" ) {
    console.warn(`${MODULE_ID} | Tavernfolk only supports the dnd5e system.`);
    return;
  }

  // Public API, e.g. for macros:
  //   game.modules.get("tavernfolk").api.createVolk({ count: 6, scene: "tavern" })
  //   game.modules.get("tavernfolk").api.createCombatant({ level: 5 })
  game.modules.get(MODULE_ID).api = {
    open: openGenerator,
    createVolk,
    createCombatant,
    createCombatants,
    resetCache: () => Library.reset()
  };

  // Compendium content may change while the world is running.
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) {
    Hooks.on(hook, item => { if ( item.pack ) Library.reset(); });
  }
});

Hooks.on("renderActorDirectory", (directory, html) => {
  if ( game.system.id !== "dnd5e" ) return;
  if ( !game.user.can("ACTOR_CREATE") ) return;
  const root = html instanceof HTMLElement ? html : html[0];
  if ( !root || root.querySelector(".tavernfolk-open") ) return;

  const button = document.createElement("button");
  button.type = "button";
  button.classList.add("tavernfolk-open");
  button.innerHTML = `<i class="fa-solid fa-beer-mug-empty"></i> ${t("OpenButton")}`;
  button.addEventListener("click", event => {
    event.preventDefault();
    openGenerator();
  });

  const actions = root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
  actions?.append(button);
});
