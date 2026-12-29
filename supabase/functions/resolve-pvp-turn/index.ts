import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveShowdownPvPTurn } from "./engine/showdownBattle.js";
const corsHeaders = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
function json(data: unknown, status=200){return new Response(JSON.stringify(data),{status,headers:corsHeaders});}
function createTurnRandom(seedText:string){let seed=2166136261;for(let i=0;i<seedText.length;i++)seed=Math.imul(seed^seedText.charCodeAt(i),16777619);return()=>{seed=(seed+0x6D2B79F5)|0;let value=Math.imul(seed^(seed>>>15),1|seed);value^=value+Math.imul(value^(value>>>7),61|value);return((value^(value>>>14))>>>0)/4294967296;};}
Deno.serve(async(request:Request)=>{
 if(request.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(request.method!=="POST")return json({error:"POST required."},405);
 const authorization=request.headers.get("Authorization")||"";
 if(!authorization.startsWith("Bearer "))return json({error:"Sign in to resolve this battle."},401);
 const url=Deno.env.get("SUPABASE_URL"),anonKey=Deno.env.get("SUPABASE_ANON_KEY"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anonKey||!serviceKey)return json({error:"Battle server configuration is incomplete."},500);
 const userClient=createClient(url,anonKey,{global:{headers:{Authorization:authorization}}});
 const {data:userData,error:authError}=await userClient.auth.getUser();
 if(authError||!userData.user)return json({error:"Your session is invalid. Sign in again."},401);
 let payload:{battleId?:string;mode?:string};try{payload=await request.json();}catch{return json({error:"Invalid request body."},400);}
 const battleId=String(payload.battleId||""),mode=String(payload.mode||"");
 if(!/^[0-9a-f-]{36}$/i.test(battleId)||!["ranked","friendly"].includes(mode))return json({error:"Invalid battle identifier or mode."},400);
 const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const table=mode==="ranked"?"es_ranked_matches":"es_battle_rooms";
 const {data:match,error:matchError}=await admin.from(table).select("*").eq("id",battleId).maybeSingle();
 if(matchError||!match)return json({error:"Battle not found."},404);
 if(match.status!=="active"||!match.battle_state)return json({error:"This battle is no longer active."},409);
 let leftPlayer:string,rightPlayer:string;
 if(mode==="ranked"){leftPlayer=match.player_one;rightPlayer=match.player_two;if(![leftPlayer,rightPlayer].includes(userData.user.id))return json({error:"You are not a player in this Ranked match."},403);}
 else{const {data:players,error:playersError}=await admin.from("es_room_players").select("user_id,seat").eq("room_id",battleId).order("seat");if(playersError||!players||players.length!==2)return json({error:"This Friendly room is missing a player."},409);if(!players.some((player:{user_id:string})=>player.user_id===userData.user.id))return json({error:"You are not a player in this Friendly room."},403);leftPlayer=players[0].user_id;rightPlayer=players[1].user_id;}
 const actions=match.pending_actions||{},leftAction=actions[leftPlayer],rightAction=actions[rightPlayer];
 if(!leftAction||!rightAction)return json({status:"waiting",message:"Waiting for both players to submit an action."});
 const turn=Number(match.current_turn||match.battle_state.turn||1);let nextState;
 try{nextState=resolveShowdownPvPTurn(match.battle_state,leftAction,rightAction,50,null,createTurnRandom(battleId+":"+turn));}
 catch(error){return json({error:error instanceof Error?error.message:"The battle engine could not resolve this turn."},422);}
 const rpc=mode==="ranked"?"es_advance_ranked_match":"es_advance_room_battle";
 const args=mode==="ranked"?{p_match_id:battleId,p_turn:turn,p_battle_state:nextState,p_finished:Boolean(nextState.finished)}:{p_room_id:battleId,p_turn:turn,p_battle_state:nextState,p_finished:Boolean(nextState.finished)};
 const {error:advanceError}=await admin.rpc(rpc,args);
 if(advanceError){const message=String(advanceError.message||"");if(/already been resolved|no longer active|already advanced/i.test(message))return json({status:"already_resolved",message:"This turn was already resolved by the other player."});return json({error:message||"Could not save the resolved turn."},409);}
 return json({status:"resolved",turn:nextState.turn,finished:Boolean(nextState.finished)});
});