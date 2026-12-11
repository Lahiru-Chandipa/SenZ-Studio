use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

struct IsolatedRenderWorkspace {
    root: PathBuf,
}

impl IsolatedRenderWorkspace {
    fn new(name: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let root = std::env::temp_dir().join(format!(
            "senz_studio_render_int_{name}_{}_{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&root).expect("create isolated render test workspace");
        Self { root }
    }
}

impl Drop for IsolatedRenderWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

#[test]
fn render_temp_workspace_is_writable_and_isolated() {
    let workspace = IsolatedRenderWorkspace::new("scratch");
    let temp_output = workspace.root.join("frame_0001.png");
    fs::write(&temp_output, b"stub").expect("write temporary render artifact");
    assert!(temp_output.exists());
}

#[test]
#[ignore = "Pending Milestone 6: RenderPlan compiler, SVG rasterizer & local FFmpeg export"]
fn render_plan_compiles_deterministic_ffmpeg_args_and_exports_synthetic_clip() {
    // Planned Milestone 6 integration harness:
    // - Generate a 1-second synthetic 320x240 clip inside IsolatedRenderWorkspace via local ffmpeg -f lavfi
    // - Verify RenderPlan argument array uses explicit args (never shell interpolation)
    // - Verify exported MP4 stream metadata via local ffprobe
}
