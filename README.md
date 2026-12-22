# GigaAM Multilingual v2 in the browser

Speech transcription that runs locally in the browser with WebAssembly and WebGPU.
Audio stays on the device. The first load downloads a 465 MB model from
[Hugging Face](https://huggingface.co/handy-computer/gigaam-multilingual-v2-e2e-rnnt-gguf)
and caches it. Tested in desktop Chrome.

Built with transcribe.cpp. Uses
[coi-serviceworker](https://github.com/gzuidhof/coi-serviceworker) (MIT).
