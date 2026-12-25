/* eslint-disable no-undef -- Maestro supplies ACTION and http. */
// Switch the loopback OTA feed without restarting the Maestro fixture server.
const modes = ['good', 'corrupt', 'apk'];
if (!modes.includes(ACTION)) throw new Error('Unknown OTA fixture mode: ' + ACTION);
const response = http.post('http://127.0.0.1:9443/__e2e/reset/' + ACTION, { body: '' });
if (!response.ok) throw new Error('Failed to switch OTA fixture to ' + ACTION);
