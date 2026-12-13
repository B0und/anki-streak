import { View, Text, windowSize } from 'nsh';
import { Input } from 'nsh/base';
import { Icon } from './art';
import { Button, Card, Label, Portrait, row } from './ui';
import {
  state,
  change,
  back,
  go,
  applyGoals,
  targets,
  defaults,
  local,
  t,
  character,
  colors as c,
} from './store';
import type { Goals } from './state';

export const goalsTitle = () => local('Daily goals', 'Цели на день');
const label = (id: keyof Goals) =>
  id === 'reviewTarget' ? local('Reviews', 'Повторения') : local('New cards', 'Новые карты');
const fields = ['reviewTarget', 'newTarget'] as const;
const compact = () =>
  windowSize().width < 370 || targets().reviewTarget.length + targets().newTarget.length > 6;
export function GoalsCard() {
  return (
    <View
      role="button"
      accessibilityLabel={
        goalsTitle() +
        ', ' +
        label('reviewTarget') +
        ' ' +
        targets().reviewTarget +
        ', ' +
        label('newTarget') +
        ' ' +
        targets().newTarget
      }
      onPress={() => go('goals')}
      activeStyle={{ opacity: 0.8 }}
      style={{
        backgroundColor: c().hero,
        borderRadius: 20,
        overflow: 'hidden',
        minHeight: 137,
        justifyContent: 'center',
        paddingLeft: compact() ? 12 : 18,
        paddingVertical: 15,
        gap: 13,
      }}
    >
      <Portrait
        drawable={character()[state().activity.today ? 'happy' : 'waiting']}
        style={{ position: 'absolute', bottom: 0, right: 0, width: compact() ? '31%' : '45%', height: 130 }}
      />
      <View style={row}>
        <Text style={{ fontWeight: '700', fontSize: 17, color: c().text }}>{goalsTitle()}</Text>
        <Icon name="pencil" size={16} color={c().accent} />
      </View>
      <View style={{ ...row, gap: compact() ? 10 : 18 }}>
        <Each of={fields} key={(id) => id}>
          {(id) => (
            <View
              style={{
                gap: 3,
                borderLeftWidth: id() === 'newTarget' ? 1 : 0,
                borderLeftColor: c().line,
                paddingLeft: id() === 'newTarget' ? (compact() ? 10 : 16) : 0,
              }}
            >
              <Text style={{ fontSize: compact() ? 26 : 33, fontWeight: '700', color: c().accent }}>
                {targets()[id()]}
              </Text>
              <Text style={{ fontSize: compact() ? 11 : 13, color: c().text }}>{label(id())}</Text>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
const draft = () => state().goals || targets();
const valid = (value: string) => /^[1-9]\d{0,3}$/.test(value);
function Field(p: { id: keyof Goals }) {
  const value = () => draft()[p.id];
  const count = () => (p.id === 'reviewTarget' ? state().activity.today : state().activity.newToday);
  function edit(value: string) {
    change({ goals: { ...draft(), [p.id]: value.replaceAll(/[^0-9]/g, '').slice(0, 4) } });
  }
  return (
    <Card title={label(p.id)}>
      <View style={row}>
        <Button label="−" disabled={Number(value()) <= 1} tap={() => edit(String(Number(value()) - 1))} />
        <Input
          accessibilityLabel={label(p.id)}
          keyboardType="number-pad"
          selectTextOnFocus
          maxLength={4}
          value={value()}
          onChange={({ value }) => edit(value)}
          style={{
            flex: 1,
            minHeight: 52,
            fontSize: 26,
            textAlign: 'center',
            fontWeight: '700',
            color: c().text,
            backgroundColor: c().subtle,
            borderRadius: 12,
          }}
        />
        <Button label="+" disabled={Number(value()) >= 9999} tap={() => edit(String(Number(value()) + 1))} />
      </View>
      <View style={{ ...row, gap: 6 }}>
        <Each of={p.id === 'reviewTarget' ? ['10', '20', '30', '50'] : ['3', '5', '10', '15']} key={(n) => n}>
          {(n) => (
            <View
              role="button"
              accessibilityLabel={label(p.id) + ' ' + n()}
              activeStyle={{ opacity: 0.7 }}
              onPress={() => edit(n())}
              style={{
                flex: 1,
                minHeight: 44,
                backgroundColor: n() === value() ? c().accent : c().subtle,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontWeight: '600', color: n() === value() ? c().onAccent : c().accent }}>
                {n()}
              </Text>
            </View>
          )}
        </Each>
      </View>
      <If when={!valid(value())}>
        <Label value={local('Enter a number from 1 to 9999', 'Введите число от 1 до 9999')} />
      </If>
      <If when={valid(value()) && state().activity.kind === 'ready'}>
        <Label value={t('today') + ' · ' + (count() || 0) + ' / ' + value()} />
        <View style={{ height: 5, borderRadius: 3, backgroundColor: c().subtle }}>
          <View
            style={{
              height: 5,
              borderRadius: 3,
              backgroundColor: c().accent,
              width: `${Math.min(1, (count() || 0) / Number(value())) * 100}%`,
            }}
          />
        </View>
      </If>
    </Card>
  );
}
export function GoalEditor() {
  return (
    <If
      when={state().discardTo}
      else={
        <View style={{ gap: 12 }}>
          <Field id="reviewTarget" />
          <Field id="newTarget" />
          <Button
            label={local('Save goals', 'Сохранить цели')}
            primary
            disabled={
              !fields.every((id) => valid(draft()[id])) || fields.every((id) => draft()[id] === targets()[id])
            }
            tap={() => applyGoals(draft())}
          />
          <View style={row}>
            <View style={{ flex: 1 }}>
              <Button label={t('cancel')} tap={back} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={local('Defaults', 'Сбросить')} tap={() => change({ goals: defaults })} />
            </View>
          </View>
        </View>
      }
    >
      <Card title={local('Discard changes?', 'Отменить изменения?')}>
        <Button primary label={local('Keep editing', 'Продолжить')} tap={back} />
        <Button
          label={local('Discard', 'Отменить изменения')}
          tap={() => {
            change({ goals: undefined });
            go(state().discardTo || 'settings');
          }}
        />
      </Card>
    </If>
  );
}
export function GoalNotice() {
  return (
    <View style={{ ...row, paddingHorizontal: 18, paddingVertical: 6, backgroundColor: c().surface }}>
      <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: c().text }}>
        {local('Goals saved', 'Цели сохранены')}
      </Text>
      <Button
        label={local('Undo', 'Отменить')}
        tap={() => {
          const old = state().undo;
          if (old) applyGoals(old, true);
        }}
      />
    </View>
  );
}
