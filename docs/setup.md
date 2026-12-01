# Local setup

Run commands from the checkout containing `studio.py`. Python 3.11 is the tested version for the full stack. The personal server uses the standard-library `audioop` module available in that version.

| Install | When needed |
| --- | --- |
| Python 3.11 and a recent Firefox or Chromium browser | Editor, local projects and WAV export |
| `requirements.txt` | CPU Bengali speech |
| `requirements-piper.txt` and Bengali Piper model | Optional neural preset |
| `requirements-personal.txt`, model weights, microphone and Node on PATH | Apple Silicon personal voice and whole-script jobs |
| LAME executable on PATH | Optional MP3 export |
| FFmpeg and macOS Google Chrome | Optional synthetic microphone enrollment test |
| Node and `requirements-dev.txt` with Chromium | Development and browser regression tests |

## Start the editor

On macOS or Linux:

```sh
python3.11 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
python3.11 studio.py
```

On Windows PowerShell:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
py -3.11 studio.py
```

Use the address printed in the terminal, normally `http://127.0.0.1:8766/`. Leave the terminal open and use Ctrl+C to stop the server. On macOS the included **Start personal studio.command** also runs the launcher. It detects an installed personal engine automatically. For a preview that only uses demo tones, skip the virtual environment and dependency installation in a fresh checkout.

## Confirm the installation

Choose **Full script → Script voice**. The Bengali CPU presets appear after the startup speech probe succeeds. Generate “আজ একটা নতুন রিল বানাব। এবার শুনি।” and click **Play full script**. Edit the second line, generate that line again, then choose **Export → Single mix → WAV**. Two numbered clips and one mixed WAV are available through the local server. Follow the [voice guide](voices.md) for neural or personal narration.

## Common setup issues

- **Only Demo tone appears.** Run `.venv/bin/python tests/worker_checks.py` (use the Windows environment's Python on Windows). Check that pip installed the loader for your Python and architecture, then restart the server. A previously running server keeps its original voice list.
- **The port is occupied.** Stop the old process in its terminal, or run `python3 studio.py --preset --port 8770`. Each browser origin, including its port, has its own project.
- **MP3 is disabled.** Install LAME (on macOS, `brew install lame`), confirm `lame --version` in the launching terminal, then restart and reload. WAV needs no external encoder.
- **The enrollment page or personal voice is unavailable.** Follow [personal voice setup](voices.md). Start the personal server, enable microphone access for localhost, and use the browser profile in which you enrolled.
- **The reference preview reports a missing worker dependency after updating.** In the checkout, run `.own-venv/bin/python -m pip install -r requirements-personal.txt` and restart the personal server.
- **A project appears empty.** Open the same browser profile, hostname and port. Private browsing uses separate storage. Download important finished mixes before clearing site data.

## Test a checkout

Install the CPU speech dependency first. Then run:

```sh
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m playwright install chromium
node tests/split.cjs
.venv/bin/python tests/worker_checks.py
.venv/bin/python tests/test_spoken_forms.py
.venv/bin/python tests/workflow.py
.venv/bin/python tests/arranger.py
.venv/bin/python tests/writing.py
.venv/bin/python tests/opening.py
.venv/bin/python tests/theme.py
```

Browser tests use isolated profiles and ephemeral loopback ports. Set `CHROMIUM_PATH` to use an existing Chromium or Chrome binary, and `SHOR_TEST_PYTHON` if the test driver and speech worker use different Python environments. Optional personal-stack tests are described in the [voice guide](voices.md).
