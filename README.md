# Speech to text in your browser

**[Open the app](https://tjvjk.github.io/gigaam-web/)**

Record your voice or choose an audio or video file, and get text. It is free,
needs no account, and your audio never leaves your device.

## How to use it

1. Open the app in Chrome or Edge on a computer.
2. Hold the red button while you speak, and release it to finish. For a long
   recording, tap it once to start and once more to finish. Or choose an audio
   or video file, or drop one on the page.
3. Copy the text or download it as a `.txt` file.

The language is detected automatically. If the result is in the wrong
language, choose the right one from the menu and press **Redo**.

The first time, the app downloads a 465 MB speech model and keeps it in your
browser. After that it starts right away.

## Supported languages

Armenian, Azerbaijani, Bashkir, Belarusian, Dutch, English, French, Georgian,
German, Italian, Kazakh, Kyrgyz, Polish, Portuguese, Romanian, Russian, Spanish,
Tajik, Tatar, Turkmen, Uzbek.

## If something does not work

- **"This browser is not supported yet":** use a recent Chrome or Edge on a
  computer. Safari, Firefox and phones have not been tested.
- **"Please reload the page" keeps showing:** leave private browsing mode.
- **The microphone does not work:** allow it for this site in your browser.
- **The download does not finish:** check your connection and that you have
  about 500 MB of free space.
- **A file does not open:** try MP3, M4A, WAV or MP4.

## Run it on your computer

```bash
git clone https://github.com/tjvjk/gigaam-web.git
cd gigaam-web
python3 -m http.server 8080
```

Then open <http://localhost:8080>. There is nothing to build.

## How it works

- The [GigaAM Multilingual v2](https://huggingface.co/ai-sage/GigaAM-Multilingual-v2)
  speech model runs on your device through
  [transcribe.cpp](https://github.com/handy-computer/transcribe.cpp), compiled to
  WebAssembly. It uses the graphics card through WebGPU when available, and the
  processor otherwise.
- The model file is the 4-bit (Q4_K_M) version from
  [Hugging Face](https://huggingface.co/handy-computer/gigaam-multilingual-v2-e2e-rnnt-gguf).
- [coi-serviceworker](https://github.com/gzuidhof/coi-serviceworker) turns on the
  browser isolation that WebAssembly threads need, which GitHub Pages cannot do itself.

## Licenses

transcribe.cpp, ggml, coi-serviceworker and the GigaAM model are MIT licensed.
See [LICENSE](LICENSE), [LICENSE-ggml](LICENSE-ggml) and
[THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).
