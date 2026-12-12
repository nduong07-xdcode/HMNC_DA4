#!/usr/bin/env bash
# Run the gateway on Render's public port and the model APIs on loopback.
set -eu
pids=()

stop_children() {
    trap - EXIT TERM INT
    for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
    wait || true
}
trap stop_children EXIT
trap 'exit 0' TERM INT

if [[ -z "${MODEL_COLLABORATIVE_URL:-}" ]]; then
    export MODEL_COLLABORATIVE_URL=http://127.0.0.1:18011
    python -m uvicorn models.collaborative.api:app --host 127.0.0.1 --port 18011 &
    pids+=("$!")
fi
if [[ -z "${MODEL_CONTENT_URL:-}" ]]; then
    export MODEL_CONTENT_URL=http://127.0.0.1:18012
    python -m uvicorn models.content.api:app --host 127.0.0.1 --port 18012 &
    pids+=("$!")
fi
python -m uvicorn backend.api:app --host 0.0.0.0 --port "${PORT:?PORT must be set}" &
pids+=("$!")
wait -n
# Render should restart the service if any managed child exits unexpectedly.
exit 1
