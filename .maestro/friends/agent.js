/* eslint-disable no-undef -- Maestro supplies ACTION, http, json, output and maestro. */
const result = http.post('http://127.0.0.1:8787/fixture/agent?action=' + ACTION, {
  headers: { 'Content-Type': 'text/plain' },
  body: ACTION === 'pair' ? maestro.copiedText : '',
});
if (!result.ok) throw new Error('MCP request failed at ' + ACTION);
output.agentStatus = json(result.body).status;
