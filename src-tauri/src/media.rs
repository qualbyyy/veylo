use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use tauri::{AppHandle, Emitter, State};

const EXPORT_PROGRESS_EVENT: &str = "timline://export-progress";
const MAX_FFMPEG_ARGS: usize = 512;
const DEFAULT_IMAGE_DURATION_SEC: f64 = 5.0;

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MediaToolchainInfo {
    pub ffmpeg_available: bool,
    pub ffprobe_available: bool,
    pub ffmpeg_version: Option<String>,
    pub ffprobe_version: Option<String>,
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbeResult {
    pub path: String,
    pub name: String,
    pub kind: String,
    pub duration_sec: f64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<f64>,
    pub has_video: bool,
    pub has_audio: bool,
    pub video_codec: Option<String>,
    pub audio_codec: Option<String>,
    pub sample_rate: Option<u32>,
    pub channels: Option<u32>,
    pub file_size_bytes: Option<u64>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ExportRenderPlan {
    pub output_path: String,
    pub duration_sec: f64,
    pub ffmpeg_args: Vec<String>,
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ExportProgressEvent {
    pub job_id: String,
    pub status: String,
    pub progress: f64,
    pub out_time_sec: f64,
    pub error: Option<String>,
}

struct ExportJobHandle {
    cancelled: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
}

pub struct ExportManagerState {
    jobs: Arc<Mutex<HashMap<String, ExportJobHandle>>>,
    counter: AtomicU64,
}

impl Default for ExportManagerState {
    fn default() -> Self {
        Self {
            jobs: Arc::new(Mutex::new(HashMap::new())),
            counter: AtomicU64::new(1),
        }
    }
}

fn lock_unpoisoned<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    match mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

fn run_version_command(program: &str) -> Option<String> {
    let output = Command::new(program)
        .arg("-version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let first = text.lines().next()?.trim();
    if first.is_empty() {
        None
    } else {
        Some(first.to_string())
    }
}

#[tauri::command]
pub async fn check_media_toolchain() -> Result<MediaToolchainInfo, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let ffmpeg_version = run_version_command("ffmpeg");
        let ffprobe_version = run_version_command("ffprobe");
        MediaToolchainInfo {
            ffmpeg_available: ffmpeg_version.is_some(),
            ffprobe_available: ffprobe_version.is_some(),
            ffmpeg_version,
            ffprobe_version,
        }
    })
    .await
    .map_err(|e| format!("failed to check media toolchain: {e}"))
}

fn json_str<'a>(value: &'a serde_json::Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(|v| v.as_str())
}

fn json_f64(value: &serde_json::Value, key: &str) -> Option<f64> {
    match value.get(key) {
        Some(serde_json::Value::Number(n)) => n.as_f64(),
        Some(serde_json::Value::String(s)) => s
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|v| v.is_finite()),
        _ => None,
    }
}

fn json_u64(value: &serde_json::Value, key: &str) -> Option<u64> {
    match value.get(key) {
        Some(serde_json::Value::Number(n)) => n.as_u64(),
        Some(serde_json::Value::String(s)) => s.trim().parse::<u64>().ok(),
        _ => None,
    }
}

fn json_u32(value: &serde_json::Value, key: &str) -> Option<u32> {
    json_u64(value, key).and_then(|v| u32::try_from(v).ok())
}

fn parse_frame_rate(raw: &str) -> Option<f64> {
    let raw = raw.trim();
    if raw.is_empty() || raw == "0/0" {
        return None;
    }
    let value = if let Some((num_str, den_str)) = raw.split_once('/') {
        let num: f64 = num_str.trim().parse().ok()?;
        let den: f64 = den_str.trim().parse().ok()?;
        if den == 0.0 {
            return None;
        }
        num / den
    } else {
        raw.parse::<f64>().ok()?
    };
    if value.is_finite() && value > 0.0 {
        Some(value)
    } else {
        None
    }
}

fn is_image_extension(ext: &str) -> bool {
    matches!(
        ext,
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "svg"
    )
}

fn is_attached_picture(stream: &serde_json::Value) -> bool {
    stream
        .get("disposition")
        .and_then(|d| d.get("attached_pic"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0)
        != 0
}

fn image_probe_result(path: &Path, file_size_bytes: Option<u64>) -> MediaProbeResult {
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    MediaProbeResult {
        path: path.to_string_lossy().into_owned(),
        name,
        kind: "image".to_string(),
        duration_sec: DEFAULT_IMAGE_DURATION_SEC,
        width: None,
        height: None,
        fps: None,
        has_video: false,
        has_audio: false,
        video_codec: None,
        audio_codec: None,
        sample_rate: None,
        channels: None,
        file_size_bytes,
    }
}

fn probe_media_file_sync(raw_path: &str) -> Result<MediaProbeResult, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("media path must not be empty".to_string());
    }
    if trimmed.contains('\0') {
        return Err("media path contains a null byte".to_string());
    }
    let canonical = std::fs::canonicalize(trimmed)
        .map_err(|e| format!("media file not found: {trimmed} ({e})"))?;
    if !canonical.is_file() {
        return Err(format!("media path is not a file: {}", canonical.display()));
    }

    let ext = canonical
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let ext_is_image = is_image_extension(&ext);
    let file_size_bytes = std::fs::metadata(&canonical).ok().map(|m| m.len());

    let output = Command::new("ffprobe")
        .arg("-v")
        .arg("quiet")
        .arg("-print_format")
        .arg("json")
        .arg("-show_format")
        .arg("-show_streams")
        .arg(&canonical)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| format!("failed to run ffprobe: {e}"))?;

    if !output.status.success() {
        if ext == "svg" {
            return Ok(image_probe_result(&canonical, file_size_bytes));
        }
        let stderr = String::from_utf8_lossy(&output.stderr);
        let detail = stderr.trim();
        return Err(if detail.is_empty() {
            format!("ffprobe failed for {}", canonical.display())
        } else {
            format!("ffprobe failed for {}: {detail}", canonical.display())
        });
    }

    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("failed to parse ffprobe output: {e}"))?;

    let streams = json
        .get("streams")
        .and_then(|v| v.as_array())
        .map(|v| v.as_slice())
        .unwrap_or(&[]);
    let format = json.get("format");

    let video_stream = streams.iter().find(|s| {
        json_str(s, "codec_type") == Some("video") && !is_attached_picture(s)
    });
    let audio_stream = streams
        .iter()
        .find(|s| json_str(s, "codec_type") == Some("audio"));

    let has_video = video_stream.is_some();
    let has_audio = audio_stream.is_some();
    let video_codec = video_stream
        .and_then(|s| json_str(s, "codec_name"))
        .map(|s| s.to_string());
    let audio_codec = audio_stream
        .and_then(|s| json_str(s, "codec_name"))
        .map(|s| s.to_string());

    let format_name = format
        .and_then(|f| json_str(f, "format_name"))
        .unwrap_or("");
    let nb_frames = video_stream.and_then(|s| json_u64(s, "nb_frames"));
    let video_duration = video_stream.and_then(|s| json_f64(s, "duration"));
    let audio_duration = audio_stream.and_then(|s| json_f64(s, "duration"));
    let format_duration = format.and_then(|f| json_f64(f, "duration"));
    let raw_duration = format_duration
        .filter(|d| *d > 0.0)
        .or(video_duration.filter(|d| *d > 0.0))
        .or(audio_duration.filter(|d| *d > 0.0))
        .unwrap_or(0.0);

    let animated_gif = ext == "gif" && nb_frames.map_or(false, |n| n > 1);
    let image_codec = matches!(
        video_codec.as_deref(),
        Some("png" | "mjpeg" | "webp" | "bmp" | "gif" | "apng")
    );
    let image_container = format_name
        .split(',')
        .any(|f| f.trim() == "image2" || f.trim() == "image2pipe");
    let is_image = if animated_gif {
        false
    } else if ext_is_image {
        true
    } else {
        has_video
            && (image_container
                || (image_codec
                    && (nb_frames.map_or(false, |n| n <= 1) || raw_duration <= 0.1)))
    };

    if is_image && video_stream.is_none() {
        return Ok(image_probe_result(&canonical, file_size_bytes));
    }

    let kind = if is_image {
        "image"
    } else if has_video {
        "video"
    } else {
        "audio"
    };

    let duration_sec = if is_image {
        DEFAULT_IMAGE_DURATION_SEC
    } else {
        raw_duration
    };

    let width = video_stream.and_then(|s| json_u32(s, "width"));
    let height = video_stream.and_then(|s| json_u32(s, "height"));

    let fps = if is_image {
        None
    } else {
        video_stream.and_then(|s| {
            json_str(s, "r_frame_rate")
                .and_then(parse_frame_rate)
                .or_else(|| json_str(s, "avg_frame_rate").and_then(parse_frame_rate))
        })
    };

    let sample_rate = audio_stream.and_then(|s| json_u32(s, "sample_rate"));
    let channels = audio_stream.and_then(|s| json_u32(s, "channels"));
    let file_size_bytes =
        file_size_bytes.or_else(|| format.and_then(|f| json_u64(f, "size")));

    let name = canonical
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| canonical.to_string_lossy().into_owned());

    Ok(MediaProbeResult {
        path: canonical.to_string_lossy().into_owned(),
        name,
        kind: kind.to_string(),
        duration_sec,
        width,
        height,
        fps,
        has_video,
        has_audio,
        video_codec,
        audio_codec,
        sample_rate,
        channels,
        file_size_bytes,
    })
}

#[tauri::command]
pub async fn probe_media_file(path: String) -> Result<MediaProbeResult, String> {
    tauri::async_runtime::spawn_blocking(move || probe_media_file_sync(&path))
        .await
        .map_err(|e| format!("failed to probe media file: {e}"))?
}

fn parse_out_time_micros(raw: &str) -> Option<f64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "N/A" {
        return None;
    }
    let micros: i64 = trimmed.parse().ok()?;
    if micros < 0 {
        return None;
    }
    Some(micros as f64 / 1_000_000.0)
}

fn parse_out_time_hms(raw: &str) -> Option<f64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "N/A" {
        return None;
    }
    let mut parts = trimmed.split(':');
    let hours: f64 = parts.next()?.parse().ok()?;
    let minutes: f64 = parts.next()?.parse().ok()?;
    let seconds: f64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    let total = hours * 3600.0 + minutes * 60.0 + seconds;
    if total.is_finite() && total >= 0.0 {
        Some(total)
    } else {
        None
    }
}

fn progress_fraction(out_time_sec: f64, duration_sec: f64) -> f64 {
    if duration_sec.is_finite() && duration_sec > 0.0 {
        (out_time_sec / duration_sec).clamp(0.0, 1.0)
    } else {
        0.0
    }
}

#[tauri::command]
pub fn export_timeline(
    plan: ExportRenderPlan,
    app_handle: AppHandle,
    state: State<'_, ExportManagerState>,
) -> Result<String, String> {
    let output_path = plan.output_path.trim().to_string();
    if output_path.is_empty() {
        return Err("output_path must not be empty".to_string());
    }
    if output_path.contains('\0') {
        return Err("output_path contains a null byte".to_string());
    }
    if plan.ffmpeg_args.is_empty() {
        return Err("ffmpeg_args must not be empty".to_string());
    }
    if plan.ffmpeg_args.len() > MAX_FFMPEG_ARGS {
        return Err(format!(
            "ffmpeg_args exceeds maximum of {MAX_FFMPEG_ARGS} arguments"
        ));
    }
    if plan.ffmpeg_args.iter().any(|arg| arg.contains('\0')) {
        return Err("ffmpeg_args must not contain null bytes".to_string());
    }

    let output_ref = Path::new(&output_path);
    if let Some(parent) = output_ref.parent() {
        if !parent.as_os_str().is_empty() {
            if !parent.exists() {
                std::fs::create_dir_all(parent).map_err(|e| {
                    format!(
                        "failed to create output directory {}: {e}",
                        parent.display()
                    )
                })?;
            }
            if !parent.is_dir() {
                return Err(format!(
                    "output parent is not a directory: {}",
                    parent.display()
                ));
            }
        }
    }

    let job_id = format!(
        "export_{}",
        state.counter.fetch_add(1, Ordering::SeqCst)
    );

    let mut command = Command::new("ffmpeg");
    command
        .arg("-hide_banner")
        .arg("-loglevel")
        .arg("error")
        .arg("-progress")
        .arg("pipe:1")
        .arg("-nostats")
        .arg("-y");
    for arg in &plan.ffmpeg_args {
        command.arg(arg);
    }
    command.arg(&output_path);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = command
        .spawn()
        .map_err(|e| format!("failed to start ffmpeg: {e}"))?;
    let stdout = match child.stdout.take() {
        Some(handle) => handle,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("failed to capture ffmpeg stdout".to_string());
        }
    };
    let stderr = match child.stderr.take() {
        Some(handle) => handle,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("failed to capture ffmpeg stderr".to_string());
        }
    };

    let cancelled = Arc::new(AtomicBool::new(false));
    let child_slot: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(Some(child)));

    {
        let mut jobs = lock_unpoisoned(&state.jobs);
        jobs.insert(
            job_id.clone(),
            ExportJobHandle {
                cancelled: cancelled.clone(),
                child: child_slot.clone(),
            },
        );
    }

    let stderr_handle = std::thread::spawn(move || {
        let mut reader = stderr.take(64 * 1024);
        let mut buffer = Vec::new();
        let _ = reader.read_to_end(&mut buffer);
        String::from_utf8_lossy(&buffer).into_owned()
    });

    let jobs_map = state.jobs.clone();
    let duration_sec = if plan.duration_sec.is_finite() && plan.duration_sec > 0.0 {
        plan.duration_sec
    } else {
        0.0
    };

    let initial_event = ExportProgressEvent {
        job_id: job_id.clone(),
        status: "running".to_string(),
        progress: 0.0,
        out_time_sec: 0.0,
        error: None,
    };
    let _ = app_handle.emit(EXPORT_PROGRESS_EVENT, &initial_event);

    let thread_job_id = job_id.clone();
    std::thread::spawn(move || {
        let job_id = thread_job_id;
        let mut out_time_sec = 0.0_f64;
        let mut last_progress = 0.0_f64;

        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            let line = match line {
                Ok(line) => line,
                Err(_) => break,
            };
            let line = line.trim();

            if let Some(raw) = line.strip_prefix("out_time_us=") {
                if let Some(parsed) = parse_out_time_micros(raw) {
                    out_time_sec = parsed;
                    last_progress = progress_fraction(out_time_sec, duration_sec);
                    let _ = app_handle.emit(
                        EXPORT_PROGRESS_EVENT,
                        &ExportProgressEvent {
                            job_id: job_id.clone(),
                            status: "running".to_string(),
                            progress: last_progress,
                            out_time_sec,
                            error: None,
                        },
                    );
                }
            } else if let Some(raw) = line.strip_prefix("out_time_ms=") {
                if let Some(parsed) = parse_out_time_micros(raw) {
                    out_time_sec = parsed;
                    last_progress = progress_fraction(out_time_sec, duration_sec);
                    let _ = app_handle.emit(
                        EXPORT_PROGRESS_EVENT,
                        &ExportProgressEvent {
                            job_id: job_id.clone(),
                            status: "running".to_string(),
                            progress: last_progress,
                            out_time_sec,
                            error: None,
                        },
                    );
                }
            } else if let Some(raw) = line.strip_prefix("out_time=") {
                if let Some(parsed) = parse_out_time_hms(raw) {
                    out_time_sec = parsed;
                    last_progress = progress_fraction(out_time_sec, duration_sec);
                    let _ = app_handle.emit(
                        EXPORT_PROGRESS_EVENT,
                        &ExportProgressEvent {
                            job_id: job_id.clone(),
                            status: "running".to_string(),
                            progress: last_progress,
                            out_time_sec,
                            error: None,
                        },
                    );
                }
            } else if line == "progress=end" {
                last_progress = 1.0;
            }
        }

        let stderr_text = match stderr_handle.join() {
            Ok(text) => text,
            Err(_) => String::new(),
        };

        let was_cancelled = cancelled.load(Ordering::SeqCst);
        let taken_child = {
            let mut slot = lock_unpoisoned(&child_slot);
            slot.take()
        };
        let (exit_status, wait_error) = match taken_child {
            Some(mut child) => match child.wait() {
                Ok(status) => (Some(status), None),
                Err(e) => (None, Some(e.to_string())),
            },
            None => (None, None),
        };

        {
            let mut jobs = lock_unpoisoned(&jobs_map);
            jobs.remove(&job_id);
        }

        let (status, error) = if was_cancelled {
            ("cancelled", None)
        } else {
            match &exit_status {
                Some(status) if status.success() => ("completed", None),
                Some(status) => {
                    let trimmed = stderr_text.trim();
                    let message = if trimmed.is_empty() {
                        format!("ffmpeg exited with status {status}")
                    } else {
                        trimmed.to_string()
                    };
                    ("failed", Some(message))
                }
                None => (
                    "failed",
                    Some(wait_error.unwrap_or_else(|| "ffmpeg process wait failed".to_string())),
                ),
            }
        };

        let final_progress = if status == "completed" {
            1.0
        } else {
            progress_fraction(out_time_sec, duration_sec).max(last_progress.min(1.0))
        };
        let _ = app_handle.emit(
            EXPORT_PROGRESS_EVENT,
            &ExportProgressEvent {
                job_id,
                status: status.to_string(),
                progress: final_progress,
                out_time_sec,
                error,
            },
        );
    });

    Ok(job_id)
}

#[tauri::command]
pub fn cancel_export(
    job_id: String,
    state: State<'_, ExportManagerState>,
) -> Result<bool, String> {
    if job_id.trim().is_empty() {
        return Err("job_id must not be empty".to_string());
    }
    let (cancelled, child_slot) = {
        let jobs = lock_unpoisoned(&state.jobs);
        match jobs.get(&job_id) {
            Some(handle) => (handle.cancelled.clone(), handle.child.clone()),
            None => return Ok(false),
        }
    };
    cancelled.store(true, Ordering::SeqCst);
    let mut slot = lock_unpoisoned(&child_slot);
    if let Some(child) = slot.as_mut() {
        match child.kill() {
            Ok(_) => Ok(true),
            Err(_) => Ok(false),
        }
    } else {
        Ok(false)
    }
}
