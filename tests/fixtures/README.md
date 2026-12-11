# Test Fixtures — SenZ Studio

All automated test fixtures live under `tests/fixtures/` and follow strict isolation rules:

1. **Read-Only & Deterministic:** Tests must never mutate files inside `tests/fixtures/` or touch real user media folders.
2. **Tiny Synthetic Assets Only:** Never commit large sample video or audio binaries to Git.
3. **Dynamic Synthetic Video Generation:** When Milestone 2/6 integration tests need video clips, generate 1-second synthetic clips inside an isolated `std::env::temp_dir()` folder using local `ffmpeg -f lavfi` and delete them on test drop.

## Inventory

- `images/sample-1x1.png` — Valid 68-byte synthetic 1×1 PNG image for signature & image-import tests.
- `audio/sample-silence.wav` — Valid ~1.6 KB synthetic 0.1s 8kHz mono PCM WAV for audio signature & probing tests.
- `videos/README.md` — Recipe for generating ephemeral synthetic `.mp4` test clips without bloating the repository.
