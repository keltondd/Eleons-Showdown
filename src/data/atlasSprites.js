// Canonical Eleons Atlas artwork URLs. Resolve by stable Eleon ID so older saved
// teams cannot keep stale or missing sprite URLs after the roster is updated.
export function getAtlasSpriteUrl(eleon) {
  if (!eleon || typeof eleon !== "object") return null;
  const id = String(eleon.id || "").trim().toLowerCase();
  return id ? `https://eleonsatlas.com/art/${encodeURIComponent(id)}.webp` : (eleon.sprite || null);
}
