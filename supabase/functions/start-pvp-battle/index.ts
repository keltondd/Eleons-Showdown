import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createShowdownBattle } from "./engine/showdownBattle.js";
import starterData from "./data/eleons.json" with { type: "json" };
import heldItemCatalog from "./data/items.json" with { type: "json" };
import { normalizeNatureName } from "./data/natures.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}
function reorderLead(team: any[], leadIndex: number) {
  return [...team.slice(leadIndex), ...team.slice(0, leadIndex)];
}
const canonicalEleons = new Map<string, any>(starterData.eleons.map((eleon: any) => [eleon.id, eleon]));
const validItems = new Set<string>(heldItemCatalog.items.map((item: any) => item.name));
function canonicalizeTeam(team: any[], min = 1, max = 6) {
  if (!Array.isArray(team) || team.length < min || team.length > max) throw new Error("The submitted team size is invalid.");
  return team.map((slot: any, index: number) => {
    const supplied = slot?.eleon ?? slot;
    const canonical = canonicalEleons.get(String(supplied?.id ?? ""));
    if (!canonical || !canonical.baseStats || !Array.isArray(canonical.learnset)) {
      throw new Error("Unknown or incomplete Eleon in team slot " + (index + 1) + ".");
    }
    const moveNames = Array.isArray(slot?.moves) ? slot.moves.map((name: unknown) => String(name)) : [];
    if (moveNames.length > 4 || new Set(moveNames.map(name => name.toLowerCase())).size !== moveNames.length) {
      throw new Error(canonical.name + " has an invalid or duplicate moveset.");
    }
    const legalMoves = new Set(canonical.learnset.map((move: any) => String(move.name).toLowerCase()));
    if (moveNames.some(name => !legalMoves.has(name.toLowerCase()))) {
      throw new Error(canonical.name + " has a move outside its recorded learnset.");
    }
    const requestedAbility = String(slot?.ability ?? supplied?.passive ?? canonical.passive ?? "");
    const legalAbilities = [canonical.passive, canonical.hiddenPassive].filter(Boolean);
    if (requestedAbility && !legalAbilities.includes(requestedAbility)) {
      throw new Error(requestedAbility + " is not a recorded ability for " + canonical.name + ".");
    }
    const heldItem = String(slot?.heldItem ?? supplied?.heldItem ?? "");
    if (heldItem && !validItems.has(heldItem)) throw new Error(heldItem + " is not a recorded held item.");
    const nature = normalizeNatureName(String(slot?.nature ?? supplied?.nature ?? "Steady"));
    const eleon = { ...canonical, passive: requestedAbility || canonical.passive || "", heldItem, nature };
    return { eleon, moves: moveNames, heldItem, nature };
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "POST required." }, 405);
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Sign in before starting a battle." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Battle server configuration is incomplete." }, 500);
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
  const { data: userData, error: authError } = await userClient.auth.getUser();
  if (authError || !userData.user) return json({ error: "Your session is invalid. Sign in again." }, 401);
  let payload: { battleId?: string; mode?: string };
  try { payload = await request.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const battleId = String(payload.battleId || "");
  const mode = String(payload.mode || "");
  if (!/^[0-9a-f-]{36}$/i.test(battleId) || !["ranked", "friendly"].includes(mode)) {
    return json({ error: "Invalid battle identifier or mode." }, 400);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    let initialBattle: any;
    let rpc: string;
    let args: Record<string, unknown>;
    if (mode === "ranked") {
      const { data: match, error: matchError } = await admin.from("es_ranked_matches").select("*").eq("id", battleId).maybeSingle();
      if (matchError || !match) return json({ error: "Ranked match not found." }, 404);
      if (![match.player_one, match.player_two].includes(userData.user.id)) return json({ error: "You are not a player in this Ranked match." }, 403);
      if (match.status === "active" || match.status === "completed") return json({ status: "already_started" });
      if (match.status !== "ready" || match.battle_state) return json({ error: "This Ranked match is not ready to start." }, 409);
      if (match.lead_one == null || match.lead_two == null) return json({ error: "Both players must lock in a lead first." }, 409);
      let teamOne: any[], teamTwo: any[];
      try { teamOne = canonicalizeTeam(match.team_one, 6, 6); teamTwo = canonicalizeTeam(match.team_two, 6, 6); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "A Ranked team is invalid." }, 409); }
      if (match.lead_one < 0 || match.lead_one >= match.team_one.length || match.lead_two < 0 || match.lead_two >= match.team_two.length) {
        return json({ error: "A selected lead is outside its registered team." }, 409);
      }
      const idsOne = teamOne.map((slot: any) => slot.eleon.id);
      const idsTwo = teamTwo.map((slot: any) => slot.eleon.id);
      if (new Set(idsOne).size !== 6 || new Set(idsTwo).size !== 6) return json({ error: "Ranked teams cannot contain duplicate Eleons." }, 409);
      initialBattle = createShowdownBattle(
        reorderLead(teamOne, Number(match.lead_one)),
        reorderLead(teamTwo, Number(match.lead_two)),
        { isPvP: true }
      );
      if (initialBattle.left.team.length !== 6 || initialBattle.right.team.length !== 6 || !initialBattle.isPvP) {
        return json({ error: "The server could not construct a valid Ranked battle." }, 422);
      }
      rpc = "es_start_ranked_match";
      args = { p_match_id: battleId, p_battle_state: initialBattle };
    } else {
      const { data: room, error: roomError } = await admin.from("es_battle_rooms").select("*").eq("id", battleId).maybeSingle();
      if (roomError || !room) return json({ error: "Friendly room not found." }, 404);
      if (room.host_id !== userData.user.id) return json({ error: "Only the room host can start this Friendly battle." }, 403);
      if (room.status === "active" || room.status === "completed" || room.status === "closed") return json({ status: "already_started" });
      if (room.status !== "waiting") return json({ error: "This Friendly room is not waiting to start." }, 409);
      const { data: players, error: playersError } = await admin.from("es_room_players")
        .select("user_id,seat,team,ready").eq("room_id", battleId).order("seat");
      if (playersError || !players || players.length !== 2 || !players.every((player: any) => player.ready)) {
        return json({ error: "Both Friendly players must be present and ready." }, 409);
      }
      if (players[0].seat !== 1 || players[1].seat !== 2 || !players.every((player: any) => player.user_id)) {
        return json({ error: "The Friendly room player seats are invalid." }, 409);
      }
      let teamOne: any[], teamTwo: any[];
      try { teamOne = canonicalizeTeam(players[0].team); teamTwo = canonicalizeTeam(players[1].team); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "A Friendly team is invalid." }, 409); }
      initialBattle = createShowdownBattle(teamOne, teamTwo, { isPvP: true });
      if (!initialBattle.left.team.length || !initialBattle.right.team.length || !initialBattle.isPvP) {
        return json({ error: "The server could not construct a valid Friendly battle." }, 422);
      }
      rpc = "es_start_room_battle";
      args = { p_room_id: battleId, p_battle_state: initialBattle };
    }
    const { error: startError } = await admin.rpc(rpc, args);
    if (startError) {
      const message = String(startError.message || "");
      if (/already active|no longer ready|no longer waiting/i.test(message)) return json({ status: "already_started" });
      return json({ error: message || "Could not start the battle." }, 409);
    }
    return json({ status: "started", battleId, mode, turn: 1 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "The server could not initialize this battle." }, 422);
  }
});