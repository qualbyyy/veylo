use std::path::PathBuf;
use std::sync::Mutex;

mod mcp_bridge;
mod media;
mod media_server;
mod preview_proxy;
mod ytdlp;

#[derive(serde::Serialize)]
struct LaunchFilePayload {
    name: String,
    path: String,
    bytes: Vec<u8>,
}

struct LaunchFileState(Mutex<Option<PathBuf>>);

#[cfg(target_os = "linux")]
#[derive(serde::Serialize, Clone)]
struct TouchpadPinchPayload {
    phase: &'static str,
    scale: f64,
    x: f64,
    y: f64,
}

fn find_initial_launch_file() -> Option<PathBuf> {
    for arg in std::env::args_os().skip(1) {
        let candidate = PathBuf::from(&arg);
        if candidate.is_file() {
            if let Some(ext) = candidate.extension().and_then(|s| s.to_str()) {
                if ext.eq_ignore_ascii_case("veylo") || ext.eq_ignore_ascii_case("timline") {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

#[tauri::command]
fn take_launch_file(state: tauri::State<'_, LaunchFileState>) -> Option<LaunchFilePayload> {
    let path = state.0.lock().ok()?.take()?;
    let bytes = std::fs::read(&path).ok()?;
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "project.veylo".to_string());
    Some(LaunchFilePayload {
        name,
        path: path.to_string_lossy().into_owned(),
        bytes,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_file = find_initial_launch_file();

    let app = tauri::Builder::default()
        .setup(move |app| {
            mcp_bridge::start_mcp_bridge(app.handle().clone(), true);

            #[cfg(target_os = "linux")]
            {
                use gtk::prelude::{WidgetExt, WidgetExtManual};
                use tauri::{Emitter, Manager};
                use webkit2gtk::WebViewExt;

                if let Some(window) = app.get_webview_window("main") {
                    let app_handle = app.handle().clone();
                    let _ = window.with_webview(move |wv| {
                        let inner = wv.inner();
                        inner.set_zoom_level(1.0);
                        inner.connect_zoom_level_notify(|view| {
                            if (view.zoom_level() - 1.0).abs() > 0.001 {
                                view.set_zoom_level(1.0);
                            }
                        });
                        inner.add_events(gdk::EventMask::TOUCHPAD_GESTURE_MASK);
                        inner.connect_event(move |_widget, event| {
                            if event.event_type() == gdk::EventType::TouchpadPinch {
                                if let Some(pinch) = event.downcast_ref::<gdk::EventTouchpadPinch>()
                                {
                                    // GdkTouchpadGesturePhase: 0=BEGIN, 1=UPDATE, 2=END, 3=CANCEL
                                    let phase = match pinch.as_ref().phase {
                                        0 => "begin",
                                        1 => "update",
                                        2 => "end",
                                        3 => "cancel",
                                        _ => "update",
                                    };
                                    let (x, y) = pinch.position();
                                    let scale = pinch.scale();
                                    let _ = app_handle.emit(
                                        "timline://touchpad-pinch",
                                        TouchpadPinchPayload {
                                            phase,
                                            scale,
                                            x,
                                            y,
                                        },
                                    );
                                }
                                return gtk::glib::Propagation::Stop;
                            }
                            gtk::glib::Propagation::Proceed
                        });
                    });
                }
            }
            Ok(())
        })
        .manage(LaunchFileState(Mutex::new(initial_file)))
        .manage(mcp_bridge::McpBridgeState::default())
        .manage(media::ExportManagerState::default())
        .manage(preview_proxy::ProxyState::default())
        .manage(media_server::start_media_server().expect("failed to start local media server"))
        .manage(ytdlp::YtdlpManagerState::default())
        .invoke_handler(tauri::generate_handler![
            take_launch_file,
            mcp_bridge::mcp_bridge_reply,
            mcp_bridge::get_mcp_bridge_info,
            preview_proxy::prepare_preview_proxy,
            media::check_media_toolchain,
            media::probe_media_file,
            media::export_timeline,
            media::cancel_export,
            media_server::register_media_url,
            ytdlp::check_ytdlp,
            ytdlp::detect_cookie_browsers,
            ytdlp::search_ytdlp,
            ytdlp::download_ytdlp,
            ytdlp::cancel_ytdlp_download
        ])
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .build(tauri::generate_context!())
        .expect("error while building Timline");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            mcp_bridge::stop_mcp_bridge(handle);
        }
    });
}
