import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./lib/supabase.js";
import { Users, Trophy, Swords, LogIn, LogOut, UserPlus, Copy, RefreshCw, ShieldCheck, Wifi, DoorOpen, CheckCircle2, Clock3, ArrowLeftRight, Calculator, Download, Play, Upload, Share2, Eye } from "lucide-react";
import { getActiveMember, getKnockedOutActiveSides } from "./engine/showdownBattle.js";
import { getBattleAnimationDuration } from "./engine/battlePresentation.js";
import { getRankedQueueStateForMatchStatus, getOnlineTurnSubmissionState } from "./engine/onlineMatchState.js";
import { getAtlasSpriteUrl } from "./data/atlasSprites.js";
import { getOnlineBattlefield } from "./data/battlefields.js";
import ReplayViewer from "./ReplayViewer.jsx";
import BattleArena from "./BattleArena.jsx";
import SpectatorHub from "./SpectatorHub.jsx";
import CompetitiveSeasonPanel from "./CompetitiveSeasonPanel.jsx";
import RecentBattleHistory from "./RecentBattleHistory.jsx";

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
function OnlinePlay({ team, teamName, savedTeams = [], activeTeamId, onOpenDamageCalculator }) {
  const [selectedOnlineTeamId, setSelectedOnlineTeamId] = useState(activeTeamId);
  const onlineTeamChoices = savedTeams.map(item => item.id === activeTeamId
    ? { ...item, name: teamName, slots: team }
    : item);
  const selectedOnlineTeam = onlineTeamChoices.find(item => item.id === selectedOnlineTeamId)
    || onlineTeamChoices.find(item => item.id === activeTeamId)
    || { id: activeTeamId, name: teamName, slots: team };
  const selectedOnlineSlots = selectedOnlineTeam.slots || [];
  const selectedOnlineTeamName = selectedOnlineTeam.name || "Untitled Team";
  useEffect(() => {
    if (!savedTeams.some(item => item.id === selectedOnlineTeamId)) {
      const fallbackId = savedTeams.some(item => item.id === activeTeamId) ? activeTeamId : savedTeams[0]?.id;
      if (fallbackId) setSelectedOnlineTeamId(fallbackId);
    }
  }, [savedTeams, activeTeamId, selectedOnlineTeamId]);
  const spectatorParams = new URLSearchParams(window.location.search);
  const spectatorBattleId = spectatorParams.get("spectate") || "";
  const spectatorMode = spectatorParams.get("mode") || "";
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authMode, setAuthMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState(spectatorBattleId ? "spectate" : "friendly");
  const [friendQuery, setFriendQuery] = useState("");
  const [friends, setFriends] = useState([]);
  const [requests, setRequests] = useState([]);
  const [invites, setInvites] = useState([]);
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
  const startingRankedMatch = useRef(null);
  const startingFriendlyRoom = useRef(null);
  const queueStartedAt = useRef(null);

  const refreshSocial = useCallback(async (userId) => {
    const [{ data: profileData }, { data: friendRows }, { data: requestRows }, { data: inviteRows }] = await Promise.all([
      supabase.from("es_profiles").select("*").eq("id", userId).maybeSingle(),
      supabase.from("es_friendships").select("friend_id").eq("user_id", userId),
      supabase.from("es_friend_requests").select("*").eq("recipient_id", userId).eq("status", "pending").order("created_at", { ascending: false }),
      supabase.from("es_room_invites").select("id,room_id,sender_id,created_at").eq("recipient_id", userId).eq("status", "pending").order("created_at", { ascending: false })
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
    const { data: memberships } = await supabase.from("es_room_players").select("room_id,joined_at").eq("user_id", userId).order("joined_at", { ascending: false }).limit(20);
    const membershipRoomIds = [...new Set((memberships || []).map(row => row.room_id).filter(Boolean))];
    let currentRoom = null;
    if (membershipRoomIds.length) {
      const { data: currentRooms } = await supabase.from("es_battle_rooms").select("*").in("id", membershipRoomIds).in("status", ["waiting","active","completed"]);
      currentRoom = membershipRoomIds.map(id => (currentRooms || []).find(item => item.id === id)).find(Boolean) || null;
    }
    setRoom(currentRoom);
    setRoomCode(currentRoom?.room_code || "");
    if (!currentRoom) setRoomPlayers([]);
    const senderIds = [...new Set([...(requestRows || []).map(row => row.sender_id), ...(inviteRows || []).map(row => row.sender_id)])];
    let senders = [];
    if (senderIds.length) {
      const { data } = await supabase.from("es_profiles").select("id,username").in("id", senderIds);
      senders = data || [];
    }
    setRequests((requestRows || []).map(row => ({ ...row, sender: senders.find(player => player.id === row.sender_id) })));
    setInvites((inviteRows || []).map(row => ({ ...row, sender: senders.find(player => player.id === row.sender_id) })));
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
      else { setProfile(null); setFriends([]); setRequests([]); setInvites([]); setRoom(null); setRoomPlayers([]); setRankedMatch(null); setQueueState("idle"); queueStartedAt.current = null; }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, [refreshSocial]);

  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return undefined;
    const channel = supabase.channel("eleon-social-" + userId)
      .on("postgres_changes", { event: "*", schema: "public", table: "es_friend_requests", filter: "recipient_id=eq." + userId }, () => refreshSocial(userId))
      .on("postgres_changes", { event: "*", schema: "public", table: "es_friendships", filter: "user_id=eq." + userId }, () => refreshSocial(userId))
      .on("postgres_changes", { event: "*", schema: "public", table: "es_room_invites", filter: "recipient_id=eq." + userId }, () => refreshSocial(userId))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [session?.user?.id, refreshSocial]);

  const roomRefreshSequence = useRef({});
  const refreshRoom = useCallback(async (roomId) => {
    if (!roomId) return;
    const requestId = (roomRefreshSequence.current[roomId] || 0) + 1;
    roomRefreshSequence.current[roomId] = requestId;
    const [{ data: roomData, error: roomError }, { data: players, error: playersError }] = await Promise.all([
      supabase.from("es_battle_rooms").select("*").eq("id", roomId).maybeSingle(),
      supabase.from("es_room_players").select("room_id,user_id,seat,team,ready,joined_at").eq("room_id", roomId).order("seat")
    ]);
    if (roomRefreshSequence.current[roomId] !== requestId || roomError || playersError) return;
    if (!roomData || ["closed","cancelled"].includes(roomData.status)) {
      setRoom(current => current?.id === roomId ? null : current);
      setRoomPlayers(current => roomRefreshSequence.current[roomId] === requestId ? [] : current);
      setRoomCode(current => current && roomRefreshSequence.current[roomId] === requestId ? "" : current);
      return;
    }
    const rows = players || [];
    let profiles = [];
    if (rows.length) {
      const ids = rows.map(row => row.user_id);
      const { data, error } = await supabase.from("es_profiles").select("id,username").in("id", ids);
      if (error || roomRefreshSequence.current[roomId] !== requestId) return;
      profiles = data || [];
    }
    if (roomRefreshSequence.current[roomId] !== requestId) return null;
    setRoom(current => !current || current.id === roomId ? roomData : current);
    setRoomPlayers(rows.map(row => ({ ...row, profile: profiles.find(item => item.id === row.user_id) })));
    return roomData;
  }, []);

  useEffect(() => {
    if (!room?.id) return undefined;
    const roomId = room.id;
    const sync = () => { if (document.visibilityState !== "hidden") refreshRoom(roomId); };
    sync();
    const channel = supabase.channel("eleon-room-" + roomId)
      .on("postgres_changes", { event: "*", schema: "public", table: "es_battle_rooms", filter: "id=eq." + roomId }, sync)
      .on("postgres_changes", { event: "*", schema: "public", table: "es_room_players", filter: "room_id=eq." + roomId }, sync)
      .subscribe(status => { if (status === "SUBSCRIBED") sync(); });
    // Realtime is the fast path; this low-frequency poll is the recovery path
    // for dropped events, temporary socket disconnects, and background tabs.
    const poll = window.setInterval(sync, 5000);
    const onVisible = () => { if (document.visibilityState === "visible") sync(); };
    window.addEventListener("online", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("online", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [room?.id, refreshRoom]);

  const rankedRefreshSequence = useRef({});
  const refreshRankedMatch = useCallback(async (matchId) => {
    if (!matchId) return;
    const requestId = (rankedRefreshSequence.current[matchId] || 0) + 1;
    rankedRefreshSequence.current[matchId] = requestId;
    const { data, error: lookupError } = await supabase.from("es_ranked_matches").select("*").eq("id", matchId).maybeSingle();
    if (lookupError || !data || rankedRefreshSequence.current[matchId] !== requestId) return;
    const ids = [data.player_one, data.player_two].filter(Boolean);
    const { data: profiles, error: profileError } = await supabase.from("es_profiles").select("id,username").in("id", ids);
    if (profileError || rankedRefreshSequence.current[matchId] !== requestId) return;
    const players = profiles || [];
    setRankedMatch(current => !current || current.id === matchId ? {
      ...data,
      playerOneProfile: players.find(player => player.id === data.player_one),
      playerTwoProfile: players.find(player => player.id === data.player_two)
    } : current);
    if (data.status === "completed" || data.status === "cancelled") queueStartedAt.current = null;
    setQueueState(getRankedQueueStateForMatchStatus(data.status));
  }, []);

  // Restore an in-progress queue or ready/active match after refresh or reconnect.
  // The RPC checks both records under the caller's identity without exposing the
  // ranked queue table through a direct client SELECT policy.
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return undefined;
    let alive = true;
    const restoreRankedPresence = async () => {
      const { data, error: presenceError } = await supabase.rpc("es_get_ranked_presence");
      if (!alive) return;
      if (presenceError) {
        setError(presenceError.message || "Could not restore your Ranked status.");
        return;
      }
      if (data?.state === "matched" && data.match_id) {
        queueStartedAt.current = null;
        setQueueState("matched");
        await refreshRankedMatch(data.match_id);
        return;
      }
      if (data?.state === "expired") {
        await supabase.rpc("es_cancel_ranked_queue");
        if (!alive) return;
        queueStartedAt.current = null;
        setQueueState("idle");
        setMessage("Your previous Ranked search expired. Start a new search when ready.");
        return;
      }
      if (data?.state === "queued") {
        const createdAt = Date.parse(data.created_at);
        queueStartedAt.current = Number.isFinite(createdAt) ? createdAt : Date.now();
        setFormat(data.format === "doubles" ? "doubles" : "singles");
        setQueueState("queued");
        setMessage("Your Ranked search has been restored.");
        return;
      }
      queueStartedAt.current = null;
      setQueueState("idle");
    };
    restoreRankedPresence();
    return () => { alive = false; };
  }, [session?.user?.id, refreshRankedMatch]);

  useEffect(() => {
    if (!session?.user?.id || queueState !== "queued") return undefined;
    const uid = session.user.id;
    if (!queueStartedAt.current) return undefined;
    const onMatch = payload => { setQueueState("matched"); refreshRankedMatch(payload.new.id); };
    const channel = supabase.channel("eleon-ranked-" + uid)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "es_ranked_matches", filter: "player_one=eq." + uid }, onMatch)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "es_ranked_matches", filter: "player_two=eq." + uid }, onMatch)
      .subscribe();
    // Ask the same server-owned presence check on each recovery poll. This also
    // catches queue expiry/removal and avoids relying on client clock timestamps.
    const poll = window.setInterval(async () => {
      const { data, error: presenceError } = await supabase.rpc("es_get_ranked_presence");
      if (presenceError) return;
      if (data?.state === "matched" && data.match_id) {
        setQueueState("matched");
        refreshRankedMatch(data.match_id);
      } else if (data?.state === "expired" || data?.state === "idle") {
        queueStartedAt.current = null;
        setQueueState("idle");
        setMessage("Your Ranked search expired. Start a new search when ready.");
      }
    }, 4000);
    return () => { window.clearInterval(poll); supabase.removeChannel(channel); };
  }, [session?.user?.id, queueState, refreshRankedMatch]);

  useEffect(() => {
    if (!rankedMatch?.id) return undefined;
    const matchId = rankedMatch.id;
    const sync = () => { if (document.visibilityState !== "hidden") refreshRankedMatch(matchId); };
    const channel = supabase.channel("eleon-ranked-match-" + matchId)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "es_ranked_matches", filter: "id=eq." + matchId }, sync)
      .subscribe(status => { if (status === "SUBSCRIBED") sync(); });
    sync();
    const poll = window.setInterval(sync, 5000);
    const onVisible = () => { if (document.visibilityState === "visible") sync(); };
    window.addEventListener("online", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("online", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [rankedMatch?.id, refreshRankedMatch]);

  useEffect(() => {
    if (!rankedMatch?.id || rankedMatch.status !== "ready" || rankedMatch.battle_state || rankedMatch.lead_one == null || rankedMatch.lead_two == null || !session?.user?.id) return;
    if (startingRankedMatch.current === rankedMatch.id) return;
    startingRankedMatch.current = rankedMatch.id;
    supabase.functions.invoke("start-pvp-battle", {
      body: { battleId: rankedMatch.id, mode: "ranked" }
    }).then(async ({ data, error: startError }) => {
      if (startError || data?.error) {
        setError(startError?.message || data.error);
        startingRankedMatch.current = null;
      } else await refreshRankedMatch(rankedMatch.id);
    });
  }, [rankedMatch?.id, rankedMatch?.status, rankedMatch?.battle_state, rankedMatch?.lead_one, rankedMatch?.lead_two, rankedMatch?.player_one, rankedMatch?.team_one, rankedMatch?.team_two, session?.user?.id, refreshRankedMatch]);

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
    await supabase.rpc("es_cancel_ranked_queue");
    await supabase.auth.signOut();
    queueStartedAt.current = null;
    setRoom(null); setRankedMatch(null); setQueueState("idle");
    setMessage("Signed out.");
  }

  async function saveProfile() {
    if (!profile || !profileName.trim()) return;
    setBusy(true); setError(""); setMessage("");
    const { data, error: updateError } = await supabase.from("es_profiles").update({ username: profileName.trim() }).eq("id", profile.id).select().single();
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
    const payload = teamPayload(selectedOnlineSlots);
    if (!payload.length) { setError("Add at least one Eleon to your team before creating a friendly room."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      let createdId = null;
      for (let attempt = 0; attempt < 4 && !createdId; attempt++) {
        const code = makeRoomCode();
        const { data, error: createError } = challengedFriend
          ? await supabase.rpc("es_create_friend_challenge", {
              p_room_code: code, p_format: format, p_team: payload, p_recipient_id: challengedFriend.id
            })
          : await supabase.rpc("es_create_room", {
              p_room_code: code, p_format: format, p_team: payload
            });
        if (!createError) createdId = data;
        else if (createError.code !== "23505") throw createError;
      }
      if (!createdId) throw new Error("Could not reserve a room code. Try again.");
      const { data: created, error: roomError } = await supabase.from("es_battle_rooms").select("*").eq("id", createdId).single();
      if (roomError) throw roomError;
      setRoom(created); setRoomCode(created.room_code); await refreshRoom(created.id);
      if (session?.user?.id) await refreshSocial(session.user.id);
      setMessage(challengedFriend ? "Challenge sent to " + challengedFriend.username + ". They can accept it from Battle invitations." : "Friendly room created. Share the code with your friend.");
    } catch (e) { setError(e.message || "Could not create room."); }
    finally { setBusy(false); }
  }

  async function joinRoom(event) {
    event.preventDefault(); if (!roomCode.trim()) return;
    const payload = teamPayload(selectedOnlineSlots);
    if (!payload.length) { setError("Add at least one Eleon to your team before joining."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const { data, error: joinError } = await supabase.rpc("es_join_room", { p_room_code: roomCode.trim().toUpperCase(), p_team: payload });
      if (joinError) throw joinError;
      const { data: joinedRoom, error: roomError } = await supabase.from("es_battle_rooms").select("*").eq("id", data).single();
      if (roomError) throw roomError;
      setRoom(joinedRoom); await refreshRoom(joinedRoom.id); setMessage("Joined the friendly room.");
    } catch (error) {
      setError(error?.message || "Could not join this Friendly room. Check the code and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function acceptRoomInvite(invite) {
    const payload = teamPayload(selectedOnlineSlots);
    if (!payload.length) { setError("Add at least one Eleon to your team before accepting an invite."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const { data: joinedId, error: responseError } = await supabase.rpc("es_respond_friend_challenge", {
        p_invite_id: invite.id, p_accept: true, p_team: payload
      });
      if (responseError) throw responseError;
      if (!joinedId) throw new Error("The challenge could not be accepted. Ask your friend to send a new one.");
      const { data: joinedRoom, error: roomError } = await supabase.from("es_battle_rooms").select("*").eq("id", joinedId).single();
      if (roomError) throw roomError;
      setRoom(joinedRoom); setRoomCode(joinedRoom.room_code); await refreshRoom(joinedRoom.id);
      await refreshSocial(session.user.id);
      setMessage("Challenge accepted. You are now in " + (invite.sender?.username || "your friend's") + " room.");
    } catch (e) { setError(e.message || "Could not accept the room invitation."); }
    finally { setBusy(false); }
  }

  async function declineRoomInvite(invite) {
    setBusy(true); setError(""); setMessage("");
    try {
      const { error: responseError } = await supabase.rpc("es_respond_friend_challenge", {
        p_invite_id: invite.id, p_accept: false, p_team: []
      });
      if (responseError) throw responseError;
      setInvites(current => current.filter(item => item.id !== invite.id));
      setMessage("Challenge declined.");
    } catch (e) {
      setError(e.message || "Could not decline the challenge.");
      if (session?.user?.id) await refreshSocial(session.user.id);
    } finally {
      setBusy(false);
    }
  }

  async function setReady(ready) {
    if (!room || !session?.user?.id || !mySeat) return;
    setBusy(true); setError("");
    try {
      const roster = Array.isArray(mySeat.team) ? mySeat.team : [];
      const leadIndex = Math.max(0, Math.min(selectedLeadIndex, roster.length - 1));
      const { error: readyError } = await supabase.rpc("es_set_room_lead", {
        p_room_id: room.id,
        p_lead_index: leadIndex,
        p_ready: ready
      });
      if (readyError) throw readyError;
      if (ready) setSelectedLeadIndex(0);
      await refreshRoom(room.id);
    } catch (error) {
      setError(error?.message || "Could not update your Friendly lead selection.");
    } finally {
      setBusy(false);
    }
  }

  async function startFriendly() {
    if (!room || room.host_id !== session?.user?.id || roomPlayers.length !== 2 || !roomPlayers.every(player => player.ready)) return;
    setBusy(true); setError("");
    try {
      const { data, error: startError } = await supabase.functions.invoke("start-pvp-battle", {
        body: { battleId: room.id, mode: "friendly" }
      });
      if (startError || data?.error) throw new Error(startError?.message || data.error);
      await refreshRoom(room.id);
      setMessage("Battle started! Choose a move each turn.");
    } catch (e) { setError(e.message || "Could not start the battle."); }
    setBusy(false);
  }

  // Friendly rooms now start automatically after both players lock in leads.
  // Only the host invokes the server function, with a per-room guard against
  // duplicate calls from realtime updates or repeated renders.
  useEffect(() => {
    if (!room || room.status !== "waiting") {
      startingFriendlyRoom.current = null;
      return;
    }
    const bothReady = roomPlayers.length === 2 && roomPlayers.every(player => player.ready);
    if (!bothReady) {
      startingFriendlyRoom.current = null;
      return;
    }
    if (room.host_id !== session?.user?.id || busy || startingFriendlyRoom.current === room.id) return;
    startingFriendlyRoom.current = room.id;
    startFriendly();
  }, [room?.id, room?.status, room?.host_id, roomPlayers, session?.user?.id, busy]);

  async function leaveRoom() {
    if (!room || !session?.user?.id) return;
    if (room.status === "active") { setError("Finish the active Friendly battle before leaving the room."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const { error: leaveError } = await supabase.rpc("es_leave_friendly_room", { p_room_id: room.id });
      if (leaveError) throw leaveError;
      setRoom(null); setRoomPlayers([]); setRoomCode("");
      await refreshSocial(session.user.id);
      setMessage(room.host_id === session.user.id ? "Friendly room closed." : "You left the Friendly room.");
    } catch (e) {
      setError(e.message || "Could not leave the Friendly room.");
      await refreshRoom(room.id);
    } finally {
      setBusy(false);
    }
  }

  async function joinQueue() {
    if (!session?.user?.id) return;
    const payload = teamPayload(selectedOnlineSlots);
    if (payload.length !== 6) { setError("Ranked requires a complete six-Eleon team. Finish your Team Builder lineup first."); return; }
    if (new Set(payload.map(item => item.eleon.id)).size !== 6) { setError("Your ranked team cannot contain duplicate Eleons."); return; }
    setBusy(true); setError(""); setMessage(""); setRankedMatch(null);
    queueStartedAt.current = Date.now();
    try {
      const { data, error: matchError } = await supabase.rpc("es_find_ranked_match", {
        p_format: format, p_team: payload, p_rating: format === "singles" ? profile?.rating_singles || 1000 : profile?.rating_doubles || 1000
      });
      if (matchError) throw matchError;
      if (data?.length) { setQueueState("matched"); await refreshRankedMatch(data[0].match_id); }
      else { setQueueState("queued"); setMessage("Searching for an opponent. Keep this page open."); }
    } catch (error) {
      queueStartedAt.current = null;
      setError(error?.message || "Could not enter Ranked matchmaking. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelQueue() {
    if (!session?.user?.id) return;
    setBusy(true); setError("");
    try {
      const { error } = await supabase.rpc("es_cancel_ranked_queue");
      if (error) throw error;
      queueStartedAt.current = null;
      setQueueState("idle"); setRankedMatch(null); setMessage("Queue cancelled.");
    } catch (error) {
      setError(error?.message || "Could not cancel the Ranked search. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveRankedLead() {
    if (!rankedMatch?.id || !session?.user?.id) return;
    setBusy(true); setError("");
    try {
      const { error: leadError } = await supabase.rpc("es_set_ranked_lead", { p_match_id: rankedMatch.id, p_lead_index: selectedLeadIndex });
      if (leadError) throw leadError;
      await refreshRankedMatch(rankedMatch.id);
      setMessage("Lead locked in. Waiting for the other player.");
    } catch (error) {
      setError(error?.message || "Could not lock in your Ranked lead. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const teamCount = teamPayload(selectedOnlineSlots).length;
  const roomIsHost = room?.host_id === session?.user?.id;
  const mySeat = roomPlayers.find(player => player.user_id === session?.user?.id);
  const roomReady = roomPlayers.length === 2 && roomPlayers.every(player => player.ready);
  const rankedRoom = rankedMatch ? {
    id: rankedMatch.id, host_id: rankedMatch.player_one, status: rankedMatch.status,
    battle_state: rankedMatch.battle_state, current_turn: rankedMatch.current_turn,
    pending_actions: rankedMatch.pending_actions || {}, updated_at: rankedMatch.updated_at
  } : null;
  const rankedPlayers = rankedMatch ? [
    { user_id: rankedMatch.player_one, seat: 1, team: rankedMatch.team_one || [], profile: rankedMatch.playerOneProfile },
    { user_id: rankedMatch.player_two, seat: 2, team: rankedMatch.team_two || [], profile: rankedMatch.playerTwoProfile }
  ] : [];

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
      <div className="online-feature-panel"><span className="eyebrow">ONLINE FEATURES</span><h2>Battle beyond your browser.</h2><div className="online-feature"><Trophy/><div><b>Ranked Singles</b><p>Live matchmaking, lead selection, and competitive ELO. Doubles is planned separately.</p></div></div><div className="online-feature"><Users/><div><b>Friends & private rooms</b><p>Send friend requests and invite players with a room code.</p></div></div><div className="online-feature"><Wifi/><div><b>Live room updates</b><p>Player presence, ready checks, and synchronized room status.</p></div></div></div>
    </div>
    {(error || message) && <div className={error?"online-feedback error":"online-feedback"}>{error || message}</div>}
  </section>;

  return <section className="page online-page">
    <div className="panel online-team-picker"><label><span className="eyebrow">BATTLE TEAM</span><select value={selectedOnlineTeamId || activeTeamId || ""} onChange={event => setSelectedOnlineTeamId(event.target.value)} aria-label="Choose team for online battles">{onlineTeamChoices.map(item => <option key={item.id} value={item.id}>{item.name || "Untitled Team"} · {item.slots.filter(slot => slot.eleon).length}/6</option>)}</select></label><small>This selection is used for new Friendly rooms, challenges, invites, and Ranked matchmaking.</small></div>
    <div className="page-title"><div><span className="eyebrow">YOUR COMPETITIVE PROFILE</span><h1>Online Play</h1><p>Signed in as <b>{profile?.username || session.user.email}</b>. Your local team is ready to take online.</p></div><button className="btn secondary" onClick={signOut}><LogOut size={15}/> Sign out</button></div>
    <div className="online-profile-strip panel"><div className="online-player-avatar">{(profile?.username || "P").slice(0,1).toUpperCase()}</div><div className="online-profile-main"><small>PLAYER PROFILE</small><b>{profile?.username || "Loading profile…"}</b><span>{profile?.wins || 0} W · {profile?.losses || 0} L</span></div><div className="online-rating"><small>SINGLES RATING</small><b>{profile?.rating_singles ?? 1000}</b></div><div className="online-rating"><small>DOUBLES RATING</small><b>{profile?.rating_doubles ?? 1000}</b></div><div className="online-profile-edit"><input value={profileName} onChange={e=>setProfileName(e.target.value)} maxLength={20} aria-label="Player username"/><button className="btn secondary small" onClick={saveProfile} disabled={busy}>Save name</button></div></div>
    <div className="online-tabs"><button className={tab==="friendly"?"active":""} onClick={()=>setTab("friendly")}><Users size={16}/> Friends & Friendly</button><button className={tab==="ranked"?"active":""} onClick={()=>setTab("ranked")}><Trophy size={16}/> Ranked Matchmaking</button><button className={tab==="spectate"?"active":""} onClick={()=>setTab("spectate")}><Eye size={16}/> Spectate</button></div>
    {tab==="friendly" && <div className="online-social-grid">
      <div className="panel online-panel"><div className="online-panel-head"><div><span className="eyebrow">SOCIAL</span><h2>Your friends</h2></div><span className="online-count">{friends.length}</span></div>
        <form className="online-inline-form" onSubmit={addFriend}><input value={friendQuery} onChange={e=>setFriendQuery(e.target.value)} placeholder="Exact player username"/><button className="btn primary small" disabled={busy || !friendQuery.trim()}><UserPlus size={14}/> Add</button></form>
        {friends.length ? <div className="online-friend-list">{friends.map(friend=><div className="online-friend" key={friend.id}><div className="online-player-avatar small">{friend.username.slice(0,1).toUpperCase()}</div><div><b>{friend.username}</b><small>{friend.wins||0} W · {friend.losses||0} L</small></div><span className="online-friend-rating">{friend.rating_singles||1000} ELO</span><button className="btn secondary small" onClick={()=>createRoom(friend)} disabled={busy || !!room}>Challenge</button></div>)}</div> : <p className="online-empty">No friends added yet. Search by exact username to send a request.</p>}
        {invites.length>0 && <div className="online-requests"><h3>Battle invitations</h3>{invites.map(invite=><div className="online-request" key={invite.id}><span>{invite.sender?.username || "Friend"} invited you to battle</span><button className="btn primary small" onClick={()=>acceptRoomInvite(invite)} disabled={busy || !!room}>Accept</button><button className="btn secondary small" onClick={()=>declineRoomInvite(invite)} disabled={busy}>Decline</button></div>)}</div>}
        {requests.length>0 && <div className="online-requests"><h3>Incoming requests</h3>{requests.map(request=><div className="online-request" key={request.id}><span>{request.sender?.username || "Player"}</span><button className="btn primary small" onClick={()=>answerRequest(request.id,"accepted")} disabled={busy}>Accept</button><button className="btn secondary small" onClick={()=>answerRequest(request.id,"declined")} disabled={busy}>Decline</button></div>)}</div>}
      </div>
      <div className="panel online-panel"><div className="online-panel-head"><div><span className="eyebrow">PRIVATE MATCH</span><h2>Friendly battle room</h2></div><DoorOpen/></div>
        <label className="online-select-label">TEAM TO USE FOR THIS FRIENDLY BATTLE<select value={selectedOnlineTeam.id || ""} onChange={e=>setSelectedOnlineTeamId(e.target.value)} aria-label="Choose saved team for Friendly battle">{onlineTeamChoices.map(item=><option key={item.id} value={item.id}>{item.name || "Untitled Team"} · {(item.slots || []).filter(slot=>slot.eleon).length}/6</option>)}</select></label>
        <label className="online-select-label">FORMAT<select value={format} onChange={e=>setFormat(e.target.value)}><option value="singles">Singles · 1v1</option><option value="doubles" disabled>Doubles · coming soon</option></select></label>
        <div className="online-team-ready"><span>Current team</span><b>{selectedOnlineTeamName} · {teamCount}/6 Eleons</b></div>
        <button className="btn primary online-wide" onClick={createRoom} disabled={busy || !!room}><Swords size={16}/> Create private room</button>
        <div className="online-or"><span>OR JOIN A FRIEND</span></div>
        <form className="online-inline-form room-join-form" onSubmit={joinRoom}><input value={roomCode} onChange={e=>setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6))} placeholder="6-character room code" maxLength={6}/><button className="btn secondary small" disabled={busy || roomCode.length!==6 || !!room}>Join</button></form>
        {room && <div className="online-room-card"><div className="online-room-head"><div><small>ROOM CODE</small><strong>{room.room_code}</strong></div><button className="icon-button" onClick={()=>navigator.clipboard?.writeText(room.room_code)} title="Copy room code"><Copy size={16}/></button></div><div className="online-room-status"><span className={room.status==="active"?"active":""}/>{room.status==="waiting"?"Waiting for players":room.status==="active"?"Room active":room.status}</div><div className="online-room-players">{roomPlayers.map(player=><div className="online-room-player" key={player.user_id}><span className="online-seat">P{player.seat}</span><b>{player.profile?.username || "Player"}</b><span className={player.ready?"ready":"not-ready"}>{player.ready?"READY":"NOT READY"}</span></div>)}</div>{room.status==="waiting" && roomPlayers.length===2 && <div className="online-lead-preview"><div className="online-lead-preview-head"><span className="eyebrow">TEAM PREVIEW</span><b>Choose your lead Eleon</b><p>Both players can see the opposing roster. Your selected lead enters first.</p></div><div className="online-lead-columns">{roomPlayers.map(player=>{const roster=Array.isArray(player.team)?player.team:[];const isMine=player.user_id===session.user.id;return <div className="online-lead-team" key={player.user_id}><div className="online-lead-team-title"><b>{player.profile?.username || "Player"}</b><span>{isMine?"YOUR TEAM":"OPPONENT"}</span></div>{(isMine?roster:[...roster].sort((a,b)=>String((a.eleon||a).id||(a.eleon||a).name||"").localeCompare(String((b.eleon||b).id||(b.eleon||b).name||"")))).map((member,index)=>{const eleon=member.eleon || member;const originalIndex=roster.indexOf(member);const isLead=isMine&&(player.ready?originalIndex===0:originalIndex===selectedLeadIndex);return <button type="button" className={"online-lead-member"+(isLead?" selected":"")} key={(eleon.id||eleon.name||"eleon")+index} disabled={!isMine||Boolean(player.ready)||busy} onClick={()=>setSelectedLeadIndex(originalIndex)}>{getAtlasSpriteUrl(eleon) && <img src={getAtlasSpriteUrl(eleon)} alt=""/>}<span><b>{eleon.name || "Unknown Eleon"}</b><small>{(eleon.types||[]).join(" / ")}</small></span>{isLead && <em>LEAD</em>}</button>})}</div>})}</div></div>}<div className="online-room-actions">{room.status==="waiting" && <button className="btn primary small" onClick={()=>setReady(!mySeat?.ready)} disabled={busy || !mySeat?.team?.length}>{mySeat?.ready?"Change lead":"Ready with selected lead"}</button>}{room.status==="waiting" && roomReady && <span className="online-feedback">Both leads locked · starting battle…</span>}<button className="btn secondary small" onClick={leaveRoom} disabled={busy || room.status==="active"} title={room.status==="active"?"Finish the battle before leaving":"Leave this room"}>Leave room</button></div></div>}
      </div>
    </div>}
    {room?.battle_state && <OnlineBattle room={room} roomPlayers={roomPlayers} userId={session.user.id} refreshRoom={refreshRoom} onOpenDamageCalculator={onOpenDamageCalculator}/>}
    {tab==="spectate" && <SpectatorHub initialBattleId={spectatorBattleId} initialMode={spectatorMode}/>}
    {tab==="ranked" && <div className="panel online-ranked-panel"><div className="online-ranked-copy"><div className="online-icon"><Trophy/></div><div><span className="eyebrow">COMPETITIVE LADDER</span><h2>Find your next opponent.</h2><p>Ranked matchmaking pairs players in the same format, prioritizing close ratings. Your team and rating are saved with the match.</p></div></div><div className="online-ranked-controls"><label>TEAM TO USE FOR RANKED<select value={selectedOnlineTeam.id || ""} onChange={e=>setSelectedOnlineTeamId(e.target.value)} aria-label="Choose saved team for Ranked matchmaking">{onlineTeamChoices.map(item=><option key={item.id} value={item.id}>{item.name || "Untitled Team"} · {(item.slots || []).filter(slot=>slot.eleon).length}/6</option>)}</select></label><label>QUEUE FORMAT<select value={format} onChange={e=>setFormat(e.target.value)}><option value="singles">Ranked Singles</option><option value="doubles" disabled>Ranked Doubles · coming soon</option></select></label><div className="online-team-ready"><span>Eligible team</span><b>{selectedOnlineTeamName} · {teamCount}/6 Eleons</b></div>{queueState==="idle" && <button className="btn primary" onClick={joinQueue} disabled={busy}><Swords size={16}/> Find match</button>}{queueState==="queued" && <button className="btn secondary" onClick={cancelQueue} disabled={busy}><RefreshCw size={16}/> Searching · Cancel</button>}{rankedMatch && <div className="online-match-found"><CheckCircle2/><div><b>{rankedMatch.status === "completed" ? "Match complete" : rankedMatch.status === "cancelled" ? "Match cancelled" : rankedMatch.battle_state ? "Opponent found" : "Opponent found · preparing arena"}</b><span>Match {String(rankedMatch.id).slice(0,8).toUpperCase()} · {String(rankedMatch.format || format).toUpperCase()}</span></div><span className={"status-pill " + (rankedMatch.status === "completed" ? "success" : "warning")}>{rankedMatch.status?.toUpperCase()}</span></div>}</div>{tab==="ranked" && rankedMatch?.status==="ready" && !rankedMatch?.battle_state && <div className="panel ranked-lead-panel"><div><span className="eyebrow">TEAM PREVIEW</span><h3>Choose your lead Eleon</h3><p>Both players must lock in a lead before the Ranked battle begins.</p></div><div className="ranked-lead-columns">{[{id:rankedMatch.player_one,name:rankedMatch.playerOneProfile?.username||"Player 1",team:rankedMatch.team_one||[],lead:rankedMatch.lead_one},{id:rankedMatch.player_two,name:rankedMatch.playerTwoProfile?.username||"Player 2",team:rankedMatch.team_two||[],lead:rankedMatch.lead_two}].map((side,sideIndex)=>{const mine=side.id===session.user.id;return <div className="online-lead-team" key={side.id}><div className="online-lead-team-title"><b>{side.name}</b><span>{mine?"YOUR TEAM":"OPPONENT"}</span></div>{(mine?side.team:[...side.team].sort((a,b)=>String((a.eleon||a).id||(a.eleon||a).name||"").localeCompare(String((b.eleon||b).id||(b.eleon||b).name||"")))).map((slot,index)=>{const eleon=slot.eleon||slot;const originalIndex=side.team.indexOf(slot);const isLead=mine&&(side.lead===originalIndex||(side.lead==null&&selectedLeadIndex===originalIndex));return <button type="button" key={(eleon.id||eleon.name||"eleon")+index} className={"online-lead-member"+(isLead?" selected":"")} disabled={!mine||side.lead!=null||busy} onClick={()=>setSelectedLeadIndex(originalIndex)}>{getAtlasSpriteUrl(eleon)&&<img src={getAtlasSpriteUrl(eleon)} alt=""/>}<span><b>{eleon.name||"Unknown Eleon"}</b><small>{(eleon.types||[]).join(" / ")}</small></span>{isLead&&<em>{side.lead!=null?"LOCKED":"LEAD"}</em>}</button>})}</div>})}</div>{(()=>{const myLead=rankedMatch.player_one===session.user.id?rankedMatch.lead_one:rankedMatch.lead_two;return <div className="ranked-lead-actions">{myLead==null?<button className="btn primary" onClick={saveRankedLead} disabled={busy}>Lock in lead</button>:<span className="status-pill success">YOUR LEAD LOCKED</span>}<small>{rankedMatch.lead_one!=null&&rankedMatch.lead_two!=null?"Both leads selected · preparing battle":"Waiting for both players to lock in their leads."}</small></div>})()}</div>}<div className="online-ranked-note"><ShieldCheck size={16}/> Ranked validates submitted moves and switches, prevents duplicate turn submissions, and records ELO when a battle reaches a valid terminal state.</div><CompetitiveSeasonPanel userId={session.user.id}/><RecentBattleHistory userId={session.user.id}/></div>}
    {tab === "ranked" && rankedRoom?.battle_state && <OnlineBattle room={rankedRoom} roomPlayers={rankedPlayers} userId={session.user.id} refreshRoom={refreshRankedMatch} onOpenDamageCalculator={onOpenDamageCalculator} mode="ranked" />}
    {(error || message) && <div className={error?"online-feedback error":"online-feedback"}>{error || message}</div>}
  </section>;
}

function OnlineBattle({ room, roomPlayers, userId, refreshRoom, onOpenDamageCalculator, mode = "friendly" }) {
  const [actionBusy,setActionBusy]=useState(false), [battleError,setBattleError]=useState(""), [menuTab,setMenuTab]=useState("fight"), [selectedAction,setSelectedAction]=useState(null), [battleAnimating,setBattleAnimating]=useState(false), [localSubmission,setLocalSubmission]=useState(null);
  const isRanked = mode === "ranked";
  const resolvingTurn=useRef(null), resolveFailures=useRef({turn:null,count:0}), closingRoom=useRef(false), previousBattle=useRef(null), [closeSeconds,setCloseSeconds]=useState(20), [battleAnimation,setBattleAnimation]=useState(""), [battleActionLabel,setBattleActionLabel]=useState(""), [battleMoveCallout,setBattleMoveCallout]=useState(null), [fieldCueKey,setFieldCueKey]=useState(0), battle=room.battle_state, players=[...roomPlayers].sort((a,b)=>a.seat-b.seat);
  const replayRef=useRef({roomId:null,initialState:null,turns:[],lastLogLength:0,lastTurn:null});
  const animationLock=useRef(false);
  const animationTimer=useRef(null);
  const animationResolve=useRef(null);
  const [arenaBattleOverride,setArenaBattleOverride]=useState(null);
  function playAnimation(name) {
    if (animationTimer.current) window.clearTimeout(animationTimer.current);
    animationResolve.current?.();
    setBattleAnimation(name);
    return new Promise(resolve => {
      animationResolve.current = resolve;
      animationTimer.current = window.setTimeout(() => {
        setBattleAnimation("");
        animationTimer.current = null;
        animationResolve.current = null;
        resolve();
      }, getBattleAnimationDuration(name));
    });
  }
  useEffect(() => () => {
    if (animationTimer.current) window.clearTimeout(animationTimer.current);
    animationTimer.current = null;
    animationResolve.current?.();
    animationResolve.current = null;
  }, []);
  const [replayViewer,setReplayViewer]=useState(null), [shareCopied,setShareCopied]=useState(false);
  const me=players.find(p=>p.user_id===userId), mySide=me?.seat===1?"left":"right", enemySide=mySide==="left"?"right":"left";
  const opponentNeedsReplacement=Boolean((mySide==="left"?battle?.needsSwitchRight:battle?.needsSwitch)||battle?.pivotPending?.side===enemySide);
  const mustChooseReplacement=Boolean(mySide==="left"?battle?.needsSwitch:battle?.needsSwitchRight);
  const own=battle?.[mySide], enemy=battle?.[enemySide], active=own?getActiveMember(own):null, opposing=enemy?getActiveMember(enemy):null;
  const currentTurn=Number(room.current_turn||battle?.turn||1);
  const submissionState=getOnlineTurnSubmissionState(room.pending_actions,userId,currentTurn,localSubmission);
  const submitted=submissionState.submitted, submittedCount=submissionState.submittedCount;
  const displayedSelectedAction=submissionState.action||selectedAction;
  useEffect(()=>{
    setSelectedAction(null);
    setLocalSubmission(current=>current?.turn===currentTurn?current:null);
  },[room.id,currentTurn]);
  useEffect(()=>{
    if(!battle)return;
    const replay=replayRef.current;
    if(replay.roomId!==room.id){
      replayRef.current={roomId:room.id,initialState:JSON.parse(JSON.stringify(battle)),turns:[],lastLogLength:(battle.log||[]).length,lastTurn:battle.turn};
      return;
    }
    const log=battle.log||[];
    const newLines=log.slice(replay.lastLogLength);
    const turnChanged=battle.turn!==replay.lastTurn;
    if(newLines.length||turnChanged){
      replay.turns.push({turn:battle.turn,log:newLines,state:JSON.parse(JSON.stringify(battle))});
      replay.lastLogLength=log.length;
      replay.lastTurn=battle.turn;
    }
  },[room.id,battle?.turn,battle?.log?.length]);
  async function shareSpectatorLink(){
    const url=window.location.origin+window.location.pathname+"?spectate="+encodeURIComponent(room.id)+"&mode="+(isRanked?"ranked":"friendly");
    try{await navigator.clipboard.writeText(url);setShareCopied(true);window.setTimeout(()=>setShareCopied(false),1800);}
    catch{setBattleError("Could not copy the spectator link. Copy the URL from your browser address bar instead.");}
  }
  function downloadOnlineReplay(){
    const replay=replayRef.current;
    if(replay.roomId!==room.id||!replay.initialState||!replay.turns.length)return;
    const payload={format:"eleons-showdown-replay",version:1,mode:isRanked?"ranked":"friendly",roomId:room.id,players:players.map(player=>({username:player.profile?.username||"Player",seat:player.seat,team:player.team||[]})),startedAt:replay.initialState.startedAt||null,completed:Boolean(battle.finished),winner:battle.winner??null,viewerSide:mySide,initialState:replay.initialState,turns:replay.turns};
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob),link=document.createElement("a");
    link.href=url;link.download="eleons-showdown-"+(isRanked?"ranked":"friendly")+"-replay-"+String(room.id).slice(0,8)+".json";
    document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
  }
  useEffect(()=>{
    if(isRanked || room.status!=="completed") { closingRoom.current=false; setCloseSeconds(20); return undefined; }
    const completedAt=Date.parse(room.updated_at || new Date().toISOString());
    const tick=async()=>{
      const remaining=Math.max(0,20-Math.floor((Date.now()-completedAt)/1000));
      setCloseSeconds(remaining);
      if(remaining===0&&!closingRoom.current){
        closingRoom.current=true;
        const {error}=await supabase.rpc("es_close_room_after_timeout",{p_room_id:room.id});
        if(error){setBattleError(error.message);closingRoom.current=false;}
        else await refreshRoom(room.id);
      }
    };
    tick();
    const timer=window.setInterval(tick,250);
    return()=>window.clearInterval(timer);
  },[room.id,room.status,room.updated_at,refreshRoom,isRanked]);
  useEffect(()=>{
    if(room.status!=="active"||!battle||players.length!==2||submittedCount!==2)return;
    const turn=Number(room.current_turn||battle.turn||1);
    if(resolveFailures.current.turn!==turn)resolveFailures.current={turn,count:0};
    if(resolvingTurn.current===turn)return;
    const left=room.pending_actions?.[players[0].user_id], right=room.pending_actions?.[players[1].user_id];
    if(!left||!right)return;
    // The server owns turn resolution. Retry transient failures with bounded
    // backoff so one dropped request cannot strand a match indefinitely.
    resolvingTurn.current=turn;
    let alive=true;
    let retryTimer=null;
    const resolve=async()=>{
      if(!alive)return;
      try{
        const {data,error}=await supabase.functions.invoke("resolve-pvp-turn",{
          body:{battleId:room.id,mode:isRanked?"ranked":"friendly"}
        });
        if(error)throw error;
        if(data?.status==="resolved"||data?.status==="already_resolved"){
          resolveFailures.current={turn,count:0};
          if(alive){setBattleError("");setMenuTab("fight");}
        }else if(data?.status!=="waiting"){
          throw new Error(data?.message||"The battle server returned an unexpected response.");
        }
        await refreshRoom(room.id);
      }catch(error){
        if(!alive)return;
        const attempt=resolveFailures.current.count+1;
        resolveFailures.current={turn,count:attempt};
        setBattleError((error?.message||"The battle server could not resolve this turn.")+" Retrying automatically…");
        if(attempt<5){
          retryTimer=window.setTimeout(resolve,Math.min(1000*2**(attempt-1),8000));
        }else{
          setBattleError((error?.message||"The battle server could not resolve this turn.")+" Please refresh to retry.");
          resolvingTurn.current=null;
        }
      }
      if(alive&&resolvingTurn.current===turn&&resolveFailures.current.count===0)resolvingTurn.current=null;
    };
    resolve();
    return()=>{
      alive=false;
      if(retryTimer)window.clearTimeout(retryTimer);
      if(resolvingTurn.current===turn)resolvingTurn.current=null;
    };
  },[isRanked,room.id,room.status,room.current_turn,room.pending_actions,room.battle_state,submittedCount,players.length,players[0]?.user_id,players[1]?.user_id,refreshRoom]);
  async function submitAction(action){
    if(submitted||actionBusy||animationLock.current||room.status!=="active")return;
    const turn=currentTurn;
    setSelectedAction(action);setActionBusy(true);setBattleError("");
    try{
      const {error}=await supabase.rpc(isRanked ? "es_submit_ranked_action" : "es_submit_room_action", isRanked
        ? {p_match_id:room.id,p_turn:turn,p_action:action}
        : {p_room_id:room.id,p_turn:turn,p_action:action});
      if(error)throw error;
      // Keep the local turn locked immediately. Realtime/polling will replace
      // this optimistic acknowledgement with the authoritative pending action.
      setLocalSubmission({turn,action});
      await refreshRoom(room.id);
    }catch(error){
      // A timeout can happen after PostgreSQL committed the action. Read the
      // authoritative room before allowing another submission for this turn.
      const refreshedRoom=await refreshRoom(room.id);
      const persistedAction=refreshedRoom?.pending_actions?.[userId];
      if(persistedAction){
        setLocalSubmission({turn,action:persistedAction});
        setSelectedAction(persistedAction);
        setBattleError("");
      }else{
        setLocalSubmission(current=>current?.turn===turn?null:current);
        setSelectedAction(null);
        setBattleError(error?.message||"Your action could not be submitted. Please try again.");
      }
    }finally{
      setActionBusy(false);
    }
  }

  useEffect(()=>{
    if(!opponentNeedsReplacement||mustChooseReplacement||submitted||actionBusy||battleAnimating||animationLock.current||room.status!=="active")return;
    submitAction({type:"wait"});
  },[opponentNeedsReplacement,mustChooseReplacement,submitted,actionBusy,battleAnimating,room.status,battle?.turn,room.id]);

  async function forfeitBattle(){
    if(actionBusy||room.status!=="active")return;
    const confirmed=window.confirm("Forfeit this battle? Your opponent will be declared the winner.");
    if(!confirmed)return;
    setActionBusy(true);setBattleError("");
    try{
      const {error}=await supabase.rpc("es_forfeit_online_battle",{
        p_battle_id:room.id,
        p_mode:isRanked?"ranked":"friendly"
      });
      if(error)throw error;
      setArenaBattleOverride(null);
      setBattleAnimation("");
      await refreshRoom(room.id);
    }catch(error){
      setBattleError(error?.message||"Could not forfeit this battle. Please try again.");
    }finally{
      setActionBusy(false);
    }
  }
  useEffect(() => {
    if (!battle || !own || !enemy) return undefined;
    const previous = previousBattle.current;
    if (!previous || previous.roomId !== room.id) {
      previousBattle.current = { roomId: room.id, state: battle };
      return undefined;
    }
    const oldState = previous.state;
    const newLines = (battle.log || []).slice((oldState.log || []).length);
    previousBattle.current = { roomId: room.id, state: battle };
    if (!newLines.length) return undefined;
    let cancelled = false;
    const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms));
    const animate = async () => {
      animationLock.current=true;
      setBattleAnimating(true);
      try {
        const actionSnapshots = battle.actionSnapshots || [];
        // Keep the full battle UI synchronized with each authoritative server snapshot.
        setArenaBattleOverride(oldState);
        let priorActionState = oldState;
        for (let index = 0; index < actionSnapshots.length; index++) {
          if (cancelled) return;
          const snapshot = actionSnapshots[index];
          const actionState = snapshot.state || battle;
          if (snapshot.kind === "switch") {
            const switchSide = snapshot.side === mySide ? "player" : "opponent";
            const outgoing = snapshot.actorName || "Eleon";
            const incoming = snapshot.targetName || "Eleon";
            const switchBeforeState = snapshot.beforeState || priorActionState;
            const outgoingMember = switchBeforeState[snapshot.side]?.team?.[switchBeforeState[snapshot.side]?.activeIndex];
            setArenaBattleOverride(switchBeforeState);
            setBattleMoveCallout(null);
            // Give the switch callout a readable beat before the outgoing animation.
            // A fainted Eleon has already left the field; do not play a second
            // "return" animation when its owner chooses the replacement.
            if (Number(outgoingMember?.hp) > 0) {
              setBattleActionLabel("Come back, " + outgoing + "!");
              await wait(220);
              if (cancelled) return;
              await playAnimation(switchSide === "player" ? "player-switch-out" : "enemy-switch-out");
              await wait(180);
            }
            if (cancelled) return;
            setArenaBattleOverride(actionState);
            setBattleActionLabel("Go, " + incoming + "!");
            // Separate the send-out callout from the entry animation, then let
            // the new Eleon settle before the opponent's move animation begins.
            await wait(220);
            if (cancelled) return;
            await playAnimation(switchSide === "player" ? "player-switch-in" : "enemy-switch-in");
            await wait(260);
          } else if (snapshot.moveName) {
            const actorSide = snapshot.side === mySide ? "player" : "opponent";
            const actorName = snapshot.actorName || "Eleon";
            const moveName = snapshot.moveName;
            const actor = priorActionState[snapshot.side]?.team?.find(member => member.name === actorName)
              || oldState[snapshot.side]?.team?.find(member => member.name === actorName);
            const moveData = actor?.moves?.find(move => move.name === moveName);
            const statusMove = moveData?.category === "status" || moveData?.power == null;
            setBattleActionLabel("");
            setBattleMoveCallout({ side: actorSide, text: moveName });
            if (statusMove) {
              await playAnimation(actorSide === "player" ? "player-cast" : "opponent-cast");
              
              if (cancelled) return;
              setArenaBattleOverride(actionState);
              await playAnimation(actorSide === "player" ? "player-status" : "opponent-status");
              setBattleMoveCallout({ side: actorSide, text: moveName });
              
            } else {
              await playAnimation(actorSide === "player" ? "player-attack" : "opponent-attack");
              
              if (cancelled) return;
              setArenaBattleOverride(actionState);
              
            }
            const knockedOutSides = getKnockedOutActiveSides(priorActionState, actionState);
            if (knockedOutSides.length) {
              setArenaBattleOverride(actionState);
              setBattleMoveCallout(null);
              const bothFainted = knockedOutSides.length === 2;
              setBattleActionLabel(bothFainted ? "Both active Eleons were knocked out!" : (knockedOutSides[0] === mySide ? "Your active Eleon was knocked out!" : "The opposing Eleon was knocked out!"));
              await playAnimation(bothFainted ? "both-faint" : knockedOutSides[0] === mySide ? "player-faint" : "enemy-faint");
              
            }
          }
          priorActionState = actionState;
        }

        // Residual effects can knock out an Eleon after the final move snapshot.
        const finalKnockouts = getKnockedOutActiveSides(priorActionState, battle);
        if (finalKnockouts.length) {
          if (cancelled) return;
          setArenaBattleOverride(battle);
          setBattleMoveCallout(null);
          const bothFainted = finalKnockouts.length === 2;
          setBattleActionLabel(bothFainted ? "Both active Eleons were knocked out!" : (finalKnockouts[0] === mySide ? "Your active Eleon was knocked out!" : "The opposing Eleon was knocked out!"));
          await playAnimation(bothFainted ? "both-faint" : finalKnockouts[0] === mySide ? "player-faint" : "enemy-faint");
          
        }
      } finally {
        if (!cancelled) {
          setArenaBattleOverride(null);
          setBattleAnimation("");
          setBattleActionLabel("");
          setBattleMoveCallout(null);
          animationLock.current=false;
          setBattleAnimating(false);
        }
      }
    };
    animate();
    return () => {
      cancelled = true;
      if (animationTimer.current) window.clearTimeout(animationTimer.current);
      animationTimer.current = null;
      animationResolve.current?.();
      animationResolve.current = null;
      animationLock.current=false;
      setBattleAnimating(false);
      setArenaBattleOverride(null);
    };
  }, [room.id, battle?.turn, battle?.log?.length]);

  useEffect(() => {
    if (!battle?.field) return;
    setFieldCueKey(key => key + 1);
  }, [battle?.field?.terrain, battle?.field?.turns]);

  if(!battle||!active||!opposing)return <div className="panel showdown-command"><p>Preparing the shared battle…</p></div>;
  const viewBattle=arenaBattleOverride||battle, viewOwn=viewBattle[mySide]||own, viewEnemy=viewBattle[enemySide]||enemy;
  const viewActive=getActiveMember(viewOwn), viewOpposing=getActiveMember(viewEnemy);
  // Replacement decisions must come from the latest server-confirmed battle state,
  // never the pre-turn animation snapshot shown temporarily in the arena.
  const replacementSide=battle[mySide]||own;
  const hp=m=>Math.max(0,m.hp/Math.max(1,m.maxHp)*100), ownBench=replacementSide.team.map((m,index)=>({...m,index})).filter(m=>m.index!==replacementSide.activeIndex);
  const enemyTeam=viewEnemy.team||[], ownHazards=viewBattle.hazards?.[mySide]||{}, enemyHazards=viewBattle.hazards?.[enemySide]||{}, waiting=submitted||actionBusy||battleAnimating||animationLock.current;
  const hazard=h=><>{(Number(h.caltrops)||0)>0&&<span className="battle-card-hazard caltrops-counter">✣ Caltrops <b>{h.caltrops}×</b></span>}{h.tripwire&&<span className="battle-card-hazard">⌁ Tripwire</span>}{h.poisonShards&&<span className="battle-card-hazard poison-counter">◆ Poison Shards</span>}</>;
  const opponentName=players.find(p=>p.user_id!==userId)?.profile?.username||"OPPONENT";
  const sideCard=(member,isEnemy,hazards)=><div className={"showdown-active-card"+(isEnemy?" enemy-information-hover":"")}><div className="showdown-card-top"><b>{member.name}</b><span className="battle-card-meta"><i className="battle-level-chip">LV. 50</i>{isEnemy?opponentName:"YOUR ACTIVE ELEON"}</span></div><div className="showdown-hp-track"><i className={hp(member)<=20?"low":""} style={{width:hp(member)+"%"}}/></div><div className="showdown-hp-text">{member.hp} / {member.maxHp} HP · {hp(member).toFixed(1)}%</div><div className="battle-card-hazards">{hazard(hazards)}</div><div className="battle-stage-line">{!isEnemy&&<span className="passive-chip" title={"Ability: "+(member.passive||"Unknown")+" — "+(member.passiveDescription||"No description recorded.")}>{member.passive?"ABILITY · "+member.passive:"ABILITY · UNKNOWN"}</span>}{Object.entries(member.stages||{}).filter(([,v])=>v!==0).map(([key,value])=><span key={key}>{key.replace("magic","M. ")} {value>0?"+":""}{value}</span>)}{member.status&&<span className={"battle-status status-"+member.status.toLowerCase()}>{member.status.toUpperCase()}</span>}{member.heldItem&&<span className="battle-item">ITEM: {member.heldItem}</span>}{member.tauntTurns>0&&<span className="battle-status status-taunt">TAUNT {member.tauntTurns}</span>}</div><div className="showdown-types">{(member.eleon.types||[]).map(type=><span className={"type-chip type-"+type.toLowerCase()} key={type}>{type}</span>)}</div></div>;
  return <div className="online-battle showdown-online-battle">
    {replayViewer && <ReplayViewer replay={replayViewer} onClose={()=>setReplayViewer(null)}/>}
    <BattleArena battle={viewBattle} playerSide={mySide} battleAnimation={battleAnimation} battleActionLabel={battleActionLabel} battleMoveCallout={battleMoveCallout} fieldCueKey={fieldCueKey} battlefieldId={getOnlineBattlefield(room.id, isRanked).id} battlefieldName={getOnlineBattlefield(room.id, isRanked).name} opponentLabel={opponentName}/>
    <div className="battle-field-status"><span>FIELD CONDITION</span><b>{viewBattle.field?.terrain??"Neutral"}</b>{viewBattle.field?.turns>0&&<small>{viewBattle.field.turns} turns remaining</small>}</div>
    <div className="opponent-team-strip"><small>OPPONENT TEAM</small>{enemyTeam.filter((m,i)=>i!==viewEnemy.activeIndex).map((m,i)=><div className={"team-chip "+(m.hp<=0?"fainted":"")} key={m.eleon.id||m.name+i}><span className="team-chip-art">{getAtlasSpriteUrl(m.eleon)?<img src={getAtlasSpriteUrl(m.eleon)} alt=""/>:"?"}</span><span className="team-chip-name">{m.eleon.name||m.name}</span><i><b style={{width:hp(m)+"%"}}/></i></div>)}<button type="button" className="btn secondary opponent-damage-calc" onClick={()=>onOpenDamageCalculator?.(viewBattle,mySide)} disabled={!onOpenDamageCalculator}><Calculator size={15}/> Damage Calculator</button></div>
    <div className="showdown-command panel"><div className="showdown-command-head"><div><span className="eyebrow">TURN {viewBattle.turn}</span><h3>{viewBattle.finished?"Battle over":mustChooseReplacement?"Choose a replacement!":opponentNeedsReplacement?"Opponent is choosing a replacement":viewActive.chargingMove?"Charging "+viewActive.chargingMove:"What will "+viewActive.name+" do?"}</h3></div><span className="command-hint">{viewBattle.finished?"Match complete":mustChooseReplacement?"Your active Eleon fainted":opponentNeedsReplacement?"Waiting for opponent's replacement":submitted?"Action submitted · waiting for opponent":submittedCount?"Opponent has submitted":"Choose one action this turn"}</span>{room.status==="active"&&!viewBattle.finished&&<button type="button" className="btn secondary small forfeit-button" onClick={forfeitBattle} disabled={actionBusy}>⚑ Forfeit</button>}</div>
      {!viewBattle.finished&&!mustChooseReplacement&&<><div className="turn-clock-track online-turn-status"><i className={submitted?"submitted":""} style={{width:submitted?"100%":submittedCount?"50%":"0%"}}/></div></>}
      {!viewBattle.finished&&!mustChooseReplacement&&!opponentNeedsReplacement&&(viewActive.moves.some(move=>move.pp>0&&!(viewActive.tauntTurns>0&&(move.category==="status"||move.power==null)))?<div className="showdown-moves">{viewActive.moves.map((m,i)=><button key={m.name+i} data-type={(m.type||"Basic").toLowerCase().replace(/[^a-z0-9]+/g,"-")} className={"showdown-move"+(displayedSelectedAction?.type==="move"&&displayedSelectedAction.move===m.name?" selected":"")} title={m.effect||m.name} disabled={waiting||(m.pp<=0&&viewActive.chargingMove!==m.name)||(viewActive.chargingMove&&viewActive.chargingMove!==m.name)||(viewActive.tauntTurns>0&&(m.category==="status"||m.power==null))} onClick={()=>submitAction({type:"move",move:m.name})}><b>{m.name}</b><span>{m.type} · {m.category}</span><small>{m.category==="status"?"STATUS":"POWER "+(m.power??"—")} · ACC {m.accuracy??"—"} · PP {m.pp}/{m.maxPp}</small>{m.effect&&<em className="move-effect-preview">{m.effect}</em>}</button>)}</div>:viewActive.moves.length?<div className="showdown-moves"><button className="showdown-move struggle-move" data-type="basic" onClick={()=>submitAction({type:"struggle"})} disabled={waiting}><b>Struggle</b><span>Basic · physical</span><small>POWER 50 · ACC 100 · NO PP REQUIRED</small><em className="move-effect-preview">A last-resort attack. Deals recoil damage to its user.</em></button></div>:<div className="notice">{viewActive.name} has no recorded legal moves yet. Add this Eleon's verified learnset before using it in battle.</div>)}
      
    <div className="showdown-team-strip"><div><small>YOUR TEAM · TAP TO SWITCH</small>{replacementSide.team.map((m,i)=><button type="button" className={"team-chip team-chip-button "+(m.hp<=0?"fainted":i===replacementSide.activeIndex?"active":"")+(displayedSelectedAction?.type==="switch"&&displayedSelectedAction.index===i?" selected":"")} key={m.eleon.id||m.name+i} disabled={waiting||opponentNeedsReplacement||m.hp<=0||i===replacementSide.activeIndex||battle.finished} aria-label={"Switch to "+(m.eleon.name||m.name)} title={m.hp<=0?"Fainted":i===replacementSide.activeIndex?"Currently active":"Tap to switch to "+(m.eleon.name||m.name)} onClick={()=>submitAction({type:"switch",index:i})}><span className="team-chip-art">{getAtlasSpriteUrl(m.eleon)?<img src={getAtlasSpriteUrl(m.eleon)} alt=""/>:"?"}</span><span className="team-chip-name">{m.eleon.name||m.name}</span><i><b style={{width:hp(m)+"%"}}/></i></button>)}</div></div>

      {mustChooseReplacement&&!viewBattle.finished&&<div className="forced-switch-list">{ownBench.filter(m=>m.hp>0).map(m=><button key={m.index} className="btn secondary forced-switch-card" disabled={waiting} onClick={()=>submitAction({type:"switch",index:m.index})}><span className="forced-switch-art">{getAtlasSpriteUrl(m.eleon)?<img src={getAtlasSpriteUrl(m.eleon)} alt=""/>:"?"}</span><span className="forced-switch-info"><b>Send out {m.name}</b><small>{m.hp} / {m.maxHp} HP</small><i><em style={{width:hp(m)+"%"}}/></i><small>{(m.eleon.types||[]).join(" / ")}</small></span></button>)}</div>}
      {viewBattle.finished&&<div className="online-battle-result"><b>{viewBattle.forfeit?(viewBattle.winner===userId?"Victory!":"Defeat"):viewOwn.team.some(m=>m.hp>0)?"Victory!":"Defeat"}</b><span>{viewBattle.forfeit?"Opponent won by forfeit":isRanked?"Ranked match complete":"Room closes in "+closeSeconds+"s"}</span></div>}
      {(submitted||displayedSelectedAction)&&!viewBattle.finished&&<div className="notice">{submitted?(displayedSelectedAction?.type==="wait"?"Waiting for the opponent to choose a replacement.":"Your action is locked in. The turn resolves when your opponent submits."):"Submitting your selected action…"}</div>}{battleError&&<div className="online-feedback error">{battleError}</div>}
    </div>
    <div className="panel battle-log"><div className="panel-title battle-log-heading"><span>BATTLE LOG</span><span className="battle-log-actions"><button type="button" className="btn secondary small" onClick={shareSpectatorLink} title="Copy a spectator link for this battle"><Share2 size={14}/>{shareCopied?"Copied":"Share"}</button><button type="button" className="btn secondary small" onClick={downloadOnlineReplay} disabled={!replayRef.current.initialState||!replayRef.current.turns.length} title="Download this ranked or friendly battle replay"><Download size={14}/> Save Replay</button><button type="button" className="btn secondary small" onClick={()=>setReplayViewer({loadOnly:true})} title="Load a replay file from your device"><Upload size={14}/> Load Replay</button><button type="button" className="btn secondary small" onClick={()=>setReplayViewer({format:"eleons-showdown-replay",version:1,mode:isRanked?"ranked":"friendly",roomId:room.id,players:players.map(player=>({username:player.profile?.username||"Player",seat:player.seat,team:player.team||[]})),completed:Boolean(battle.finished),winner:viewBattle.winner??null,viewerSide:mySide,initialState:replayRef.current.initialState,turns:replayRef.current.turns})} disabled={!replayRef.current.initialState||!replayRef.current.turns.length} title="Watch this ranked or friendly battle"><Play size={14}/> View Replay</button><small>LIVE · TURN {viewBattle.turn}</small></span></div><div className="battle-log-scroll">{(viewBattle.log||[]).slice(-40).map((line,i)=><p key={i} className={`${i===Math.min(11,(viewBattle.log||[]).length-1)?"latest":""} ${/^— TURN \d+ —$/.test(line)?"battle-log-turn":""}`}>{line}</p>)}</div></div>
  </div>;
}
export default OnlinePlay;
