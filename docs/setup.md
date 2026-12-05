# Local setup

Run commands from the checkout containing `studio.py`. Python 3.11 is the tested version for the full stack. The personal server uses the standard-library `audioop` module available in that version.

| Install | When needed |
| --- | --- |
| Python 3.11 and a recent Firefox or Chromium browser | Editor, local projects and WAV export |
| Piper and the Bengali model | Installed by `--setup-voices` for CPU narration |
| Personal engine and microphone | Optional private voice enrollment |
| LAME executable | Optional MP3 export |

## Launch

Run `python3.11 studio.py --setup-voices` (Windows: `py -3.11 studio.py --setup-voices`). First-time setup needs internet to install the runtime and download the model. Later, run `python3.11 studio.py` (Windows: `py -3.11 studio.py`) and open the printed address. The Mac launcher checks setup automatically.

Create a project, type “আজ একটা নতুন গল্প শুনব। এবার শুরু করি।” and choose **Generate script**. Listen with **Play full script**, then choose **Export → Single mix → WAV**.

## Common setup issues

- **Python 3.11 is missing.** Check `python3.11 --version` or `py -3.11 --version` on Windows. Install Python 3.11 before retrying. If Linux reports that `ensurepip` is unavailable, install the venv package for your Python 3.11 installation.
- **No studio narrators appear.** Stop the running studio, run setup again and reopen the editor. Setup checks each model file and retries incomplete downloads.
- **The port is occupied.** Stop the old process in its terminal, or run `python3 studio.py --preset --port 8770`. Each browser origin, including its port, has its own project.
- **MP3 is disabled.** Install LAME (on macOS, `brew install lame`), confirm `lame --version` in the launching terminal, then restart and reload. WAV needs no external encoder.
- **The enrollment page or personal voice is unavailable.** Follow [personal voice setup](voices.md). Start the personal server, enable microphone access for localhost, and use the browser profile in which you enrolled.
- **The reference preview reports a missing worker dependency after updating.** In the checkout, run `.own-venv/bin/python -m pip install -r requirements-personal.txt` and restart the personal server.
- **A project appears empty.** Open the same browser profile, hostname and port. Private browsing uses separate storage. Download important finished mixes before clearing site data.

## Test a checkout

Install the narrator pack first. Then run:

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
