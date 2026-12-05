"""Start the local editor, reusing this checkout's virtual environment if present."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--preset", action="store_true", help="Start only the preset editor")
    parser.add_argument("--setup-voices", action="store_true", help="Install the Bengali narrators before opening the studio")
    parser.add_argument("--setup-bangladesh", action="store_true", help="Install the optional Bangladesh Bangla voice pack")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("Use a port between 0 and 65535.")
    if args.setup_voices or args.setup_bangladesh:
        from setup_voices import install
        try:
            install()
            if args.setup_bangladesh:
                from setup_voices import install_bangladesh
                install_bangladesh()
        except (OSError, ValueError, subprocess.CalledProcessError) as error:
            parser.exit(1, f"Voice setup could not finish. {error}\n")
    python = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    python = str(python if python.is_file() else sys.executable)
    # Port zero asks the OS for an isolated new instance (useful for tests).
    if args.port:
        url = f"http://127.0.0.1:{args.port}"
        try:
            with urlopen(url + "/api/voices", timeout=1) as response:
                info = json.load(response)
            if isinstance(info.get("voices"), list) and "engine" in info:
                print(f"Shor Studio is already running. Open {url}", flush=True)
                return 0
        except (OSError, URLError, ValueError, AttributeError):
            pass
    env = os.environ.copy()
    personal = (ROOT / ".own-venv/bin/python").is_file() and (ROOT / "models/own-omnivoice/model.safetensors").is_file()
    if personal and not args.preset:
        env["SHOR_PERSONAL_PORT"] = str(args.port)
        command = [python, "-u", str(ROOT / "personal_server.py")]
    else:
        command = [python, "-u", str(ROOT / "server.py"), "--port", str(args.port)]
    # POSIX replaces the launcher, so Ctrl+C or a supervisor stops the actual server.
    if os.name == "posix":
        os.execve(python, command, env)
    return subprocess.call(command, env=env)


if __name__ == "__main__":
    sys.exit(main())
