import "@spiritvale/plugin-sdk/tokens.css";
import "./style.css";
import {
  createApi,
  createHudRoot,
  createPlugin,
  wireHudShell,
  type CooldownSlot,
  type SkillCatalogEntry,
} from "@spiritvale/plugin-sdk";

const PLUGIN_ID = "local.spiritvale.cooldownmanager";

type Profile = {
  characterId: string;
  characterName: string;
  showOverlay: boolean;
  iconSize: number;
  overlayOpacity: number;
  verticalLayout: boolean;
  skillsPerLine: number;
  gapX: number;
  gapY: number;
  selectedSkills: string;
};

const defaults: Profile = {
  characterId: "",
  characterName: "",
  showOverlay: true,
  iconSize: 48,
  overlayOpacity: 100,
  verticalLayout: false,
  skillsPerLine: 8,
  gapX: 6,
  gapY: 6,
  selectedSkills: "",
};

const ANCESTORS: Record<string, string[]> = {
  Warrior: ["Warrior"],
  Berserker: ["Berserker", "Warrior"],
  "Dragon Knight": ["Dragon Knight", "Warrior"],
  "Blade Master": ["Blade Master", "Warrior"],
  Revenant: ["Revenant", "Warrior"],
  Mage: ["Mage"],
  Wizard: ["Wizard", "Mage"],
  Chronomancer: ["Chronomancer", "Mage"],
  Spellblade: ["Spellblade", "Mage"],
  Rogue: ["Rogue"],
  Assassin: ["Assassin", "Rogue"],
  Shinobi: ["Shinobi", "Rogue"],
  Nightshade: ["Nightshade", "Rogue"],
  Jester: ["Jester", "Rogue"],
  Knight: ["Knight"],
  Paladin: ["Paladin", "Knight"],
  Summoner: ["Summoner"],
  Necromancer: ["Necromancer", "Summoner"],
  Druid: ["Druid", "Summoner"],
  Warlock: ["Warlock", "Summoner"],
  Acolyte: ["Acolyte"],
  Priest: ["Priest", "Acolyte"],
  Monk: ["Monk", "Acolyte"],
  Scout: ["Scout"],
  Gunslinger: ["Gunslinger", "Scout"],
  Ranger: ["Ranger", "Scout"],
  Mechanist: ["Mechanist"],
  Alchemist: ["Alchemist"],
  Weaver: ["Weaver"],
};

type TrackedSkill = { id: string; displayName: string; spriteId?: string | null };

function clampProfile(p: Profile): Profile {
  p.iconSize = Math.min(96, Math.max(24, p.iconSize));
  p.overlayOpacity = Math.min(100, Math.max(10, p.overlayOpacity));
  p.skillsPerLine = Math.min(16, Math.max(1, Math.round(p.skillsPerLine)));
  p.gapX = Math.min(48, Math.max(0, p.gapX));
  p.gapY = Math.min(48, Math.max(0, p.gapY));
  p.selectedSkills ??= "";
  return p;
}

function profileKey(id: string): string {
  return `sv-plugin:${PLUGIN_ID}:profile:${id || "default"}`;
}

function loadProfile(id: string, name: string): Profile {
  try {
    const raw = localStorage.getItem(profileKey(id));
    if (raw) {
      const p = clampProfile({ ...defaults, ...JSON.parse(raw), characterId: id, characterName: name || JSON.parse(raw).characterName });
      return p;
    }
  } catch {
    /* defaults */
  }
  return clampProfile({ ...defaults, characterId: id, characterName: name });
}

function saveProfile(p: Profile): void {
  clampProfile(p);
  localStorage.setItem(profileKey(p.characterId || "default"), JSON.stringify(p));
}

function selectedIds(p: Profile): string[] {
  if (!p.selectedSkills.trim()) return [];
  const out: string[] = [];
  for (const part of p.selectedSkills.split(/[,;|]/)) {
    const id = part.trim();
    if (id && !out.some((x) => x.toLowerCase() === id.toLowerCase())) out.push(id);
  }
  return out;
}

function setSelected(p: Profile, ids: string[]): void {
  p.selectedSkills = ids.join(",");
}

function shouldHide(id: string): boolean {
  const u = id.toUpperCase();
  return u.startsWith("NPC_") || u === "AUTOATTACK" || u === "MOUNT" || u.startsWith("GAMEMASTER");
}

const ARCHETYPE_NAMES: Record<number, string> = {
  [-1]: "Novice",
  0: "Warrior",
  1: "Mage",
  2: "Rogue",
  3: "Knight",
  4: "Summoner",
  5: "Acolyte",
  6: "Scout",
  10: "Paladin",
  11: "Dragon Knight",
  12: "Berserker",
  13: "Revenant",
  14: "Priest",
  15: "Monk",
  16: "Wizard",
  17: "Chronomancer",
  18: "Druid",
  19: "Warlock",
  20: "Assassin",
  21: "Shinobi",
  22: "Gunslinger",
  23: "Ranger",
  24: "Jester",
  25: "Nightshade",
  26: "Necromancer",
  27: "Spellblade",
  28: "Blade Master",
  29: "Mechanist",
  30: "Alchemist",
  31: "Weaver",
};

function classLineage(className?: string | null): Set<string> {
  const set = new Set<string>();
  if (!className) return set;
  const line = ANCESTORS[className] ?? Object.entries(ANCESTORS).find(([k]) => k.toLowerCase() === className.toLowerCase())?.[1];
  if (line) line.forEach((c) => set.add(c.toLowerCase()));
  else set.add(className.toLowerCase());
  return set;
}

const CLASS_KEY = `sv-plugin:${PLUGIN_ID}:lastClass`;

type LastClass = { className?: string | null; archetypeId?: number | null };

function loadLastClass(): LastClass {
  try {
    return JSON.parse(localStorage.getItem(CLASS_KEY) || "{}") as LastClass;
  } catch {
    return {};
  }
}

function saveLastClass(className?: string | null, archetypeId?: number | null): void {
  if (!className && archetypeId == null) return;
  localStorage.setItem(CLASS_KEY, JSON.stringify({ className: className || null, archetypeId: archetypeId ?? null }));
}

function inferClassFromSkills(): LastClass {
  const votes = new Map<number, number>();
  const nameVotes = new Map<string, number>();
  if (!catalog.length) return {};
  for (const id of observed) {
    const skill = catalog.find((s) => s.id.toLowerCase() === id.toLowerCase());
    if (!skill || shouldHide(skill.id)) continue;
    if (skill.archetypeId != null) votes.set(skill.archetypeId, (votes.get(skill.archetypeId) ?? 0) + 1);
    if (skill.className) {
      const key = skill.className.toLowerCase();
      nameVotes.set(key, (nameVotes.get(key) ?? 0) + 1);
    }
  }
  let bestArch: number | undefined;
  let bestArchN = 0;
  for (const [arch, n] of votes) {
    if (n > bestArchN || (n === bestArchN && (bestArch == null || arch > bestArch))) {
      bestArch = arch;
      bestArchN = n;
    }
  }
  let bestName: string | undefined;
  let bestNameN = 0;
  for (const [name, n] of nameVotes) {
    if (n > bestNameN) {
      bestName = name;
      bestNameN = n;
    }
  }
  const className = (bestArch != null ? ARCHETYPE_NAMES[bestArch] : undefined) ||
    (bestName ? Object.keys(ANCESTORS).find((k) => k.toLowerCase() === bestName) || bestName : undefined);
  return { className, archetypeId: bestArch };
}

function resolvedLocal(): { className?: string | null; archetypeId?: number | null } {
  const live = api.Character.local;
  const last = loadLastClass();
  const inferred = inferClassFromSkills();
  if (live?.classConfirmed && (live.className || live.archetypeId != null)) {
    saveLastClass(live.className, live.archetypeId);
    return { className: live.className ?? null, archetypeId: live.archetypeId ?? null };
  }
  const className = live?.className || last.className || inferred.className || null;
  const archetypeId = live?.archetypeId ?? last.archetypeId ?? inferred.archetypeId ?? null;
  return { className, archetypeId };
}

function localClasses(_local?: { className?: string | null; archetypeId?: number | null } | null): Set<string> {
  const src = resolvedLocal();
  let set = classLineage(src.className);
  if (!set.size && src.archetypeId != null) {
    const name = ARCHETYPE_NAMES[src.archetypeId];
    if (name) set = classLineage(name);
  }
  return set;
}

function skillMatchesClass(s: SkillCatalogEntry, classes: Set<string>, arch: number | null | undefined): boolean {
  if (s.className && classes.has(s.className.toLowerCase())) return true;
  if (s.archetypeId != null) {
    if (arch != null && s.archetypeId === arch) return true;
    const skillClass = ARCHETYPE_NAMES[s.archetypeId];
    if (skillClass && classes.has(skillClass.toLowerCase())) return true;
  }
  return false;
}

const root = createHudRoot("#app");
root.innerHTML = `
  <div class="hud" id="hud">
    <div class="strip" id="strip" aria-label="Skill cooldowns"></div>
    <p class="status" id="status">Enter the world to load learned skills</p>
  </div>
  <aside class="config" id="config" hidden>
    <header>
      <h1>Cooldown Manager</h1>
      <p>Unlock HUDs to drag. Settings in Plugin Manager opens this panel in its own window.</p>
    </header>
      <p class="note" id="grenade-note"></p>
      <button type="button" class="toggle" id="opt-overlay">Overlay ON</button>
      <label class="slider"><span id="lbl-size">Icon size 48</span><input type="range" id="opt-size" min="24" max="96" value="48" /></label>
      <label class="slider"><span id="lbl-opacity">Opacity 100%</span><input type="range" id="opt-opacity" min="10" max="100" value="100" /></label>
      <p class="section">Layout</p>
      <div class="pair">
        <button type="button" class="layout on" id="opt-h">Horizontal</button>
        <button type="button" class="layout" id="opt-v">Vertical</button>
      </div>
      <label class="slider"><span id="lbl-perline">Skills per line 8</span><input type="range" id="opt-perline" min="1" max="16" value="8" /></label>
      <label class="slider"><span id="lbl-gapx">Horizontal gap 6</span><input type="range" id="opt-gapx" min="0" max="48" value="6" /></label>
      <label class="slider"><span id="lbl-gapy">Vertical gap 6</span><input type="range" id="opt-gapy" min="0" max="48" value="6" /></label>
      <p class="section">Learned skills — toggle to track · ↑↓ reorder</p>
      <div class="picker" id="picker"></div>
      <div class="pair">
        <button type="button" class="accent" id="btn-refresh">Refresh list</button>
        <button type="button" id="btn-close">Close</button>
      </div>
      <p class="foot" id="foot"></p>
    </aside>
`;

const hud = root.querySelector("#hud") as HTMLElement;
const strip = root.querySelector("#strip") as HTMLElement;
const statusEl = root.querySelector("#status") as HTMLElement;
const config = root.querySelector("#config") as HTMLElement;
const pickerEl = root.querySelector("#picker") as HTMLElement;
const overlayBtn = root.querySelector("#opt-overlay") as HTMLButtonElement;
const optSize = root.querySelector("#opt-size") as HTMLInputElement;
const optOpacity = root.querySelector("#opt-opacity") as HTMLInputElement;
const optH = root.querySelector("#opt-h") as HTMLButtonElement;
const optV = root.querySelector("#opt-v") as HTMLButtonElement;
const optPerLine = root.querySelector("#opt-perline") as HTMLInputElement;
const optGapX = root.querySelector("#opt-gapx") as HTMLInputElement;
const optGapY = root.querySelector("#opt-gapy") as HTMLInputElement;
const lblSize = root.querySelector("#lbl-size") as HTMLElement;
const lblOpacity = root.querySelector("#lbl-opacity") as HTMLElement;
const lblPerLine = root.querySelector("#lbl-perline") as HTMLElement;
const lblGapX = root.querySelector("#lbl-gapx") as HTMLElement;
const lblGapY = root.querySelector("#lbl-gapy") as HTMLElement;
const foot = root.querySelector("#foot") as HTMLElement;
const grenadeNote = root.querySelector("#grenade-note") as HTMLElement;

const api = await createApi();
const shell = await createPlugin();
const hudShell = wireHudShell(shell, { fitTarget: hud, config });

let profile = loadProfile("default", "");
const observed = new Set<string>();
const spriteCache = new Map<string, string | null>();
let cdStamp = Date.now();
let catalog: SkillCatalogEntry[] = [];
let picker: TrackedSkill[] = [];

function sessionId(): string {
  const local = api.Character.local;
  const id = local?.characterId || local?.displayName || "";
  if (!id || id === "You" || id === "Local Player") return "";
  return id;
}

function sessionName(): string {
  return api.Character.local?.displayName || "";
}

function ensureProfile(): void {
  const id = sessionId();
  if (!id) return;
  if (profile.characterId === id) {
    if (sessionName() && profile.characterName !== sessionName()) {
      profile.characterName = sessionName();
      saveProfile(profile);
    }
    return;
  }
  const previous = profile;
  profile = loadProfile(id, sessionName());
  if (!selectedIds(profile).length) {
    const fromPrev = selectedIds(previous);
    const fromDefault = selectedIds(loadProfile("default", ""));
    const inherited = fromPrev.length ? fromPrev : fromDefault;
    if (inherited.length) {
      setSelected(profile, inherited);
      saveProfile(profile);
    }
  }
}

function touch(): void {
  clampProfile(profile);
  saveProfile(profile);
  syncConfigUi();
  renderStrip();
}

function syncConfigUi(): void {
  overlayBtn.textContent = profile.showOverlay ? "Overlay ON" : "Overlay OFF";
  overlayBtn.classList.toggle("on", profile.showOverlay);
  overlayBtn.classList.toggle("off", !profile.showOverlay);
  optSize.value = String(profile.iconSize);
  optOpacity.value = String(profile.overlayOpacity);
  optPerLine.value = String(profile.skillsPerLine);
  optGapX.value = String(profile.gapX);
  optGapY.value = String(profile.gapY);
  lblSize.textContent = `Icon size ${Math.round(profile.iconSize)}`;
  lblOpacity.textContent = `Opacity ${Math.round(profile.overlayOpacity)}%`;
  lblPerLine.textContent = `Skills per line ${profile.skillsPerLine}`;
  lblGapX.textContent = `Horizontal gap ${Math.round(profile.gapX)}`;
  lblGapY.textContent = `Vertical gap ${Math.round(profile.gapY)}`;
  optH.classList.toggle("on", !profile.verticalLayout);
  optV.classList.toggle("on", profile.verticalLayout);
  const name = profile.characterName || profile.characterId || "—";
  foot.textContent = `${name} · tracked ${selectedIds(profile).length} skill(s)`;
}

async function skillIcon(skillId: string, spriteId?: string | null): Promise<string | null> {
  const key = spriteId || skillId;
  if (spriteCache.has(key)) return spriteCache.get(key)!;
  let sid = spriteId;
  if (!sid) {
    const resolved = await api.Sprites.resolveSkill(skillId);
    sid = resolved.spriteId;
  }
  const url = await api.Sprites.resolveSpritePath(sid);
  spriteCache.set(key, url);
  return url;
}

function cdFor(id: string): CooldownSlot | undefined {
  const slot = api.cooldowns.find((s) => s.skillId.toLowerCase() === id.toLowerCase());
  if (!slot) return undefined;
  const elapsed = Date.now() - cdStamp;
  return { ...slot, remainingMs: Math.max(0, slot.remainingMs - elapsed) };
}

function formatTimer(ms: number): string {
  if (ms <= 50) return "";
  const s = ms / 1000;
  return s >= 10 ? `${Math.ceil(s)}` : s.toFixed(1);
}

type SlotEls = {
  id: string;
  root: HTMLDivElement;
  icon: HTMLDivElement;
  img: HTMLImageElement | null;
  glyph: HTMLSpanElement;
  timer: HTMLSpanElement;
};

const stripSlots = new Map<string, SlotEls>();
let lastClassKey = "";
let lastPickerSig = "";

function clearStripSlots(): void {
  stripSlots.clear();
  strip.replaceChildren();
}

function applyStripGrid(count: number): void {
  const size = profile.iconSize;
  const perLine = profile.skillsPerLine;
  const n = Math.max(count, 1);
  let cols: number;
  let rows: number;
  if (profile.verticalLayout) {
    rows = Math.min(perLine, n);
    cols = Math.ceil(n / perLine);
  } else {
    cols = Math.min(perLine, n);
    rows = Math.ceil(n / perLine);
  }
  strip.style.gridTemplateColumns = `repeat(${cols}, ${size}px)`;
  strip.style.gridTemplateRows = `repeat(${rows}, ${size}px)`;
  strip.style.columnGap = `${profile.gapX}px`;
  strip.style.rowGap = `${profile.gapY}px`;
  strip.style.opacity = String(profile.overlayOpacity / 100);
}

function makeSlot(id: string): SlotEls {
  const root = document.createElement("div");
  root.className = "slot ready";
  root.dataset.skill = id.toLowerCase();
  const icon = document.createElement("div");
  icon.className = "icon";
  const glyph = document.createElement("span");
  glyph.className = "glyph";
  glyph.textContent = id.slice(0, 1);
  const timer = document.createElement("span");
  timer.className = "cd-text";
  icon.append(glyph, timer);
  root.appendChild(icon);
  return { id, root, icon, img: null, glyph, timer };
}

async function fillSlotIcon(els: SlotEls): Promise<void> {
  const id = els.id;
  const resolved = await api.Sprites.resolveSkill(id);
  if (!stripSlots.has(id.toLowerCase())) return;
  const label = resolved.displayName || id;
  els.glyph.textContent = label.slice(0, 1);
  const url = await skillIcon(id, resolved.spriteId);
  if (!stripSlots.has(id.toLowerCase()) || !url) return;
  if (els.img) {
    if (els.img.getAttribute("src") !== url) els.img.src = url;
    return;
  }
  const img = document.createElement("img");
  img.alt = "";
  img.draggable = false;
  img.addEventListener("load", () => {
    els.glyph.hidden = true;
  });
  img.addEventListener("error", () => {
    img.remove();
    els.img = null;
    els.glyph.hidden = false;
  });
  els.img = img;
  els.icon.insertBefore(img, els.glyph);
  img.src = url;
}

function tickSlot(els: SlotEls): void {
  const size = profile.iconSize;
  const cd = cdFor(els.id);
  const remaining = cd?.remainingMs ?? 0;
  const max = cd?.durationMs ?? remaining;
  const onCd = remaining > 50 && max > 1;
  const pct = onCd && max > 1 ? Math.min(1, Math.max(0, remaining / max)) : onCd ? 1 : 0;
  els.root.className = "slot" + (onCd ? " cooling" : " ready");
  els.root.style.width = `${size}px`;
  els.root.style.height = `${size}px`;
  els.icon.style.width = `${size}px`;
  els.icon.style.height = `${size}px`;
  els.icon.style.setProperty("--cd", String(pct));
  els.timer.textContent = onCd ? formatTimer(remaining) : "";
}

function syncStripSlots(ids: string[]): void {
  const keep = new Set(ids.map((id) => id.toLowerCase()));
  for (const [key, els] of [...stripSlots]) {
    if (keep.has(key)) continue;
    els.root.remove();
    stripSlots.delete(key);
  }
  let orderOk = strip.childElementCount === ids.length;
  if (orderOk) {
    for (let i = 0; i < ids.length; i++) {
      if ((strip.children[i] as HTMLElement).dataset.skill !== ids[i]!.toLowerCase()) {
        orderOk = false;
        break;
      }
    }
  }
  for (const id of ids) {
    const key = id.toLowerCase();
    let els = stripSlots.get(key);
    if (!els) {
      els = makeSlot(id);
      stripSlots.set(key, els);
      void fillSlotIcon(els);
      orderOk = false;
    }
    if (!orderOk) strip.appendChild(els.root);
    tickSlot(els);
  }
}

function renderStrip(): void {
  ensureProfile();
  const editing = document.documentElement.classList.contains("sv-editing");
  const ids = selectedIds(profile);
  const hasClass = localClasses().size > 0;
  if (!profile.showOverlay && !editing) {
    strip.hidden = true;
    statusEl.hidden = true;
    if (stripSlots.size) clearStripSlots();
    return;
  }
  if (!ids.length && !editing) {
    strip.hidden = true;
    statusEl.hidden = false;
    statusEl.textContent = api.isCapturing
      ? hasClass
        ? "Open Settings and toggle skills to track"
        : "Enter the world to load learned skills"
      : "Start Capture in Plugin Manager.";
    if (stripSlots.size) clearStripSlots();
    return;
  }
  statusEl.hidden = true;
  strip.hidden = false;
  applyStripGrid(Math.max(ids.length, 1));
  if (ids.length === 0) {
    if (stripSlots.size) clearStripSlots();
    if (!strip.querySelector(".slot.empty")) {
      const dummy = document.createElement("div");
      dummy.className = "slot empty";
      dummy.style.width = `${profile.iconSize}px`;
      dummy.style.height = `${profile.iconSize}px`;
      strip.appendChild(dummy);
    } else {
      const dummy = strip.querySelector(".slot.empty") as HTMLElement;
      dummy.style.width = `${profile.iconSize}px`;
      dummy.style.height = `${profile.iconSize}px`;
    }
    return;
  }
  strip.querySelector(".slot.empty")?.remove();
  syncStripSlots(ids);
}

async function refreshPicker(): Promise<void> {
  ensureProfile();
  if (!catalog.length) catalog = await api.Sprites.listSkills();
  const classes = localClasses();
  const arch = resolvedLocal().archetypeId;
  const byId = new Map<string, TrackedSkill>();
  for (const s of catalog) {
    if (shouldHide(s.id)) continue;
    if (!classes.size && arch == null) continue;
    if (!skillMatchesClass(s, classes, arch)) continue;
    byId.set(s.id.toLowerCase(), { id: s.id, displayName: s.displayName, spriteId: s.spriteId });
  }
  const selected = selectedIds(profile);
  for (const id of [...observed, ...selected]) {
    if (!id || byId.has(id.toLowerCase())) continue;
    const resolved = await api.Sprites.resolveSkill(id);
    byId.set(id.toLowerCase(), { id, displayName: resolved.displayName, spriteId: resolved.spriteId });
  }
  const ordered: TrackedSkill[] = [];
  const seen = new Set<string>();
  for (const id of selected) {
    const skill = byId.get(id.toLowerCase()) ?? {
      id,
      displayName: (await api.Sprites.resolveSkill(id)).displayName,
      spriteId: (await api.Sprites.resolveSkill(id)).spriteId,
    };
    ordered.push(skill);
    seen.add(skill.id.toLowerCase());
  }
  const rest = [...byId.values()]
    .filter((s) => !seen.has(s.id.toLowerCase()))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  picker = [...ordered, ...rest];
  const listSig = picker.map((s) => s.id.toLowerCase()).join("|");
  const selSig = selectedIds(profile).map((s) => s.toLowerCase()).join("|");
  const sig = `${listSig}::${selSig}`;
  if (listSig === lastPickerSig.split("::")[0] && pickerEl.querySelector(".pick-row")) {
    lastPickerSig = sig;
    updatePickerTracked();
    return;
  }
  lastPickerSig = sig;
  await renderPicker();
}

function updatePickerTracked(): void {
  const selected = new Set(selectedIds(profile).map((s) => s.toLowerCase()));
  for (const row of pickerEl.querySelectorAll<HTMLElement>(".pick-row")) {
    const id = row.querySelector<HTMLButtonElement>("[data-act='toggle']")?.dataset.id;
    if (!id) continue;
    const tracked = selected.has(id.toLowerCase());
    row.classList.toggle("on", tracked);
    for (const arrow of row.querySelectorAll<HTMLButtonElement>(".arrow")) {
      arrow.disabled = !tracked;
    }
    const track = row.querySelector<HTMLButtonElement>("[data-act='toggle']");
    if (track) {
      track.classList.toggle("on", tracked);
      track.classList.toggle("off", !tracked);
      track.textContent = tracked ? "ON" : "OFF";
    }
  }
}

async function renderPicker(): Promise<void> {
  pickerEl.replaceChildren();
  if (!picker.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = localClasses().size
      ? "No catalog skills for this class yet"
      : "Enter the world to load learned skills";
    pickerEl.appendChild(p);
    return;
  }
  const selected = new Set(selectedIds(profile).map((s) => s.toLowerCase()));
  for (const skill of picker) {
    const tracked = selected.has(skill.id.toLowerCase());
    const row = document.createElement("div");
    row.className = "pick-row" + (tracked ? " on" : "");
    const icon = await skillIcon(skill.id, skill.spriteId);
    const name = skill.displayName || skill.id;
    row.innerHTML = `
      ${icon ? `<img src="${icon}" alt="" />` : `<span class="glyph-sm">${name.slice(0, 1)}</span>`}
      <span class="pick-name">${name.length > 22 ? name.slice(0, 21) + "…" : name}</span>
      <button type="button" class="arrow" data-act="up" data-id="${skill.id}" ${tracked ? "" : "disabled"}>↑</button>
      <button type="button" class="arrow" data-act="down" data-id="${skill.id}" ${tracked ? "" : "disabled"}>↓</button>
      <button type="button" class="track ${tracked ? "on" : "off"}" data-act="toggle" data-id="${skill.id}">${tracked ? "ON" : "OFF"}</button>
    `;
    const img = row.querySelector("img");
    if (img) {
      img.addEventListener("error", () => {
        img.replaceWith(Object.assign(document.createElement("span"), {
          className: "glyph-sm",
          textContent: name.slice(0, 1),
        }));
      });
    }
    pickerEl.appendChild(row);
  }
}

function toggleTracked(id: string): void {
  const list = selectedIds(profile);
  const idx = list.findIndex((x) => x.toLowerCase() === id.toLowerCase());
  if (idx >= 0) list.splice(idx, 1);
  else list.push(id);
  setSelected(profile, list);
  touch();
  void refreshPicker();
}

function moveTracked(id: string, delta: number): void {
  const list = selectedIds(profile);
  const idx = list.findIndex((x) => x.toLowerCase() === id.toLowerCase());
  if (idx < 0) return;
  const dest = idx + delta;
  if (dest < 0 || dest >= list.length) return;
  const a = list[dest];
  const b = list[idx];
  if (a == null || b == null) return;
  list[dest] = b;
  list[idx] = a;
  setSelected(profile, list);
  touch();
  void refreshPicker();
}

overlayBtn.addEventListener("click", () => {
  profile.showOverlay = !profile.showOverlay;
  touch();
});
optH.addEventListener("click", () => {
  profile.verticalLayout = false;
  touch();
});
optV.addEventListener("click", () => {
  profile.verticalLayout = true;
  touch();
});
optSize.addEventListener("input", () => {
  profile.iconSize = Number(optSize.value);
  touch();
});
optOpacity.addEventListener("input", () => {
  profile.overlayOpacity = Number(optOpacity.value);
  touch();
});
optPerLine.addEventListener("input", () => {
  profile.skillsPerLine = Number(optPerLine.value);
  touch();
});
optGapX.addEventListener("input", () => {
  profile.gapX = Number(optGapX.value);
  touch();
});
optGapY.addEventListener("input", () => {
  profile.gapY = Number(optGapY.value);
  touch();
});
document.querySelector("#btn-refresh")?.addEventListener("click", () => void refreshPicker());
document.querySelector("#btn-close")?.addEventListener("click", () => {
  void hudShell.setConfig(false);
});
pickerEl.addEventListener("click", (ev) => {
  const btn = (ev.target as HTMLElement).closest("button") as HTMLButtonElement | null;
  if (!btn?.dataset.act || !btn.dataset.id) return;
  if (btn.dataset.act === "toggle") toggleTracked(btn.dataset.id);
  if (btn.dataset.act === "up") moveTracked(btn.dataset.id, -1);
  if (btn.dataset.act === "down") moveTracked(btn.dataset.id, 1);
});

api.onCooldownsChanged((skills) => {
  cdStamp = Date.now();
  for (const s of skills) if (!shouldHide(s.skillId)) observed.add(s.skillId);
});
api.Combat.onDamage((evt) => {
  const localId = api.Character.local?.actorId;
  const localName = api.Character.local?.displayName;
  const mine =
    (localId != null && evt.sourceActorId === localId) ||
    (!!localName && localName !== "You" && evt.sourceName?.toLowerCase() === localName.toLowerCase());
  if (mine && evt.skillLabel && !shouldHide(evt.skillLabel)) observed.add(evt.skillLabel);
  if (evt.skillLabel?.toLowerCase().includes("explosivegrenade") && mine) {
    grenadeNote.textContent = `grenade damage id=${evt.skillLabel}`;
  }
});
api.Character.onChanged(() => {
  ensureProfile();
  const live = api.Character.local;
  if (live?.classConfirmed && (live.className || live.archetypeId != null)) {
    saveLastClass(live.className, live.archetypeId);
  }
  syncConfigUi();
  renderStrip();
  const classKey = `${resolvedLocal().className ?? ""}:${resolvedLocal().archetypeId ?? ""}`;
  if (classKey !== lastClassKey) {
    lastClassKey = classKey;
    lastPickerSig = "";
    void refreshPicker();
  }
});
api.onCaptureStateChanged(() => renderStrip());
api.Protocol.onPacket((pkt) => {
  const id = String(pkt.fields?.["dto.Id"] ?? pkt.fields?.skillId ?? "");
  if (id.toLowerCase().includes("explosivegrenade")) {
    grenadeNote.textContent = `${pkt.rpcName ?? "packet"} id=${id}`;
  }
});

syncConfigUi();
renderStrip();
void refreshPicker();
window.addEventListener("storage", (ev) => {
  if (!ev.key?.startsWith(`sv-plugin:${PLUGIN_ID}`)) return;
  ensureProfile();
  const id = sessionId() || "default";
  profile = loadProfile(id, sessionName());
  syncConfigUi();
  renderStrip();
  void refreshPicker();
});
setInterval(() => renderStrip(), 100);
setInterval(() => {
  if (!config.hasAttribute("hidden") || window.__SV_PLUGIN__?.surface === "config") void refreshPicker();
}, 1500);
