import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { getMeta, setMeta } from '@/backup/snapshot';
import { isOnboarded } from '@/data/settings';
import type { Db } from '@/db/types';
import type { FokiMood } from '@/domain/mood';
import { CHANNELS, type ChannelKey } from './channels';
import type { PlannedNotification } from './plan';
import { REST_ID } from './rest';
import { currentPlan } from './state';

const BRAND = '#C8F560';
const FLAME = '#FF9632';
const SOUND = 'reward.wav';

// Show reminders even while the app is open, except the rest timer: there the screen already rings.
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const show = n.request.identifier !== REST_ID;
      return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
    },
  });
}

/** The image shown next to the text: Foki's face (a drawable added by plugins/withNotificationArt). */
export const artFor = (mood: FokiMood) => `foki_${mood}`;

async function ensureChannels() {
  if (Platform.OS !== 'android') return;
  // eslint-disable-next-line import/namespace -- re-exported enum the import plugin can't follow; tsc checks it
  const importance = Notifications.AndroidImportance.HIGH;
  const channels: Record<ChannelKey, Notifications.NotificationChannelInput> = {
    streak: { name: 'Tu racha', description: 'Te avisa antes de que se corte tu racha', importance, sound: SOUND, vibrationPattern: [0, 120, 80, 120, 80, 260], lightColor: FLAME },
    meals: { name: 'Comidas', description: 'Te recuerda registrar lo que comés', importance, sound: SOUND, lightColor: BRAND },
    water: { name: 'Agua', description: 'Te recuerda tomar agua', importance, sound: SOUND, lightColor: BRAND },
    workout: { name: 'Entrenamiento', description: 'Los días de gym y el fin del descanso', importance, sound: SOUND, vibrationPattern: [0, 180, 120, 180], lightColor: BRAND },
    other: { name: 'Otros avisos', description: 'Creatina, tareas y peso', importance, sound: SOUND, lightColor: BRAND },
  };
  for (const [key, channel] of Object.entries(channels)) await Notifications.setNotificationChannelAsync(CHANNELS[key as ChannelKey], channel);
  // The channels from before Foki.
  await Notifications.deleteNotificationChannelAsync('recordatorios').catch(() => {});
  await Notifications.deleteNotificationChannelAsync('racha').catch(() => {});

  // The buttons under the notification.
  await Notifications.setNotificationCategoryAsync('meal', [
    { identifier: 'photo', buttonTitle: 'Sacar foto', options: { opensAppToForeground: true } },
    { identifier: 'scan', buttonTitle: 'Escanear', options: { opensAppToForeground: true } },
  ]);
  await Notifications.setNotificationCategoryAsync('water', [{ identifier: 'water-add', buttonTitle: 'Sumar un vaso', options: { opensAppToForeground: true } }]);
}

/**
 * Asks for permission once, right after the welcome screen (Android 13+ needs the channel
 * to exist first). Never nags again: if the person says no, the app simply doesn't remind.
 */
async function ensurePermission(db: Db): Promise<boolean> {
  await ensureChannels();
  const current = await Notifications.getPermissionsAsync();
  if (current.status === 'granted') return true;
  if ((await getMeta(db, 'notifications_asked')) === '1' || !current.canAskAgain) return false;
  await setMeta(db, 'notifications_asked', '1');
  return (await Notifications.requestPermissionsAsync()).status === 'granted';
}

const content = (p: PlannedNotification): Notifications.NotificationContentInput => ({
  title: p.title,
  body: p.body,
  color: p.channel === 'streak' ? FLAME : BRAND,
  data: { url: p.url, fokiIcon: artFor(p.mood) },
  ...(p.category ? { categoryIdentifier: p.category } : {}),
});

const stamp = (p: PlannedNotification) => `${p.at.getTime()}|${p.title}|${p.body}`;

/** The test notification from Ajustes: kept apart so rebuilding the plan never cancels it. */
const TEST_ID = 'foki-test';
const KEEP = new Set([REST_ID, TEST_ID]);

// What's scheduled right now, by id, so a change only touches what changed.
let applied: Map<string, string> | null = null;

const LAST_RUN = 'reminders_last_run';
type LastRun = { at: string; count: number; next: string | null; error: string | null };

/**
 * Brings what's scheduled in line with the current plan. Skipped for whatever didn't change.
 * Each run is written down (when, how many, the next one, or what failed), so Ajustes can show it.
 */
export async function applyReminders(db: Db, opts: { force?: boolean } = {}): Promise<void> {
  if (Platform.OS === 'web' || !(await isOnboarded(db))) return;
  try {
    await schedulePlan(db, opts);
  } catch (e) {
    applied = null; // Start clean next time.
    const run: LastRun = { at: new Date().toISOString(), count: 0, next: null, error: e instanceof Error ? e.message : String(e) };
    await setMeta(db, LAST_RUN, JSON.stringify(run)).catch(() => {});
    throw e;
  }
}

async function schedulePlan(db: Db, opts: { force?: boolean }): Promise<void> {
  if (!(await ensurePermission(db))) {
    await setMeta(db, LAST_RUN, JSON.stringify({ at: new Date().toISOString(), count: 0, next: null, error: null } satisfies LastRun));
    return;
  }
  const planned = await currentPlan(db);

  if (!applied || opts.force) {
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(existing.filter((n) => !KEEP.has(n.identifier)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
    applied = new Map();
  }

  const wanted = new Set(planned.map((p) => p.id));
  for (const id of applied.keys()) {
    if (!wanted.has(id)) {
      await Notifications.cancelScheduledNotificationAsync(id);
      applied.delete(id);
    }
  }
  for (const p of planned) {
    if (applied.get(p.id) === stamp(p)) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: p.id,
      content: content(p),
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.at, channelId: CHANNELS[p.channel] },
    });
    applied.set(p.id, stamp(p));
  }
  const next = planned.length ? new Date(Math.min(...planned.map((p) => p.at.getTime()))).toISOString() : null;
  await setMeta(db, LAST_RUN, JSON.stringify({ at: new Date().toISOString(), count: planned.length, next, error: null } satisfies LastRun));
}

export type ReminderStatus = {
  /** False on the web preview, where nothing is scheduled. */
  supported: boolean;
  permission: 'granted' | 'denied' | 'undetermined';
  /** Whether the system prompt can still be shown; if not, only the system settings can turn it on. */
  canAskAgain: boolean;
  /** Android 12+: without it, Android delivers reminders at an approximate time. */
  exact: boolean;
  /** What the phone really has scheduled right now. */
  scheduled: number;
  next: Date | null;
  error: string | null;
};

/** What Ajustes shows: whether reminders can arrive, and what's really scheduled on the phone. */
export async function reminderStatus(db: Db): Promise<ReminderStatus> {
  if (Platform.OS === 'web') return { supported: false, permission: 'undetermined', canAskAgain: false, exact: false, scheduled: 0, next: null, error: null };
  const [perm, exact, scheduled, raw] = await Promise.all([
    Notifications.getPermissionsAsync(),
    Platform.OS === 'android' ? Notifications.getExactAlarmPermissionsAsync().then((r) => r.granted).catch(() => false) : Promise.resolve(true),
    Notifications.getAllScheduledNotificationsAsync(),
    getMeta(db, LAST_RUN),
  ]);
  let last: LastRun | null = null;
  try {
    last = raw ? (JSON.parse(raw) as LastRun) : null;
  } catch {
    last = null;
  }
  const next = last?.next ? new Date(last.next) : null;
  return {
    supported: true,
    permission: perm.status === 'granted' ? 'granted' : perm.status === 'denied' ? 'denied' : 'undetermined',
    canAskAgain: perm.canAskAgain,
    exact,
    scheduled: scheduled.filter((n) => !KEEP.has(n.identifier)).length,
    next: next && next.getTime() > Date.now() ? next : null,
    error: last?.error ?? null,
  };
}

/**
 * Turns notifications on from Ajustes: the system prompt while Android still allows it, otherwise the
 * app's page in the system settings. Then reschedules everything.
 */
export async function enableNotifications(db: Db): Promise<void> {
  await ensureChannels();
  const current = await Notifications.getPermissionsAsync();
  if (current.status !== 'granted') {
    if (current.canAskAgain) await Notifications.requestPermissionsAsync();
    else await Linking.openSettings();
  }
  await applyReminders(db, { force: true });
}

/**
 * Opens Android's "Alarmas y recordatorios" page for FokDay. With it on, reminders arrive at the
 * minute; without it, Android may deliver them up to an hour late. Reschedules on return, so what's
 * already planned moves to exact alarms too.
 */
export async function enableExactReminders(db: Db): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.requestExactAlarmPermissionsAsync().catch(() => Linking.openSettings());
  await applyReminders(db, { force: true });
}

/** A real reminder a couple of minutes from now, to check that they arrive with the app closed. */
export async function sendTestReminder(minutes = 2): Promise<Date> {
  await ensureChannels();
  const when = new Date(Date.now() + minutes * 60_000);
  await Notifications.scheduleNotificationAsync({
    identifier: TEST_ID,
    content: { title: 'Soy Foki 👋', body: 'Así te van a llegar los avisos, aunque la app esté cerrada.', color: BRAND, data: { url: '/', fokiIcon: artFor('happy') } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: CHANNELS.other },
  });
  return when;
}
