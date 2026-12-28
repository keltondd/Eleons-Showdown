import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./lib/supabase.js";
import { Users, Trophy, Swords, LogIn, LogOut, UserPlus, Copy, RefreshCw, ShieldCheck, Wifi, DoorOpen, CheckCircle2, Clock3, ArrowLeftRight } from "lucide-react";
import { createShowdownBattle, resolveShowdownPvPTurn, getActiveMember } from "./engine/showdownBattle.js";

const ROOM_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeRoomCode() {
  return Array.from({ length: 6 }, () => ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)]).join("");
}
function teamPayload(slots) {
  return (slots || []).filter(slot => slot.eleon).map(slot => ({
    eleon: slot.eleon,
    moves: slot.moves || [],
    heldItem: slot.eleon.heldItem || "",
    nature: slot.eleon.nature || "Hardy"
  }));
}
function OnlinePlay({ team, teamName }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authMode, setAuthMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("friendly");
  const [friendQuery, setFriendQuery] = useState("");
  const [friends, setFriends] = useState([]);
  const [requests, setRequests] = useState([]);
  const [roomCode, setRoomCode] = useState("");
  const [room, setRoom] = useState(null);
  const [roomPlayers, setRoomPlayers] = useState([]);
  const [selectedLeadIndex, setSelectedLeadIndex] = useState(0);
  const [format, setFormat] = useState("singles");
  const [queueState, setQueueState] = useState("idle");
  const [rankedMatch, setRankedMatch] = useState(null);
  const [rating, setRating] = useState(1000);
  const [profileName, setProfileName] = useState("");
  const [pendingConfirmation, setPendingConfirmation] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState("");

  const refreshSocial = useCallback(async (userId) => {
    const [{ data: profileData }, { data: friendRows }, { data: requestRows }] = await Promise.all([
      supabase.from("es_profiles").select("*").eq("id", userId).maybeSingle(),
      supabase.from("es_friendships").select("friend_id").eq("user_id", userId),
      supabase.from("es_friend_requests").select("*").eq("recipient_id", userId).eq("status", "pending").order("created_at", { ascending: false })
    ]);
    if (profileData) {
      setProfile(profileData);
      setProfileName(profileData.username || "");
      setRating(profileData.rating_singles || 1000);
    }
    const friendIds = (friendRows || []).map(row => row.friend_id);
    if (friendIds.length) {
      const { data } = await supabase.from("es_profiles").select("id,username,rating_singles,rating_doubles,wins,losses").in("id", friendIds).order("username");
      setFriends(data || []);
    } else setFriends([]);
    const { data: memberships } = await supabase.from("es_room_players").select("room_id,joined_at").eq("user_id", userId).order("joined_at", { ascending: false }).limit(1);
    if (memberships?.[0]?.room_id) {
      const { data: currentRoom } = await supabase.from("es_battle_rooms").select("*").eq("id", memberships[0].room_id).in("status", ["waiting","active","completed"]).maybeSingle();
      if (currentRoom) setRoom(currentRoom);
    }
    const senderIds = [...new Set((requestRows || []).map(row => row.sender_id))];
    let senders = [];
    if (senderIds.length) {
      const { data } = await supabase.from("es_profiles").select("id,username").in("id", senderIds);
      senders = data || [];
    }
    setRequests((requestRows || []).map(row => ({ ...row, sender: senders.find(player => player.id === row.sender_id) })));
  }, []);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (alive) setSession(data.session);
      if (alive && data.session?.user?.id) refreshSocial(data.session.user.id);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user?.id) refreshSocial(nextSession.user.id);
      else { setProfile(null); setFriends([]); setRequests([]); setRoom(null); setRoomPlayers([]); }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, [refreshSocial]);

  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return undefined;
    const channel = supabase.channel("eleon-social-" + userId)
      .on("postgres_changes", { event: "*", schema: "public", table: "es_friend_requests", filter: "recipient_id=eq." + userId }, () => refreshSocial(userId))
      .on("postgres_changes", { event: "*", schema: "public", table: "es_friendships", filter: "user_id=eq." + userId }, () => refreshSocial(userId))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [session?.user?.id, refreshSocial]);

  const refreshRoom = useCallback(async (roomId) => {
    const [{ data: roomData }, { data: players }] = await Promise.all([
      supabase.from("es_battle_rooms").select("*").eq("id", roomId).maybeSingle(),
      supabase.from("es_room_players").select("room_id,user_id,seat,team,ready,joined_at").eq("room_id", roomId).order("seat")
    ]);
    if (roomData) setRoom(roomData);
    const rows = players || [];
    if (rows.length) {
      const ids = rows.map(row => row.user_id);
      const { data: profiles } = await supabase.from("es_profiles").select("id,username").in("id", ids);
      setRoomPlayers(rows.map(row => ({ ...row, profile: (profiles || []).find(item => item.id === row.user_id) })));
    } else setRoomPlayers([]);
  }, []);

  useEffect(() => {
    if (!room?.id) return undefined;
    refreshRoom(room.id);
    const channel = supabase.channel("eleon-room-" + room.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "es_battle_rooms", filter: "id=eq." + room.id }, () => refreshRoom(room.id))
      .on("postgres_changes", { event: "*", schema: "public", table: "es_room_players", filter: "room_id=eq." + room.id }, () => refreshRoom(room.id))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [room?.id, refreshRoom]);

  useEffect(() => {
    if (!session?.user?.id || queueState !== "queued") return undefined;
    const uid = session.user.id;
    const channel = supabase.channel("eleon-ranked-" + uid)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "es_ranked_matches", filter: "player_one=eq." + uid }, payload => { setRankedMatch(payload.new); setQueueState("matched"); })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "es_ranked_matches", filter: "player_two=eq." + uid }, payload => { setRankedMatch(payload.new); setQueueState("matched"); })
      .subscribe();
    const poll = window.setInterval(async () => {
      const { data } = await supabase.from("es_ranked_matches").select("*").or("player_one.eq." + uid + ",player_two.eq." + uid).in("status", ["ready","active"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (data) { setRankedMatch(data); setQueueState("matched"); }
    }, 4000);
    return () => { window.clearInterval(poll); supabase.removeChannel(channel); };
  }, [session?.user?.id, queueState]);

  async function handleAuth(event) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      if (authMode === "signup") {
        const cleanEmail = email.trim();
        const { data, error: authError } = await supabase.auth.signUp({
          email: cleanEmail, password,
          options: { data: { username: username.trim() }, emailRedirectTo: window.location.origin + window.location.pathname }
        });
        if (authError) throw authError;
        setConfirmationEmail(cleanEmail);
        setPendingConfirmation(!data.session);
        if (!data.session) setMessage("Signup request received. Check your inbox and spam folder for the confirmation link. If you already tried signing up, try signing in before creating another account.");
        else setMessage("Account created. Welcome to Eleon Showdown!");
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
        setPendingConfirmation(false);
        setMessage("Signed in successfully.");
      }
    } catch (e) {
      const detail = String(e?.message || "").toLowerCase();
      if (detail.includes("rate limit") || detail.includes("too many requests")) {
        setPendingConfirmation(true);
        setConfirmationEmail(email.trim());
        setError("Supabase has temporarily rate-limited confirmation emails. Stop retrying for now. If you may already have registered, switch to Sign in. A dedicated email sender is required to prevent this from recurring.");
      } else if (detail.includes("already registered") || detail.includes("user already")) {
        setError("An account may already exist for this email. Switch to Sign in, or use password recovery if you forgot the password.");
      } else setError(e.message || "Unable to authenticate.");
    } finally { setBusy(false); }
  }

  async function resendConfirmation() {
    if (!confirmationEmail) return;
    setBusy(true); setError(""); setMessage("");
    const { error: resendError } = await supabase.auth.resend({
      type: "signup", email: confirmationEmail,
      options: { emailRedirectTo: window.location.origin + window.location.pathname }
    });
    if (resendError) {
      const detail = String(resendError.message || "").toLowerCase();
      setError(detail.includes("rate limit") || detail.includes("too many requests")
        ? "Confirmation email is still rate-limited. Please wait before requesting another email."
        : resendError.message || "Could not resend the confirmation email.");
    } else setMessage("Confirmation email requested. Check your inbox and spam folder.");
    setBusy(false);
  }

  async function signOut() {
    await supabase.auth.signOut();
    setRoom(null); setRankedMatch(null); setQueueState("idle");
    setMessage("Signed out.");
  }

  async function saveProfile() {
    if (!profile || !profileName.trim()) return;
    setBusy(true); setError(""); setMessage("");
    const { data, error: updateError } = await supabase.from("es_profiles").update({ username: profileName.trim(), updated_at: new Date().toISOString() }).eq("id", profile.id).select().single();
    if (updateError) setError(updateError.message);
    else { setProfile(data); setMessage("Username updated."); }
    setBusy(false);
  }

  async function addFriend(event) {
    event.preventDefault(); if (!friendQuery.trim() || !session?.user?.id) return;
    setBusy(true); setError(""); setMessage("");
    const { data: target, error: lookupError } = await supabase.from("es_profiles").select("id,username").eq("username", friendQuery.trim()).maybeSingle();
    if (lookupError) { setError(lookupError.message); setBusy(false); return; }
    if (!target) { setError("No player found with that exact username."); setBusy(false); return; }
    if (target.id === session.user.id) { setError("You cannot add yourself."); setBusy(false); return; }
    const { error: requestError } = await supabase.from("es_friend_requests").insert({ sender_id: session.user.id, recipient_id: target.id });
    if (requestError) setError(requestError.code === "23505" ? "A request to this player already exists." : requestError.message);
    else { setMessage("Friend request sent to " + target.username + "."); setFriendQuery(""); }
    setBusy(false);
  }

  async function answerRequest(requestId, status) {
    setBusy(true); setError("");
    const { error: updateError } = await supabase.from("es_friend_requests").update({ status }).eq("id", requestId);
    if (updateError) setError(updateError.message);
    else if (session?.user?.id) await refreshSocial(session.user.id);
    setBusy(false);
  }

  async function createRoom(challengedFriend = null) {
    if (!session?.user?.id) return;
    const payload = teamPayload(team);
    if (!payload.length) { setError("Add at least one Eleon to your team before creating a friendly room."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      let created = null;
      for (let attempt = 0; attempt < 4 && !created; attempt++) {
        const code = makeRoomCode();
        const { data, error: createError } = await supabase.from("es_battle_rooms").insert({ room_code: code, host_id: session.user.id, format }).select().single();
        if (!createError) created = data;
        else if (createError.code !== "23505") throw createError;
      }
      if (!created) throw new Error("Could not reserve a room code. Try again.");
      const { error: seatError } = await supabase.from("es_room_players").insert({ room_id: created.id, user_id: session.user.id, seat: 1, team: payload });
      if (seatError) { await supabase.from("es_battle_rooms").delete().eq("id", created.id); throw seatError; }
      setRoom(created); setRoomCode(created.room_code); await refreshRoom(created.id);
      setMessage(challengedFriend ? "Room created for " + challengedFriend.username + ". Send them code " + created.room_code + "." : "Friendly room created. Share the code with your friend.");
    } catch (e) { setError(e.message || "Could not create room."); }
    finally { setBusy(false); }
  }

  async function joinRoom(event) {
    event.preventDefault(); if (!roomCode.trim()) return;
    const payload = teamPayload(team);
    if (!payload.length) { setError("Add at least one Eleon to your team before joining."); return; }
    setBusy(true); setError(""); setMessage("");
    const { data, error: joinError } = await supabase.rpc("es_join_room", { p_room_code: roomCode.trim().toUpperCase(), p_team: payload });
    if (joinError) setError(joinError.message);
    else {
      const { data: joinedRoom, error: roomError } = await supabase.from("es_battle_rooms").select("*").eq("id", data).single();
      if (roomError) setError(roomError.message);
      else { setRoom(joinedRoom); await refreshRoom(joinedRoom.id); setMessage("Joined the friendly room."); }
    }
    setBusy(false);
  }

  async function setReady(ready) {
    if (!room || !session?.user?.id || !mySeat) return;
    setBusy(true); setError("");
    const roster = Array.isArray(mySeat.team) ? mySeat.team : [];
    const leadIndex = Math.max(0, Math.min(selectedLeadIndex, roster.length - 1));
    const selectedLead = roster[leadIndex];
    const orderedTeam = ready && selectedLead ? [selectedLead, ...roster.filter((_, index) => index !== leadIndex)] : roster;
    const { error: readyError } = await supabase.from("es_room_players")
      .update(ready ? { ready: true, team: orderedTeam } : { ready: false })
      .eq("room_id", room.id).eq("user_id", session.user.id);
    if (readyError) setError(readyError.message);
    else { if (ready) setSelectedLeadIndex(0); await refreshRoom(room.id); }
    setBusy(false);
  }

  async function startFriendly() {
    if (!room || room.host_id !== session?.user?.id || roomPlayers.length !== 2 || !roomPlayers.every(player => player.ready)) return;
    setBusy(true); setError("");
    try {
      const orderedPlayers = [...roomPlayers].sort((a,b) => a.seat - b.seat);
      const initialBattle = createShowdownBattle(orderedPlayers[0].team, orderedPlayers[1].team, { isPvP: true });
      const { error: startError } = await supabase.rpc("es_start_room_battle", { p_room_id: room.id, p_battle_state: initialBattle });
      if (startError) throw startError;
      await refreshRoom(room.id);
      setMessage("Battle started! Choose a move each turn.");
    } catch (e) { setError(e.message || "Could not start the battle."); }
    setBusy(false);
  }

  async function leaveRoom() {
    if (!room || !session?.user?.id) return;
    setBusy(true);
    await supabase.from("es_room_players").delete().eq("room_id", room.id).eq("user_id", session.user.id);
    if (room.host_id === session.user.id) await supabase.from("es_battle_rooms").update({ status: "cancelled" }).eq("id", room.id);
    setRoom(null); setRoomPlayers([]); setBusy(false);
  }

  async function joinQueue() {
    if (!session?.user?.id) return;
    const payload = teamPayload(team);
    if (payload.length !== 6) { setError("Ranked requires a complete six-Eleon team. Finish your Team Builder lineup first."); return; }
    if (new Set(payload.map(item => item.eleon.id)).size !== 6) { setError("Your ranked team cannot contain duplicate Eleons."); return; }
    setBusy(true); setError(""); setMessage(""); setRankedMatch(null);
    const selectedRating = format === "singles" ? profile?.rating_singles : profile?.rating_doubles;
    const { data, error: matchError } = await supabase.rpc("es_find_ranked_match", {
      p_format: format, p_team: payload, p_rating: selectedRating || 1000
    });
    if (matchError) setError(matchError.message);
    else if (data?.length) { setRankedMatch({ id: data[0].match_id, player_two: session.user.id, opponent_id: data[0].opponent_id, status: "ready" }); setQueueState("matched"); }
    else { setQueueState("queued"); setMessage("Searching for an opponent. Keep this page open."); }
    setBusy(false);
  }

  async function cancelQueue() {
    if (!session?.user?.id) return;
    await supabase.rpc("es_cancel_ranked_queue");
    setQueueState("idle"); setRankedMatch(null); setMessage("Queue cancelled.");
  }

  const teamCount = teamPayload(team).length;
  const roomIsHost = room?.host_id === session?.user?.id;
  const mySeat = roomPlayers.find(player => player.user_id === session?.user?.id);
  const roomReady = roomPlayers.length === 2 && roomPlayers.every(player => player.ready);

  if (!session) return <section className="page online-page">
    <div className="page-title"><div><span className="eyebrow">CONNECT TO THE ARENA</span><h1>Online Play</h1><p>Create an account to play ranked matches and challenge friends.</p></div><span className="status-pill warning">ACCOUNT REQUIRED</span></div>
    <div className="online-auth-layout">
      <div className="panel online-auth-card"><div className="online-section-heading"><div className="online-icon"><Swords/></div><div><span className="eyebrow">PLAYER ACCOUNT</span><h2>{authMode === "signin" ? "Welcome back" : "Create your player account"}</h2><p>One account for your profile, friends, and competitive ratings.</p></div></div>
        <form onSubmit={handleAuth} className="online-form">
          {authMode === "signup" && <label>DISPLAY NAME<input value={username} onChange={e=>setUsername(e.target.value)} minLength={3} maxLength={20} placeholder="Your player name" required/></label>}
          <label>EMAIL ADDRESS<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required/></label>
          <label>PASSWORD<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} placeholder="At least 8 characters" required/></label>
          <button className="btn primary online-submit" disabled={busy}>{busy ? "PLEASE WAIT…" : authMode === "signin" ? <><LogIn size={16}/> Sign in</> : <><UserPlus size={16}/> Create account</>}</button>
        </form>
        {pendingConfirmation && <button className="btn secondary online-submit" type="button" onClick={resendConfirmation} disabled={busy || !confirmationEmail}>{busy ? "PLEASE WAIT…" : "Resend confirmation email"}</button>}
        <button className="text-button online-auth-switch" onClick={()=>{setAuthMode(authMode==="signin"?"signup":"signin");setError("");setMessage("");}}>{authMode==="signin"?"Need an account? Create one":"Already registered? Sign in"}</button>
      </div>
      <div className="online-feature-panel"><span className="eyebrow">ONLINE FEATURES</span><h2>Battle beyond your browser.</h2><div className="online-feature"><Trophy/><div><b>Ranked Singles & Doubles</b><p>Separate ratings and live opponent search.</p></div></div><div className="online-feature"><Users/><div><b>Friends & private rooms</b><p>Send friend requests and invite players with a room code.</p></div></div><div className="online-feature"><Wifi/><div><b>Live room updates</b><p>Player presence, ready checks, and synchronized room status.</p></div></div></div>
    </div>
    {(error || message) && <div className={error?"online-feedback error":"online-feedback"}>{error || message}</div>}
  </section>;

  return <section className="page online-page">
    <div className="page-title"><div><span className="eyebrow">YOUR COMPETITIVE PROFILE</span><h1>Online Play</h1><p>Signed in as <b>{profile?.username || session.user.email}</b>. Your local team is ready to take online.</p></div><button className="btn secondary" onClick={signOut}><LogOut size={15}/> Sign out</button></div>
    <div className="online-profile-strip panel"><div className="online-player-avatar">{(profile?.username || "P").slice(0,1).toUpperCase()}</div><div className="online-profile-main"><small>PLAYER PROFILE</small><b>{profile?.username || "Loading profile…"}</b><span>{profile?.wins || 0} W · {profile?.losses || 0} L</span></div><div className="online-rating"><small>SINGLES RATING</small><b>{profile?.rating_singles ?? 1000}</b></div><div className="online-rating"><small>DOUBLES RATING</small><b>{profile?.rating_doubles ?? 1000}</b></div><div className="online-profile-edit"><input value={profileName} onChange={e=>setProfileName(e.target.value)} maxLength={20} aria-label="Player username"/><button className="btn secondary small" onClick={saveProfile} disabled={busy}>Save name</button></div></div>
    <div className="online-tabs"><button className={tab==="friendly"?"active":""} onClick={()=>setTab("friendly")}><Users size={16}/> Friends & Friendly</button><button className={tab==="ranked"?"active":""} onClick={()=>setTab("ranked")}><Trophy size={16}/> Ranked Matchmaking</button></div>
    {tab==="friendly" && <div className="online-social-grid">
      <div className="panel online-panel"><div className="online-panel-head"><div><span className="eyebrow">SOCIAL</span><h2>Your friends</h2></div><span className="online-count">{friends.length}</span></div>
        <form className="online-inline-form" onSubmit={addFriend}><input value={friendQuery} onChange={e=>setFriendQuery(e.target.value)} placeholder="Exact player username"/><button className="btn primary small" disabled={busy || !friendQuery.trim()}><UserPlus size={14}/> Add</button></form>
        {friends.length ? <div className="online-friend-list">{friends.map(friend=><div className="online-friend" key={friend.id}><div className="online-player-avatar small">{friend.username.slice(0,1).toUpperCase()}</div><div><b>{friend.username}</b><small>{friend.wins||0} W · {friend.losses||0} L</small></div><span className="online-friend-rating">{friend.rating_singles||1000} ELO</span><button className="btn secondary small" onClick={()=>createRoom(friend)} disabled={busy || !!room}>Challenge</button></div>)}</div> : <p className="online-empty">No friends added yet. Search by exact username to send a request.</p>}
        {requests.length>0 && <div className="online-requests"><h3>Incoming requests</h3>{requests.map(request=><div className="online-request" key={request.id}><span>{request.sender?.username || "Player"}</span><button className="btn primary small" onClick={()=>answerRequest(request.id,"accepted")} disabled={busy}>Accept</button><button className="btn secondary small" onClick={()=>answerRequest(request.id,"declined")} disabled={busy}>Decline</button></div>)}</div>}
      </div>
      <div className="panel online-panel"><div className="online-panel-head"><div><span className="eyebrow">PRIVATE MATCH</span><h2>Friendly battle room</h2></div><DoorOpen/></div>
        <label className="online-select-label">FORMAT<select value={format} onChange={e=>setFormat(e.target.value)}><option value="singles">Singles · 1v1</option><option value="doubles" disabled>Doubles · coming soon</option></select></label>
        <div className="online-team-ready"><span>Current team</span><b>{teamName} · {teamCount}/6 Eleons</b></div>
        <button className="btn primary online-wide" onClick={createRoom} disabled={busy || !!room}><Swords size={16}/> Create private room</button>
        <div className="online-or"><span>OR JOIN A FRIEND</span></div>
        <form className="online-inline-form room-join-form" onSubmit={joinRoom}><input value={roomCode} onChange={e=>setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6))} placeholder="6-character room code" maxLength={6}/><button className="btn secondary small" disabled={busy || roomCode.length!==6 || !!room}>Join</button></form>
        {room && <div className="online-room-card"><div className="online-room-head"><div><small>ROOM CODE</small><strong>{room.room_code}</strong></div><button className="icon-button" onClick={()=>navigator.clipboard?.writeText(room.room_code)} title="Copy room code"><Copy size={16}/></button></div><div className="online-room-status"><span className={room.status==="active"?"active":""}/>{room.status==="waiting"?"Waiting for players":room.status==="active"?"Room active":room.status}</div><div className="online-room-players">{roomPlayers.map(player=><div className="online-room-player" key={player.user_id}><span className="online-seat">P{player.seat}</span><b>{player.profile?.username || "Player"}</b><span className={player.ready?"ready":"not-ready"}>{player.ready?"READY":"NOT READY"}</span></div>)}</div>{room.status==="waiting" && roomPlayers.length===2 && <div className="online-lead-preview"><div className="online-lead-preview-head"><span className="eyebrow">TEAM PREVIEW</span><b>Choose your lead Eleon</b><p>Both players can see the opposing roster. Your selected lead enters first.</p></div><div className="online-lead-columns">{roomPlayers.map(player=>{const roster=Array.isArray(player.team)?player.team:[];const isMine=player.user_id===session.user.id;return <div className="online-lead-team" key={player.user_id}><div className="online-lead-team-title"><b>{player.profile?.username || "Player"}</b><span>{isMine?"YOUR TEAM":"OPPONENT"}</span></div>{roster.map((member,index)=>{const eleon=member.eleon || member;const isLead=player.ready?index===0:(isMine?index===selectedLeadIndex:false);return <button type="button" className={"online-lead-member"+(isLead?" selected":"")} key={(eleon.id||eleon.name||"eleon")+index} disabled={!isMine||Boolean(player.ready)||busy} onClick={()=>setSelectedLeadIndex(index)}>{eleon.sprite && <img src={eleon.sprite} alt=""/>}<span><b>{eleon.name || "Unknown Eleon"}</b><small>{(eleon.types||[]).join(" / ")}</small></span>{isLead && <em>LEAD</em>}</button>})}</div>})}</div></div>}<div className="online-room-actions">{room.status==="waiting" && <button className="btn primary small" onClick={()=>setReady(!mySeat?.ready)} disabled={busy || !mySeat?.team?.length}>{mySeat?.ready?"Change lead":"Ready with selected lead"}</button>}{roomIsHost && room.status==="waiting" && <button className="btn secondary small" onClick={startFriendly} disabled={busy || !roomReady}>Start room</button>}<button className="btn secondary small" onClick={leaveRoom} disabled={busy}>Leave room</button></div></div>}
      </div>
    </div>}
    {room?.battle_state && <OnlineBattle room={room} roomPlayers={roomPlayers} userId={session.user.id} refreshRoom={refreshRoom}/>}
    {tab==="ranked" && <div className="panel online-ranked-panel"><div className="online-ranked-copy"><div className="online-icon"><Trophy/></div><div><span className="eyebrow">COMPETITIVE LADDER</span><h2>Find your next opponent.</h2><p>Ranked matchmaking pairs players in the same format, prioritizing close ratings. Your team and rating are saved with the match.</p></div></div><div className="online-ranked-controls"><label>QUEUE FORMAT<select value={format} onChange={e=>setFormat(e.target.value)}><option value="singles">Ranked Singles</option><option value="doubles" disabled>Ranked Doubles · coming soon</option></select></label><div className="online-team-ready"><span>Eligible team</span><b>{teamName} · {teamCount}/6 Eleons</b></div>{queueState==="idle" && <button className="btn primary" onClick={joinQueue} disabled={busy}><Swords size={16}/> Find match</button>}{queueState==="queued" && <button className="btn secondary" onClick={cancelQueue}><RefreshCw size={16}/> Searching · Cancel</button>}{rankedMatch && <div className="online-match-found"><CheckCircle2/><div><b>Opponent found</b><span>Match {String(rankedMatch.id).slice(0,8).toUpperCase()} · {format.toUpperCase()}</span></div><span className="status-pill warning">READY</span></div>}</div><div className="online-ranked-note"><ShieldCheck size={16}/> Ranked currently pairs accounts and records the match shell. Turn-by-turn server-authoritative battle resolution and rating updates are being integrated separately; no rating is changed until a verified result is recorded.</div></div>}
    {(error || message) && <div className={error?"online-feedback error":"online-feedback"}>{error || message}</div>}
  </section>;
}

function OnlineBattle({ room, roomPlayers, userId, refreshRoom }) {
  const [actionBusy, setActionBusy] = useState(false);
  const [battleError, setBattleError] = useState("");
  const resolvingTurn = useRef(null);
  const battle = room.battle_state;
  const players = [...roomPlayers].sort((a,b) => a.seat - b.seat);
  const myPlayer = players.find(player => player.user_id === userId);
  const mySide = myPlayer?.seat === 1 ? "left" : "right";
  const opponentSide = mySide === "left" ? "right" : "left";
  const ownBattleSide = battle?.[mySide];
  const opposingBattleSide = battle?.[opponentSide];
  const active = ownBattleSide ? getActiveMember(ownBattleSide) : null;
  const opposing = opposingBattleSide ? getActiveMember(opposingBattleSide) : null;
  const submitted = Boolean(room.pending_actions?.[userId]);
  const submittedCount = Object.keys(room.pending_actions || {}).length;
  const isHost = room.host_id === userId;

  useEffect(() => {
    if (!isHost || room.status !== "active" || !battle || players.length !== 2 || submittedCount !== 2) return;
    const turn = Number(room.current_turn || battle.turn || 1);
    if (resolvingTurn.current === turn) return;
    resolvingTurn.current = turn;
    const leftId = players[0].user_id;
    const rightId = players[1].user_id;
    const leftAction = room.pending_actions?.[leftId];
    const rightAction = room.pending_actions?.[rightId];
    if (!leftAction || !rightAction) { resolvingTurn.current = null; return; }
    const nextBattle = resolveShowdownPvPTurn(battle, leftAction, rightAction);
    let alive = true;
    (async () => {
      const { error: advanceError } = await supabase.rpc("es_advance_room_battle", {
        p_room_id: room.id,
        p_turn: turn,
        p_battle_state: nextBattle,
        p_finished: Boolean(nextBattle.finished)
      });
      if (!alive) return;
      if (advanceError) {
        if (!String(advanceError.message || "").toLowerCase().includes("already been resolved")) setBattleError(advanceError.message);
      } else {
        setBattleError("");
        await refreshRoom(room.id);
      }
      resolvingTurn.current = null;
    })();
    return () => { alive = false; };
  }, [isHost, room.id, room.status, room.current_turn, room.pending_actions, room.battle_state, submittedCount, players.length, players[0]?.user_id, players[1]?.user_id, refreshRoom]);

  async function submitAction(action) {
    if (submitted || actionBusy || room.status !== "active") return;
    setActionBusy(true); setBattleError("");
    const { error: submitError } = await supabase.rpc("es_submit_room_action", {
      p_room_id: room.id,
      p_turn: Number(room.current_turn || battle.turn || 1),
      p_action: action
    });
    if (submitError) setBattleError(submitError.message);
    else await refreshRoom(room.id);
    setActionBusy(false);
  }

  if (!battle || !active || !opposing) return <div className="online-battle panel"><p>Preparing the shared battle…</p></div>;
  const ownTeam = ownBattleSide.team || [];
  const enemyTeam = opposingBattleSide.team || [];
  const resultText = battle.finished ? (ownTeam.some(member => member.hp > 0) ? "Victory!" : "Defeat") : "";
  return <div className="online-battle panel">
    <div className="online-battle-header"><div><span className="eyebrow">LIVE FRIENDLY BATTLE</span><h2>Turn {battle.turn}</h2><p>{players[0]?.profile?.username || "Player 1"} vs {players[1]?.profile?.username || "Player 2"}</p></div><span className={room.status === "completed" ? "status-pill success" : "status-pill warning"}>{room.status === "completed" ? "COMPLETED" : "LIVE"}</span></div>
    <div className="online-battle-field">
      <div className="online-battle-active enemy"><div className="online-battle-eleon"><small>OPPONENT</small><b>{opposing.name}</b><span>{opposing.eleon.types?.join(" / ")}</span><div className="online-hp-track"><i style={{width: Math.max(0, opposing.hp / opposing.maxHp * 100) + "%"}}/></div><small>{opposing.hp} / {opposing.maxHp} HP</small></div>{opposing.eleon.sprite && <img src={opposing.eleon.sprite} alt={opposing.name}/>}</div>
      <div className="online-battle-active own">{active.eleon.sprite && <img src={active.eleon.sprite} alt={active.name}/>}<div className="online-battle-eleon"><small>YOUR ELEON</small><b>{active.name}</b><span>{active.eleon.types?.join(" / ")}</span><div className="online-hp-track"><i style={{width: Math.max(0, active.hp / active.maxHp * 100) + "%"}}/></div><small>{active.hp} / {active.maxHp} HP</small></div></div>
    </div>
    <div className="online-battle-rosters">
      <div><small>YOUR TEAM</small>{ownTeam.map((member,index)=><div className="online-roster-member" key={member.name+index}><span>{member.name}</span><b>{member.hp}/{member.maxHp}</b></div>)}</div>
      <div><small>OPPONENT TEAM</small>{enemyTeam.map((member,index)=><div className="online-roster-member" key={member.name+index}><span>{member.name}</span><b>{member.hp}/{member.maxHp}</b></div>)}</div>
    </div>
    {battle.finished || room.status === "completed" ? <div className="online-battle-result"><Trophy/><b>{resultText || "Battle complete"}</b></div> : <div className="online-battle-controls">
      <div className="online-battle-control-head"><b>{submitted ? "Action submitted" : "Choose your action"}</b><span>{submitted ? "Waiting for opponent…" : submittedCount ? "Opponent has submitted" : "Both players choose once per turn"}</span></div>
      <div className="online-move-grid">{active.moves.map((item,index)=><button key={item.name+index} className="online-move-button" disabled={submitted || actionBusy || item.pp <= 0} onClick={()=>submitAction({type:"move",move:item.name})}><b>{item.name}</b><span>{item.type} · {item.category}</span><small>{item.pp}/{item.maxPp} PP</small></button>)}</div>
      <div className="online-switch-row"><span><ArrowLeftRight size={14}/> SWITCH ELEON</span>{ownTeam.map((member,index)=>index!==ownBattleSide.activeIndex && <button key={member.name+index} disabled={submitted || actionBusy || member.hp<=0} onClick={()=>submitAction({type:"switch",index})}>{member.name} · {member.hp} HP</button>)}</div>
      {battleError && <div className="online-feedback error">{battleError}</div>}
    </div>}
    <div className="online-battle-log"><small>BATTLE LOG</small>{(battle.log || []).slice(-7).map((line,index)=><p key={index}>{line}</p>)}</div>
  </div>;
}

export default OnlinePlay;
