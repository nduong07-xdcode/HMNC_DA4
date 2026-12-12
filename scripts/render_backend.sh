#!/usr/bin/env bash
# Only the gateway needs a TCP port on Render.
set -eu
pids=()
socket_dir=$(mktemp -d)

stop_children() {
    trap - EXIT TERM INT
    for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
    wait || true
    rm -f -- "$socket_dir/collaborative.sock" "$socket_dir/content.sock"
    rmdir -- "$socket_dir"
}
trap stop_children EXIT
trap 'exit 0' TERM INT

if [[ -z "${MODEL_COLLABORATIVE_URL:-}" ]]; then
    export MODEL_COLLABORATIVE_SOCKET="$socket_dir/collaborative.sock"
    python -m uvicorn models.collaborative.api:app --uds "$MODEL_COLLABORATIVE_SOCKET" &
    pids+=("$!")
fi
if [[ -z "${MODEL_CONTENT_URL:-}" ]]; then
    export MODEL_CONTENT_SOCKET="$socket_dir/content.sock"
    python -m uvicorn models.content.api:app --uds "$MODEL_CONTENT_SOCKET" &
    pids+=("$!")
fi
python -m uvicorn backend.api:app --host 0.0.0.0 --port "${PORT:?PORT must be set}" &
pids+=("$!")
wait -n
# Render should restart the service if any managed child exits unexpectedly.
exit 1
