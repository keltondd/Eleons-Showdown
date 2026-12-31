export function getBattleSpriteClass(animation, side) {
  if (side === "player") {
    if (animation === "player-windup") return "battle-windup";
    if (animation === "player-switch-out") return "battle-switch-out";
    if (animation === "opponent-attack") return "battle-hit";
    if (animation === "player-attack") return "battle-attack";
    if (animation === "opponent-cast") return "battle-cast";
    if (animation === "opponent-status") return "battle-status-hit";
    if (animation === "player-faint" || animation === "both-faint") return "battle-faint";
    if (animation === "player-switch-in") return "battle-switch-in";
    return "";
  }
  if (animation === "player-attack") return "battle-hit";
  if (animation === "opponent-attack") return "battle-attack";
  if (animation === "player-cast") return "battle-cast";
  if (animation === "player-status") return "battle-status-hit";
  if (animation === "enemy-faint" || animation === "both-faint") return "battle-faint";
  if (animation === "enemy-switch-out") return "battle-switch-out";
  if (animation === "enemy-switch-in") return "battle-switch-in";
  return "";
}
export function getBattleAnimationDuration(animation) {
  if (String(animation).includes("faint")) return 950;
  if (String(animation).includes("status")) return 900;
  if (String(animation).includes("cast")) return 560;
  if (String(animation).includes("switch-out")) return 380;
  if (String(animation).includes("switch-in")) return 560;
  if (String(animation).includes("attack")) return 520;
  return 500;
}
