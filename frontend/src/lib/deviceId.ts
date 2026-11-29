// Tells the browser tabs apart that listen to a tournament (new with every page load).
// crypto.randomUUID is not there on plain http, which is how the competition network runs.
export const deviceId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
