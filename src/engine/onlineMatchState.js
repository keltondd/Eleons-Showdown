export function getRankedQueueStateForMatchStatus(status) {
  return status === "completed" || status === "cancelled" ? "idle" : "matched";
}


export function getOnlineTurnSubmissionState(pendingActions, userId, turn, localSubmission) {
  const actions = pendingActions && typeof pendingActions === "object" ? pendingActions : {};
  const serverAction = userId ? actions[userId] : null;
  const localAction = localSubmission?.turn === turn ? localSubmission.action : null;
  const locallyPending = Boolean(localAction && !serverAction);
  return {
    submitted: Boolean(serverAction || localAction),
    submittedCount: Object.keys(actions).length + (locallyPending ? 1 : 0),
    action: serverAction || localAction || null
  };
}
