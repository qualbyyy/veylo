use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::Manager;

#[derive(Default)]
pub struct ProxyState(Arc<Mutex<()>>);

fn build_proxy(source: &Path, cache: &Path, width: u32) -> Result<PathBuf, String> {
    let source = source.canonicalize().map_err(|e| format!("Не удалось открыть видео: {e}"))?;
    let metadata = source.metadata().map_err(|e| e.to_string())?;
    if !metadata.is_file() { return Err("Источник не является файлом".into()); }
    let modified = metadata.modified().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(cache).map_err(|e| e.to_string())?;
    let mut key = DefaultHasher::new();
    ("preview-v1", &source, metadata.len(), modified, width).hash(&mut key);
    let output = cache.join(format!("{:016x}.mp4", key.finish()));
    if output.is_file() { return Ok(output); }
    let temporary = output.with_extension("partial.mp4");
    let scale = format!("scale=w='min({width},iw)':h='min({width},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2");
    let status = Command::new("ffmpeg")
        .args(["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(&source)
        .args(["-map", "0:v:0", "-map", "0:a:0?", "-vf", &scale,
               "-c:v", "libx264", "-preset", "ultrafast", "-crf", "27", "-threads", "2",
               "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart"])
        .arg(&temporary).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
        .status().map_err(|e| format!("Не удалось запустить FFmpeg: {e}"))?;
    if !status.success() { return Err("Не удалось подготовить копию для предпросмотра".into()); }
    std::fs::rename(&temporary, &output).map_err(|e| e.to_string())?;
    Ok(output)
}

#[tauri::command]
pub async fn prepare_preview_proxy(app: tauri::AppHandle, state: tauri::State<'_, ProxyState>, path: String, quality: String) -> Result<String, String> {
    let width = match quality.as_str() { "quarter" => 480, "half" => 960, _ => return Err("Неизвестное качество предпросмотра".into()) };
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("preview-proxies");
    let queue = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = queue.lock().map_err(|_| "Ошибка очереди предпросмотра".to_string())?;
        build_proxy(Path::new(&path), &cache, width).map(|p| p.to_string_lossy().into_owned())
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn creates_reusable_proxy_with_video_and_audio() {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("veylo-proxy-test-{stamp}"));
        std::fs::create_dir_all(&dir).unwrap();
        let input = dir.join("source.mp4");
        let status = Command::new("ffmpeg").args([
            "-nostdin", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30",
            "-f", "lavfi", "-i", "sine=frequency=440", "-t", "1", "-c:v", "libx264", "-threads", "2", "-c:a", "aac",
        ]).arg(&input).status().unwrap();
        assert!(status.success());
        let first = build_proxy(&input, &dir.join("cache"), 480).unwrap();
        let probe = Command::new("ffprobe").args(["-v", "error", "-show_entries", "stream=codec_type,width,height", "-of", "csv=p=0"]).arg(&first).output().unwrap();
        let streams = String::from_utf8_lossy(&probe.stdout);
        assert!(probe.status.success());
        assert!(streams.contains("video,480,270"), "{streams}");
        assert!(streams.contains("audio"), "{streams}");
        assert_eq!(first, build_proxy(&input, &dir.join("cache"), 480).unwrap());
    }
}
