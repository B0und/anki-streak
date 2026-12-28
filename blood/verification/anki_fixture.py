#!/usr/bin/env python3
"""Isolated AnkiConnect v6 HTTP fixture for Blood desktop app verification.

Serves only on 127.0.0.1 and returns deterministic findCards results derived
from the requested query. This is a test double at the HTTP boundary, not a
replacement for the real AnkiConnect integration.
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

STATE_PATH = sys.argv[1] if len(sys.argv) > 1 else "/tmp/opencode/anki-fixture-state.json"
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 18765
LOG_PATH = sys.argv[3] if len(sys.argv) > 3 else ""


def load_state():
    with open(STATE_PATH, encoding="utf-8") as f:
        return json.load(f)


def find_count(query, state):
    if query.startswith("prop:rated=-"):
        n = int(query.split("=", 1)[1].lstrip("-"))
        return state["history"].get(str(n), 0)
    if query == "prop:rated=0":
        return state["today"]
    if query.startswith("prop:rated=0 "):
        return state["includedToday"]
    if query == "introduced:1":
        return state["newToday"]
    if query == "introduced:31 -introduced:1":
        return state["introduced"]
    if query.startswith("is:due -is:suspended -is:buried"):
        return state["dueReviews"]
    raise ValueError(f"unknown query: {query}")


def handle_action(req, state):
    action = req.get("action")
    params = req.get("params") or {}
    if action == "getActiveProfile":
        return state["profile"]
    if action == "deckNamesAndIds":
        return state["decks"]
    if action == "getMediaDirPath":
        return state["mediaDir"]
    if action == "findCards":
        count = find_count(params.get("query", ""), state)
        return list(range(1, count + 1))
    raise ValueError(f"unknown action: {action}")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        req = json.loads(body)
        state = load_state()
        if LOG_PATH:
            with open(LOG_PATH, "a", encoding="utf-8") as f:
                f.write(json.dumps(req, separators=(",", ":")) + "\n")
        try:
            if req.get("action") == "multi":
                result = [{"result": handle_action(a, state), "error": None} for a in req["params"]["actions"]]
            else:
                result = handle_action(req, state)
            reply = {"result": result, "error": None}
            status = 200
        except Exception as exc:  # noqa: BLE001
            reply = {"result": None, "error": str(exc)}
            status = 200
        data = json.dumps(reply, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    if PORT == 0:
        print(server.server_port, flush=True)
    server.serve_forever()
