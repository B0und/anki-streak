/* eslint-disable no-undef -- Maestro supplies ACTION, SUBJECT, http, json and output. */
// E2E Friends fixture control. Maestro runs this script on the host; the e2e app reaches
// the loopback real Friends backend through `adb reverse`.
const base = 'http://127.0.0.1:8787';

if (ACTION === 'health') {
  const response = http.get(base + '/fixture/health');
  const body = json(response.body);
  output.fixtureOk = response.ok && body.fixture === true;
} else if (['board-unavailable', 'signout-unavailable', 'lose-signout', 'lose-acceptance', 'lose-connect', 'expire-poll', 'deletion-unavailable', 'reset'].includes(ACTION)) {
  const path = ACTION === 'reset' ? '/__e2e/reset/friends' : '/fixture/' + ACTION;
  const response = http.post(base + path, { body: '' });
  if (!response.ok) throw new Error('Friends fixture failed to apply ' + ACTION);
} else if (ACTION === 'identity') {
  const response = http.post(base + '/fixture/identity', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject: SUBJECT }),
  });
  const body = json(response.body);
  output.identityOk = response.ok && body.subject === SUBJECT;
} else if (ACTION === 'invite') {
  const response = http.get(base + '/fixture/invite?subject=' + encodeURIComponent(SUBJECT));
  const body = json(response.body);
  output.inviteOk = response.ok && typeof body.code === 'string';
  output.inviteCode = typeof body.code === 'string' ? body.code : '';
} else {
  throw new Error('Unknown fixture action: ' + ACTION);
}
