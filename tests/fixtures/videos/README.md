# Synthetic Video Fixtures Policy

Large binary video files are intentionally **not** committed to Git.

For Milestone 2+ local FFprobe and Milestone 6 FFmpeg rendering integration tests, generate deterministic 1-second synthetic video clips inside an isolated temporary directory (`std::env::temp_dir()`) at test time using explicit argument arrays (`Command::args([...])`):

```bash
ffmpeg -y -f lavfi -i color=c=0x111317:s=320x240:d=1:r=30 \
  -f lavfi -i sine=frequency=440:duration=1 \
  -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest /tmp/senz_synthetic_test.mp4
```

Temporary video fixtures must always be removed when the test finishes (via RAII `Drop` guards).
