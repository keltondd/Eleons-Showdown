export function getRankedQueueStateForMatchStatus(status) {
  return status === "completed" || status === "cancelled" ? "idle" : "matched";
}
