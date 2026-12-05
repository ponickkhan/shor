# Contributing to Shor Studio

Start with the [local setup guide](docs/setup.md), then make a [three-line voice-over](docs/first-voiceover.md). This exercises the same editor, local speech engine, and WAV export that creators use.

## Report a problem

Open a [GitHub issue](https://github.com/ponickkhan/shor/issues) and include your operating system, browser, Python version, voice pack, and the shortest steps that reproduce the issue. For pronunciation reports, include a short shareable sentence in Bangla, the voice name, the word you expected to hear, and how it sounded. A made-up example is enough for reports involving personal scripts or recordings.

## Make a change

Create a branch and keep the change focused. The [README’s source map](README.md#develop) points to the relevant files. Browser editor changes live in `web/`. If you change the React appearance picker in `ui/`, rebuild its shipped assets with `npm ci --prefix ui` and `npm run build --prefix ui`.

Run the checks relevant to the change. For sentence splitting, use `node tests/split.cjs`. For generation, playback, or export, use `.venv/bin/python tests/workflow.py` after following the [browser test setup](docs/setup.md#test-a-checkout). The workflow test launches a temporary local server and a fresh browser profile.

In a pull request, describe the user-visible change and which checks you ran. Include a screenshot for visual changes. For a voice pack, link the upstream model, document its download size and license in the [voice guide](docs/voices.md), and use an original, shareable passage for any demo.
