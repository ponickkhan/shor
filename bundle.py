"""Build a reusable source ZIP. Include files explicitly to keep local voice data private."""
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
FILES = (
    "LICENSE", "CONTRIBUTING.md", "docs/first-voiceover.md",
    "docs/media/first-voiceover.mp4", "docs/media/first-voiceover.gif",
    "docs/media/home.png", "docs/media/editor.png", "docs/media/voices.png",
    "README.md", "docs/setup.md", "docs/editor.md", "docs/voices.md", "requirements-dev.txt", "requirements-piper.txt", "requirements-personal.txt", "Shor Studio Plan.md", "evaluation.tsv",
    ".gitignore", "requirements.txt", "studio.py", "bundle.py", "audio_export.py", "server.py", "engine.py",
    "voice_designs.py", "bangladesh_voice.py", "requirements-bangladesh.txt", "web/narrator-samples/bn-bd-mrittika.wav", "web/narrator-samples/bn-bd-sajid.wav", "studio_narrators.py", "web/narrator-samples/bn-meghla.wav", "web/narrator-samples/bn-anirban.wav", "setup_voices.py", "web/narrator-samples/bn-arko.wav", "web/narrator-samples/bn-tuli.wav", "web/narrator-samples/bn-nira.wav",
    "web/generation-history.js", "neural_voice.py", "personal_server.py", "personal_voice.py", "episode_readings.py",
    "narrate.py", "narration_jobs.py", "Start personal studio.command",
    "web/voices.html", "web/voice-design.html", "web/hub.css", "web/hub.js", "web/shell-nav.js", "web/shell-nav.css", "web/projects.html", "web/projects.css", "web/guide.css", "web/voice-identity.js", "web/pronunciation.js", "web/projects.js", "web/project-store.js", "web/project-rail.js", "web/editor-shell.css", "web/timeline.css", "web/favicon.ico", "web/favicon.svg", "web/index.html", "web/editor.html", "web/choices.js", "web/workspace.css", "web/studio-ui.css", "web/studio-nav.js", "web/editor-history.js", "web/chapters.js", "web/controls.css", "web/theme.css", "web/theme.js", "web/desk.css", "web/opening.css", "web/opening.js", "web/style.css", "web/audio.js", "web/editor.js", "web/export.js", "web/export.css",
    "align_words.py", "web/arranger.js", "web/breaks.js", "web/trim.js", "web/inspector.js", "web/action-tip.js", "web/splice.css", "web/cues.js", "web/transport.js", "web/split.js", "web/local-api.html", "web/my-voice.html",
    "reference_worker.py", "web/voice-reference.js", "web/voices.css", "web/voice-room.js", "web/my-voice.js", "web/NotoSansBengali-Regular.ttf", "web/FONT-LICENSE.txt",
    "web/InstrumentSans-Latin.woff2", "web/InstrumentSans-LICENSE.txt", "web/Lucide-LICENSE.txt", "web/Phosphor-LICENSE.txt",
    "ui/package.json", "ui/package-lock.json", "ui/appearance.tsx", "ui/components/popover.tsx", "ui/components/button.tsx", "ui/cn.ts", "ui/tokens.css", "ui/SHADCN-LICENSE.txt", "web/appearance-ui.js", "web/appearance-ui.css",
    "tests/projects.py", "tests/chapters.py", "tests/reference.py", "tests/theme.py", "tests/writing.py", "tests/arranger.py", "tests/opening.py", "tests/workflow.py", "tests/split.cjs", "tests/worker_checks.py",
    "tests/full_script.py", "tests/personal_trial.py", "tests/test_spoken_forms.py",
)


def build():
    target = ROOT.parent / "Shor Studio - local source.zip"
    with NamedTemporaryFile(dir=target.parent, delete=False, suffix=".zip") as handle:
        temporary = Path(handle.name)
    try:
        with ZipFile(temporary, "w", compression=ZIP_DEFLATED) as archive:
            for name in FILES:
                archive.write(ROOT / name, "shor-studio/" + name)
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)
    print(target)


if __name__ == "__main__":
    build()
