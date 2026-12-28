import React, { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Swords, Users, Calculator, BookOpen, Trophy, Settings, Search, Plus, Trash2, Upload, ChevronRight, Zap, Shield, Heart, Activity, Clock3, Sparkles, Menu, X, Download, Info } from "lucide-react";
import "./styles.css";
import starterData from "./data/eleons.json";
import starterMoves from "./data/moves.json";
import { TYPES, TYPE_CHART, typeEffectiveness } from "./data/typeChart.js";
import { resolveSimpleTurn } from "./engine/eleonDamage.js";

const NAV = [
  { id: "home", label: "Overview", icon: Activity },
  { id: "team", label: "Team Builder", icon: Users },
  { id: "calculator", label: "Damage Calculator", icon: Calculator },
  { id: "battle", label: "Battle Lab", icon: Swords },
  { id: "dex", label: "Eleon Database", icon: BookOpen },
  { id: "types", label: "Type Chart", icon: Shield },
  { id: "moves", label: "Move Database", icon: Zap },
  { id: "ranked", label: "Competitive", icon: Trophy }
];

const EMPTY_TEAM = Array.from({ length: 6 }, (_, i) => ({ slot: i + 1, eleon: null }));
const DEFAULT_MOVE = { name: "Custom move", power: 50, category: "physical", type: "Basic", accuracy: 100 };

function createStarterBattle() {
  const make = (eleon) => ({ eleon, name: eleon.name, hp: eleon.baseStats.hp, maxHp: eleon.baseStats.hp });
  return { left: make(starterData.eleons[0]), right: make(starterData.eleons[2]), log: ["Local starter battle ready. Each side uses its first damaging level-up move."], turn: 1, finished: false };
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

function App() {
  const [page, setPage] = useState("home");
  const [mobileNav, setMobileNav] = useState(false);
  const [roster, setRoster] = useState(() => { const saved = readSaved("es-roster", []); return saved.length ? saved : starterData.eleons; });
  const [team, setTeam] = useState(() => readSaved("es-team", EMPTY_TEAM));
  const [teamName, setTeamName] = useState(() => readSaved("es-team-name", "My Showdown Team"));
  const [search, setSearch] = useState("");
  const [chartAttack, setChartAttack] = useState("Fire");
  const [chartDefend, setChartDefend] = useState("Flora");
  const [moveSearch, setMoveSearch] = useState("");
  const [editingSlot, setEditingSlot] = useState(null);
  const [importMessage, setImportMessage] = useState("");
  const [attacker, setAttacker] = useState({ name: "Your attacker", level: 45, attack: 80, magicAttack: 80 });
  const [defender, setDefender] = useState({ name: "Opponent", hp: 180, defense: 70, magicDefense: 70 });
  const [move, setMove] = useState({ ...DEFAULT_MOVE });
  const [mods, setMods] = useState({ stab: 1.5, effectiveness: 1, other: 1, critical: 1 });
  const [battle, setBattle] = useState(() => createStarterBattle());

  React.useEffect(() => save("es-roster", roster), [roster]);
  React.useEffect(() => save("es-team", team), [team]);
  React.useEffect(() => save("es-team-name", teamName), [teamName]);

  const filteredRoster = useMemo(() => roster.filter(e => (e.name || "").toLowerCase().includes(search.toLowerCase())), [roster, search]);
  const filteredMoves = useMemo(() => starterMoves.filter(m => m.name.toLowerCase().includes(moveSearch.toLowerCase()) || m.type.toLowerCase().includes(moveSearch.toLowerCase())), [moveSearch]);
  const teamCount = team.filter(s => s.eleon).length;
  const result = useMemo(() => {
    const stat = move.category === "magic" || move.category === "special" ? attacker.magicAttack : attacker.attack;
    const defenseStat = move.category === "magic" || move.category === "special" ? defender.magicDefense : defender.defense;
    const base = (((2 * attacker.level / 5 + 2) * move.power * stat / Math.max(1, defenseStat)) / 50) + 2;
    const modifier = Number(mods.stab) * Number(mods.effectiveness) * Number(mods.other) * Number(mods.critical);
    const min = Math.floor(base * modifier * 0.85);
    const max = Math.floor(base * modifier);
    const hp = Math.max(1, Number(defender.hp));
    return { min, max, minPct: min / hp * 100, maxPct: max / hp * 100, hits: max > 0 ? Math.ceil(hp / max) : Infinity };
  }, [attacker, defender, move, mods]);

  function changePage(id) { setPage(id); setMobileNav(false); }
  function updateSlot(slot, eleon) {
    setTeam(old => old.map(s => s.slot === slot ? { ...s, eleon } : s));
    setEditingSlot(null);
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
  function exportTeam() {
    const payload = { format: "eleons-showdown-team-v1", name: teamName, slots: team };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "eleons-showdown-team.json"; a.click(); URL.revokeObjectURL(url);
  }
  function runBattleTurn() {
    if (battle.finished) return;
    const next = structuredClone(battle);
    const actors = [next.left, next.right].sort((a,b) => b.eleon.baseStats.speed - a.eleon.baseStats.speed);
    for (const actor of actors) {
      const target = actor === next.left ? next.right : next.left;
      if (actor.hp <= 0 || target.hp <= 0) continue;
      const move = actor.eleon.learnset.find(m => m.power > 0);
      if (!move) { next.log.push(`${actor.name} has no supported damaging move.`); continue; }
      const result = resolveSimpleTurn({ attacker: actor.eleon, defender: target.eleon, move, level: 50, roll: 0.92 });
      if (!result.ok) { next.log.push(result.reason); continue; }
      target.hp = Math.max(0, target.hp - result.damage);
      next.log.push(`Turn ${next.turn}: ${actor.name} used ${move.name} — ${result.damage} damage (${(result.damage / target.maxHp * 100).toFixed(1)}% max HP, ${result.effectiveness}× effectiveness).`);
      if (target.hp === 0) next.log.push(`${actor.name} wins the local battle!`);
    }
    next.finished = next.left.hp === 0 || next.right.hp === 0;
    next.turn += 1;
    setBattle(next);
  }
  function resetBattle() { setBattle(createStarterBattle()); };