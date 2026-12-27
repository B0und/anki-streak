import { View, Text } from 'nsh';
import { msg } from '@lingui/core/runtime-macro';
import { Button, Card, IconBadge, Label, StatusCard } from './ui';
import {
  state,
  socialMessage,
  t,
  friends,
  go,
  copyText,
  agentView,
  agentAction,
} from './store';

const mcpUrl = 'https://192.145.45.73/mcp';
const active = () => ['connecting', 'waiting', 'approval', 'ready'].includes(agentView().status);

export function agentSummary() {
  switch (agentView().status) {
    case 'connecting': return t(msg`Connecting…`);
    case 'waiting': return t(msg`Waiting for agent`);
    case 'approval': return t(msg`Approval needed`);
    case 'ready': return t(msg`Session active`);
    case 'disconnected': return t(msg`Session ended`);
    case 'off': return t(msg`Off`);
    default: return t(msg`Off`);
  }
}

function title() {
  switch (agentView().status) {
    case 'connecting': return t(msg`Connecting…`);
    case 'waiting': return t(msg`Waiting for your agent`);
    case 'approval': return t(msg`Approval required`);
    case 'ready': return t(msg`Session active`);
    case 'disconnected': return t(msg`Session ended`);
    case 'off': return t(msg`Agent mode is off`);
    default: return t(msg`Agent mode is off`);
  }
}

function detail() {
  switch (agentView().status) {
    case 'off':
      return t(msg`Turn it on, then ask your agent to make a change. Nothing is shared until you turn it on.`);
    case 'connecting':
      return t(msg`Keep Anki Streak open while the session starts.`);
    case 'waiting':
      if (agentView().reason === 'paired') {
        return t(msg`Code accepted. Ask your agent to connect, then approve its request here.`);
      }
      if (agentView().reason === 'expired') {
        return t(msg`Code expired. Linked agents can still connect. End the session and enable Agent mode again for a new code.`);
      }
      return t(msg`The session is open on this device. Your agent can ask for one change at a time.`);
    case 'approval':
      return t(msg`A client is waiting for your decision.`);
    case 'ready':
      return t(msg`Changes from your agent apply to the widget right away.`);
    case 'disconnected':
      if (agentView().reason === 'conflict') {
        return t(msg`Another session is open on this account. End it on the other device and try again.`);
      }
      return t(msg`The session is closed. Turn agent mode on again to reconnect.`);
    default:
      return t(msg`Turn it on, then ask your agent to make a change. Nothing is shared until you turn it on.`);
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

function Status() {
  return (
    <StatusCard
      icon={statusIcon()}
      active={agentView().status !== 'off' && agentView().status !== 'disconnected'}
      tone={agentView().status === 'ready' ? 'primary' : agentView().status === 'approval' || agentView().status === 'waiting' ? 'accent' : 'muted'}
      title={title()}
      detail={detail()}
    >
      <If when={agentView().client && agentView().status !== 'off'}>
        <Text class="text-sm text-muted-foreground">{t(msg`Client: ${{ client: agentView().client }}`)}</Text>
      </If>
    </StatusCard>
  );
}

function Approval() {
  return (
    <Card title={t(msg`Approve this agent?`)}>
      <View class="flex-row items-center gap-3">
        <IconBadge icon="globe-2" tone="accent" shape="circle" size="md" iconSize={20} />
        <View class="flex-1 gap-1">
          <Text class="text-base font-bold text-card-foreground">
            {agentView().client || t(msg`Unknown client`)}
          </Text>
          <Label value={t(msg`Can change your widget, import images and preview your saved portraits with sample statistics.`)} />
        </View>
      </View>
      <Label
        value={t(msg`Approve only if you started this request in your agent. Denying ends the session.`)}
      />
      <View class="flex-row gap-2.5">
        <View class="flex-1">
          <Button label={t(msg`Deny`)} tap={() => agentAction('deny')} />
        </View>
        <View class="flex-1">
          <Button primary icon="circle-check" label={t(msg`Approve`)} tap={() => agentAction('approve')} />
        </View>
      </View>
    </Card>
  );
}

function Code() {
  return (
    <Card title={t(msg`One-time code`)}>
      <Text class="text-center text-2xl font-bold tracking-wider text-card-foreground">
        {agentView().code}
      </Text>
      <Button label={t(msg`Copy code`)} tap={() => copyText(agentView().code)} />
      <Label
        value={t(msg`Enter this code only on https://192.145.45.73 within five minutes. Never paste it into chat. To get a new code, end the session and enable Agent mode again.`)}
      />
    </Card>
  );
}

function Connection() {
  return (
    <Card title={t(msg`MCP server URL`)}>
      <Text class="text-base tracking-wide text-card-foreground">{mcpUrl}</Text>
      <Button label={t(msg`Copy URL`)} tap={() => copyText(mcpUrl)} />
      <Label
        value={t(msg`Add this URL to your desktop MCP client. Follow its sign-in link on your computer and keep this screen open.`)}
      />
    </Card>
  );
}

function Access() {
  return (
    <Card title={t(msg`Access in this session`)}>
      <View class="flex-row items-center gap-3">
        <IconBadge icon="palette" tone="accent" shape="circle" size="sm" iconSize={19} />
        <Text class="flex-1 text-base text-card-foreground">
          {t(msg`Characters, portrait imports and sample previews`)}
        </Text>
      </View>
      <View class="flex-row items-center gap-3">
        <IconBadge icon="layout-panel-top" tone="accent" shape="circle" size="sm" iconSize={19} />
        <Text class="flex-1 text-base text-card-foreground">
          {t(msg`Background transparency`)}
        </Text>
      </View>
      <View class="flex-row items-center gap-3">
        <IconBadge icon="lock" tone="muted" shape="circle" size="sm" iconSize={19} />
        <Text class="flex-1 text-base text-muted-foreground">
          {t(msg`Study history, friends and account settings stay private.`)}
        </Text>
      </View>
    </Card>
  );
}

function Recent() {
  return (
    <Card title={t(msg`Recent activity`)}>
      <Text class="text-sm leading-5 text-card-foreground">{agentView().recent}</Text>
    </Card>
  );
}


function SignIn() {
  return (
    <Card title={t(msg`Sign in to use Agent mode`)}>
      <Label
        value={t(msg`Agent mode uses the same account as Friends. Sign in with Google, then return here.`)}
      />
      <Button
        primary
        label={t(msg`Sign in with Google`)}
        busyLabel={state().busy ? t(msg`Signing in…`) : undefined}
        tap={() => void friends('signin')}
      />
      <Button label={t(msg`Open Friends`)} tap={() => go('friends')} />
      <If when={socialMessage()}>
        <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-card-foreground">
          {socialMessage()}
        </Text>
      </If>
    </Card>
  );
}

export function Agent() {
  return (
    <View class="gap-3.5 pt-1.5">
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
            size="large"
            label={t(msg`Enable agent mode`)}
            tap={() => agentAction('start')}
          />
        }>
          <Button label={t(msg`End session`)} tap={() => agentAction('stop')} />
        </If>
        <Connection />
        <Access />
        <If when={agentView().recent}>
          <Recent />
        </If>
        <Label
          value={t(msg`The session ends when you leave the app, sign out, lose the connection, or after 15 minutes without activity. Agent mode starts off whenever Anki Streak opens.`)}
        />
        <If when={socialMessage()}>
          <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-card-foreground">
            {socialMessage()}
          </Text>
        </If>
      </If>
    </View>
  );
}
