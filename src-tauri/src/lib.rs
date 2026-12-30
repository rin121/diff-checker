mod diff;
mod files;
mod merge;

use diff::{DiffOptions, DiffResult};
use files::{Encoding, Eol, TextFile};
use merge::{MergeRequest, Merged};

async fn background<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn compute_diff(left: String, right: String, options: DiffOptions) -> Result<DiffResult, String> {
    background(move || Ok(diff::compute(&left, &right, &options))).await
}

#[tauri::command]
async fn apply_merge(left: String, right: String, request: MergeRequest) -> Result<Merged, String> {
    background(move || merge::apply(&left, &right, &request)).await
}

#[tauri::command]
async fn read_text_file(path: String) -> Result<TextFile, String> {
    background(move || files::read(&path)).await
}

#[tauri::command]
async fn write_text_file(
    path: String,
    content: String,
    eol: Eol,
    encoding: Encoding,
) -> Result<String, String> {
    background(move || files::write(&path, &content, eol, encoding)).await
}

/// Stretches the window over the full usable height of its monitor, keeping its width.
fn fit_to_screen_height(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let monitor = match window.current_monitor()? {
        Some(m) => m,
        None => match window.primary_monitor()? {
            Some(m) => m,
            None => return Ok(()),
        },
    };
    let area = monitor.work_area();
    let outer = window.outer_size()?;
    let inner = window.inner_size()?;
    let pos = window.outer_position()?;

    // On Windows the outer bounds include an invisible resize border on the sides and bottom.
    let border = if cfg!(windows) {
        (window.inner_position()?.x - pos.x).max(0) as u32
    } else {
        0
    };
    let frame_w = outer.width.saturating_sub(inner.width);
    let frame_h = outer.height.saturating_sub(inner.height);

    let width = inner.width.min(area.size.width.saturating_sub(frame_w));
    let height = (area.size.height + border).saturating_sub(frame_h);
    let x = area.position.x + (area.size.width as i32 - (width + frame_w) as i32) / 2;

    window.set_size(tauri::PhysicalSize::new(width, height))?;
    window.set_position(tauri::PhysicalPosition::new(x, area.position.y))?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            use tauri::Manager;
            if let Some(window) = app.get_webview_window("main") {
                if let Err(e) = fit_to_screen_height(&window) {
                    eprintln!("could not fit window to screen: {e}");
                }
                window.show()?;
            }
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            compute_diff,
            apply_merge,
            read_text_file,
            write_text_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
