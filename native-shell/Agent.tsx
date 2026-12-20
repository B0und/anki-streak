import { View, Text } from 'nsh';
import { Button, Card, Label, row } from './ui';
import { Icon } from './art';
import {
  state,
  colors as c,
  local,
  socialMessage,
  t,
  friends,
  post,
  go,
  agentView,
  agentAction,
} from './store';

const mcpUrl = 'https://192.145.45.73/mcp';
const active = () => ['connecting', 'waiting', 'approval', 'ready'].includes(agentView().status);
const client = () => agentView().client;

export function agentTitle() {
  return local('Agent mode', 'Режим агента');
}

export function agentSummary() {
  switch (agentView().status) {
    case 'connecting': return local('Connecting…', 'Подключаемся…');
    case 'waiting': return local('Waiting for agent', 'Ждём агента');
    case 'approval': return local('Approval needed', 'Нужно подтверждение');
    case 'ready': return local('Session active', 'Сеанс активен');
    case 'disconnected': return local('Session ended', 'Сеанс завершён');
    case 'off': return local('Off', 'Выкл.');
    default: return local('Off', 'Выкл.');
  }
}

function title() {
  switch (agentView().status) {
    case 'connecting': return local('Connecting…', 'Подключаемся…');
    case 'waiting': return local('Waiting for your agent', 'Ждём агента');
    case 'approval': return local('Approval required', 'Нужно подтверждение');
    case 'ready': return local('Session active', 'Сеанс активен');
    case 'disconnected': return local('Session ended', 'Сеанс завершён');
    case 'off': return local('Agent mode is off', 'Режим агента выключен');
    default: return local('Agent mode is off', 'Режим агента выключен');
  }
}

function detail() {
  switch (agentView().status) {
    case 'off':
      return local('Turn it on, then ask your agent to make a change. Nothing is shared until you turn it on.', 'Включите режим, затем попросите агента внести изменения. Пока режим выключен, ничего не передаётся.');
    case 'connecting':
      return local('Keep Anki Streak open while the session starts.', 'Держите Anki Streak открытым, пока начинается сеанс.');
    case 'waiting':
      if (agentView().reason === 'paired') {
        return local(
          'Code accepted. Ask your agent to connect, then approve its request here.',
          'Код принят. Попросите агента подключиться и подтвердите его запрос здесь.',
        );
      }
      if (agentView().reason === 'expired') {
        return local(
          'Code expired. Linked agents can still connect. End the session and enable Agent mode again for a new code.',
          'Срок действия кода истёк. Привязанные агенты могут подключаться. Для нового кода завершите сеанс и включите режим агента снова.',
        );
      }
      return local('The session is open on this phone. Your agent can ask for one change at a time.', 'Сеанс открыт на этом телефоне. Агент может попросить об одном изменении за раз.');
    case 'approval':
      return local('A client is waiting for your decision.', 'Клиент ждёт вашего решения.');
    case 'ready':
      return local('Changes from your agent apply to the widget right away.', 'Изменения агента сразу применяются к виджету.');
    case 'disconnected':
      if (agentView().reason === 'conflict') {
        return local(
          'Another session is open on this account. End it on the other phone and try again.',
          'В этом аккаунте уже открыт сеанс. Завершите его на другом телефоне и повторите попытку.',
        );
      }
      return local('The session is closed. Turn agent mode on again to reconnect.', 'Сеанс закрыт. Включите режим агента снова, чтобы подключиться.');
    default:
      return local('Turn it on, then ask your agent to make a change. Nothing is shared until you turn it on.', 'Включите режим, затем попросите агента внести изменения. Пока режим выключен, ничего не передаётся.');
  }
}

function statusIcon() {
  switch (agentView().status) {
    case 'off': return 'circle';
    case 'connecting': return 'refresh-ccw';
    case 'waiting': return 'globe-2';
    case 'approval': return 'lock';
    case 'ready': return 'circle-check';
    case 'disconnected': return 'circle';
    default: return 'circle';
  }
}

function tint() {
  if (agentView().status === 'ready') return c().onAccent;
  if (agentView().status === 'approval' || agentView().status === 'waiting') return c().accent;
  return c().muted;
}

function Status() {
  return (
    <View
      style={{
        ...row,
        gap: 12,
        padding: 15,
        borderRadius: 16,
        backgroundColor: c().surface,
        borderWidth: 1,
        borderColor: agentView().status === 'off' || agentView().status === 'disconnected' ? c().line : c().accent,
      }}
    >
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: 22,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: agentView().status === 'ready' ? c().accent : c().subtle,
        }}
      >
        <Icon name={statusIcon()} size={22} color={tint()} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text role="header" style={{ fontWeight: '700', fontSize: 17, color: c().text }}>
          {title()}
        </Text>
        <Label value={detail()} />
        <If when={client() && agentView().status !== 'off'}>
          <Text style={{ fontSize: 13, color: c().muted }}>{local('Client: ', 'Клиент: ') + client()}</Text>
        </If>
      </View>
    </View>
  );
}

function Approval() {
  return (
    <Card title={local('Approve this agent?', 'Подтвердить доступ агента?')}>
      <View style={{ ...row, gap: 12 }}>
        <View
          style={{
            width: 38,
            height: 38,
            borderRadius: 19,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: c().subtle,
          }}
        >
          <Icon name="globe-2" size={20} color={c().accent} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontWeight: '700', fontSize: 16, color: c().text }}>
            {client() || local('Unknown client', 'Неизвестный клиент')}
          </Text>
          <Label value={local('Can change your widget, import images and preview your saved portraits with sample statistics.', 'Может менять виджет, добавлять изображения и просматривать сохранённые портреты с вымышленной статистикой.')} />
        </View>
      </View>
      <Label
        value={local(
          'Approve only if you started this request in your agent. Denying ends the session.',
          'Подтвердите, только если вы сами начали этот запрос в агенте. Отказ завершит сеанс.',
        )}
      />
      <View style={row}>
        <View style={{ flex: 1 }}>
          <Button label={local('Deny', 'Отклонить')} tap={() => agentAction('deny')} />
        </View>
        <View style={{ flex: 1.4 }}>
          <Button primary icon="circle-check" label={local('Approve', 'Подтвердить')} tap={() => agentAction('approve')} />
        </View>
      </View>
    </Card>
  );
}

function Code() {
  return (
    <Card title={local('One-time code', 'Одноразовый код')}>
      <Text
        style={{
          fontSize: 22,
          fontWeight: '700',
          letterSpacing: 1,
          textAlign: 'center',
          color: c().text,
        }}
      >
        {agentView().code}
      </Text>
      <Button label={local('Copy code', 'Скопировать код')} tap={() => post('copy', agentView().code)} />
      <Label
        value={local(
          'Enter this code only on https://192.145.45.73 within five minutes. Never paste it into chat. To get a new code, end the session and enable Agent mode again.',
          'Введите код только на https://192.145.45.73 в течение пяти минут. Не отправляйте его в чат. Чтобы получить новый код, завершите сеанс и включите режим агента снова.',
        )}
      />
    </Card>
  );
}

function Connection() {
  return (
    <Card title={local('MCP server URL', 'Адрес MCP-сервера')}>
      <Text style={{ fontSize: 15, letterSpacing: 0.3, color: c().text }}>{mcpUrl}</Text>
      <Button label={local('Copy URL', 'Скопировать адрес')} tap={() => post('copy', mcpUrl)} />
      <Label
        value={local(
          'Add this URL to your desktop MCP client. Follow its sign-in link on your computer and keep this screen open.',
          'Добавьте адрес в MCP-клиент на компьютере и откройте ссылку для входа. Оставьте этот экран открытым.',
        )}
      />
    </Card>
  );
}

function Access() {
  return (
    <Card title={local('Access in this session', 'Доступ в этом сеансе')}>
      <View style={{ ...row, gap: 12 }}>
        <Icon name="palette" size={19} color={c().accent} />
        <Text style={{ flex: 1, fontSize: 15, color: c().text }}>
          {local('Characters, portrait imports and sample previews', 'Персонажи, импорт и предпросмотр')}
        </Text>
      </View>
      <View style={{ ...row, gap: 12 }}>
        <Icon name="layout-panel-top" size={19} color={c().accent} />
        <Text style={{ flex: 1, fontSize: 15, color: c().text }}>
          {local('Background transparency', 'Прозрачность фона')}
        </Text>
      </View>
      <View style={{ ...row, gap: 12 }}>
        <Icon name="lock" size={19} color={c().muted} />
        <Text style={{ flex: 1, fontSize: 15, color: c().muted }}>
          {local(
            'Study history, friends and account settings stay private.',
            'История занятий, друзья и настройки аккаунта остаются закрытыми.',
          )}
        </Text>
      </View>
    </Card>
  );
}

function Recent() {
  return (
    <Card title={local('Recent activity', 'Последние действия')}>
      <Text style={{ fontSize: 14, lineHeight: 20, color: c().text }}>{agentView().recent}</Text>
    </Card>
  );
}


function SignIn() {
  return (
    <Card title={local('Sign in to use Agent mode', 'Войдите, чтобы использовать режим агента')}>
      <Label
        value={local(
          'Agent mode uses the same account as Friends. Sign in with Google, then return here.',
          'Режим агента использует тот же аккаунт, что и «Друзья». Войдите через Google и вернитесь сюда.',
        )}
      />
      <Button
        primary
        label={t('google')}
        busyLabel={state().busy ? local('Signing in…', 'Входим…') : undefined}
        tap={() => void friends('signin')}
      />
      <Button label={local('Open Friends', 'Открыть «Друзья»')} tap={() => go('friends')} />
      <If when={socialMessage()}>
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: c().text }}>
          {socialMessage()}
        </Text>
      </If>
    </Card>
  );
}

export function Agent() {
  return (
    <View style={{ gap: 14, paddingTop: 6 }}>
      <If when={state().signedIn} else={<SignIn />}>
        <Status />
        <If when={agentView().status === 'approval'}>
          <Approval />
        </If>
        <If when={agentView().code}>
          <Code />
        </If>
        <If when={active()} else={
          <Button
            primary
            icon="play"
            minHeight={52}
            label={local('Enable agent mode', 'Включить режим агента')}
            tap={() => agentAction('start')}
          />
        }>
          <Button label={local('End session', 'Завершить сеанс')} tap={() => agentAction('stop')} />
        </If>
        <Connection />
        <Access />
        <If when={agentView().recent}>
          <Recent />
        </If>
        <Label
          value={local(
            'The session ends when you leave the app, sign out, lose the connection, or after 15 minutes without activity. Agent mode starts off whenever Anki Streak opens.',
            'Сеанс завершается при выходе из приложения, выходе из аккаунта, потере связи или после 15 минут без действий. При каждом запуске Anki Streak режим агента выключен.',
          )}
        />
        <If when={socialMessage()}>
          <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: c().text }}>
            {socialMessage()}
          </Text>
        </If>
      </If>
    </View>
  );
}
