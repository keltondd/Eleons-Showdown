import React, { useMemo, useState } from "react";
import { supabase } from "./lib/supabase.js";
import OnlinePlay from "./OnlinePlay.jsx";
import BattleArena from "./BattleArena.jsx";
import ReplayViewer from "./ReplayViewer.jsx";
import { createRoot } from "react-dom/client";
import { Swords, Users, Calculator, BookOpen, Trophy, Settings, Search, Plus, Trash2, Upload, ChevronRight, ChevronLeft, Zap, Shield, Heart, Activity, Clock3, Sparkles, Menu, X, Download, Info, Play, Target } from "lucide-react";
import "./styles.css";
import starterData from "./data/eleons.json";
import eleonIndex from "./data/eleonIndex.json";
import starterMoves from "./data/moves.json";
import heldItemData from "./data/items.json";
import passiveData from "./data/passives.json";
import { TYPES, TYPE_CHART, typeEffectiveness } from "./data/typeChart.js";
import { getAtlasSpriteUrl } from "./data/atlasSprites.js";
import { resolveSimpleTurn } from "./engine/eleonDamage.js";
import { getMoveActionSnapshots } from "./engine/battlePresentation.js";
import { createShowdownBattle, resolveShowdownTurn, getActiveMember, getKnockedOutActiveSides } from "./engine/showdownBattle.js";
import { parseShowdownTeamText } from "./engine/teamFormat.js";
import { normalizeSavedTeams } from "./teamStorage.js";
import { NATURES, getNatureMultiplier, getNatureDescription, getNatureShortDescription, normalizeNatureName } from "./data/natures.js";

const NAV = [
  { id: "home", label: "Overview", icon: Activity },
  { id: "team", label: "Team Builder", icon: Users },
  { id: "calculator", label: "Damage Calculator", icon: Calculator },
  { id: "battle", label: "Battle Lab", icon: Swords },
  { id: "dex", label: "Eleon Database", icon: BookOpen },
  { id: "types", label: "Type Chart", icon: Shield },
  { id: "abilities", label: "Abilities", icon: Sparkles },
  { id: "ranked", label: "Online Play", icon: Trophy }
];

const EMPTY_TEAM = Array.from({ length: 6 }, (_, i) => ({ slot: i + 1, eleon: null }));
const DEFAULT_MOVE = { name: "Custom move", power: 50, category: "physical", type: "Basic", accuracy: 100 };
const PASSIVE_LOOKUP = new Map(passiveData.passives.map(passive => [passive.name.toLowerCase(), passive]));
const ITEM_LOOKUP = new Map(heldItemData.items.map(item => [item.name, item]));
import { BATTLEFIELDS, nextBattlefield } from "./data/battlefields.js";
const IV_STAT_KEYS = ["hp", "attack", "defense", "magicAttack", "magicDefense", "speed"];
const MAX_TRAINING_POINTS = 60;
const MAX_TRAINING_POINTS_PER_STAT = 28;
function getEleonTrainingPoints(eleon) {
  const result = {};
  let remaining = MAX_TRAINING_POINTS;
  for (const key of IV_STAT_KEYS) {
    const requested = Math.max(0, Math.min(MAX_TRAINING_POINTS_PER_STAT, Math.floor(Number(eleon?.trainingPoints?.[key] ?? 0) || 0)));
    result[key] = Math.min(requested, remaining);
    remaining -= result[key];
  }
  return result;
}
function getTrainingPointTotal(eleon) {
  return Object.values(getEleonTrainingPoints(eleon)).reduce((total, value) => total + value, 0);
}
function getEleonIvs(eleon) { return Object.fromEntries(IV_STAT_KEYS.map(key => [key, Math.max(0, Math.min(31, Math.floor(Number(eleon?.ivs?.[key] ?? 31) || 0)))])); }
function getLevel50Stats(eleon) {
  if (!eleon?.baseStats) return {};
  const ivs = getEleonIvs(eleon);
  return Object.fromEntries(IV_STAT_KEYS.map(key => {
    const core = Math.floor((2 * Number(eleon.baseStats[key] || 1) + ivs[key]) / 2);
    const value = key === "hp" ? core + 60 : Math.floor((core + 5) * getNatureMultiplier(eleon.nature || "Steady", key));
    return [key, value + getEleonTrainingPoints(eleon)[key]];
  }));
}
function getCalculatorStat(eleon, key, nature, trainingPoints = null, level = 50, ivsOverride = null) {
  const base = Number(eleon?.baseStats?.[key]) || 1;
  const iv = (ivsOverride || getEleonIvs(eleon))[key];
  const levelCore = Math.floor(((2 * base + iv) * level) / 100);
  const raw = key === "hp" ? levelCore + level + 10 : Math.floor((levelCore + 5) * getNatureMultiplier(nature || "Steady", key));
  const tp = trainingPoints ? Math.max(0, Math.min(28, Math.floor(Number(trainingPoints[key]) || 0))) : getEleonTrainingPoints(eleon)[key];
  return raw + tp;
}
function getStageAdjustedStat(value, stage = 0) {
  const stat = Number(value);
  if (!Number.isFinite(stat)) return "—";
  const boundedStage = Math.max(-6, Math.min(6, Number(stage) || 0));
  const multiplier = boundedStage >= 0 ? (2 + boundedStage) / 2 : 2 / (2 - boundedStage);
  return Math.floor(stat * multiplier);
}
function getBaseStatTotal(eleon) {
  const keys = ["hp", "attack", "defense", "magicAttack", "magicDefense", "speed"];
  if (!eleon?.baseStats || !keys.every(key => eleon.baseStats[key] !== null && eleon.baseStats[key] !== undefined && eleon.baseStats[key] !== "" && Number.isFinite(Number(eleon.baseStats[key])))) return null;
  return keys.reduce((total, key) => total + Number(eleon.baseStats[key]), 0);
}
function buildAiMoveset(eleon, heldItem = "") {
  const learnset = (eleon.learnset ?? []).filter(move => move && typeof move.name === "string");
  const offense = Number(eleon.baseStats?.attack) || 1;
  const magic = Number(eleon.baseStats?.magicAttack) || 1;
  const ranked = learnset.map(move => ({
    move,
    score: (Number(move.power) > 0
      ? Number(move.power) * (Number(move.accuracy) || 100) / 100 * ((move.category === "special" || move.category === "magic") ? magic : offense)
      : 18) * ((eleon.types ?? []).includes(move.type) ? 1.25 : 1) * (0.82 + Math.random() * 0.36)
  })).sort((a,b) => b.score-a.score);
  const selected = [];
  const usedTypes = new Set();
  for (const item of ranked) {
    if (selected.length >= 4) break;
    if (!usedTypes.has(item.move.type)) { selected.push(item.move); usedTypes.add(item.move.type); }
  }
  for (const item of ranked) {
    if (selected.length >= 4) break;
    if (!selected.some(move => move.name === item.move.name)) selected.push(item.move);
  }
  const abilities = [eleon.passive, eleon.hiddenPassive].filter((name,index,list) => name && list.indexOf(name) === index);
  const passive = abilities.length ? abilities[Math.floor(Math.random() * abilities.length)] : "";
  return { ...eleon, passive, heldItem, moves: selected.map(move => move.name) };
}

function readSaved(key, fallback) {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; }
  catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}
function Stat({ label, value, icon: Icon }) {
  return <div className="stat"><span className="stat-icon"><Icon size={15}/></span><div><small>{label}</small><strong>{value}</strong></div></div>;
}
function Notice({ children }) {
  return <div className="notice"><Info size={17}/><span>{children}</span></div>;
}
function EmptyState({ title, body }) {
  return <div className="empty-state"><div className="empty-icon"><Sparkles size={22}/></div><h3>{title}</h3><p>{body}</p></div>;
}
function SearchableSelect({ value, options, onChange, placeholder = "Search or select…", className = "" }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find(option => option.value === value);
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (term ? options.filter(option => (option.label + " " + (option.detail || "")).toLowerCase().includes(term)) : options);
  }, [options, query]);
  function choose(option) { onChange(option.value); setQuery(""); setOpen(false); }
  return <div className={`searchable-select ${className}`}>
    <div className="searchable-select-input-wrap"><input role="combobox" aria-autocomplete="list" aria-expanded={open} value={open ? query : (selected?.label || "")} placeholder={placeholder} onFocus={() => { setOpen(true); setQuery(""); }} onClick={() => setOpen(true)} onChange={event => { setQuery(event.target.value); setOpen(true); }} onBlur={() => window.setTimeout(() => setOpen(false), 140)} onKeyDown={event => { if (event.key === "Escape") setOpen(false); if (event.key === "Enter" && filtered[0]) { event.preventDefault(); choose(filtered[0]); } if (event.key === "ArrowDown") setOpen(true); }} />
      <button type="button" aria-label="Show options" onMouseDown={event => event.preventDefault()} onClick={() => { setOpen(current => !current); setQuery(""); }}><ChevronRight size={15}/></button></div>
    {open && <div className="searchable-select-menu" role="listbox">{filtered.length ? filtered.map(option => <button type="button" role="option" aria-selected={option.value === value} key={option.value} className={`searchable-select-option ${option.value === value ? "selected" : ""}`} onPointerDown={event => { event.preventDefault(); choose(option); }}>{option.image && <img src={option.image} alt=""/>}<span><b>{option.label}</b>{option.detail && <small>{option.detail}</small>}</span></button>) : <div className="searchable-select-empty">No matches found</div>}</div>}
  </div>;
}

function AbilitySelect({ value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find(option => option.value === value);
  const filtered = options.filter(option => !query.trim() || (option.label + " " + (option.effect || "")).toLowerCase().includes(query.trim().toLowerCase()));
  function closeAndChoose(option) {
    setOpen(false);
    setQuery("");
    onChange(option.value);
  }
  return <div className="ability-select">
    <button type="button" className={`ability-select-trigger ${open ? "open" : ""}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => { setOpen(current => !current); setQuery(""); }} onKeyDown={event => { if (event.key === "Escape") { setOpen(false); setQuery(""); } }}>
      <span><b>{selected?.label || "No passive recorded"}</b><small>{selected?.effect || "Choose an ability for this Eleon."}</small></span><ChevronRight size={16}/>
    </button>
    {open && <div className="ability-select-menu" role="listbox" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setOpen(false); setQuery(""); } }}>
      <input autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} value={query} onChange={event => setQuery(event.target.value)} placeholder="Search abilities…" aria-label="Search abilities"/>
      {filtered.map(option => <button type="button" role="option" aria-selected={option.value === value} key={option.value || "none"} className={`ability-select-option ${option.value === value ? "selected" : ""}`} onPointerDown={event => { event.preventDefault(); closeAndChoose(option); }} onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); closeAndChoose(option); } }}>
        <b>{option.label}</b><small>{option.effect || "No description recorded."}</small>
      </button>)}
      {!filtered.length && <div className="ability-select-empty">No abilities match that search.</div>}
    </div>}
  </div>;
}
function App() {
  const [page, setPage] = useState(() => new URLSearchParams(window.location.search).has("spectate") ? "ranked" : "home");
  const [replayViewer, setReplayViewer] = useState(null);
  const [rankedUsage, setRankedUsage] = useState([]);
  const [rankedUsageError, setRankedUsageError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [roster, setRoster] = useState(() => {
    const starters = new Map(starterData.eleons.map(e => [e.id, e]));
    const indexed = eleonIndex.eleons.map(e => {
      const merged = { ...e, ...(starters.get(e.id) ?? {}), sprite: e.sprite, spriteSource: e.spriteSource };
      return { ...merged, baseStatTotal: getBaseStatTotal(merged) };
    });
    const byId = new Map(indexed.map(e => [e.id, e]));
    const savedRoster = readSaved("es-roster", []);
    (Array.isArray(savedRoster) ? savedRoster : []).forEach(saved => {
      if (!saved || typeof saved !== "object" || !saved.id) return;
      const current = byId.get(saved.id) ?? {};
      byId.set(saved.id, { ...current, ...saved,
        baseStats: current.baseStats ?? saved.baseStats ?? saved.stats ?? null,
        learnset: current.learnset?.length ? current.learnset : (saved.learnset ?? []),
        passive: current.passive || saved.passive || "",
        hiddenPassive: current.hiddenPassive || saved.hiddenPassive || "",
        sprite: current.sprite ?? saved.sprite, spriteSource: current.spriteSource ?? saved.spriteSource
      });
    });
    return [...byId.values()].map(e => ({ ...e, baseStatTotal: getBaseStatTotal(e) }));
  });
  const [savedTeams, setSavedTeams] = useState(() => normalizeSavedTeams(
    readSaved("es-teams", null),
    readSaved("es-team", EMPTY_TEAM),
    readSaved("es-team-name", "My Showdown Team")
  ));
  const [battleLabTeamId, setBattleLabTeamId] = useState(() => {
    const savedId = readSaved("es-battle-lab-team-id", readSaved("es-active-team-id", null));
    return savedTeams.some(item => item.id === savedId) ? savedId : savedTeams[0].id;
  });
  const [battleLabLeadId, setBattleLabLeadId] = useState("");
  const [activeTeamId, setActiveTeamId] = useState(() => {
    const savedId = readSaved("es-active-team-id", null);
    return savedTeams.some(item => item.id === savedId) ? savedId : savedTeams[0].id;
  });
  const [team, setTeam] = useState(() => {
    const activeId = readSaved("es-active-team-id", null);
    const selected = savedTeams.find(item => item.id === activeId) ?? savedTeams[0];
    return selected.slots.map(slot => {
      if (!slot.eleon) return slot;
      const canonical = roster.find(e => e.id === slot.eleon.id);
      return canonical ? { ...slot, eleon: { ...slot.eleon, ...canonical, heldItem: slot.eleon.heldItem ?? "", passive: slot.eleon.passive || canonical.passive } } : slot;
    });
  });
  const [teamName, setTeamName] = useState(() => {
    const activeId = readSaved("es-active-team-id", null);
    return (savedTeams.find(item => item.id === activeId) ?? savedTeams[0]).name;
  });
  const [search, setSearch] = useState("");
  const [rosterTypeFilter, setRosterTypeFilter] = useState("All types");
  const [rosterSort, setRosterSort] = useState("number");
  const [chartAttack, setChartAttack] = useState("Fire");
  const [chartDefend, setChartDefend] = useState("Flora");
  const [moveSearch, setMoveSearch] = useState("");
  const [editingSlot, setEditingSlot] = useState(null);
  const [previewEleonId, setPreviewEleonId] = useState(null);
  const [selectedDexEleonId, setSelectedDexEleonId] = useState(null);
  const [editingMovesSlot, setEditingMovesSlot] = useState(null);
  const [teamMoveSearch, setTeamMoveSearch] = useState("");
  const [teamMoveCategory, setTeamMoveCategory] = useState("All categories");
  const [activeMoveSlot, setActiveMoveSlot] = useState(0);
  const [importMessage, setImportMessage] = useState("");
  const [teamImportText, setTeamImportText] = useState("");
  const [teamImportMessage, setTeamImportMessage] = useState("");
  const [showTeamExport, setShowTeamExport] = useState(false);
  const [teamExportCopied, setTeamExportCopied] = useState(false);
  const [battleBusy, setBattleBusy] = useState(false);
  const [battleActionLabel, setBattleActionLabel] = useState("");
  const battleActionLock = React.useRef(false);
  const [attacker, setAttacker] = useState({ name: "Your attacker", level: 50, attack: 80, magicAttack: 80 });
  const [defender, setDefender] = useState({ name: "Opponent", hp: 180, defense: 70, magicDefense: 70 });
  const [move, setMove] = useState({ ...DEFAULT_MOVE });
  const [mods, setMods] = useState({ stab: 1.5, effectiveness: 1, other: 1, critical: 1 });
  const [calcAttackerId, setCalcAttackerId] = useState(starterData.eleons.find(e=>e.name==="Vinuki")?.id ?? starterData.eleons[0].id);
  const [calcDefenderId, setCalcDefenderId] = useState(starterData.eleons.find(e=>e.name==="Scoraptor")?.id ?? starterData.eleons[1]?.id);
  const [calcMoveNames, setCalcMoveNames] = useState(["","","",""]);
  const [calcDefenderMoveNames, setCalcDefenderMoveNames] = useState(["","","",""]);
  const [calcMoveDetail, setCalcMoveDetail] = useState("");
  const [calcAttackerNature, setCalcAttackerNature] = useState(() => team.find(slot => slot.eleon?.id === calcAttackerId)?.eleon?.nature || "Steady");
  const [calcDefenderNature, setCalcDefenderNature] = useState(() => team.find(slot => slot.eleon?.id === calcDefenderId)?.eleon?.nature || "Steady");
  const [calcAttackerTrainingPoints, setCalcAttackerTrainingPoints] = useState(() => getEleonTrainingPoints(team.find(slot => slot.eleon?.id === calcAttackerId)?.eleon));
  const [calcDefenderTrainingPoints, setCalcDefenderTrainingPoints] = useState(() => getEleonTrainingPoints(team.find(slot => slot.eleon?.id === calcDefenderId)?.eleon));
  const [calcAttackerIvs, setCalcAttackerIvs] = useState(() => getEleonIvs(team.find(slot => slot.eleon?.id === calcAttackerId)?.eleon));
  const [calcDefenderIvs, setCalcDefenderIvs] = useState(() => getEleonIvs(team.find(slot => slot.eleon?.id === calcDefenderId)?.eleon));
  const [calcLevel, setCalcLevel] = useState(50);
  const [calcHp, setCalcHp] = useState(100);
  const [calcAttackerStages, setCalcAttackerStages] = useState({ attack: 0, defense: 0, magicAttack: 0, magicDefense: 0, speed: 0 });
  const [calcDefenderStages, setCalcDefenderStages] = useState({ attack: 0, defense: 0, magicAttack: 0, magicDefense: 0, speed: 0 });
  const [calcTerrain, setCalcTerrain] = useState("None");
  const [calcAttackerAbility, setCalcAttackerAbility] = useState("");
  const [calcDefenderAbility, setCalcDefenderAbility] = useState("");
  const [calcAttackerHp, setCalcAttackerHp] = useState(100);
  const [calcAttackerStatus, setCalcAttackerStatus] = useState(false);
  const [calcDefenderStatus, setCalcDefenderStatus] = useState(false);
  const [calcCrit, setCalcCrit] = useState(false);
  const [calcReturnPage, setCalcReturnPage] = useState("battle");
  const [battle, setBattle] = useState(() => createShowdownBattle([starterData.eleons.find(e => e.name === "Vinuki")], [starterData.eleons.find(e => e.name === "Scoraptor")]));
  const battleReplayRef = React.useRef({ version: 1, startedAt: new Date().toISOString(), initialState: structuredClone(battle), turns: [] });
  const [battleAnimation, setBattleAnimation] = useState("");
  const [battleMoveCallout, setBattleMoveCallout] = useState(null);
  const [fieldCueKey, setFieldCueKey] = useState("initial");
  const [battlefield, setBattlefield] = useState(() => BATTLEFIELDS[Math.floor(Math.random() * BATTLEFIELDS.length)]);
  const battleLogRef = React.useRef(null);
  React.useEffect(() => { const log = battleLogRef.current; if (log) log.scrollTo({ top: log.scrollHeight, behavior: "smooth" }); }, [battle.log.length]);
  const [turnSeconds, setTurnSeconds] = useState(60);
  const [battleMenuTab, setBattleMenuTab] = useState("fight");
  const [aiDifficulty, setAiDifficulty] = useState("standard");
  const [battleSetupError, setBattleSetupError] = useState("");
  const [abilitySearch, setAbilitySearch] = useState("");

  React.useEffect(() => {
    let active = true;
    const refreshRankedUsage = async () => {
      const { data, error: usageError } = await supabase
        .from("es_ranked_eleon_usage")
        .select("usage_rank,eleon_id,eleon_name,usage_count,total_picks,usage_percent")
        .order("usage_percent", { ascending: false })
        .order("usage_count", { ascending: false })
        .limit(10);
      if (!active) return;
      if (usageError) setRankedUsageError(usageError.message || "Could not load ranked usage.");
      else {
        setRankedUsage(data || []);
        setRankedUsageError("");
      }
    };
    refreshRankedUsage();
    const interval = window.setInterval(refreshRankedUsage, 15000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);

  React.useEffect(() => save("es-roster", roster), [roster]);
  React.useEffect(() => {
    save("es-team", team);
    save("es-team-name", teamName);
    save("es-active-team-id", activeTeamId);
    setSavedTeams(current => {
      // Autosave may update an existing team, but must never recreate a deleted one.
      if (!current.some(item => item.id === activeTeamId)) return current;
      const snapshot = { id: activeTeamId, name: teamName, slots: team };
      return current.map(item => item.id === activeTeamId ? snapshot : item);
    });
  }, [team, teamName, activeTeamId]);
  React.useEffect(() => {
    if (!savedTeams.some(item => item.id === battleLabTeamId)) {
      const fallbackId = savedTeams.some(item => item.id === activeTeamId) ? activeTeamId : savedTeams[0]?.id;
      if (fallbackId) setBattleLabTeamId(fallbackId);
    }
  }, [savedTeams, activeTeamId, battleLabTeamId]);
  React.useEffect(() => save("es-battle-lab-team-id", battleLabTeamId), [battleLabTeamId]);
  React.useEffect(() => save("es-teams", savedTeams), [savedTeams]);
  React.useEffect(() => {
    if (page !== "battle" || battle.finished || battle.needsSwitch) {
      setTurnSeconds(60);
      return undefined;
    }
    setTurnSeconds(60);
    const timer = window.setInterval(() => {
      setTurnSeconds(seconds => {
        if (seconds <= 1) {
          window.clearInterval(timer);
          const active = getActiveMember(battle.left);
          const fallback = active?.moves.find(move => move.pp > 0 && !(active.tauntTurns > 0 && (move.category === "status" || move.power == null)));
          if (fallback) runBattleAction({ type: "move", move: fallback.name });
          else if (active?.moves.length && (active.moves.every(move => move.pp <= 0) || (active.tauntTurns > 0 && !active.moves.some(move => move.pp > 0 && move.category !== "status" && move.power != null)))) runBattleAction({ type: "struggle" });
          return 0;
        }
        return seconds - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [page, battle.turn, battle.needsSwitch, battle.finished, battle.left.activeIndex]);

  const filteredRoster = useMemo(() => {
    const statKeys = ["hp", "attack", "defense", "magicAttack", "magicDefense", "speed"];
    return roster
      .filter(e => [e.name, ...(e.types || []), e.passive, e.hiddenPassive, e.rarity].filter(Boolean).join(" ").toLowerCase().includes(search.toLowerCase()))
      .filter(e => rosterTypeFilter === "All types" || (e.types || []).includes(rosterTypeFilter))
      .sort((a,b) => {
        if (rosterSort === "name") return a.name.localeCompare(b.name);
        if (rosterSort === "number") return (a.number ?? 9999) - (b.number ?? 9999);
        if (rosterSort === "bst" || rosterSort === "bst-desc") return (getBaseStatTotal(b) ?? -1) - (getBaseStatTotal(a) ?? -1);
        if (rosterSort === "bst-asc") return (getBaseStatTotal(a) ?? Number.MAX_SAFE_INTEGER) - (getBaseStatTotal(b) ?? Number.MAX_SAFE_INTEGER);
        const match = /^(hp|attack|defense|magicAttack|magicDefense|speed)-(asc|desc)$/.exec(rosterSort);
        if (match && statKeys.includes(match[1])) {
          const [_, key, direction] = match;
          const av = Number(a.baseStats?.[key]), bv = Number(b.baseStats?.[key]);
          const diff = (Number.isFinite(av) ? av : -1) - (Number.isFinite(bv) ? bv : -1);
          return direction === "desc" ? -diff : diff;
        }
        return (a.number ?? 9999) - (b.number ?? 9999);
      });
  }, [roster, search, rosterTypeFilter, rosterSort]);
  const previewEleon = filteredRoster.find(e => e.id === previewEleonId) ?? filteredRoster[0] ?? null;
  const filteredMoves = useMemo(() => starterMoves.filter(m => m.name.toLowerCase().includes(moveSearch.toLowerCase()) || m.type.toLowerCase().includes(moveSearch.toLowerCase()) || m.category.toLowerCase().includes(moveSearch.toLowerCase()) || (m.effect || "").toLowerCase().includes(moveSearch.toLowerCase())), [moveSearch]);
  const teamCount = team.filter(s => s.eleon).length;
  const teamDefenseCoverage = useMemo(() => {
    const members = team.filter(slot => slot.eleon).map(slot => slot.eleon);
    return TYPES.map(type => {
      const matchups = members.map(eleon => ({ name: eleon.name, multiplier: typeEffectiveness(type, eleon.types || []) }));
      return {
        type,
        immuneTo: matchups.filter(item => item.multiplier === 0),
        resistedBy: matchups.filter(item => item.multiplier > 0 && item.multiplier < 1),
        weakTo: matchups.filter(item => item.multiplier > 1)
      };
    });
  }, [team]);
  const teamOffenseCoverage = useMemo(() => TYPES.map(defendingType => {
    const coveredBy = team.filter(slot => slot.eleon).map(slot => {
      const selectedMoves = (slot.moves || []).map(name => (slot.eleon.learnset || []).find(move => move.name === name)).filter(Boolean);
      const effectiveMoves = selectedMoves.filter(move => move.type && typeEffectiveness(move.type, [defendingType]) > 1);
      return effectiveMoves.length ? { name: slot.eleon.name, moves: effectiveMoves.map(move => move.name) } : null;
    }).filter(Boolean);
    return { type: defendingType, coveredBy };
  }), [team]);
  const teamSpeedProfile = useMemo(() => {
    const members = team.filter(slot => slot.eleon).map(slot => ({name:slot.eleon.name,speed:Number(slot.eleon.baseStats?.speed)||0})).sort((a,b)=>b.speed-a.speed);
    const values = members.map(item=>item.speed);
    return {members,average:values.length?Math.round(values.reduce((sum,value)=>sum+value,0)/values.length):0,fastest:members[0]||null,slowest:members[members.length-1]||null};
  },[team]);
  const teamThreats = useMemo(() => TYPES.map(type => {
    const matchups = team.filter(slot=>slot.eleon).map(slot=>({name:slot.eleon.name,multiplier:typeEffectiveness(type,slot.eleon.types||[])}));
    const weakTo=matchups.filter(item=>item.multiplier>1);
    return {type,weakTo,worst:Math.max(0,...matchups.map(item=>item.multiplier))};
  }).filter(item=>item.weakTo.length).sort((a,b)=>b.worst-a.worst||b.weakTo.length-a.weakTo.length).slice(0,5),[team]);
  const calcAttacker = roster.find(e=>e.id===calcAttackerId) ?? roster[0];
  const calcDefender = roster.find(e=>e.id===calcDefenderId) ?? roster[1] ?? roster[0];
  const calcAttackerBuild = team.find(slot => slot.eleon?.id === calcAttackerId)?.eleon;
  const calcDefenderBuild = team.find(slot => slot.eleon?.id === calcDefenderId)?.eleon;
  const calcAttackerStatsEleon = calcAttackerBuild ? { ...calcAttacker, ivs: calcAttackerBuild.ivs } : calcAttacker;
  const calcDefenderStatsEleon = calcDefenderBuild ? { ...calcDefender, ivs: calcDefenderBuild.ivs } : calcDefender;
  const updateCalcTp = (setter, key, value, current) => {
    const nextValue = Math.max(0, Math.min(28, Math.floor(Number(value) || 0)));
    const otherTotal = Object.entries(current).reduce((sum, [stat, points]) => sum + (stat === key ? 0 : Number(points) || 0), 0);
    setter({ ...current, [key]: Math.min(nextValue, 60 - otherTotal) });
  };
  const calcMoves = (calcAttacker?.learnset ?? []).filter(m=>Number(m.power)>0 && calcMoveNames.includes(m.name));
  const resultRows = useMemo(()=>calcMoveNames.filter(Boolean).map(name=>{
    const m=(calcAttacker?.learnset??[]).find(x=>x.name===name); if(!m)return null;
    const special=m.category==="magic"||m.category==="special";
    const attackKey=special?"magicAttack":"attack";
    const defenseKey=special?"magicDefense":"defense";
    const attackerAbility=calcAttackerAbility || calcAttacker?.passive || "";
    const defenderAbility=calcDefenderAbility || calcDefender?.passive || "";
    const stage=s=>s>=0?(2+s)/2:2/(2-s);
    const hpLow=calcAttackerHp<=25;
    const moveText=(m.name+" "+(m.effect||"")).toLowerCase();
    const isContact=/\b(punch|kick|claw|bite|chomp|slash|maw|bash|strike|tackle|crash)\b/.test(moveText);
    const isSound=/\b(sound|bellow|scream|song|voice|howl|roar)\b/.test(moveText);
    const isBiting=/\b(bite|chomp|maw|fang)\b/.test(moveText);
    const isSlashing=/\b(slash|blade|cut|scythe)\b/.test(moveText);
    const isPunching=/\b(punch|fist)\b/.test(moveText);
    let effectiveType=m.type;
    if(attackerAbility==="Enlighten" && m.type==="Basic") effectiveType="Fairy";
    if(attackerAbility==="Firepower" && m.type==="Basic") effectiveType="Fire";
    let abilityMultiplier=1;
    const abilityReasons=[];
    const boost=(factor,reason)=>{abilityMultiplier*=factor;abilityReasons.push(reason);};
    if(attackerAbility==="Raw Power") boost(1.3,"Raw Power ×1.3");
    if(attackerAbility==="Mastery" && (calcAttacker?.types??[]).includes(effectiveType)) boost(2,"Mastery ×2");
    if(attackerAbility==="Amplifier" && isSound) boost(1.3,"Amplifier ×1.3");
    if(attackerAbility==="Savage" && isContact) boost(1.3,"Savage ×1.3");
    if(attackerAbility==="Sharp Teeth" && isBiting) boost(1.3,"Sharp Teeth ×1.3");
    if(attackerAbility==="Slasher" && isSlashing) boost(1.3,"Slasher ×1.3");
    if(attackerAbility==="Slugger" && isPunching) boost(1.3,"Slugger ×1.3");
    if(attackerAbility==="Enlighten" && m.type==="Basic") boost(1.3,"Enlighten ×1.3");
    if(attackerAbility==="Firepower" && m.type==="Basic") boost(1.3,"Firepower ×1.3");
    if(attackerAbility==="Floromancy" && calcTerrain==="Overgrown" && special) boost(1.3,"Floromancy ×1.3");
    if(attackerAbility==="Gale Storm" && calcTerrain==="Gale Storm" && effectiveType==="Air") boost(1.5,"Gale Storm ×1.5");
    if(attackerAbility==="Thermal Power" && calcTerrain==="Burning" && !special) boost(1.3,"Thermal Power ×1.3");
    if(attackerAbility==="Grow" && hpLow && effectiveType==="Flora") boost(1.5,"Grow ×1.5 (≤25% HP)");
    if(attackerAbility==="Scorch" && hpLow && effectiveType==="Fire") boost(1.5,"Scorch ×1.5 (≤25% HP)");
    if(attackerAbility==="Drench" && hpLow && effectiveType==="Water") boost(1.5,"Drench ×1.5 (≤25% HP)");
    if(attackerAbility==="Tenacity" && calcAttackerStatus) boost(1.5,"Tenacity ×1.5 (status)");
    if(attackerAbility==="Adrenaline Rush") boost(2,"Adrenaline Rush ×2 (assumed active)");
    const stab=(calcAttacker?.types??[]).includes(effectiveType)?1.5:1;
    let eff=typeEffectiveness(effectiveType,calcDefender?.types??[]);
    if(defenderAbility==="See-through") eff=eff<1?1:eff;
    const terrain=calcTerrain==="Overgrown"?(effectiveType==="Flora"?1.25:effectiveType==="Water"?.75:1):calcTerrain==="Gale Storm"?(effectiveType==="Air"?1.5:1):1;
    let defenseAbilityMultiplier=1;
    if(defenderAbility==="Tough Shell") defenseAbilityMultiplier*=1.3;
    if(defenderAbility==="Chunky" && ["Fire","Frost"].includes(effectiveType)) defenseAbilityMultiplier*=2;
    if(defenderAbility==="Cheerful" && eff>1) defenseAbilityMultiplier/=0.75;
    if(defenderAbility==="Solid" && eff>1) defenseAbilityMultiplier/=0.75;
    if(defenderAbility==="Celestial Veil" && calcHp===100) defenseAbilityMultiplier*=2;
    const atk=getCalculatorStat(calcAttackerStatsEleon,attackKey,calcAttackerNature,calcAttackerTrainingPoints,calcLevel,calcAttackerIvs);
    const def=getCalculatorStat(calcDefenderStatsEleon,defenseKey,calcDefenderNature,calcDefenderTrainingPoints,calcLevel,calcDefenderIvs)*defenseAbilityMultiplier;
    const base=(((2*calcLevel/5+2)*(Number(m.power)||0)*(atk*stage(calcAttackerStages[attackKey] ?? 0))/(Math.max(1,def*stage(calcDefenderStages[defenseKey] ?? 0)))/50)+2);
    const rolls=Array.from({length:16},(_,i)=>Math.floor(base*stab*eff*terrain*abilityMultiplier*(calcCrit?1.5:1)*(.85+i*.01)));
    const min=Math.min(...rolls),max=Math.max(...rolls),hp=Math.max(1,getCalculatorStat(calcDefenderStatsEleon,"hp",calcDefenderNature,calcDefenderTrainingPoints,calcLevel,calcDefenderIvs));
    return {m,min,max,minPct:min/hp*100,maxPct:max/hp*100,hits:max?Math.ceil(hp*calcHp/100/max):Infinity,stab,eff,rolls,abilityMultiplier,defenderAbilityMultiplier:1/defenseAbilityMultiplier,abilityReasons,terrainMultiplier:terrain,effectiveType};
  }).filter(Boolean),[calcMoveNames,calcAttacker,calcDefender,calcAttackerStatsEleon,calcDefenderStatsEleon,calcAttackerTrainingPoints,calcDefenderTrainingPoints,calcLevel,calcHp,calcAttackerStages,calcDefenderStages,calcTerrain,calcCrit,calcAttackerNature,calcDefenderNature,calcAttackerAbility,calcDefenderAbility,calcAttackerHp,calcAttackerStatus]);

  const defenderResultRows = useMemo(()=>calcDefenderMoveNames.filter(Boolean).map(name=>{
    const m=(calcDefender?.learnset??[]).find(x=>x.name===name); if(!m)return null;
    const special=m.category==="magic"||m.category==="special";
    const attackKey=special?"magicAttack":"attack";
    const defenseKey=special?"magicDefense":"defense";
    const attackerAbility=calcDefenderAbility || calcDefender?.passive || "";
    const defenderAbility=calcAttackerAbility || calcAttacker?.passive || "";
    const stage=s=>s>=0?(2+s)/2:2/(2-s);
    const hpLow=calcHp<=25;
    const moveText=(m.name+" "+(m.effect||"")).toLowerCase();
    const isContact=/\b(punch|kick|claw|bite|chomp|slash|maw|bash|strike|tackle|crash)\b/.test(moveText);
    const isSound=/\b(sound|bellow|scream|song|voice|howl|roar)\b/.test(moveText);
    const isBiting=/\b(bite|chomp|maw|fang)\b/.test(moveText);
    const isSlashing=/\b(slash|blade|cut|scythe)\b/.test(moveText);
    const isPunching=/\b(punch|fist)\b/.test(moveText);
    let effectiveType=m.type;
    if(attackerAbility==="Enlighten" && m.type==="Basic") effectiveType="Fairy";
    if(attackerAbility==="Firepower" && m.type==="Basic") effectiveType="Fire";
    let abilityMultiplier=1;
    const abilityReasons=[];
    const boost=(factor,reason)=>{abilityMultiplier*=factor;abilityReasons.push(reason);};
    if(attackerAbility==="Raw Power") boost(1.3,"Raw Power ×1.3");
    if(attackerAbility==="Mastery" && (calcDefender?.types??[]).includes(effectiveType)) boost(2,"Mastery ×2");
    if(attackerAbility==="Amplifier" && isSound) boost(1.3,"Amplifier ×1.3");
    if(attackerAbility==="Savage" && isContact) boost(1.3,"Savage ×1.3");
    if(attackerAbility==="Sharp Teeth" && isBiting) boost(1.3,"Sharp Teeth ×1.3");
    if(attackerAbility==="Slasher" && isSlashing) boost(1.3,"Slasher ×1.3");
    if(attackerAbility==="Slugger" && isPunching) boost(1.3,"Slugger ×1.3");
    if(attackerAbility==="Enlighten" && m.type==="Basic") boost(1.3,"Enlighten ×1.3");
    if(attackerAbility==="Firepower" && m.type==="Basic") boost(1.3,"Firepower ×1.3");
    if(attackerAbility==="Floromancy" && calcTerrain==="Overgrown" && special) boost(1.3,"Floromancy ×1.3");
    if(attackerAbility==="Gale Storm" && calcTerrain==="Gale Storm" && effectiveType==="Air") boost(1.5,"Gale Storm ×1.5");
    if(attackerAbility==="Thermal Power" && calcTerrain==="Burning" && !special) boost(1.3,"Thermal Power ×1.3");
    if(attackerAbility==="Grow" && hpLow && effectiveType==="Flora") boost(1.5,"Grow ×1.5 (≤25% HP)");
    if(attackerAbility==="Scorch" && hpLow && effectiveType==="Fire") boost(1.5,"Scorch ×1.5 (≤25% HP)");
    if(attackerAbility==="Drench" && hpLow && effectiveType==="Water") boost(1.5,"Drench ×1.5 (≤25% HP)");
    if(attackerAbility==="Tenacity" && calcDefenderStatus) boost(1.5,"Tenacity ×1.5 (status)");
    if(attackerAbility==="Adrenaline Rush") boost(2,"Adrenaline Rush ×2 (assumed active)");
    const stab=(calcDefender?.types??[]).includes(effectiveType)?1.5:1;
    let eff=typeEffectiveness(effectiveType,calcAttacker?.types??[]);
    if(defenderAbility==="See-through") eff=eff<1?1:eff;
    const terrain=calcTerrain==="Overgrown"?(effectiveType==="Flora"?1.25:effectiveType==="Water"?.75:1):calcTerrain==="Gale Storm"?(effectiveType==="Air"?1.5:1):1;
    let defenseAbilityMultiplier=1;
    if(defenderAbility==="Tough Shell") defenseAbilityMultiplier*=1.3;
    if(defenderAbility==="Chunky" && ["Fire","Frost"].includes(effectiveType)) defenseAbilityMultiplier*=2;
    if(defenderAbility==="Cheerful" && eff>1) defenseAbilityMultiplier/=0.75;
    if(defenderAbility==="Solid" && eff>1) defenseAbilityMultiplier/=0.75;
    if(defenderAbility==="Celestial Veil" && calcAttackerHp===100) defenseAbilityMultiplier*=2;
    const atk=getCalculatorStat(calcDefenderStatsEleon,attackKey,calcDefenderNature,calcDefenderTrainingPoints,calcLevel,calcDefenderIvs);
    const def=getCalculatorStat(calcAttackerStatsEleon,defenseKey,calcAttackerNature,calcAttackerTrainingPoints,calcLevel,calcAttackerIvs)*defenseAbilityMultiplier;
    const base=(((2*calcLevel/5+2)*(Number(m.power)||0)*(atk*stage(calcDefenderStages[attackKey] ?? 0))/(Math.max(1,def*stage(calcAttackerStages[defenseKey] ?? 0)))/50)+2);
    const rolls=Array.from({length:16},(_,i)=>Math.floor(base*stab*eff*terrain*abilityMultiplier*(calcCrit?1.5:1)*(.85+i*.01)));
    const min=Math.min(...rolls),max=Math.max(...rolls),hp=Math.max(1,getCalculatorStat(calcAttackerStatsEleon,"hp",calcAttackerNature,calcAttackerTrainingPoints,calcLevel,calcAttackerIvs));
    return {m,min,max,minPct:min/hp*100,maxPct:max/hp*100,hits:max?Math.ceil(hp*calcAttackerHp/100/max):Infinity,stab,eff,rolls,abilityMultiplier,defenderAbilityMultiplier:1/defenseAbilityMultiplier,abilityReasons,terrainMultiplier:terrain,effectiveType};
  }).filter(Boolean),[calcDefenderMoveNames,calcDefender,calcAttacker,calcAttackerStatsEleon,calcDefenderStatsEleon,calcAttackerTrainingPoints,calcDefenderTrainingPoints,calcLevel,calcHp,calcAttackerHp,calcAttackerStages,calcDefenderStages,calcTerrain,calcCrit,calcDefenderNature,calcAttackerNature,calcDefenderAbility,calcAttackerAbility,calcDefenderStatus]);

  const incomingDamageRows = useMemo(() => {
    const target = getActiveMember(battle.left);
    if (!target?.eleon?.baseStats) return [];
    const stageMultiplier = stage => stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage);
    return battle.right.team.flatMap(enemy => (enemy.revealedMoves ?? []).map(name => {
      const move = enemy.moves.find(item => item.name === name);
      if (!move || !(Number(move.power) > 0)) return null;
      const special = move.category === "magic" || move.category === "special";
      const attackKey = special ? "magicAttack" : "attack";
      const defenseKey = special ? "magicDefense" : "defense";
      const attack = (Number(enemy.stats?.[attackKey]) || (Number(enemy.eleon.baseStats?.[attackKey]) || 1) * getNatureMultiplier(enemy.eleon.nature || "Steady", attackKey)) * stageMultiplier(enemy.stages?.[attackKey] ?? 0);
      const defense = (Number(target.stats?.[defenseKey]) || (Number(target.eleon.baseStats?.[defenseKey]) || 1) * getNatureMultiplier(target.eleon.nature || "Steady", defenseKey)) * stageMultiplier(target.stages?.[defenseKey] ?? 0);
      const stab = (enemy.eleon.types ?? []).includes(move.type) ? 1.5 : 1;
      const effectiveness = typeEffectiveness(move.type, target.eleon.types ?? []);
      const terrain = battle.field?.terrain === "Overgrown" ? (move.type === "Flora" ? 1.25 : move.type === "Water" ? 0.75 : 1) : 1;
      const base = (((2 * 50 / 5 + 2) * Number(move.power) * attack / Math.max(1, defense) / 50) + 2);
      const rolls = Array.from({ length: 16 }, (_, index) => Math.floor(base * stab * effectiveness * terrain * (0.85 + index * 0.01)));
      const maxHp = Math.max(1, target.maxHp || Number(target.eleon.baseStats?.hp) || 1);
      return { key: enemy.name + "-" + name, enemy: enemy.name, move, minPct: Math.min(...rolls) / maxHp * 100, maxPct: Math.max(...rolls) / maxHp * 100 };
    })).filter(Boolean);
  }, [battle]);
  function changePage(id) { setPage(id); setMobileNav(false); }
  function createTeam() {
    const next = { id: "team-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8), name: "New Team", slots: EMPTY_TEAM.map(slot => ({ ...slot })) };
    setSavedTeams(current => {
      const withoutDuplicateIds = current.filter((item, index, list) => list.findIndex(candidate => candidate.id === item.id) === index);
      const hasActive = withoutDuplicateIds.some(item => item.id === activeTeamId);
      const updated = hasActive
        ? withoutDuplicateIds.map(item => item.id === activeTeamId ? { ...item, name: teamName, slots: team } : item)
        : withoutDuplicateIds;
      return [...updated, next];
    });
    setActiveTeamId(next.id);
    setTeam(next.slots);
    setTeamName(next.name);
    setEditingSlot(null);
    setEditingMovesSlot(null);
    setTeamImportMessage("");
    setTeamImportText("");
  }
  function switchTeam(id) {
    if (id === activeTeamId) return;
    const selected = savedTeams.find(item => item.id === id);
    if (!selected) return;
    setSavedTeams(current => current.map(item => item.id === activeTeamId ? { ...item, name: teamName, slots: team } : item));
    setActiveTeamId(selected.id);
    setTeam(selected.slots.map(slot => ({ ...slot })));
    setTeamName(selected.name);
    setEditingSlot(null);
    setEditingMovesSlot(null);
    setTeamImportMessage("");
    setTeamImportText("");
  }
  function deleteTeam(id) {
    if (savedTeams.length <= 1) return;
    const remaining = savedTeams.filter(item => item.id !== id);
    setSavedTeams(remaining);
    if (id === activeTeamId) {
      const next = remaining[0];
      setActiveTeamId(next.id);
      setTeam(next.slots.map(slot => ({ ...slot })));
      setTeamName(next.name);
      setEditingSlot(null);
      setEditingMovesSlot(null);
    }
  }
  function updateSlot(slot, eleon) {
    setTeam(old => old.map(s => s.slot === slot ? { ...s, eleon: eleon ? { ...eleon, nature: s.eleon?.id === eleon.id ? (s.eleon.nature || "Steady") : "Steady", ivs: s.eleon?.id === eleon.id ? getEleonIvs(s.eleon) : Object.fromEntries(IV_STAT_KEYS.map(key => [key, 31])), trainingPoints: s.eleon?.id === eleon.id ? getEleonTrainingPoints(s.eleon) : Object.fromEntries(IV_STAT_KEYS.map(key => [key, 0])) } : null, moves: s.eleon?.id === eleon?.id ? (s.moves ?? []) : [] } : s));
    setEditingSlot(null);
  }
  function updateMoveset(slotNumber, moveIndex, moveName) {
    setTeam(old => old.map(slot => {
      if (slot.slot !== slotNumber || !slot.eleon) return slot;
      const moves = [...(slot.moves ?? [])];
      if (moveName && moves.some((name, index) => index !== moveIndex && name === moveName)) return slot;
      moves[moveIndex] = moveName;
      return { ...slot, moves };
    }));
  }
  function updatePassive(slotNumber, passiveName) {
    setTeam(old => old.map(slot => slot.slot === slotNumber && slot.eleon
      ? { ...slot, eleon: { ...slot.eleon, passive: passiveName } }
      : slot));
  }
  function updateIvs(slotNumber, statKey, value) {
    const iv = Math.max(0, Math.min(31, Math.floor(Number(value) || 0)));
    setTeam(old => old.map(slot => slot.slot === slotNumber && slot.eleon ? { ...slot, eleon: { ...slot.eleon, ivs: { ...getEleonIvs(slot.eleon), [statKey]: iv } } } : slot));
  }
  function updateTrainingPoints(slotNumber, statKey, value) {
    setTeam(old => old.map(slot => {
      if (slot.slot !== slotNumber || !slot.eleon) return slot;
      const current = getEleonTrainingPoints(slot.eleon);
      const otherPoints = Object.entries(current).reduce((sum, [key, points]) => sum + (key === statKey ? 0 : points), 0);
      const points = Math.max(0, Math.min(MAX_TRAINING_POINTS_PER_STAT, MAX_TRAINING_POINTS - otherPoints, Math.floor(Number(value) || 0)));
      return { ...slot, eleon: { ...slot.eleon, trainingPoints: { ...current, [statKey]: points } } };
    }));
  }
  function updateNature(slotNumber, natureName) {
    setTeam(old => old.map(slot => slot.slot === slotNumber && slot.eleon ? { ...slot, eleon: { ...slot.eleon, nature: natureName } } : slot));
  }
  function updateHeldItem(slotNumber, itemName) {
    setTeam(old => old.map(slot => slot.slot === slotNumber && slot.eleon
      ? { ...slot, eleon: { ...slot.eleon, heldItem: itemName } }
      : slot));
  }
  function importRoster(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const records = Array.isArray(parsed) ? parsed : parsed.eleons;
        if (!Array.isArray(records)) throw new Error("Expected an array or an { eleons: [] } object.");
        const cleaned = records.filter(e => e && typeof e.name === "string").map((e, i) => ({
          id: String(e.id ?? e.number ?? e.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") ?? i),
          number: Number(e.number ?? i + 1),
          name: e.name,
          types: Array.isArray(e.types) ? e.types : [],
          rarity: e.rarity ?? "Unspecified",
          baseStats: e.baseStats ?? e.stats ?? null,
          passive: e.passive ?? "",
          hiddenPassive: e.hiddenPassive ?? "",
          learnset: Array.isArray(e.learnset) ? e.learnset : [],
          baseStatTotal: getBaseStatTotal({ baseStats: e.baseStats ?? e.stats }) ?? e.baseStatTotal ?? null,
          sprite: e.sprite ?? null,
          spriteSource: e.spriteSource ?? "",
          dataStatus: e.dataStatus ?? "user-import",
          source: e.source ?? "User import",
          verified: Boolean(e.verified)
        }));
        if (!cleaned.length) throw new Error("No valid Eleon records found.");
        setRoster(old => {
          const byId = new Map(old.map(e => [e.id, e]));
          cleaned.forEach(e => byId.set(e.id, e));
          return [...byId.values()];
        });
        setImportMessage(`Imported ${cleaned.length} Eleon records.`);
      } catch (error) { setImportMessage(error.message || "Could not read that JSON file."); }
    };
    reader.readAsText(file);
    event.target.value = "";
  }
  function downloadTeamFile(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportTeam() {
    const payload = { format: "eleons-showdown-team-v1", name: teamName, slots: team };
    downloadTeamFile(JSON.stringify(payload, null, 2), (teamName || "eleons-team").toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".json", "application/json");
  }
  function serializeTeamText() {
    return team.filter(slot => slot.eleon).map(slot => {
      const eleon = slot.eleon;
      const lines = [eleon.name + (eleon.heldItem ? " @ " + eleon.heldItem : "")];
      if (eleon.passive) lines.push("Ability: " + eleon.passive);
      lines.push("Nature: " + (eleon.nature || "Steady"));
      const ivs = getEleonIvs(eleon);
      lines.push("IVs: " + IV_STAT_KEYS.map(key => `${ivs[key]} ${key}`).join(" / "));
      const trainingPoints = getEleonTrainingPoints(eleon);
      lines.push("Training Points: " + IV_STAT_KEYS.map(key => `${trainingPoints[key]} ${key}`).join(" / "));
      (slot.moves ?? []).filter(Boolean).forEach(name => lines.push("- " + name));
      return lines.join("\n");
    }).join("\n\n");
  }
  function exportTeamText() {
    setTeamExportCopied(false);
    setShowTeamExport(true);
  }
  async function copyTeamText() {
    const text = serializeTeamText();
    try {
      await navigator.clipboard.writeText(text);
      setTeamExportCopied(true);
    } catch {
      const field = document.getElementById("team-export-text");
      if (field) { field.focus(); field.select(); }
      setTeamExportCopied(false);
    }
  }
  function importTeamSets(sets, importedName = teamName) {
    if (!Array.isArray(sets) || !sets.length) throw new Error("No team members were found in that file.");
    if (sets.length > 6) throw new Error("A team can contain at most six Eleons.");
    const byName = new Map(roster.map(eleon => [eleon.name.toLowerCase(), eleon]));
    const imported = sets.map((set, index) => {
      const source = set.eleon ?? set;
      const name = String(source.name ?? set.name ?? "").trim();
      const eleon = byName.get(name.toLowerCase());
      if (!eleon) throw new Error("Eleon not found in this roster: " + (name || "unnamed set"));
      const requestedMoves = (set.moves ?? []).map(move => typeof move === "string" ? move : move?.name).filter(Boolean);
      if (requestedMoves.length > 4) throw new Error(eleon.name + " has more than four moves.");
      const legalMoves = new Map((eleon.learnset ?? []).map(move => [move.name.toLowerCase(), move]));
      const moves = requestedMoves.map(moveName => {
        const legal = legalMoves.get(String(moveName).toLowerCase());
        if (!legal) throw new Error(moveName + " is not in " + eleon.name + "'s recorded learnset.");
        return legal.name;
      });
      if (new Set(moves).size !== moves.length) throw new Error(eleon.name + " has a duplicate move.");
      const requestedAbility = set.ability ?? source.passive ?? "";
      const abilityName = String(requestedAbility).trim().toLowerCase();
      const legalAbilities = [eleon.passive, eleon.hiddenPassive].filter(Boolean);
      const ability = requestedAbility
        ? legalAbilities.find(name => name.toLowerCase() === abilityName) || ""
        : eleon.passive || "";
      if (requestedAbility && !ability) throw new Error(requestedAbility + " is not a recorded ability for " + eleon.name + ".");
      const requestedItem = set.item ?? source.heldItem ?? "";
      const item = requestedItem ? heldItemData.items.find(entry => entry.name.toLowerCase() === String(requestedItem).toLowerCase())?.name : "";
      if (requestedItem && !item) throw new Error("Unknown held item: " + requestedItem);
      const ivs = getEleonIvs(set.ivs ?? source.ivs);
      const trainingPoints = getEleonTrainingPoints({ trainingPoints: set.trainingPoints ?? source.trainingPoints });
      return { slot: index + 1, eleon: { ...eleon, passive: ability, heldItem: item || "", nature: NATURES.some(entry => entry.name === (set.nature ?? source.nature)) ? (set.nature ?? source.nature) : "Steady", ivs, trainingPoints }, moves };
    });
    setTeam([...imported, ...EMPTY_TEAM.slice(imported.length)]);
    setTeamName(importedName || "Imported Team");
    setTeamImportMessage("Imported " + imported.length + " Eleons. Moves and abilities were validated against the local data.");
  }
  function importTeamTextBlock() {
    try {
      importTeamSets(parseShowdownTeamText(teamImportText));
    } catch (error) { setTeamImportMessage(error.message || "Could not import that team."); }
  }
  function importTeamFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = String(reader.result);
        if (file.name.toLowerCase().endsWith(".json") || raw.trim().startsWith("{") || raw.trim().startsWith("[")) {
          const parsed = JSON.parse(raw);
          if (parsed.format === "eleons-showdown-team-v1" && Array.isArray(parsed.slots)) {
            const sets = parsed.slots.filter(slot => slot.eleon).map(slot => ({ ...slot, ability: slot.eleon.passive, item: slot.eleon.heldItem }));
            importTeamSets(sets, parsed.name);
          } else if (Array.isArray(parsed.team)) importTeamSets(parsed.team, parsed.name);
          else throw new Error("This JSON is not an Eleons Showdown team export.");
        } else importTeamSets(parseShowdownTeamText(raw));
        setTeamImportText(raw);
      } catch (error) { setTeamImportMessage(error.message || "Could not read that team file."); }
    };
    reader.readAsText(file);
    event.target.value = "";
  }
  function buildBattleTeams() {
    const selected = savedTeams.find(item => item.id === battleLabTeamId)
      || savedTeams.find(item => item.id === activeTeamId)
      || savedTeams[0];
    const selectedSlots = selected?.id === activeTeamId ? team : (selected?.slots || []);
    const complete = roster.filter(e => e.baseStats && Array.isArray(e.learnset) && e.learnset.length > 0);
    const playerTeam = selectedSlots.filter(slot => slot.eleon?.baseStats && Array.isArray(slot.eleon.learnset))
      .map(slot => ({ ...slot.eleon, moves: slot.moves ?? [], heldItem: slot.eleon.heldItem ?? "" }));
    if (!playerTeam.length) return { playerTeam: [], enemyTeam: [] };
    const playerIds = new Set(playerTeam.map(e => e.id));
    const candidates = complete.filter(e => !playerIds.has(e.id));
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const itemPool = heldItemData.items.map(item => item.name);
    for (let i = itemPool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [itemPool[i], itemPool[j]] = [itemPool[j], itemPool[i]];
    }
    const enemyTeam = candidates.slice(0, 6).map((eleon, index) => buildAiMoveset(eleon, itemPool[index % itemPool.length] ?? ""));
    return { playerTeam, enemyTeam };
  }
  async function runBattleAction(action) {
    if (battleActionLock.current || battle.finished) return;
    battleActionLock.current = true;
    setBattleBusy(true);
    const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms));
    try {
      const current = battle;
      if (action.type === "move" || action.type === "struggle") {
        const actor = getActiveMember(current.left);
        const selectedMove = action.type === "struggle" ? "Struggle" : action.move;
        setBattleActionLabel("");
        setBattleMoveCallout(null);
        setBattleAnimation("");
      } else {
        setBattleActionLabel("Get ready…");
        setBattleAnimation("player-switch-out");
        await wait(280);
      }
      const resolved = resolveShowdownTurn(current, action);
      const actionLines = resolved.log.slice(current.log.length);
      battleReplayRef.current.turns.push({ turn: resolved.turn, action: structuredClone(action), log: actionLines, state: structuredClone(resolved) });
      if ((resolved.field?.terrain ?? null) !== (current.field?.terrain ?? null) || (resolved.field?.terrain && resolved.field.turns > (current.field?.turns ?? 0))) {
        setFieldCueKey(`${resolved.field?.terrain ?? "cleared"}-${resolved.turn}-${Date.now()}`);
      }
      if (action.type === "move" || action.type === "struggle") {
        const attackLine = actionLines.find(line => line.includes(" used "));
        const actorName = attackLine?.split(" used ")[0];
        const actorSide = actorName && current.left.team[current.left.activeIndex]?.name === actorName ? "player" : "opponent";
        if (actorSide === "opponent" && attackLine) {
          const usedMoveName = attackLine.slice(attackLine.indexOf(" used ") + 6).split(/[!,]/)[0].trim();
          const revealedMember = resolved.right.team.find(member => member.name === actorName);
          const usedMove = revealedMember?.moves.find(move => move.name === usedMoveName);
          if (usedMove && !revealedMember.revealedMoves?.includes(usedMove.name)) {
            revealedMember.revealedMoves = [...(revealedMember.revealedMoves ?? []), usedMove.name];
          }
        }
        const faintedSides = getKnockedOutActiveSides(current, resolved);
        const actionSnapshots = resolved.actionSnapshots || [];
        const moveActionSnapshots = getMoveActionSnapshots(actionSnapshots);
        const attackLines = actionSnapshots.filter(snapshot => snapshot.moveName).map(snapshot => {
          return `${snapshot.actorName || "Eleon"} used ${snapshot.moveName}!`;
        });
        if (faintedSides.length) {
          // Keep each knocked-out active Eleon on screen until its faint animation finishes.
          // The player's activeIndex intentionally does not change while a forced replacement is chosen,
          // so checking activeIndex alone misses player knockouts.
          const faintedView = {
            ...resolved,
            left: { ...resolved.left, activeIndex: current.left.activeIndex },
            right: { ...resolved.right, activeIndex: current.right.activeIndex }
          };
          // Apply the resolved HP/status state before the move callouts. Keep the
          // old active indices so a knocked-out sprite stays visible until its
          // faint animation, but do not hold damage back until the whole sequence ends.
          setBattle(current);
          // Play every move that actually executed, in resolved speed order.
          // A knockout can happen on the second action, but the first attack must
          // still get its own callout/animation instead of being silently skipped.
          for (let index = 0; index < attackLines.length; index++) {
            const moveLine = attackLines[index];
            const moveActorName = moveLine.split(" used ")[0];
            const moveActorSide = current.left.team.some(member => member.name === moveActorName) ? "player" : "opponent";
            const moveName = moveLine.slice(moveLine.indexOf(" used ") + 6).split(/[!,]/)[0].trim();
            setBattleActionLabel("");
            setBattleMoveCallout({ side: moveActorSide, text: moveName });
            setBattleAnimation(moveActorSide === "player" ? "player-attack" : "opponent-attack");
            await wait(420);
            const actionSnapshot = moveActionSnapshots[index];
            if (actionSnapshot?.state) setBattle({ ...actionSnapshot.state, left: { ...actionSnapshot.state.left, activeIndex: current.left.activeIndex }, right: { ...actionSnapshot.state.right, activeIndex: current.right.activeIndex } });
            const nextActorName = attackLines[index + 1]?.split(" used ")[0];
            const nextActorIsOpponent = nextActorName && !current.left.team.some(member => member.name === nextActorName);
            if (moveActorSide === "player" && nextActorIsOpponent) await wait(120);
          }
          setBattle(faintedView);
          setBattleActionLabel(actionLines.filter(line => line.includes("was knocked out")).join(" ") || attackLines.at(-1) || "An Eleon was knocked out!");
          setBattleAnimation(faintedSides.length > 1 ? "both-faint" : faintedSides[0] === "right" ? "enemy-faint" : "player-faint");
          await wait(720);
          setBattle(resolved);
          const replacementLine = actionLines.find(line => line.includes("sent out") || line.includes("Go,"));
          if (replacementLine) {
            setBattleActionLabel(replacementLine);
            setBattleAnimation(faintedSides.includes("right") ? "enemy-switch-in" : "player-switch-in");
            await wait(420);
          }
        } else {
          // Show the completed turn's HP and effects as soon as the first move
          // animation begins, rather than waiting for every callout to finish.
          if (attackLines.length) {
            for (let attackIndex = 0; attackIndex < attackLines.length; attackIndex++) {
              const line = attackLines[attackIndex];
              const actorName = line.split(" used ")[0];
              const isPlayer = current.left.team.some(member => member.name === actorName);
              const moveName = line.slice(line.indexOf(" used ") + 6).split(/[!,]/)[0].trim();
              const targetSide = isPlayer ? "right" : "left";
              const beforeTarget = current[targetSide].team[current[targetSide].activeIndex];
              const actionSnapshot = moveActionSnapshots[attackIndex];
              const snapshotState = actionSnapshot?.state || resolved;
              const afterTarget = snapshotState[targetSide].team[snapshotState[targetSide].activeIndex];
              const damage = Math.max(0, (beforeTarget?.hp ?? 0) - (afterTarget?.hp ?? 0));
              const damagePercent = beforeTarget?.maxHp ? damage / beforeTarget.maxHp * 100 : 0;
              const actor = current[isPlayer ? "left" : "right"].team.find(member => member.name === actorName);
              const moveData = actor?.moves.find(move => move.name === moveName);
              const statusMove = moveData?.category === "status" || moveData?.power == null;
              const effectLine = actionLines.find(entry => entry !== line && (entry.includes(beforeTarget?.name || "\u0000") || /status|poison|burn|paraly|stun|sleep|freeze|panic|rose|fell|restored|protected|shield|terrain|trapped|taunt/i.test(entry)));
              setBattleActionLabel("");
              setBattleMoveCallout({ side: isPlayer ? "player" : "opponent", text: moveName });
              if (statusMove) {
                setBattleAnimation(isPlayer ? "player-cast" : "opponent-cast");
                await wait(420);
                setBattle(snapshotState);
                setBattleAnimation(isPlayer ? "player-status" : "opponent-status");
                setBattleMoveCallout({ side: isPlayer ? "player" : "opponent", text: moveName });
                await wait(600);
              } else {
                setBattleAnimation(isPlayer ? "player-attack" : "opponent-attack");
                await wait(420);
                if (actionSnapshot?.state) setBattle(actionSnapshot.state);
                if (damage > 0) {
                  const staged = {...current,[targetSide]:{...current[targetSide],team:current[targetSide].team.map((member,index)=>index===current[targetSide].activeIndex?{...member,hp:afterTarget.hp}:member)}};
                  setBattle(staged);
                  const effectivenessMatch = line.match(/([0-9.]+)× effectiveness/i); const effectiveness = effectivenessMatch ? Number(effectivenessMatch[1]) : null; const abilityLine = actionLines.find(entry => entry !== line && /ability|passive|boosted|activated|prevented|shield|terrain/i.test(entry)); const moveCues = [line.includes("A critical hit!") ? "CRITICAL HIT" : "", effectiveness > 1 ? "SUPER EFFECTIVE" : effectiveness > 0 && effectiveness < 1 ? "NOT VERY EFFECTIVE" : effectiveness === 0 ? "IMMUNE" : ""].filter(Boolean); setBattleMoveCallout({ side: isPlayer ? "player" : "opponent", text: moveName });
                  await wait(420);
                } else {
                  const effectivenessMatch = line.match(/([0-9.]+)× effectiveness/i); const immune = (effectivenessMatch && Number(effectivenessMatch[1]) === 0) || actionLines.some(entry => /immune to/i.test(entry)); const blocked = actionLines.some(entry => /blocked|protected|prevented|shielded/i.test(entry)); const abilityLine = actionLines.find(entry => entry !== line && /ability|passive|boosted|activated|prevented|shield|terrain/i.test(entry)); setBattleMoveCallout({ side: isPlayer ? "player" : "opponent", text: moveName });
                  await wait(420);
                }
              }
              const nextAttackLine = attackLines[attackLines.indexOf(line) + 1];
              const nextActorName = nextAttackLine?.split(" used ")[0];
              const nextActorIsOpponent = nextActorName && !current.left.team.some(member => member.name === nextActorName);
              if (isPlayer && Boolean(nextAttackLine) && nextActorIsOpponent) await wait(120);
            }
            setBattle(resolved);
            await wait(100);
          } else {
            setBattle(resolved);
            setBattleActionLabel(actionLines.at(-1) || "The move had no effect.");
            setBattleAnimation("player-impact");
            await wait(420);
          }
        }
      } else {
        setBattle(resolved);
        setBattleActionLabel(actionLines.find(line => line.includes("Go,") || line.includes("Come back")) || "Eleon switched!");
        setBattleAnimation("player-switch-in");
        await wait(420);
      }
      setBattleAnimation("");
      setBattleActionLabel("");
      setBattleMoveCallout(null);
      setBattleMenuTab("fight");
    } finally {
      battleActionLock.current = false;
      setBattleBusy(false);
    }
  }
  function openBattleDamageCalculator() {
    const player = getActiveMember(battle.left);
    const opponent = getActiveMember(battle.right);
    if (player?.eleon?.id) setCalcAttackerId(player.eleon.id);
    if (opponent?.eleon?.id) setCalcDefenderId(opponent.eleon.id);
    const availableDamageMoves = (player?.moves ?? [])
      .filter(move => Number(move.power) > 0)
      .slice(0, 4)
      .map(move => move.name);
    setCalcMoveNames([...availableDamageMoves, "", "", "", ""].slice(0, 4));
    setCalcMoveDetail("");
    setCalcLevel(50);
    setCalcHp(opponent?.maxHp > 0 ? Math.max(1, Math.min(100, Math.round(opponent.hp / opponent.maxHp * 100))) : 100);
    setCalcAttackerStages({ attack: player?.stages?.attack ?? 0, defense: player?.stages?.defense ?? 0, magicAttack: player?.stages?.magicAttack ?? 0, magicDefense: player?.stages?.magicDefense ?? 0, speed: player?.stages?.speed ?? 0 });
    setCalcDefenderStages({ attack: opponent?.stages?.attack ?? 0, defense: opponent?.stages?.defense ?? 0, magicAttack: opponent?.stages?.magicAttack ?? 0, magicDefense: opponent?.stages?.magicDefense ?? 0, speed: opponent?.stages?.speed ?? 0 });
    setCalcTerrain(battle.field?.terrain && battle.field.terrain !== "Neutral" ? battle.field.terrain : "None");
    setCalcCrit(false);
    setCalcAttackerNature("Steady");
    setCalcDefenderNature("Steady");
    changePage("calculator");
  }

  function openOnlineBattleDamageCalculator(sharedBattle, side) {
    const player = getActiveMember(sharedBattle?.[side]);
    const opponent = getActiveMember(sharedBattle?.[side === "left" ? "right" : "left"]);
    if (!player?.eleon?.id || !opponent?.eleon?.id) return;
    setCalcAttackerId(player.eleon.id);
    setCalcDefenderId(opponent.eleon.id);
    const availableDamageMoves = (player.moves ?? []).filter(move => Number(move.power) > 0).slice(0, 4).map(move => move.name);
    setCalcMoveNames([...availableDamageMoves, "", "", "", ""].slice(0, 4));
    setCalcMoveDetail("");
    setCalcLevel(50);
    setCalcHp(opponent.maxHp > 0 ? Math.max(1, Math.min(100, Math.round(opponent.hp / opponent.maxHp * 100))) : 100);
    setCalcAttackerStages({ attack: player.stages?.attack ?? 0, defense: player.stages?.defense ?? 0, magicAttack: player.stages?.magicAttack ?? 0, magicDefense: player.stages?.magicDefense ?? 0, speed: player.stages?.speed ?? 0 });
    setCalcDefenderStages({ attack: opponent.stages?.attack ?? 0, defense: opponent.stages?.defense ?? 0, magicAttack: opponent.stages?.magicAttack ?? 0, magicDefense: opponent.stages?.magicDefense ?? 0, speed: opponent.stages?.speed ?? 0 });
    setCalcTerrain(sharedBattle.field?.terrain && sharedBattle.field.terrain !== "Neutral" ? sharedBattle.field.terrain : "None");
    setCalcCrit(false);
    setCalcAttackerNature(player.eleon.nature || "Steady");
    setCalcDefenderNature(opponent.eleon.nature || "Steady");
    setCalcAttackerAbility(player.passive || player.eleon.passive || "");
    setCalcDefenderAbility(opponent.passive || opponent.eleon.passive || "");
    setCalcAttackerHp(player.maxHp > 0 ? Math.max(1, Math.min(100, Math.round(player.hp / player.maxHp * 100))) : 100);
    setCalcAttackerStatus(Boolean(player.status));
    setCalcReturnPage("ranked");
    changePage("calculator");
  }

  const battleLabSelectedTeam = savedTeams.find(item => item.id === battleLabTeamId)
    || savedTeams.find(item => item.id === activeTeamId)
    || savedTeams[0];
  const battleLabSelectedSlots = battleLabSelectedTeam?.id === activeTeamId
    ? team
    : (battleLabSelectedTeam?.slots || []);
  const battleLabLeadOptions = battleLabSelectedSlots.filter(slot => slot.eleon?.baseStats && Array.isArray(slot.eleon.learnset));
  const battleLabSelectedLead = battleLabLeadOptions.find(slot => slot.eleon.id === battleLabLeadId)?.eleon ?? battleLabLeadOptions[0]?.eleon ?? null;

  function resetBattle(difficulty = aiDifficulty) {
    const teams = buildBattleTeams();
    if (!teams.playerTeam.length) {
      setBattleSetupError("Build and save a team in Team Builder before entering Battle Lab.");
      return;
    }
    if (!teams.enemyTeam.length) {
      setBattleSetupError("There are not enough eligible Eleons in the database to generate an opposing team.");
      return;
    }
    setBattleSetupError("");
    const leadIndex = teams.playerTeam.findIndex(eleon => eleon.id === battleLabSelectedLead?.id);
    if (leadIndex > 0) teams.playerTeam.unshift(teams.playerTeam.splice(leadIndex, 1)[0]);
    const freshBattle = createShowdownBattle(teams.playerTeam, teams.enemyTeam, { aiDifficulty: difficulty });
    setBattle(freshBattle);
    battleReplayRef.current = { version: 1, startedAt: new Date().toISOString(), initialState: structuredClone(freshBattle), turns: [] };
    setBattlefield(current => nextBattlefield(current?.id));
    setBattleMenuTab("fight");
    setTurnSeconds(60);
  }
  function downloadBattleReplay() {
    const replay = battleReplayRef.current;
    if (!replay?.turns?.length) return;
    const payload = {
      format: "eleons-showdown-replay",
      version: replay.version,
      startedAt: replay.startedAt,
      completed: Boolean(battle.finished),
      winner: battle.winner ?? null,
      initialState: replay.initialState,
      turns: replay.turns
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `eleons-showdown-replay-${new Date(replay.startedAt).toISOString().replace(/[:.]/g, "-")}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const battleInitialized = React.useRef(false);
  React.useEffect(() => {
    if (page !== "battle") return;
    // Keep the same generated opponent team when navigating away and back.
    // A new team is generated on first entry, after a completed battle, or
    // when the player explicitly presses "Generate new battle".
    if (!battleInitialized.current || battle.finished) {
      resetBattle();
      battleInitialized.current = true;
    }
  }, [page]);

  const title = NAV.find(n => n.id === page)?.label ?? "Overview";

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
      <div className="brand"><div className="brand-mark brand-mark-logo"><span>E</span></div><div className="brand-wordmark"><b>ELEONS</b><span>SHOWDOWN</span></div><button className="mobile-close" onClick={() => setMobileNav(false)}><X size={18}/></button></div>
      <div className="side-label">PLAY</div>
      <nav>{NAV.map(item => <button key={item.id} className={page === item.id ? "nav-item active" : "nav-item"} onClick={() => changePage(item.id)}><item.icon size={18}/><span>{item.label}</span></button>)}</nav>
      <div className="sidebar-bottom"><div className="online-dot"></div><span>ELEON SHOWDOWN</span><small>EARLY ACCESS · v0.2</small></div>
    </aside>
    {mobileNav && <button className="scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation"/>}
    <main className="main">
      <header className="topbar"><button className="mobile-menu" onClick={() => setMobileNav(true)}><Menu size={20}/></button><div className="breadcrumbs">ELEON SHOWDOWN <ChevronRight size={14}/> <strong>{title.toUpperCase()}</strong></div><div className="top-actions">{page === "ranked" ? <span className="status-pill"><i/> ONLINE SERVICES</span> : <span className="status-pill"><i/> LOCAL MODE</span>}<div className="avatar">K</div></div></header>
      <div className="content">
        {page === "home" && <section className="page">
          <div className="hero"><div className="hero-copy"><div className="eyebrow"><span/> THE COMPETITIVE ELEON ARENA</div><h1>BUILD YOUR TEAM.<br/><em>OWN THE ARENA.</em></h1><p>Prepare your roster, theorycraft your damage, and get ready to battle. Your showdown starts here.</p><div className="hero-buttons"><button className="btn primary" onClick={() => changePage("team")}><Users size={17}/> Build a team</button><button className="btn ghost" onClick={() => changePage("calculator")}><Calculator size={17}/> Open calculator</button></div></div><div className="hero-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="hero-core"><Swords size={82}/></div><div className="floating-tag tag-top"><Zap size={14}/> STRATEGY FIRST</div><div className="floating-tag tag-bottom"><Shield size={14}/> COMPETITIVE READY</div></div></div>
          <div className="section-heading command-heading"><div><span className="eyebrow">YOUR WORKSPACE</span><h2>Command center</h2></div><div className="command-logo-lockup"><span className="command-logo-glyph">E</span><span><b>ELEONS</b><small>SHOWDOWN</small></span></div></div>
          <div className="dashboard-grid"><button className="dash-card" onClick={() => changePage("team")}><div className="dash-icon purple"><Users/></div><div><small>TEAM BUILDER</small><h3>{teamCount}/6 <span>slots filled</span></h3><p>Build and export your lineup</p></div><ChevronRight className="dash-arrow"/></button><button className="dash-card" onClick={() => changePage("calculator")}><div className="dash-icon blue"><Calculator/></div><div><small>DAMAGE LAB</small><h3>Damage <span>calculator</span></h3><p>Compare percentage damage ranges</p></div><ChevronRight className="dash-arrow"/></button><button className="dash-card" onClick={() => changePage("dex")}><div className="dash-icon green"><BookOpen/></div><div><small>DATABASE</small><h3>{roster.length} <span>records loaded</span></h3><p>Import and browse Eleon data</p></div><ChevronRight className="dash-arrow"/></button><button className="dash-card" onClick={() => changePage("battle")}><div className="dash-icon orange"><Swords/></div><div><small>BATTLE LAB</small><h3>Practice <span>mode</span></h3><p>Test the battle sandbox</p></div><ChevronRight className="dash-arrow"/></button></div>
          <section className="ranked-usage-panel panel">
            <div className="ranked-usage-heading">
              <div><span className="eyebrow">RANKED LADDER · LIVE PICK RATES</span><h3>Eleon usage stats</h3><p>Percentage of all Eleon picks submitted by both players entering ranked matchmaking.</p></div>
              <span className="ranked-usage-sample">{rankedUsage[0]?.total_picks ?? 0} TEAM PICKS</span>
            </div>
            {rankedUsage.length ? <div className="ranked-usage-list">{rankedUsage.map(item => {
              const usageEleon = roster.find(eleon => eleon.id === item.eleon_id || eleon.name === item.eleon_name);
              return <div className="ranked-usage-row" key={item.eleon_id}>
                <span className="ranked-usage-rank">#{item.usage_rank}</span>
                <span className="ranked-usage-art">{getAtlasSpriteUrl(usageEleon) ? <img src={getAtlasSpriteUrl(usageEleon)} alt="" loading="lazy"/> : <Sparkles size={17}/>}</span>
                <span className="ranked-usage-name">{item.eleon_name}<small>{item.usage_count} ranked picks</small></span>
                <span className="ranked-usage-meter"><i><em style={{width: `${Math.max(1, Number(item.usage_percent) || 0)}%`}}/></i></span>
                <b className="ranked-usage-percent">{Number(item.usage_percent).toFixed(1)}%</b>
              </div>;
            })}</div> : <div className="ranked-usage-empty">{rankedUsageError ? "Ranked usage stats are temporarily unavailable." : "No ranked picks recorded yet. Stats will populate as players enter the ranked queue."}</div>}
            <div className="ranked-usage-footnote">Counts each player's full six-Eleon team once per queue entry. Refreshes automatically every 15 seconds.</div>
          </section>
          <Notice>Ranked matchmaking, live synchronized battles, verified results, and ELO tracking are enabled. Friendly rooms and spectator viewing are available from the Online Play hub.</Notice>
        </section>}

        {page === "team" && <section className="page">
          <div className="page-title"><div><span className="eyebrow">PREPARE FOR BATTLE</span><h1>Team Builder</h1><p>Assemble a squad of up to six Eleons. Your team is saved in this browser.</p></div><div className="team-file-actions"><button className="btn secondary" onClick={exportTeamText}><Info size={16}/> Share team</button><button className="btn secondary" onClick={exportTeam}><Download size={16}/> Export JSON</button></div></div>
          {showTeamExport && <div className="modal-backdrop" onClick={() => setShowTeamExport(false)}><section className="modal team-export-modal" role="dialog" aria-modal="true" aria-labelledby="team-export-title" onClick={event => event.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">SHARE YOUR BUILD</span><h2 id="team-export-title">Export team text</h2></div><button className="icon-button" onClick={() => setShowTeamExport(false)} aria-label="Close export"><X/></button></div><p className="muted">Copy this text and send it to a friend. They can paste it into <b>Import or paste a team</b> in their Team Builder.</p><textarea id="team-export-text" className="team-export-text" value={serializeTeamText()} readOnly rows={Math.min(18, Math.max(7, serializeTeamText().split("\\n").length + 1))} onFocus={event => event.target.select()} /><div className="team-export-actions"><button className="btn primary" onClick={copyTeamText}><Info size={16}/>{teamExportCopied ? "Copied!" : "Copy team text"}</button><button className="btn secondary" onClick={() => { const field = document.getElementById("team-export-text"); field?.focus(); field?.select(); }}>Select all</button><button className="btn secondary" onClick={() => setShowTeamExport(false)}>Done</button></div>{teamExportCopied && <div className="team-import-message">Team copied. Paste it into a message to share it.</div>}</section></div>}<div className="team-library panel"><div className="team-library-heading"><div><span className="eyebrow">YOUR SAVED TEAMS</span><h3>Team Library</h3><p>{savedTeams.length} saved {savedTeams.length === 1 ? "team" : "teams"} · changes save automatically</p></div><button className="btn primary" onClick={createTeam}><Plus size={16}/> New team</button></div><div className="saved-team-list">{savedTeams.map(item => <div className={`saved-team-card ${item.id === activeTeamId ? "active" : ""}`} key={item.id}><button className="saved-team-select" onClick={() => switchTeam(item.id)}><span className="saved-team-name">{item.name || "Untitled Team"}</span><small>{item.slots.filter(slot => slot.eleon).length}/6 Eleons</small></button><button className="saved-team-delete" onClick={() => deleteTeam(item.id)} disabled={savedTeams.length <= 1} aria-label={`Delete ${item.name}`} title={savedTeams.length <= 1 ? "Keep at least one saved team" : "Delete team"}><Trash2 size={15}/></button></div>)}</div></div><div className="team-toolbar"><input value={teamName} onChange={e => setTeamName(e.target.value)} aria-label="Team name" placeholder="Name this team"/><span className="counter">{teamCount} / 6 MEMBERS · AUTO-SAVED</span></div>
          <details className="team-import-panel"><summary><Upload size={16}/> Import or paste a team</summary><p>Paste a team or Showdown-style set list. Every imported move is checked against that Eleon's recorded learnset.</p><textarea value={teamImportText} onChange={e => setTeamImportText(e.target.value)} rows={9} placeholder={"Vinuki @ Item Name\nAbility: Ability Name\n- Move One\n- Move Two\n\nTynooki\n- Move Three"} /><div className="team-import-actions"><label className="btn secondary upload-btn"><Upload size={15}/> Import file<input type="file" accept=".txt,.team,.json,application/json,text/plain" onChange={importTeamFile}/></label><button className="btn primary" onClick={importTeamTextBlock} disabled={!teamImportText.trim()}>Import pasted team</button></div>{teamImportMessage && <div className="team-import-message">{teamImportMessage}</div>}</details>
          <div className="team-grid">{team.map(slot => <div className="team-slot" key={slot.slot}>{slot.eleon ? <><div className="slot-number">SLOT {String(slot.slot).padStart(2,"0")}</div><div className="eleon-placeholder">{getAtlasSpriteUrl(slot.eleon) ? <img src={getAtlasSpriteUrl(slot.eleon)} alt={slot.eleon.name} /> : <Sparkles size={28}/>}</div><h3>{slot.eleon.name}</h3><div className="type-row">{(slot.eleon.types || []).map(t => <span className={`type-chip type-${t.toLowerCase()}`} key={t}>{t}</span>)}</div><div className="slot-meta">{slot.eleon.rarity || "Rarity unknown"}</div><section className="team-stat-editor">
  <div className="team-stat-editor-head"><b>STAT PROFILE</b><span>BASE → LEVEL 50 BATTLE STATS</span></div>
  <div className="team-stat-table">
    <div className="team-stat-row team-stat-labels"><span>STAT</span><span>BASE</span><span>IV <small>/ 31</small></span><span>TP <small>/ 28</small></span><span>LV. 50</span></div>
    {[[ "HP","hp"],["ATK","attack"],["DEF","defense"],["M.ATK","magicAttack"],["M.DEF","magicDefense"],["SPD","speed"]].map(([label,key]) => <div className={"team-stat-row stat-" + key} key={key}>
      <b>{label}</b>
      <span className="team-stat-base">{slot.eleon.baseStats?.[key] ?? "—"}</span>
      <label className="team-stat-iv"><input aria-label={slot.eleon.name + " " + label + " IV"} type="number" inputMode="numeric" min="0" max="31" step="1" value={getEleonIvs(slot.eleon)[key]} onChange={e=>updateIvs(slot.slot,key,e.target.value)}/></label>
      <label className="team-stat-tp"><input aria-label={slot.eleon.name + " " + label + " Training Points"} type="number" inputMode="numeric" min="0" max="28" step="1" value={getEleonTrainingPoints(slot.eleon)[key]} onChange={e=>updateTrainingPoints(slot.slot,key,e.target.value)}/></label>
      <strong className="team-stat-level50">{getLevel50Stats(slot.eleon)[key] ?? "—"}</strong>
    </div>)}
  </div>
  <div className="team-stat-editor-foot"><span>Base stats are fixed for this Eleon.</span><span>IVs and TP update Level 50 stats instantly.</span></div><div className="team-training-total"><b>TRAINING POINTS</b><strong>{getTrainingPointTotal(slot.eleon)} / 60</strong><span>28 maximum per stat · 1 TP = +1 stat point</span></div>
</section>
<label className="passive-select team-nature-control">NATURE<select value={slot.eleon.nature || "Steady"} onChange={e => updateNature(slot.slot, e.target.value)}>{NATURES.map(n=><option key={n.name} value={n.name}>{n.name} · {getNatureShortDescription(n.name)}</option>)}</select><small className="nature-description">{getNatureDescription(slot.eleon.nature || "Steady")} <span>Level 50 stats above reflect this nature.</span></small></label><label className="passive-select">PASSIVE<AbilitySelect value={slot.eleon.passive ?? ""} options={[{value:"",label:"No passive recorded",effect:""}, ...Array.from(new Set([slot.eleon.passive,slot.eleon.hiddenPassive].filter(Boolean))).map(name=>({value:name,label:name,effect:PASSIVE_LOOKUP.get(name.toLowerCase())?.effect || "Species-native passive."}))]} onChange={value => updatePassive(slot.slot, value)}/></label><div className="passive-select item-select-label"><span className="item-select-heading">HELD ITEM</span><SearchableSelect value={slot.eleon.heldItem ?? ""} options={[{value:"",label:"No held item",detail:"No item equipped."}, ...heldItemData.items.map(item => ({value:item.name,label:item.name,detail:item.effect || "No verified description recorded."}))]} onChange={value => updateHeldItem(slot.slot, value)} placeholder="Search held items…" className="held-item-select"/></div><div className="moveset-preview"><b>MOVESET</b>{(slot.moves ?? []).filter(Boolean).length ? (slot.moves ?? []).filter(Boolean).map((name, i) => { const moveData = (slot.eleon.learnset ?? []).find(move => move.name === name); const type = String(moveData?.type || "Basic"); return <span key={`${name}-${i}`} className={`move-type-pill type-border-${type.toLowerCase().replace(/[^a-z0-9]+/g,"-")}`} title={type}>{name}</span>; }) : <small>No moves selected</small>}</div><div className="slot-actions"><button onClick={() => setEditingSlot(slot.slot)}>Change</button><button onClick={() => {setEditingMovesSlot(slot.slot);setActiveMoveSlot(0);setTeamMoveSearch("");setTeamMoveCategory("All categories");}}>Moveset</button><button className="icon-button danger" onClick={() => updateSlot(slot.slot, null)} aria-label="Remove Eleon"><Trash2 size={15}/></button></div></> : <><div className="slot-number">SLOT {String(slot.slot).padStart(2,"0")}</div><div className="add-circle"><Plus size={25}/></div><h3>Empty slot</h3><p>Add an Eleon to your team</p><button className="btn small secondary" onClick={() => setEditingSlot(slot.slot)}>Select Eleon</button></>}</div>)}</div>
          <section className="team-defense-panel panel">
            <div className="team-defense-heading"><div><span className="eyebrow">TEAM MATCHUP CHECK</span><h3>Defensive type coverage</h3><p>See which attacking types your team resists, ignores, or is vulnerable to.</p></div><div className="team-defense-summary"><b>{teamDefenseCoverage.filter(item => item.resistedBy.length > 0 || item.immuneTo.length > 0).length}/{TYPES.length}</b><small>types resisted / immune</small></div></div>
            {teamCount ? <div className="team-defense-grid">{teamDefenseCoverage.map(item => {
              const status = item.immuneTo.length ? "immune" : item.resistedBy.length ? "resisted" : item.weakTo.length ? "weak" : "neutral";
              const group = item.immuneTo.length ? item.immuneTo : item.resistedBy.length ? item.resistedBy : item.weakTo;
              const names = group.map(member => member.name).join(", ");
              const label = item.immuneTo.length ? "Immune" : item.resistedBy.length ? "Resisted" : item.weakTo.length ? "Weak" : "Neutral";
              return <div className={`team-defense-type ${status}`} key={item.type} title={label + (names ? " · " + names : "")}>
                <span className={`type-chip type-${item.type.toLowerCase()}`}>{item.type}</span><b>{label}</b>
                <small>{names || "No team resistance"}</small>
                {item.weakTo.length>0&&<em className="team-coverage-warning">{item.weakTo.length} vulnerable</em>}
              </div>;
            })}</div> : <div className="team-defense-empty">Add Eleons to see your team's defensive type coverage.</div>}
            <div className="team-defense-legend"><span><i className="resist-dot"/> Resisted (under 1×)</span><span><i className="immune-dot"/> Immune (0×)</span><span><i className="weak-dot"/> Weak (over 1×)</span><span><i className="neutral-dot"/> Neutral (1×)</span></div>
            <div className="team-offense-section"><div className="team-offense-heading"><div><span className="eyebrow">MOVESET CHECK</span><h4>Offensive coverage</h4><p>Shows which defending types your currently selected moves can hit super-effectively.</p></div><span className="team-defense-summary"><b>{teamOffenseCoverage.filter(item => item.coveredBy.length > 0).length}/{TYPES.length}</b><small>types covered</small></span></div>{teamCount ? <div className="team-defense-grid">{teamOffenseCoverage.map(item => <div className={"team-defense-type "+(item.coveredBy.length?"resisted":"neutral")} key={"offense-"+item.type}><span className={"type-chip type-"+item.type.toLowerCase()}>{item.type}</span><b>{item.coveredBy.length?"Covered":"Gap"}</b><small>{item.coveredBy.length?item.coveredBy.map(member=>member.name+" ("+member.moves.join(", ")+")").join(" · "):"No selected super-effective move"}</small></div>)}</div> : <div className="team-defense-empty">Add Eleons and select their moves to see offensive coverage.</div>}</div>
            <div className="team-analysis-extra"><div className="team-analysis-card"><div className="team-analysis-card-head"><div><span className="eyebrow">SPEED DISTRIBUTION</span><h4>Team pace</h4></div><strong>{teamSpeedProfile.average||"—"} <small>AVG SPD</small></strong></div>{teamSpeedProfile.members.length?teamSpeedProfile.members.map(member=><div className="team-speed-row" key={member.name}><span>{member.name}</span><i><em style={{width:Math.min(100,member.speed/150*100)+"%"}}/></i><b>{member.speed}</b></div>):<p>Add Eleons to compare base Speed.</p>}<small className="team-analysis-note">{teamSpeedProfile.fastest?("Fastest: "+teamSpeedProfile.fastest.name+" · Slowest: "+teamSpeedProfile.slowest.name):"No speed data yet."}</small></div>
              <div className="team-analysis-card"><div className="team-analysis-card-head"><div><span className="eyebrow">THREAT CHECK</span><h4>Biggest type threats</h4></div><Target size={18}/></div>{teamThreats.length?teamThreats.map(item=><div className="team-threat-row" key={item.type}><span className={"type-chip type-"+item.type.toLowerCase()}>{item.type}</span><b>{item.worst}×</b><small>{item.weakTo.length} team {item.weakTo.length===1?"member is":"members are"} weak</small></div>):<p>{teamCount?"No type weaknesses found.":"Add Eleons to identify team threats."}</p>}<small className="team-analysis-note">Threats are ranked by the strongest incoming type matchup and number of vulnerable team members.</small></div></div>
          </section>
          {editingSlot && <div className="modal-backdrop" onClick={() => setEditingSlot(null)}><div className="modal roster-picker-modal" onClick={e => e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">TEAM SLOT {editingSlot}</span><h2>Select an Eleon</h2></div><button className="icon-button" onClick={() => setEditingSlot(null)}><X/></button></div><div className="roster-toolbar"><div className="search-box"><Search size={17}/><input type="search" name="eleon-roster-search" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" placeholder="Search Eleon name, type, passive..." value={search} onChange={e => setSearch(e.target.value)}/></div><select aria-label="Filter by type" value={rosterTypeFilter} onChange={e => setRosterTypeFilter(e.target.value)}><option>All types</option>{TYPES.map(type => <option key={type} value={type}>{type}</option>)}</select><select aria-label="Sort Eleons" value={rosterSort} onChange={e => setRosterSort(e.target.value)}><option value="number">Dex order</option><option value="name">Name A–Z</option><option value="bst-desc">Highest BST</option><option value="bst-asc">Lowest BST</option><optgroup label="Sort by highest stat"><option value="hp-desc">HP</option><option value="attack-desc">Attack</option><option value="defense-desc">Defense</option><option value="magicAttack-desc">Magic Attack</option><option value="magicDefense-desc">Magic Defense</option><option value="speed-desc">Speed</option></optgroup><optgroup label="Sort by lowest stat"><option value="hp-asc">HP</option><option value="attack-asc">Attack</option><option value="defense-asc">Defense</option><option value="magicAttack-asc">Magic Attack</option><option value="magicDefense-asc">Magic Defense</option><option value="speed-asc">Speed</option></optgroup></select><span>{filteredRoster.length} / {roster.length}</span></div>{filteredRoster.length ? <div className="roster-picker-layout"><div className="roster-results">{filteredRoster.map(e => { const stats = e.baseStats || {}; const total = e.baseStatTotal ?? Object.values(stats).reduce((sum, value) => sum + (Number(value) || 0), 0); return <button key={e.id} className={`roster-result ${previewEleon?.id === e.id ? "selected" : ""}`} onClick={() => { if (previewEleonId === e.id) updateSlot(editingSlot, e); else setPreviewEleonId(e.id); }} title={previewEleonId === e.id ? `Click again to add ${e.name} to your team` : `Click to preview ${e.name}; click again to add`}><div className="result-avatar">{getAtlasSpriteUrl(e) ? <img src={getAtlasSpriteUrl(e)} alt="" /> : <Sparkles/>}</div><div className="roster-result-main"><div className="roster-result-heading"><b>#{String(e.number ?? "").padStart(3,"0")} {e.name}</b><span>{e.rarity || "Unknown rarity"}</span></div><div className="roster-type-row">{(e.types || []).map(type => <span className={`type-chip type-${type.toLowerCase()}`} key={type}>{type}</span>)}</div><div className="roster-stat-line">{[["HP","hp"],["ATK","attack"],["DEF","defense"],["M.ATK","magicAttack"],["M.DEF","magicDefense"],["SPD","speed"]].map(([label,key]) => <span key={key}><i>{label}</i><b>{stats[key] ?? "—"}</b><em><u style={{width: `${Math.min(100, (Number(stats[key]) || 0) / 150 * 100)}%`}} /></em></span>)}<strong>BST {total || "—"}</strong></div></div><ChevronRight size={17}/></button>; })}</div>{previewEleon && <aside className="roster-detail"><div className="roster-detail-art">{getAtlasSpriteUrl(previewEleon) ? <img src={getAtlasSpriteUrl(previewEleon)} alt={previewEleon.name}/> : <Sparkles size={42}/>}</div><div className="roster-detail-title"><span>#{String(previewEleon.number ?? "").padStart(3,"0")} · {previewEleon.rarity || "Unknown rarity"}</span><h3>{previewEleon.name}</h3><div className="roster-type-row">{(previewEleon.types || []).map(type => <span className={`type-chip type-${type.toLowerCase()}`} key={type}>{type}</span>)}</div></div><div className="roster-detail-stats">{[["HP","hp"],["Attack","attack"],["Defense","defense"],["Magic Attack","magicAttack"],["Magic Defense","magicDefense"],["Speed","speed"]].map(([label,key]) => <div key={key}><span>{label}</span><b>{previewEleon.baseStats?.[key] ?? "—"}</b><em><u style={{width: `${Math.min(100, (Number(previewEleon.baseStats?.[key]) || 0) / 150 * 100)}%`}} /></em></div>)}<div className="total"><span>Base stat total</span><b>{getBaseStatTotal(previewEleon) ?? "—"}</b></div></div><div className="roster-detail-ability"><span>PASSIVE</span><b>{previewEleon.passive || "Not recorded"}</b><p>{PASSIVE_LOOKUP.get(previewEleon.passive)?.effect || "No community description recorded."}</p><span>HIDDEN PASSIVE</span><b>{previewEleon.hiddenPassive || "Not recorded"}</b><p>{PASSIVE_LOOKUP.get(previewEleon.hiddenPassive)?.effect || "No community description recorded."}</p></div><div className="roster-detail-ability"><span>RECORDED MOVE DATA · {previewEleon.learnset?.length ?? 0} MOVES</span><div className="roster-detail-moves">{(previewEleon.learnset || []).slice(0,8).map(move => <span key={move.name}>{move.name}{move.eggMove&&<em className="egg-move-label">EGG</em>}</span>)}{(previewEleon.learnset?.length ?? 0) > 8 && <small>+{previewEleon.learnset.length - 8} more in moveset editor</small>}</div></div><p className="roster-add-hint">Click {previewEleon.name} again in the list to add it to your team.</p></aside>}</div> : <EmptyState title="No matching Eleons" body="Try another name, type, or passive."/>}</div></div>}
          {editingMovesSlot !== null && (() => {
            const slot = team.find(item => item.slot === editingMovesSlot);
            if (!slot?.eleon) return null;
            const learned = Array.isArray(slot.eleon.learnset) ? slot.eleon.learnset : [];
            const options = [...new Map(learned.filter(m => m && typeof m.name === "string").map(m => [m.name, m])).values()];
            const selectedNames = slot.moves ?? [];
            const selectedMove = options.find(m => m.name === selectedNames[activeMoveSlot]);
            const moveCategories = [...new Set(options.map(m => String(m.category || "Unknown").toLowerCase()))].sort();
            const visibleMoves = options.filter(m => (teamMoveCategory === "All categories" || String(m.category || "Unknown").toLowerCase() === teamMoveCategory) && (m.name.toLowerCase().includes(teamMoveSearch.toLowerCase()) || String(m.type ?? "").toLowerCase().includes(teamMoveSearch.toLowerCase()) || String(m.category ?? "").toLowerCase().includes(teamMoveSearch.toLowerCase())));
            return <div className="modal-backdrop" onClick={() => setEditingMovesSlot(null)}><div className="modal moveset-modal moveset-picker-modal" onClick={e => e.stopPropagation()}>
              <div className="modal-head"><div><span className="eyebrow">TEAM SLOT {editingMovesSlot}</span><h2>{slot.eleon.name} moveset</h2><p>Choose up to four moves from its level-up skills, skill books, and egg moves.</p></div><button className="icon-button" onClick={() => setEditingMovesSlot(null)}><X/></button></div>
              <div className="moveset-slot-picker">{[0,1,2,3].map(i => {
                const moveData = options.find(m => m.name === selectedNames[i]);
                return <button type="button" key={i} className={`moveset-slot-tab ${activeMoveSlot===i?"active":""} ${moveData?"filled":""}`} onClick={() => setActiveMoveSlot(i)}>
                  <small>SLOT {i+1}</small><b>{moveData?.name ?? "Empty"}</b>{moveData && <span className={`move-type-pill type-${String(moveData.type||"Basic").toLowerCase()} type-border-${String(moveData.type||"Basic").toLowerCase().replace(/[^a-z0-9]+/g,"-")}`}>{moveData.type}</span>}
                </button>;
              })}</div>
              <div className="moveset-picker-body">
                <div className="moveset-library">
                  <div className="moveset-library-head"><b>AVAILABLE MOVES</b><span>{visibleMoves.length} moves · {options.filter(m=>m.skillBook).length} skill books · {options.filter(m=>m.eggMove).length} egg moves</span></div>
                  <div className="moveset-library-controls"><input className="moveset-search" value={teamMoveSearch} onFocus={()=>setTeamMoveSearch("")} onChange={e=>setTeamMoveSearch(e.target.value)} placeholder="Search moves or types…"/><select className="moveset-category-filter" aria-label="Filter moves by category" value={teamMoveCategory} onChange={e=>setTeamMoveCategory(e.target.value)}><option value="All categories">All categories</option>{moveCategories.map(category=><option key={category} value={category}>{category.charAt(0).toUpperCase()+category.slice(1)}</option>)}</select></div>
                  <div className="moveset-library-list">{visibleMoves.map(m=><button type="button" key={m.name} className={`moveset-library-move type-border-${String(m.type||"Basic").toLowerCase().replace(/[^a-z0-9]+/g,"-")} ${selectedNames.includes(m.name)?"is-selected":""}`} aria-pressed={selectedNames.includes(m.name)} onClick={() => updateMoveset(editingMovesSlot,activeMoveSlot,m.name)}>
                    <span className={`move-type-pill type-${String(m.type||"Basic").toLowerCase()} type-border-${String(m.type||"Basic").toLowerCase().replace(/[^a-z0-9]+/g,"-")}`}>{m.type||"Basic"}</span><span className="moveset-library-name"><b>{m.name}{m.skillBook && <em className="skill-book-label">SKILL BOOK</em>}{m.eggMove && <em className="egg-move-label">EGG</em>}</b><small>{m.category||"Unknown"} · {m.power==null?"Status":m.power+" power"} · {m.accuracy==null?"—":m.accuracy+"% acc."}</small></span><span className="moveset-library-action">{selectedNames[activeMoveSlot]===m.name?"✓ Selected":selectedNames.includes(m.name)?"✓ In set":"Select"}</span>
                  </button>)}{!visibleMoves.length && <div className="moveset-no-results">No moves match that search.</div>}</div>
                </div>
                <aside className="moveset-move-detail">{selectedMove ? <><span className={`move-type-pill type-${String(selectedMove.type||"Basic").toLowerCase()} type-border-${String(selectedMove.type||"Basic").toLowerCase().replace(/[^a-z0-9]+/g,"-")}`}>{selectedMove.type||"Basic"}</span><h3>{selectedMove.name}</h3><div className="moveset-detail-labels">{selectedMove.skillBook&&<em className="skill-book-label">SKILL BOOK</em>}{selectedMove.eggMove&&<em className="egg-move-label">EGG MOVE</em>}</div><div className="moveset-detail-stats"><span><small>POWER</small><b>{selectedMove.power??"—"}</b></span><span><small>ACCURACY</small><b>{selectedMove.accuracy==null?"—":selectedMove.accuracy+"%"}</b></span><span><small>PP</small><b>{selectedMove.uses??"—"}</b></span></div><p>{selectedMove.effect?.trim() || "No description has been recorded for this move yet."}</p><button type="button" className="btn secondary" onClick={()=>updateMoveset(editingMovesSlot,activeMoveSlot,"")}>Clear slot {activeMoveSlot+1}</button></> : <><span className="eyebrow">MOVE DETAILS</span><h3>Select a move</h3><p>Choose a move from the list to see its type, power, accuracy, PP, and recorded effect.</p></>}</aside>
              </div>
              <div className="moveset-footer"><span>{selectedNames.filter(Boolean).length}/4 moves selected · editing slot {activeMoveSlot+1}</span><button className="btn primary" onClick={() => setEditingMovesSlot(null)}>Save moveset</button></div>
              <Notice>{learned.length ? "Selectable moves include this Eleon's recorded level-up learnset and compatible skill-book moves. Skill-book eligibility is community-recorded and may change with game updates." : "No learnset data is currently recorded for this Eleon. Its moveset stays empty until its own learnset is added."}</Notice>
            </div></div>;
          })()}
          <Notice>Moves are restricted to each Eleon's recorded learnset plus compatible skill-book moves. Base stats shown here are the species' recorded base values, not level-scaled battle stats.</Notice>
        </section>}

        {page === "calculator" && <section className="page damage-calculator-page">
          <div className="page-title"><div><span className="eyebrow">COMPETITIVE THEORYCRAFTING</span><h1>Damage Calculator</h1><p>Build both sides of a matchup and compare up to four attacks.</p></div><div className="calc-page-actions">{page === "calculator" && !battle.finished && <button className="btn secondary" onClick={()=>changePage(calcReturnPage)}><ChevronLeft size={16}/> Return to battle</button>}<span className="status-pill warning">ESTIMATES · NOT OFFICIAL</span></div></div>
          <div className="calc-toolbar panel"><div><b>MATCHUP SETUP</b><small>Species stats and learnsets load from the Eleon database.</small></div><label>Level<input type="number" min="1" max="100" value={calcLevel} onChange={e=>setCalcLevel(Math.max(1,Math.min(100,Number(e.target.value)||1)))}/></label><button className="btn secondary" onClick={()=>{setCalcMoveNames(["","","",""]);setCalcMoveDetail("");setCalcAttackerNature("Steady");setCalcDefenderNature("Steady");setCalcAttackerTrainingPoints({hp:0,attack:0,defense:0,magicAttack:0,magicDefense:0,speed:0});setCalcDefenderTrainingPoints({hp:0,attack:0,defense:0,magicAttack:0,magicDefense:0,speed:0});setCalcAttackerIvs({hp:31,attack:31,defense:31,magicAttack:31,magicDefense:31,speed:31});setCalcDefenderIvs({hp:31,attack:31,defense:31,magicAttack:31,magicDefense:31,speed:31});setCalcAttackerStages({attack:0,defense:0,magicAttack:0,magicDefense:0,speed:0});setCalcDefenderStages({attack:0,defense:0,magicAttack:0,magicDefense:0,speed:0});setCalcHp(100);setCalcAttackerHp(100);setCalcAttackerStatus(false);setCalcDefenderStatus(false);setCalcDefenderMoveNames(["","","",""]);setCalcAttackerAbility("");setCalcDefenderAbility("");setCalcCrit(false);setCalcTerrain("None");}}>Reset</button></div>
          <div className="calc-matchup-grid">
            <div className="panel calc-side"><div className="panel-title"><span>01 · ATTACKER</span><Zap size={17}/></div><label>ATTACKING ELEON<SearchableSelect value={calcAttackerId} placeholder="Type an Eleon name…" options={roster.filter(e=>e.baseStats).map(e=>({value:e.id,label:e.name,detail:(e.types||[]).join(" / ")+" · BST "+(getBaseStatTotal(e)??"—"),image:getAtlasSpriteUrl(e)}))} onChange={id=>{setCalcAttackerId(id);setCalcMoveNames(["","","",""]);const build=team.find(slot=>slot.eleon?.id===id)?.eleon;setCalcAttackerTrainingPoints(getEleonTrainingPoints(build));setCalcAttackerIvs(getEleonIvs(build));if(build?.nature)setCalcAttackerNature(build.nature);}}/></label><div className="calc-eleon-identity"><div className="calc-eleon-art">{getAtlasSpriteUrl(calcAttacker)?<img src={getAtlasSpriteUrl(calcAttacker)} alt=""/>:<Sparkles/>}</div><div><h3>{calcAttacker?.name}</h3><div className="type-row">{(calcAttacker?.types??[]).map(t=><span className={`type-chip type-${t.toLowerCase()}`} key={t}>{t}</span>)}</div><small>BST {getBaseStatTotal(calcAttacker)??"—"}</small></div></div><div className="calc-stat-training-row"><div className="calc-stat-table calc-stat-comparison"><div className="calc-stat-head"><span>STAT</span><span>BASE</span><span>NEW</span><span>Δ</span></div>{[["HP","hp"],["Attack","attack"],["Defense","defense"],["Magic Attack","magicAttack"],["Magic Defense","magicDefense"],["Speed","speed"]].map(([n,k])=>{const base=Number(calcAttacker?.baseStats?.[k])||0;const trained=getCalculatorStat(calcAttackerStatsEleon,k,calcAttackerNature,calcAttackerTrainingPoints,calcLevel,calcAttackerIvs);const next=getStageAdjustedStat(trained,k==="hp"?0:(calcAttackerStages[k]??0));const delta=Number(next)-base;return <div className="calc-stat-row" key={k}><span>{n}</span><b>{base}</b><strong>{next}</strong><em className={delta>0?"positive":delta<0?"negative":""}>{delta>0?"+":""}{delta}</em></div>;})}</div><div className="calc-stat-editors"><div className="calc-tp-editor"><div><b>TRAINING POINTS</b><small>{Object.values(calcAttackerTrainingPoints).reduce((a,b)=>a+b,0)} / 60 TP · 28 max per stat</small></div><div className="calc-tp-grid">{[["HP","hp"],["ATK","attack"],["DEF","defense"],["M.ATK","magicAttack"],["M.DEF","magicDefense"],["SPD","speed"]].map(([label,key])=><label key={key}>{label}<input type="number" min="0" max="28" value={calcAttackerTrainingPoints[key]??0} onChange={e=>updateCalcTp(setCalcAttackerTrainingPoints,key,e.target.value,calcAttackerTrainingPoints)}/></label>)}</div></div><div className="calc-iv-editor"><div><b>INDIVIDUAL VALUES (IVs)</b><small>0–31 per stat</small></div><div className="calc-iv-grid">{[["HP","hp"],["ATK","attack"],["DEF","defense"],["M.ATK","magicAttack"],["M.DEF","magicDefense"],["SPD","speed"]].map(([label,key])=><label key={key}>{label}<input type="number" min="0" max="31" value={calcAttackerIvs[key]??31} onChange={e=>setCalcAttackerIvs(old=>({...old,[key]:Math.max(0,Math.min(31,Math.floor(Number(e.target.value)||0)))}))}/></label>)}</div></div></div></div><label>ATTACKER ABILITY<select value={calcAttackerAbility} onChange={e=>setCalcAttackerAbility(e.target.value)}><option value="">Use species ability ({calcAttacker?.passive||"none"})</option>{passiveData.passives.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}</select></label><label>Attacker HP · {calcAttackerHp}%<input type="range" min="1" max="100" value={calcAttackerHp} onChange={e=>setCalcAttackerHp(Number(e.target.value))}/></label><label className="calc-check"><input type="checkbox" checked={calcAttackerStatus} onChange={e=>setCalcAttackerStatus(e.target.checked)}/> Attacker has a status ailment</label><label>ATTACKER NATURE<select value={calcAttackerNature} onChange={e=>setCalcAttackerNature(e.target.value)}>{NATURES.map(n=><option key={n.name} value={n.name}>{n.name} · {getNatureShortDescription(n.name)}</option>)}</select><small className="nature-description">{getNatureDescription(calcAttackerNature)}</small></label><div className="calc-stage-controls"><b>ATTACKER STAT STAGES</b>{[["Attack","attack"],["Defense","defense"],["Magic Attack","magicAttack"],["Magic Defense","magicDefense"],["Speed","speed"]].map(([label,key])=><label key={key}>{label}<select value={calcAttackerStages[key] ?? 0} onChange={e=>setCalcAttackerStages(old=>({...old,[key]:Number(e.target.value)}))}>{Array.from({length:13},(_,i)=>i-6).map(v=><option key={v} value={v}>{v>0?"+":""}{v}</option>)}</select></label>)}</div><div className="calc-moves-heading"><b>MOVE SET</b><small>Recorded learnset · 4 slots</small></div>{[0,1,2,3].map(i=><div className="calc-move-slot" key={i}><span>{i+1}</span><SearchableSelect value={calcMoveNames[i]} placeholder="Type or choose a move…" options={(calcAttacker?.learnset??[]).filter(m=>Number(m.power)>0&&!calcMoveNames.some((name,j)=>j!==i&&name===m.name)).map(m=>({value:m.name,label:m.name,detail:m.type+" · "+m.category+" · "+m.power+" power"}))} onChange={value=>{setCalcMoveNames(old=>old.map((v,j)=>j===i?value:v));setCalcMoveDetail(value);}}/></div>)}</div>
            <div className="panel calc-side"><div className="panel-title"><span>02 · DEFENDER</span><Shield size={17}/></div><label>DEFENDING ELEON<SearchableSelect value={calcDefenderId} placeholder="Type an Eleon name…" options={roster.filter(e=>e.baseStats).map(e=>({value:e.id,label:e.name,detail:(e.types||[]).join(" / ")+" · BST "+(getBaseStatTotal(e)??"—"),image:getAtlasSpriteUrl(e)}))} onChange={id=>{setCalcDefenderId(id);setCalcDefenderMoveNames(["","","",""]);const build=team.find(slot=>slot.eleon?.id===id)?.eleon;setCalcDefenderTrainingPoints(getEleonTrainingPoints(build));setCalcDefenderIvs(getEleonIvs(build));if(build?.nature)setCalcDefenderNature(build.nature);}}/></label><div className="calc-eleon-identity"><div className="calc-eleon-art">{getAtlasSpriteUrl(calcDefender)?<img src={getAtlasSpriteUrl(calcDefender)} alt=""/>:<Sparkles/>}</div><div><h3>{calcDefender?.name}</h3><div className="type-row">{(calcDefender?.types??[]).map(t=><span className={`type-chip type-${t.toLowerCase()}`} key={t}>{t}</span>)}</div><small>BST {getBaseStatTotal(calcDefender)??"—"}</small></div></div><div className="calc-stat-training-row"><div className="calc-stat-table calc-stat-comparison"><div className="calc-stat-head"><span>STAT</span><span>BASE</span><span>NEW</span><span>Δ</span></div>{[["HP","hp"],["Attack","attack"],["Defense","defense"],["Magic Attack","magicAttack"],["Magic Defense","magicDefense"],["Speed","speed"]].map(([n,k])=>{const base=Number(calcDefender?.baseStats?.[k])||0;const trained=getCalculatorStat(calcDefenderStatsEleon,k,calcDefenderNature,calcDefenderTrainingPoints,calcLevel,calcDefenderIvs);const next=getStageAdjustedStat(trained,k==="hp"?0:(calcDefenderStages[k]??0));const delta=Number(next)-base;return <div className="calc-stat-row" key={k}><span>{n}</span><b>{base}</b><strong>{next}</strong><em className={delta>0?"positive":delta<0?"negative":""}>{delta>0?"+":""}{delta}</em></div>;})}</div><div className="calc-stat-editors"><div className="calc-tp-editor"><div><b>TRAINING POINTS</b><small>{Object.values(calcDefenderTrainingPoints).reduce((a,b)=>a+b,0)} / 60 TP · 28 max per stat</small></div><div className="calc-tp-grid">{[["HP","hp"],["ATK","attack"],["DEF","defense"],["M.ATK","magicAttack"],["M.DEF","magicDefense"],["SPD","speed"]].map(([label,key])=><label key={key}>{label}<input type="number" min="0" max="28" value={calcDefenderTrainingPoints[key]??0} onChange={e=>updateCalcTp(setCalcDefenderTrainingPoints,key,e.target.value,calcDefenderTrainingPoints)}/></label>)}</div></div><div className="calc-iv-editor"><div><b>INDIVIDUAL VALUES (IVs)</b><small>0–31 per stat</small></div><div className="calc-iv-grid">{[["HP","hp"],["ATK","attack"],["DEF","defense"],["M.ATK","magicAttack"],["M.DEF","magicDefense"],["SPD","speed"]].map(([label,key])=><label key={key}>{label}<input type="number" min="0" max="31" value={calcDefenderIvs[key]??31} onChange={e=>setCalcDefenderIvs(old=>({...old,[key]:Math.max(0,Math.min(31,Math.floor(Number(e.target.value)||0)))}))}/></label>)}</div></div></div></div><label>DEFENDER ABILITY<select value={calcDefenderAbility} onChange={e=>setCalcDefenderAbility(e.target.value)}><option value="">Use species ability ({calcDefender?.passive||"none"})</option>{passiveData.passives.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}</select></label><label className="calc-check"><input type="checkbox" checked={calcDefenderStatus} onChange={e=>setCalcDefenderStatus(e.target.checked)}/> Defender has a status ailment</label><label>DEFENDER NATURE<select value={calcDefenderNature} onChange={e=>setCalcDefenderNature(e.target.value)}>{NATURES.map(n=><option key={n.name} value={n.name}>{n.name} · {getNatureDescription(n.name)}</option>)}</select><small className="nature-description">{getNatureDescription(calcDefenderNature)}</small></label><div className="calc-stage-controls"><b>DEFENDER STAT STAGES</b>{[["Attack","attack"],["Defense","defense"],["Magic Attack","magicAttack"],["Magic Defense","magicDefense"],["Speed","speed"]].map(([label,key])=><label key={key}>{label}<select value={calcDefenderStages[key] ?? 0} onChange={e=>setCalcDefenderStages(old=>({...old,[key]:Number(e.target.value)}))}>{Array.from({length:13},(_,i)=>i-6).map(v=><option key={v} value={v}>{v>0?"+":""}{v}</option>)}</select></label>)}</div><label>Current HP · {calcHp}%<input type="range" min="1" max="100" value={calcHp} onChange={e=>setCalcHp(Number(e.target.value))}/></label><div className="calc-defender-hp"><i><em style={{width:calcHp+"%"}}/></i></div><div className="calc-moves-heading"><b>DEFENDER MOVE SET</b><small>Choose up to 4 counterattacks</small></div>{[0,1,2,3].map(i=><div className="calc-move-slot" key={i}><span>{i+1}</span><SearchableSelect value={calcDefenderMoveNames[i]} placeholder="Type or choose a move…" options={(calcDefender?.learnset??[]).filter(m=>Number(m.power)>0&&!calcDefenderMoveNames.some((name,j)=>j!==i&&name===m.name)).map(m=>({value:m.name,label:m.name,detail:m.type+" · "+m.category+" · "+m.power+" power"}))} onChange={value=>setCalcDefenderMoveNames(old=>old.map((v,j)=>j===i?value:v))}/></div>)}</div>
          </div>
          <div className="panel calc-field-panel"><div className="panel-title"><span>03 · FIELD CONDITIONS</span><Activity size={16}/></div><div className="calc-field-controls"><label>Terrain<select value={calcTerrain} onChange={e=>setCalcTerrain(e.target.value)}><option>None</option><option>Overgrown</option><option>Burning</option><option>Flooded</option><option>Icy</option><option>Enchanted</option><option>Gale Storm</option><option>Rocky</option></select></label><label className="calc-check"><input type="checkbox" checked={calcCrit} onChange={e=>setCalcCrit(e.target.checked)}/> Critical hit</label><small>Damage modifiers include supported passive multipliers and recorded terrain effects. Conditions that depend on HP or status can be toggled above.</small></div></div>
          {incomingDamageRows.length > 0 && <div className="panel calc-incoming-panel"><div className="calc-results-heading"><div><span className="eyebrow">REVEALED OPPONENT MOVES</span><h2>Incoming damage vs. {getActiveMember(battle.left)?.name ?? "your Eleon"}</h2></div><small>{incomingDamageRows.length} revealed attack{incomingDamageRows.length===1?"":"s"}</small></div><p className="calc-incoming-note">Only moves the opposing team has used are shown. Percentages are estimated against your current active Eleon's maximum HP.</p><div className="calc-incoming-list">{incomingDamageRows.map(row=><div className="calc-incoming-row" key={row.key}><div><b>{row.move.name}</b><small>{row.enemy} · {row.move.type} · {row.move.category}</small></div><strong>{row.maxPct < 0.1 ? "<0.1" : row.minPct.toFixed(1)+"–"+row.maxPct.toFixed(1)}%</strong></div>)}</div></div>}
          <div className="calc-selected-moves">{resultRows.map(({m,minPct,maxPct,hits})=><button type="button" className={`calc-selected-move ${calcMoveDetail===m.name?"active":""}`} key={m.name} onClick={()=>setCalcMoveDetail(current=>current===m.name?"":m.name)}><span>{m.name}</span><b>{minPct.toFixed(1)}–{maxPct.toFixed(1)}%</b></button>)}</div>{calcMoveDetail && resultRows.filter(row=>row.m.name===calcMoveDetail).map(({m,min,max,minPct,maxPct,hits})=><div className="calc-ko-detail" key={m.name}><b>{m.name}</b><span>{minPct.toFixed(1)}–{maxPct.toFixed(1)}% per hit · {hits===Infinity?"Cannot KO":`${hits} hit${hits===1?"":"s"} to KO`} at {calcHp}% HP</span></div>)}<div className="calc-results-stack"><div className="calc-results-section"><div className="calc-results-heading"><div><span className="eyebrow">04 · DAMAGE RESULTS</span><h2>{calcAttacker?.name} → {calcDefender?.name}</h2></div><small>{resultRows.length}/4 attacks</small></div>{resultRows.length?<div className="calc-result-grid">{resultRows.map(({m,min,max,minPct,maxPct,hits,stab,eff,rolls,abilityMultiplier,defenderAbilityMultiplier,abilityReasons,terrainMultiplier,effectiveType})=><article className="calc-result-card" key={m.name}><div className="calc-result-card-head"><div><span className={`type-chip type-${String(m.type||"Basic").toLowerCase()}`}>{m.type}</span><h3>{m.name}</h3></div><b>{minPct.toFixed(1)}–{maxPct.toFixed(1)}%</b></div><div className="calc-result-track"><i style={{width:Math.min(100,maxPct)+"%"}}/></div><div className="calc-result-numbers"><span><small>MIN</small><b>{min} HP</b></span><span><small>MAX</small><b>{max} HP</b></span><span><small>KO</small><b>{hits===Infinity?"—":hits+"HKO"}</b></span></div><div className="calc-result-meta"><span>{stab>1?"STAB ×1.5":"No STAB"}</span><span>{eff}× effectiveness</span><span>Ability ×{abilityMultiplier.toFixed(2)}</span><span>Defense ability ×{defenderAbilityMultiplier.toFixed(2)}</span><span>Terrain ×{terrainMultiplier.toFixed(2)}</span><span>{m.category}</span></div>{abilityReasons.length>0&&<small className="calc-ability-breakdown">{abilityReasons.join(" · ")}</small>}<details><summary>All 16 damage rolls</summary><div className="calc-rolls">{rolls.join(" · ")}</div></details></article>)}</div>:<div className="calc-empty"><Calculator/><b>Select attacks to calculate damage</b><span>Choose moves from the attacker's recorded learnset above.</span></div>}</div>
          <div className="panel calc-results-section calc-counter-results"><div className="calc-results-heading"><div><span className="eyebrow">05 · COUNTERATTACK RESULTS</span><h2>{calcDefender?.name} → {calcAttacker?.name}</h2></div><small>{defenderResultRows.length}/4 attacks</small></div>{defenderResultRows.length?<div className="calc-result-grid">{defenderResultRows.map(({m,min,max,minPct,maxPct,hits,stab,eff,rolls,abilityMultiplier,defenderAbilityMultiplier,abilityReasons,terrainMultiplier})=><article className="calc-result-card" key={m.name}><div className="calc-result-card-head"><div><span className={`type-chip type-${String(m.type||"Basic").toLowerCase()}`}>{m.type}</span><h3>{m.name}</h3></div><b>{minPct.toFixed(1)}–{maxPct.toFixed(1)}%</b></div><div className="calc-result-track"><i style={{width:Math.min(100,maxPct)+"%"}}/></div><div className="calc-result-numbers"><span><small>MIN</small><b>{min} HP</b></span><span><small>MAX</small><b>{max} HP</b></span><span><small>KO</small><b>{hits===Infinity?"—":hits+"HKO"}</b></span></div><div className="calc-result-meta"><span>{stab>1?"STAB ×1.5":"No STAB"}</span><span>{eff}× effectiveness</span><span>Ability ×{abilityMultiplier.toFixed(2)}</span><span>Defense ability ×{defenderAbilityMultiplier.toFixed(2)}</span><span>Terrain ×{terrainMultiplier.toFixed(2)}</span><span>{m.category}</span></div>{abilityReasons.length>0&&<small className="calc-ability-breakdown">{abilityReasons.join(" · ")}</small>}<details><summary>All 16 damage rolls</summary><div className="calc-rolls">{rolls.join(" · ")}</div></details></article>)}</div>:<div className="calc-empty"><Calculator/><b>Select the defender's moves to calculate counterattack damage</b><span>Choose attacks from the defender's recorded learnset.</span></div>}</div>
          </div>
          <Notice>Estimates use recorded base stats, the current community type chart, and 85–100% damage rolls. Calculator applies recorded passive damage modifiers where their conditions are represented, plus known terrain damage effects. Unsupported move tags, held items, and other battle-state interactions may still differ from live battles.</Notice>
        </section>}

        {page === "battle" && <section className="page showdown-page">
          <div className="page-title"><div><span className="eyebrow">LOCAL BATTLE SIMULATOR</span><h1>Battle Lab</h1><p>Turn-based team battles with move selection, switching, knockouts, and battle logs.</p></div><div className="battle-page-actions"><button className="btn secondary" onClick={openBattleDamageCalculator}><Calculator size={16}/> Damage Calc</button><button className="btn secondary" onClick={() => resetBattle()}><Activity size={16}/> New battle</button></div></div>
          <Notice>Choose any saved team for Battle Lab. Its selected moves, abilities, natures, and held items are used in the battle. The CPU generates a fresh six-Eleon team.</Notice>
          <div className="panel battle-setup"><div className="panel-title"><span>BATTLE SETTINGS</span><Users size={16}/></div><div className="field-grid three"><label className="battle-selected-team"><small>TEAM TO USE IN NEXT BATTLE</small><select value={battleLabSelectedTeam?.id || ""} onChange={e => { setBattleLabTeamId(e.target.value); setBattleLabLeadId(""); setBattleSetupError(""); }} aria-label="Choose the team for your next Battle Lab match">{savedTeams.map(item => <option key={item.id} value={item.id}>{item.name} · {((item.id === activeTeamId ? team : item.slots) || []).filter(slot => slot.eleon).length}/6</option>)}</select><span>{battleLabSelectedSlots.filter(slot => slot.eleon).map(slot => slot.eleon.name).join(" · ") || "No Eleons selected yet"}</span></label><label>CHOOSE YOUR LEAD<select value={battleLabSelectedLead?.id || ""} onChange={e => setBattleLabLeadId(e.target.value)} disabled={!battleLabLeadOptions.length} aria-label="Choose your starting Eleon for Battle Lab">{battleLabLeadOptions.map(slot => <option key={slot.eleon.id} value={slot.eleon.id}>{slot.eleon.name}</option>)}</select><small className="muted">This Eleon starts the next battle.</small></label><label>AI difficulty<select value={aiDifficulty} onChange={e => setAiDifficulty(e.target.value)}><option value="easy">Easy</option><option value="standard">Standard</option><option value="expert">Expert</option></select></label><div className="battle-setup-action"><button className="btn primary" onClick={() => resetBattle()}><Activity size={16}/> Generate new battle</button></div></div>{battleSetupError && <div className="notice battle-setup-warning">{battleSetupError} <button className="text-button" onClick={() => changePage("team")}>Open Team Builder</button></div>}<p className="muted">Your selected saved team is used exactly as configured. The CPU chooses six different eligible Eleons from the remaining roster and assigns each a randomized held item and a legal four-move set.</p></div>
          {!battleSetupError && (() => {
            const player = getActiveMember(battle.left);
            const enemy = getActiveMember(battle.right);
            const hpPercent = member => Math.max(0, member.hp / member.maxHp * 100);
            const playerBench = battle.left.team.map((member, index) => ({...member,index})).filter(item => item.index !== battle.left.activeIndex);
            const enemyBench = battle.right.team.map((member, index) => ({...member,index}));
            return <>
              <BattleArena battle={battle} playerSide="left" battleAnimation={battleAnimation} battleActionLabel={battleActionLabel} battleMoveCallout={battleMoveCallout} fieldCueKey={fieldCueKey} battlefieldId={battlefield.id} battlefieldName={battlefield.name}/>
              <div className="battle-field-status"><span>FIELD CONDITION</span><b>{battle.field?.terrain ?? "Neutral"}</b>{battle.field?.turns > 0 && <small>{battle.field.turns} turns remaining</small>}</div>
              <div className="opponent-team-strip"><small>OPPONENT TEAM</small>{enemyBench.map(({eleon,hp,maxHp},index)=><div className={`team-chip ${hp<=0?"fainted":index===battle.right.activeIndex?"active":""}`} key={eleon.id}><span className="team-chip-art">{getAtlasSpriteUrl(eleon) ? <img src={getAtlasSpriteUrl(eleon)} alt=""/> : <Sparkles size={12}/>}</span><span className="team-chip-name">{eleon.name}</span><i><b style={{width:`${Math.max(0,hp/maxHp*100)}%`}}/></i></div>)}<button type="button" className="btn secondary opponent-damage-calc" onClick={openBattleDamageCalculator} disabled={battleBusy}><Calculator size={15}/> Damage Calculator</button></div>
              <div className="showdown-command panel"><div className="showdown-command-head"><div><span className="eyebrow">TURN {battle.turn}</span><h3>{battle.finished ? "Battle over" : battle.needsSwitch ? "Choose a replacement!" : player.chargingMove ? `Charging ${player.chargingMove}` : `What will ${player.name} do?`}</h3></div><span className={`command-hint ${turnSeconds<=10 && !battle.finished && !battle.needsSwitch ? "urgent" : ""}`}>{battle.finished ? "Match complete" : battle.needsSwitch ? "Your active Eleon fainted" : <><Clock3 size={14}/> {turnSeconds}s · Select a move or switch</>}</span></div>{!battle.finished && !battle.needsSwitch && <div className="turn-clock-track"><i className={turnSeconds<=10?"urgent":""} style={{width:`${turnSeconds/60*100}%`}}/></div>}
                {!battle.finished && !battle.needsSwitch && <>{player.moves.some(move=>move.pp>0 && !(player.tauntTurns>0 && (move.category === "status" || move.power == null))) ? <div className="showdown-moves">{player.moves.map(move=><button key={move.name} data-type={(move.type || "Basic").toLowerCase().replace(/[^a-z0-9]+/g,"-")} className="showdown-move" title={move.effect || move.name} onClick={()=>runBattleAction({type:"move",move:move.name})} disabled={battleBusy || (move.pp<=0 && player.chargingMove!==move.name) || (player.chargingMove && player.chargingMove!==move.name) || (player.tauntTurns>0 && (move.category === "status" || move.power == null))}><b>{move.name}</b><span>{move.type} · {move.category}</span><small>{move.category === "status" ? "STATUS" : "POWER " + (move.power ?? "—")} · ACC {move.accuracy ?? "—"} · PP {move.pp}/{move.maxPp}</small>{move.effect && <em className="move-effect-preview">{move.effect}</em>}</button>)}</div> : player.moves.length ? <div className="showdown-moves"><button className="showdown-move struggle-move" data-type="basic" onClick={()=>runBattleAction({type:"struggle"})} disabled={battleBusy}><b>Struggle</b><span>Basic · physical</span><small>POWER 50 · ACC 100 · NO PP REQUIRED</small><em className="move-effect-preview">A last-resort attack. Deals recoil damage to its user.</em></button></div> : <Notice>{player.name} has no recorded legal moves yet. Add this Eleon's verified learnset before using it in battle.</Notice>}</>}<div className="showdown-team-strip"><div><small>YOUR TEAM · TAP TO SWITCH</small>{battle.left.team.map((member,index)=><button type="button" className={`team-chip team-chip-button ${member.hp<=0?"fainted":index===battle.left.activeIndex?"active":""}`} key={member.eleon.id} disabled={battleBusy||member.hp<=0||index===battle.left.activeIndex||battle.finished} aria-label={`Switch to ${member.eleon.name}`} title={member.hp<=0?"Fainted":index===battle.left.activeIndex?"Currently active":"Tap to switch to "+member.eleon.name} onClick={()=>runBattleAction({type:"switch",index})}><span className="team-chip-art">{getAtlasSpriteUrl(member.eleon) ? <img src={getAtlasSpriteUrl(member.eleon)} alt=""/> : <Sparkles size={12}/>}</span><span className="team-chip-name">{member.eleon.name}</span><i><b style={{width:`${hpPercent(member)}%`}}/></i></button>)}</div></div>
              
                {battle.needsSwitch && !battle.finished && <div className="forced-switch-list">{playerBench.filter(member=>member.hp>0).map(member=><button key={member.index} className="btn secondary forced-switch-card" onClick={()=>runBattleAction({type:"switch",index:member.index})} disabled={battleBusy}><span className="forced-switch-art">{getAtlasSpriteUrl(member.eleon) ? <img src={getAtlasSpriteUrl(member.eleon)} alt=""/> : <Sparkles size={20}/>}</span><span className="forced-switch-info"><b>Send out {member.name}</b><small>{member.hp} / {member.maxHp} HP</small><i><em style={{width:`${hpPercent(member)}%`}}/></i><small>{(member.eleon.types || []).join(" / ")}</small></span><ChevronRight size={17}/></button>)}</div>}
                {battle.finished && <button className="btn primary" onClick={()=>resetBattle()} disabled={battleBusy}>Rematch</button>}
              </div>
              <div className="panel battle-log"><div className="panel-title battle-log-heading"><span>BATTLE LOG</span><div className="battle-log-actions"><button type="button" className="btn secondary" onClick={downloadBattleReplay} disabled={battleBusy || !battleReplayRef.current?.turns?.length} title="Save the complete battle as a shareable replay file"><Download size={14}/> Save Replay</button><button type="button" className="btn secondary" onClick={()=>setReplayViewer({loadOnly:true})} title="Load a replay file from your device"><Upload size={14}/> Load Replay</button><button type="button" className="btn secondary" onClick={()=>setReplayViewer({format:"eleons-showdown-replay",version:1,mode:"battle-lab",viewerSide:"left",completed:Boolean(battle.finished),winner:battle.winner??null,initialState:battleReplayRef.current.initialState,turns:battleReplayRef.current.turns})} disabled={!battleReplayRef.current?.turns?.length} title="Watch this battle turn by turn"><Play size={14}/> View Replay</button><button type="button" className="btn secondary battle-log-new-battle" onClick={() => resetBattle()} disabled={battleBusy} title="Generate a fresh opponent team and restart the battle"><Activity size={14}/> New Battle</button><Clock3 size={16}/></div></div><div className="battle-log-scroll" ref={battleLogRef}>{battle.log.slice(-40).map((line,i)=><p key={battle.log.length-12+i} className={`${i===Math.min(11,battle.log.length-1)?"latest":""} ${/^— TURN \d+ —$/.test(line)?"battle-log-turn":""}`}>{line}</p>)}</div></div>
            </>;
          })()}
        </section>}

        {page === "dex" && <section className="page">
          <div className="page-title"><div><span className="eyebrow">KNOW YOUR ROSTER</span><h1>Eleon Database</h1><p>Browse the in-game Eleon index with externally hosted artwork, types, passives, and community-recorded base-stat totals.</p></div><label className="btn primary upload-btn"><Upload size={16}/> Import JSON<input type="file" accept=".json,application/json" onChange={importRoster}/></label></div>
          <Notice>The current community snapshot contains 139 Eleons with all six base stats and each Eleon's recorded learnset. Their passive names are matched to the 85-entry ability reference, including descriptions and implementation status. This is community-recorded beta data, not an official developer export.</Notice>
          {importMessage && <div className="success-message">{importMessage}</div>}
          <div className="database-toolbar"><div className="search-box"><Search size={17}/><input placeholder="Search your imported roster..." value={search} onChange={e => setSearch(e.target.value)}/></div><select aria-label="Sort database Eleons" value={rosterSort} onChange={e => setRosterSort(e.target.value)}><option value="number">Dex order</option><option value="name">Name A–Z</option><option value="bst-desc">Highest BST</option><option value="bst-asc">Lowest BST</option><optgroup label="Sort by highest stat"><option value="hp-desc">HP</option><option value="attack-desc">Attack</option><option value="defense-desc">Defense</option><option value="magicAttack-desc">Magic Attack</option><option value="magicDefense-desc">Magic Defense</option><option value="speed-desc">Speed</option></optgroup><optgroup label="Sort by lowest stat"><option value="hp-asc">HP</option><option value="attack-asc">Attack</option><option value="defense-asc">Defense</option><option value="magicAttack-asc">Magic Attack</option><option value="magicDefense-asc">Magic Defense</option><option value="speed-asc">Speed</option></optgroup></select><span className="counter">{filteredRoster.length} / {roster.length} RECORDS</span></div>
          {filteredRoster.length ? <div className="database-grid">{filteredRoster.map(e => <button type="button" className="database-card database-card-button" key={e.id} onClick={() => setSelectedDexEleonId(e.id)}><div className="database-art">{getAtlasSpriteUrl(e) ? <img src={getAtlasSpriteUrl(e)} alt={e.name}/> : <Sparkles size={28}/>}<span>#{String(e.number).padStart(3,"0")}</span></div><div className="database-info"><h3>{e.name}</h3><div className="type-row">{(e.types || []).map(t => <span className={"type-chip type-" + t.toLowerCase()} key={t}>{t}</span>)}</div><p>{e.rarity || "Rarity not supplied"}</p><div className="dex-card-stats">{[["HP","hp"],["ATK","attack"],["DEF","defense"],["M.ATK","magicAttack"],["M.DEF","magicDefense"],["SPD","speed"]].map(([label,key]) => <span className={"stat-" + key} key={key}><i>{label}</i><b>{e.baseStats?.[key] ?? "—"}</b></span>)}<strong>BST {getBaseStatTotal(e) ?? "—"}</strong></div><small>{e.verified ? "Source verified" : "Community-recorded data"} · Open details</small></div><span className="database-card-arrow"><ChevronRight size={18}/></span></button>)}</div> : <EmptyState title="Your Eleon database is waiting" body="Import a JSON file containing Eleon records to populate the encyclopedia and use those records in your team builder."/>}

          {selectedDexEleonId && (() => {
            const eleon = roster.find(item => item.id === selectedDexEleonId);
            if (!eleon) return null;
            const abilities = [eleon.passive, eleon.hiddenPassive].filter((name, index, list) => name && list.indexOf(name) === index);
            const moves = Array.isArray(eleon.learnset) ? eleon.learnset : [];
            return <div className="modal-backdrop dex-detail-backdrop" onClick={() => setSelectedDexEleonId(null)}><section className="modal dex-detail-modal" role="dialog" aria-modal="true" aria-label={eleon.name + " details"} onClick={event => event.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">ELEON DATABASE · #{String(eleon.number).padStart(3,"0")}</span><h2>{eleon.name}</h2></div><button className="icon-button" onClick={() => setSelectedDexEleonId(null)} aria-label="Close details"><X/></button></div><div className="dex-detail-identity"><div className="dex-detail-art">{getAtlasSpriteUrl(eleon) ? <img src={getAtlasSpriteUrl(eleon)} alt={eleon.name}/> : <Sparkles size={42}/>}</div><div><div className="type-row">{(eleon.types || []).map(type => <span className={"type-chip type-" + type.toLowerCase()} key={type}>{type}</span>)}</div><p>{eleon.rarity || "Rarity not supplied"} · {eleon.form || "Standard form"}</p><small>{eleon.verified ? "Source verified" : "Community-recorded · not independently verified"}</small></div></div><section className="dex-detail-section"><div className="dex-detail-section-head"><h3>Base Stats</h3><strong>BST {getBaseStatTotal(eleon) ?? "—"}</strong></div><div className="dex-detail-stat-grid">{[["HP","hp"],["Attack","attack"],["Defense","defense"],["Magic Attack","magicAttack"],["Magic Defense","magicDefense"],["Speed","speed"]].map(([label,key]) => <div className={"dex-detail-stat stat-" + key} key={key}><span>{label}</span><b>{eleon.baseStats?.[key] ?? "—"}</b><i><em style={{width: Math.min(100,(Number(eleon.baseStats?.[key])||0)/150*100) + "%"}}/></i></div>)}</div></section><section className="dex-detail-section"><h3>Abilities</h3>{abilities.length ? abilities.map((name,index) => <div className="dex-ability-row" key={name}><div><span>{index === 0 ? "PASSIVE" : "HIDDEN PASSIVE"}</span><b>{name}</b></div><p>{PASSIVE_LOOKUP.get(name)?.effect || "No description recorded in the ability reference."}</p><small>{PASSIVE_LOOKUP.get(name)?.implementation === "implemented" ? "Implemented in battle engine" : "Catalogued ability · implementation status may be pending"}</small></div>) : <p className="muted">No abilities recorded.</p>}</section><section className="dex-detail-section"><div className="dex-detail-section-head"><h3>Recorded Moves</h3><strong>{moves.length} moves</strong></div>{moves.length ? <div className="dex-detail-move-list">{moves.map((move,index) => <article className="dex-detail-move" key={move.name + "-" + index}><div><b>{move.name}</b><span className={"type-chip type-" + String(move.type || "Basic").toLowerCase()}>{move.type || "Unknown type"}</span><small>{move.category || "Category unknown"} · Power {move.power ?? "—"} · Accuracy {move.accuracy ?? "—"} · Uses {move.uses ?? "—"}</small></div>{move.effect && <p>{move.effect}</p>}</article>)}</div> : <p className="muted">No learnset has been recorded for this Eleon yet.</p>}</section><div className="dex-detail-actions"><button className="btn secondary" onClick={() => {setSelectedDexEleonId(null);changePage("team");setEditingSlot(1);setPreviewEleonId(eleon.id);}}>Open in Team Builder</button><a href={eleon.source} target="_blank" rel="noreferrer">View source ↗</a></div></section></div>;
          })()}
          <div className="panel import-help"><h3>Expected JSON format</h3><pre>{JSON.stringify([{id:"vinuki",number:1,name:"Vinuki",types:["Flora"],rarity:"Rare",baseStats:{hp:55,attack:20,defense:40,magicAttack:80,magicDefense:50,speed:65},passive:"",hiddenPassive:"",learnset:[],source:"EleonStrat URL",verified:false}],null,2)}</pre><button className="text-button" onClick={() => { const sample = [{id:"example-eleon",number:0,name:"Example Eleon (replace with verified data)",types:[],rarity:"Unverified",baseStats:null,learnset:[],source:"Demo placeholder",verified:false}]; const blob=new Blob([JSON.stringify(sample,null,2)],{type:"application/json"}); const u=URL.createObjectURL(blob); const a=document.createElement("a");a.href=u;a.download="eleons-import-template.json";a.click();URL.revokeObjectURL(u); }}>Download import template <Download size={14}/></button></div>
        </section>}

        {page === "abilities" && <section className="page">
          <div className="page-title"><div><span className="eyebrow">PASSIVE REFERENCE</span><h1>Ability Database</h1><p>All {passiveData.passives.length} recorded passive abilities, with their community descriptions and implementation status.</p></div></div>
          <Notice>Descriptions are transcribed from the community ability reference. “Catalogued only” means the effect is documented here but is not yet fully implemented in the battle engine.</Notice>
          <div className="database-toolbar"><div className="search-box"><Search size={17}/><input placeholder="Search ability names or effects..." value={abilitySearch} onFocus={()=>setAbilitySearch("")} onChange={e=>setAbilitySearch(e.target.value)}/></div><span className="counter">{passiveData.passives.filter(p => (p.name+" "+p.effect).toLowerCase().includes(abilitySearch.toLowerCase())).length} ABILITIES</span></div>
          <div className="database-grid">{passiveData.passives.filter(p => (p.name+" "+p.effect).toLowerCase().includes(abilitySearch.toLowerCase())).map(passive=><article className="database-card ability-card" key={passive.name}><div className="database-art"><Sparkles size={25}/></div><div className="database-info"><h3>{passive.name}</h3><p>{passive.effect}</p><small>{passive.implementation === "implemented" ? "Implemented in battle engine" : "Catalogued · implementation pending"}</small></div></article>)}</div>
        </section>}

        {page === "types" && <section className="page">
          <div className="page-title"><div><span className="eyebrow">MATCHUP REFERENCE</span><h1>Type Chart</h1><p>Explore the 17-type community reference chart and dual-type multipliers.</p></div></div>
          <Notice>This chart is transcribed from Eleons Atlas, an unofficial community reference. Some matchups may be unconfirmed. Verify uncertain matchups in-game before ranked use.</Notice>
          <div className="panel"><div className="field-grid"><label>Move type<select value={chartAttack} onChange={e=>setChartAttack(e.target.value)}>{TYPES.map(t=><option key={t}>{t}</option>)}</select></label><label>Defending type<select value={chartDefend} onChange={e=>setChartDefend(e.target.value)}>{TYPES.map(t=><option key={t}>{t}</option>)}</select></label><div className="result-panel"><span className="eyebrow">MATCHUP</span><h2>{typeEffectiveness(chartAttack,[chartDefend]).toFixed(2)}×</h2><p>{chartAttack} into {chartDefend}</p></div></div></div>
          <div className="panel" style={{overflowX:"auto"}}><table className="type-table"><thead><tr><th>MOVE ↓ / TARGET →</th>{TYPES.map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{TYPES.map(a=><tr key={a}><th>{a}</th>{TYPES.map(d=><td key={d} className={TYPE_CHART[a][d]===2?"super":TYPE_CHART[a][d]===0.5?"resist":TYPE_CHART[a][d]===0?"immune":""}>{TYPE_CHART[a][d]===1?"—":TYPE_CHART[a][d]===0.5?"½×":TYPE_CHART[a][d]===0?"0×":TYPE_CHART[a][d]+"×"}</td>)}</tr>)}</tbody></table></div>
          <p className="muted">Source: <a href="https://eleonsatlas.com/types/" target="_blank" rel="noreferrer">Eleons Atlas Type Chart</a>. Against dual types, multiply both matchup values.</p>
        </section>}

        {page === "ranked" && <OnlinePlay team={team} teamName={teamName} savedTeams={savedTeams} activeTeamId={activeTeamId} onOpenDamageCalculator={openOnlineBattleDamageCalculator}/>}
      </div>
      {replayViewer && <ReplayViewer replay={replayViewer} onClose={()=>setReplayViewer(null)}/>}
      <footer className="footer"><span>ELEON SHOWDOWN <b>v0.2.0</b></span><span>COMMUNITY REFERENCE DATA · VERIFY BEFORE COMPETITIVE USE</span></footer>
    </main>
  </div>;
}

createRoot(document.getElementById("root")).render(<App/>);