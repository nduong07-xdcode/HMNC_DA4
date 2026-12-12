"""Run the four independent MovieMatch services locally until Ctrl+C."""
import argparse
import os
import socket
import subprocess
import sys
import time
from contextlib import ExitStack
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SERVICES = {
    8011: ["uvicorn", "models.collaborative.api:app", "--port", "8011"],
    8012: ["uvicorn", "models.content.api:app", "--port", "8012"],
    8000: ["uvicorn", "backend.api:app", "--port", "8000"],
    5173: ["http.server", "5173", "--bind", "127.0.0.1", "--directory", "frontend/public"],
}


def stop(process):
    if process.poll() is None:
        if os.name == "nt":
            # Windows venv's launcher creates a child interpreter for the actual server.
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        else:
            process.terminate()
        process.wait(timeout=10)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stop", action="store_true", help="Stop the local demo started from this directory")
    args = parser.parse_args()
    run_dir = ROOT / ".run"
    run_dir.mkdir(exist_ok=True)
    owner = run_dir / "serve.pid"
    if args.stop:
        if not owner.exists():
            sys.exit("No active local demo recorded.")
        pid = int(owner.read_text())
        (run_dir / f"stop-{pid}").touch()
        sys.exit(0)
    for port in SERVICES:
        with socket.socket() as probe:
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                sys.exit(f"Port {port} is already in use. Check the running service.")
    try:
        with ExitStack() as stack:
            owner.write_text(str(os.getpid()))
            stop_request = run_dir / f"stop-{os.getpid()}"
            stop_request.unlink(missing_ok=True)
            stack.callback(owner.unlink, missing_ok=True)
            stack.callback(stop_request.unlink, missing_ok=True)
            children = []
            for port, args in SERVICES.items():
                child = subprocess.Popen([sys.executable, "-m", *args], cwd=ROOT)
                stack.callback(stop, child)
                children.append((port, child))
            print("MovieMatch: http://127.0.0.1:5173  |  Ctrl+C to stop", flush=True)
            while children and not stop_request.exists():
                for port, child in children.copy():
                    if child.poll() is not None:
                        print(f"Service on port {port} exited with code {child.returncode}", flush=True)
                        children.remove((port, child))
                time.sleep(0.5)
    except KeyboardInterrupt:
        pass
