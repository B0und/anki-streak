import { View, Text } from 'nsh';
import { Button, Card, Choices, IconButton, Input, Label } from './ui';
import { state, change, back, go, applyGoals, targets, defaults, local, t } from './store';
import { validGoal as valid } from './generated/actor';
import type { Goals } from './state';

const label = (id: keyof Goals) =>
  id === 'reviewTarget' ? local('Reviews', 'Повторения') : local('New cards', 'Новые карты');
const fields = ['reviewTarget', 'newTarget'] as const;
const draft = () => state().goals || targets();

function Field(p: { id: keyof Goals }) {
  const value = () => draft()[p.id];
  const count = () => (p.id === 'reviewTarget' ? state().activity.today : state().activity.newToday);
  function edit(value: string) {
    change({ goals: { ...draft(), [p.id]: value.replaceAll(/[^0-9]/g, '').slice(0, 4) } });
  }
  return (
    <Card title={label(p.id)}>
      <View class="flex-row items-center gap-2.5">
        <IconButton
          label={local('Decrease', 'Уменьшить')}
          icon="minus"
          disabled={Number(value()) <= 1}
          tap={() => edit(String(Number(value()) - 1))}
        />
        <Input
          accessibilityLabel={label(p.id)}
          keyboardType="number-pad"
          selectTextOnFocus
          maxLength={4}
          value={value()}
          onChange={edit}
          variant="metric"
          class="flex-1"
        />
        <IconButton
          label={local('Increase', 'Увеличить')}
          icon="plus"
          disabled={Number(value()) >= 9999}
          tap={() => edit(String(Number(value()) + 1))}
        />
      </View>
      <Choices
        variant="filled"
        accessibilityLabel={label(p.id)}
        values={p.id === 'reviewTarget' ? ['10', '20', '30', '50'] : ['3', '5', '10', '15']}
        selected={value()}
        select={edit}
        accessibleLabel={(n) => label(p.id) + ' ' + n}
      />
      <Label
        value={valid(value()) ? t('today') + ' · ' + (count() ?? '—') + ' / ' + value()
          : local('Enter a number from 1 to 9999', 'Введите число от 1 до 9999')}
      />
      <View class="h-1.5 rounded-full bg-muted">
        <If when={valid(value()) && state().activity.kind === 'ready'}>
          <View
            class="h-1.5 rounded-full bg-primary"
            style={{ width: `${Math.min(1, (count() || 0) / Number(value())) * 100}%` }}
          />
        </If>
      </View>
    </Card>
  );
}
export function GoalEditor() {
  return (
    <If
      when={state().discardTo}
      else={
        <View class="gap-3">
          <Label
            value={local(
              'Progress, widgets and matching celebrations use these targets.',
              'Эти цели используются в заданиях, виджетах и соответствующих наградах.',
            )}
          />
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
          <View class="flex-row gap-2.5">
            <View class="flex-1">
              <Button label={t('cancel')} tap={back} />
            </View>
            <View class="flex-1">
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
    <View class="flex-row items-center gap-2.5 bg-card px-4 py-1.5">
      <Text accessibilityLiveRegion="polite" class="flex-1 text-foreground">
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
