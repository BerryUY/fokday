import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { ListRow, Loading, Screen } from '@/components/ui/layout';
import { Button, Card, Divider, T, Toggle } from '@/components/ui/primitives';
import { formatRelative, formatTime, toDateKey } from '@/lib/dates';
import type { ChannelKey } from '@/notifications/channels';
import { enableExactReminders, enableNotifications, reminderStatus, sendTestReminder } from '@/notifications/schedule';
import { getMutedKinds, saveMutedKinds } from '@/notifications/state';
import { useDb, useMutation, useQuery } from '@/state/db';
import { useToast } from '@/state/toast';
import { space } from '@/theme/tokens';

const KINDS: { key: ChannelKey; label: string; hint: string }[] = [
  { key: 'streak', label: 'Tu racha', hint: 'Avisos antes de que se corte' },
  { key: 'meals', label: 'Comidas', hint: 'A las horas en que solés comer' },
  { key: 'workout', label: 'Entrenamiento', hint: 'Los días de gym' },
  { key: 'water', label: 'Agua', hint: 'Si seguís el agua' },
  { key: 'other', label: 'Otros', hint: 'Creatina, tareas y peso' },
];

const when = (d: Date) => `${formatRelative(toDateKey(d))} a las ${formatTime(d.toISOString())}`;

/** What Foki reminds you about, and whether the phone lets the reminders arrive. */
export default function NotificationsScreen() {
  const run = useMutation();
  const { data: off } = useQuery((db) => getMutedKinds(db), []);
  if (!off) return <Screen title="Notificaciones"><Loading variant="list" /></Screen>;

  const toggle = (k: ChannelKey, on: boolean) => run((db) => saveMutedKinds(db, on ? off.filter((x) => x !== k) : [...off, k]), { silent: true });

  return (
    <Screen title="Notificaciones">
      <ReminderHealth />
      <T variant="label" tone="dim" style={{ marginBottom: space.sm, marginLeft: space.xs }}>Sobre qué te avisa Foki</T>
      <Card padded={false} style={{ paddingVertical: space.xs }}>
        {KINDS.map((k, i) => (
          <View key={k.key}>
            {i > 0 ? <Divider style={{ marginLeft: space.lg }} /> : null}
            <ListRow title={k.label} subtitle={k.hint} right={<Toggle value={!off.includes(k.key)} onValueChange={(v) => void toggle(k.key, v)} accessibilityLabel={k.label} />} />
          </View>
        ))}
      </Card>
    </Screen>
  );
}

/** Whether reminders can really arrive with the app closed, with a fix for each thing that's off. */
function ReminderHealth() {
  const db = useDb();
  const toast = useToast();
  const { data: status, reload } = useQuery((d) => reminderStatus(d), []);
  const [busy, setBusy] = useState<'notif' | 'exact' | 'test' | null>(null);

  // Coming back from the system settings doesn't refocus the screen, so listen to the app instead.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && reload());
    return () => sub.remove();
  }, [reload]);

  if (!status) return null;
  if (!status.supported) {
    return (
      <Card style={{ marginBottom: space.xl }}>
        <T variant="caption" tone="dim">Los avisos se programan en el teléfono. En esta vista previa no se envían.</T>
      </Card>
    );
  }

  const act = async (kind: 'notif' | 'exact', fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } catch {
      toast.show('No pudimos cambiarlo. Probá desde los ajustes del teléfono.', 'error');
    }
    setBusy(null);
    reload();
  };

  const test = async () => {
    setBusy('test');
    try {
      const at = await sendTestReminder(2);
      toast.show(`Te llega a las ${formatTime(at.toISOString())}. Podés cerrar la app.`);
    } catch {
      toast.show('No pudimos programar el aviso de prueba.', 'error');
    }
    setBusy(null);
  };

  const on = status.permission === 'granted';
  return (
    <View style={{ marginBottom: space.xl }}>
      <T variant="label" tone="dim" style={{ marginBottom: space.sm, marginLeft: space.xs }}>Estado de los avisos</T>
      <Card padded={false} style={{ paddingVertical: space.xs }}>
        <ListRow
          icon={on ? 'bell' : 'bell-off'}
          iconTone={on ? 'accent' : 'danger'}
          title={on ? 'Notificaciones activadas' : 'Notificaciones desactivadas'}
          subtitle={on ? 'Foki te puede escribir aunque la app esté cerrada' : 'Sin esto no te llega ningún aviso'}
          action={on ? undefined : <Button label="Activar" size="sm" loading={busy === 'notif'} onPress={() => void act('notif', () => enableNotifications(db))} />}
        />
        {on ? (
          <>
            <Divider style={{ marginLeft: space.lg }} />
            <ListRow
              icon="clock"
              iconTone={status.exact ? 'accent' : 'muted'}
              title={status.exact ? 'Llegan a la hora justa' : 'Pueden llegar un poco tarde'}
              subtitle={status.exact ? 'Alarmas y recordatorios: permitido' : 'Permití "Alarmas y recordatorios" para que lleguen al minuto'}
              action={status.exact ? undefined : <Button label="Permitir" size="sm" variant="secondary" loading={busy === 'exact'} onPress={() => void act('exact', () => enableExactReminders(db))} />}
            />
            <Divider style={{ marginLeft: space.lg }} />
            <ListRow
              icon="calendar"
              title={status.scheduled > 0 ? `${status.scheduled} avisos programados` : 'Ningún aviso programado'}
              subtitle={status.error ? `Algo falló: ${status.error}` : status.next ? `El próximo: ${when(status.next)}` : 'Se programan al abrir la app'}
            />
          </>
        ) : null}
      </Card>
      {on ? <Button label="Mandarme un aviso de prueba en 2 minutos" icon="send" variant="secondary" loading={busy === 'test'} onPress={() => void test()} style={{ marginTop: space.md }} full /> : null}
    </View>
  );
}
