// The last scorecard, kept on this device so it can be read without internet. Only the public scorecard, nothing personal.
const key = (matchId) => `scorecard-v1:${matchId}`; // change v1 if the shape of the card ever changes

/** saved: { card, savedAt } */
export function saveCard(matchId, saved) {
  try { localStorage.setItem(key(matchId), JSON.stringify(saved)); } catch { /* storage is full or not allowed: the app works without it */ }
}
export function savedCard(matchId) {
  try { return JSON.parse(localStorage.getItem(key(matchId))); } catch { return null; }
}
