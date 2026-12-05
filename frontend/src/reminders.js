// Phone notifications for a workout left running (Android app only).
//
// While a workout is open, two reminders wait 30 and 60 minutes after the last
// thing done in it (each tick moves them). With one lift left (or none) the
// reminder has a "Finish workout" button that ticks it and saves the workout;
// with more left it just says the workout isn't finished. The server finishes
// it by itself 2 hours after it started, and a last notification says so.
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNative, apiFetch } from './server';
export { parseUtc } from './dates';

const REMIND_EVERY_MS = 30 * 60 * 1000;
const REMINDERS = 2;
const CHANNEL = 'workout';
const FINISH_TYPE = 'finish-workout';
const REST_CHANNEL = 'rest';
const REST_ID = 7;   // workout ids are sessionId*10+k, always 11 or more
const CARDIO_CHANNEL = 'cardio';
// Cardio stage changes: 20 ids per timer (0 = done, 1-19 = stage 2-20), far
// above the workout ids. timerId is the session exercise's id.
const cardioId = (timerId, k) => 2000000000 + (Number(timerId) % 100000) * 20 + k;
// Notification ids per workout: reminders 1 and 2, then the "finished" notice
const idsFor = sessionId => [1, 2, 3].map(k => Number(sessionId) * 10 + k);

const clock = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

let ready = null;
function setup() {
  if (!ready) {
    ready = (async () => {
      await LocalNotifications.createChannel({
        id: CHANNEL, name: 'Workout reminders', description: 'A workout left running',
        importance: 4, vibration: true,
      });
      await LocalNotifications.createChannel({
        id: REST_CHANNEL, name: 'Rest timer', description: 'Rest between sets is over',
        importance: 4, vibration: true,
      });
      await LocalNotifications.createChannel({
        id: CARDIO_CHANNEL, name: 'Cardio stages', description: 'Time to change speed or incline',
        importance: 4, vibration: true,
      });
      await LocalNotifications.registerActionTypes({
        types: [{ id: FINISH_TYPE, actions: [{ id: 'finish', title: 'Finish workout' }] }],
      });
    })().catch(() => {});
  }
  return ready;
}

async function allowed() {
  let p = await LocalNotifications.checkPermissions();
  if (p.display === 'prompt' || p.display === 'prompt-with-rationale') p = await LocalNotifications.requestPermissions();
  return p.display === 'granted';
}

// Scheduling and cancelling run one at a time, so a cancel (workout finished)
// always lands after any scheduling that started before it.
let queue = Promise.resolve();
const inTurn = fn => (queue = queue.then(fn).catch(() => {}));
const ended = new Set();

async function clear(sessionId) {
  const ids = idsFor(sessionId);
  await LocalNotifications.cancel({ notifications: ids.map(id => ({ id })) }).catch(() => {});
  await LocalNotifications.removeDeliveredNotificationsById({ ids }).catch(() => {});
}

// (Re)schedule the reminders for an open workout, counting from now.
// autoFinishAt: when the server finishes it (null for older workouts: no reminders).
export function scheduleWorkoutReminders({ sessionId, dayId, dayName, exercises, autoFinishAt }) {
  if (!isNative || !autoFinishAt) return Promise.resolve();
  return inTurn(async () => {
    if (ended.has(String(sessionId))) return;
    await setup();
    if (!(await allowed()) || ended.has(String(sessionId))) return;
    await clear(sessionId);

    const name = dayName || 'Your workout';
    const finishAt = Date.parse(autoFinishAt);
    const now = Date.now();
    const left = (exercises || []).filter(e => !e.completed);
    const extra = { sessionId, dayId, dayName: name };
    const [id1, , idDone] = idsFor(sessionId);
    const list = [];

    for (let k = 0; k < REMINDERS; k++) {
      const at = now + (k + 1) * REMIND_EVERY_MS;
      if (at >= finishAt - 60 * 1000) break;       // the "finished" notice covers it
      const base = { id: id1 + k, channelId: CHANNEL, extra, schedule: { at: new Date(at), allowWhileIdle: true } };
      list.push(left.length <= 1 ? {
        ...base,
        actionTypeId: FINISH_TYPE,
        title: `Finish ${name}?`,
        body: left.length
          ? `1 lift left: ${left[0].exercise_name}. "Finish workout" ticks it and saves the workout.`
          : 'Every lift is ticked. "Finish workout" saves it.',
      } : {
        ...base,
        title: `${name} isn't finished`,
        body: `${left.length} lifts left. It finishes by itself at ${clock(finishAt)}.`,
      });
    }
    if (finishAt > now) {
      list.push({
        id: idDone, channelId: CHANNEL, extra, schedule: { at: new Date(finishAt), allowWhileIdle: true },
        title: `${name} finished`,
        body: 'It was left running for 2 hours, so it was saved as it was.',
      });
    }
    if (list.length) await LocalNotifications.schedule({ notifications: list });
  });
}

// The workout is finished (or gone): drop its reminders, including ones showing.
export function cancelWorkoutReminders(sessionId) {
  if (!isNative || !sessionId) return Promise.resolve();
  ended.add(String(sessionId));
  return inTurn(() => clear(sessionId));
}

// Taps on the reminders. "Finish workout" finishes it on the server, then tells
// any open workout screen (event 'forge:workout-finished'); a plain tap opens it.
// onOpen({ dayId, sessionId }), onMessage(text). Returns a function that stops listening.
export function listenForReminders({ onOpen, onMessage }) {
  if (!isNative) return () => {};
  const handle = LocalNotifications.addListener('localNotificationActionPerformed', async ({ actionId, notification }) => {
    const { sessionId, dayId, dayName = 'The workout' } = notification?.extra || {};
    if (!sessionId) return;
    if (actionId !== 'finish') { onOpen({ dayId, sessionId }); return; }
    try {
      const r = await apiFetch(`/api/sessions/${sessionId}/finish`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ max_left: 1 }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `The server said ${r.status}.`);
      await cancelWorkoutReminders(sessionId);
      window.dispatchEvent(new CustomEvent('forge:workout-finished', { detail: { sessionId } }));
      onMessage(data.already_finished ? `${dayName} was already finished.` : `${dayName} saved as finished.`);
    } catch (e) {
      onMessage(`Couldn't finish ${dayName}: ${e.message}`);
      onOpen({ dayId, sessionId });
    }
  });
  return () => { handle.then(h => h.remove()).catch(() => {}); };
}

// ── Rest timer ───────────────────────────────────────────────────────────────
// The end of a rest buzzes through a notification, so it works with the phone
// asleep in a pocket. Only one rest runs at a time (a new one replaces it).
export function scheduleRestEnd({ at, title = 'Rest over', body = '' }) {
  if (!isNative) return Promise.resolve();
  return inTurn(async () => {
    await setup();
    if (!(await allowed())) return;
    await clearRest();
    await LocalNotifications.schedule({ notifications: [{
      id: REST_ID, channelId: REST_CHANNEL, title, body,
      schedule: { at: new Date(at), allowWhileIdle: true },
    }] });
  });
}

async function clearRest() {
  await LocalNotifications.cancel({ notifications: [{ id: REST_ID }] }).catch(() => {});
  await LocalNotifications.removeDeliveredNotificationsById({ ids: [REST_ID] }).catch(() => {});
}

export function cancelRestEnd() {
  if (!isNative) return Promise.resolve();
  return inTurn(clearRest);
}

// ── Cardio stages ────────────────────────────────────────────────────────────
// A running cardio timer buzzes at each stage change and at the end.
// items: [{ k, at (ms), title, body }], k as in cardioId. Replaces any it had.
export function scheduleCardioStages({ timerId, items }) {
  if (!isNative || !timerId) return Promise.resolve();
  return inTurn(async () => {
    await setup();
    if (!(await allowed())) return;
    await clearCardio(timerId);
    const now = Date.now();
    const list = items.filter(it => it.k >= 0 && it.k < 20 && it.at > now + 500).map(it => ({
      id: cardioId(timerId, it.k), channelId: CARDIO_CHANNEL, title: it.title, body: it.body,
      schedule: { at: new Date(it.at), allowWhileIdle: true },
    }));
    if (list.length) await LocalNotifications.schedule({ notifications: list });
  });
}

async function clearCardio(timerId) {
  const ids = Array.from({ length: 20 }, (_, k) => cardioId(timerId, k));
  await LocalNotifications.cancel({ notifications: ids.map(id => ({ id })) }).catch(() => {});
  await LocalNotifications.removeDeliveredNotificationsById({ ids }).catch(() => {});
}

// The timer was paused or reset, or its exercise ticked or the workout ended
export function cancelCardioStages(timerId) {
  if (!isNative || !timerId) return Promise.resolve();
  return inTurn(() => clearCardio(timerId));
}
