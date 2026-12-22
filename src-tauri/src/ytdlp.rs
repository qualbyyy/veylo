use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use tauri::{AppHandle, Emitter, Manager, State};

const YTDLP_PROGRESS_EVENT: &str = "timline://ytdlp-progress";

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct YtdlpInfo {
    pub available: bool,
    pub version: Option<String>,
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct YtdlpSearchItem {
    pub id: String,
    pub title: String,
    pub url: String,
    pub channel: Option<String>,
    pub duration_sec: Option<f64>,
    pub thumbnail: Option<String>,
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct YtdlpProgressEvent {
    pub job_id: String,
    pub status: String,
    pub progress: f64,
    pub output_path: Option<String>,
    pub is_draft_dir: bool,
    pub error: Option<String>,
}

struct YtdlpJobHandle {
    cancelled: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
}

pub struct YtdlpManagerState {
    jobs: Arc<Mutex<HashMap<String, YtdlpJobHandle>>>,
    counter: AtomicU64,
}

impl Default for YtdlpManagerState {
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

fn sanitize_folder_slug(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    if trimmed.is_empty() {
        "project".to_string()
    } else {
        trimmed.chars().take(48).collect()
    }
}

fn resolve_media_dir(
    app: &AppHandle,
    project_file_path: Option<&str>,
    project_name: &str,
) -> Result<(PathBuf, bool), String> {
    if let Some(raw_path) = project_file_path {
        let trimmed = raw_path.trim();
        if !trimmed.is_empty() {
            let file_path = Path::new(trimmed);
            if let Some(parent) = file_path.parent() {
                let stem = file_path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .map(sanitize_folder_slug)
                    .unwrap_or_else(|| sanitize_folder_slug(project_name));
                let dir = parent.join(format!("{stem}_media"));
                std::fs::create_dir_all(&dir)
                    .map_err(|e| format!("Не удалось создать папку проекта: {e}"))?;
                return Ok((dir, false));
            }
        }
    }

    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Не удалось определить папку данных приложения: {e}"))?;
    let slug = sanitize_folder_slug(project_name);
    let dir = base.join("drafts").join(slug).join("media");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Не удалось создать черновую папку: {e}"))?;
    Ok((dir, true))
}

const ALLOWED_COOKIE_BROWSERS: &[&str] = &[
    "firefox",
    "zen",
    "librewolf",
    "chrome",
    "chromium",
    "brave",
    "edge",
    "opera",
    "vivaldi",
    "safari",
];

struct DetectedBrowser {
    id: &'static str,
    spec: String,
}

fn has_chromium_cookies_db(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    if dir.join("Cookies").is_file()
        || dir.join("Default").join("Cookies").is_file()
        || dir.join("Default").join("Network").join("Cookies").is_file()
    {
        return true;
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir()
                && (p.join("Cookies").is_file() || p.join("Network").join("Cookies").is_file())
            {
                return true;
            }
        }
    }
    false
}

fn has_firefox_cookies_db(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    if dir.join("cookies.sqlite").is_file() {
        return true;
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() && p.join("cookies.sqlite").is_file() {
                return true;
            }
        }
    }
    false
}

fn detect_cookie_browsers_with_specs() -> Vec<DetectedBrowser> {
    let mut found: Vec<DetectedBrowser> = Vec::new();
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from);
    let Some(home) = home else {
        return found;
    };

    // (ui_id, ytdlp_browser_name, is_firefox_family, profile_root)
    #[cfg(target_os = "linux")]
    let candidates: Vec<(&'static str, &'static str, bool, PathBuf)> = {
        let cfg = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".config"));
        let flatpak = home.join(".var").join("app");
        let snap = home.join("snap");
        vec![
            ("firefox", "firefox", true, home.join(".mozilla").join("firefox")),
            ("firefox", "firefox", true, cfg.join("mozilla").join("firefox")),
            ("firefox", "firefox", true, flatpak.join("org.mozilla.firefox").join(".mozilla").join("firefox")),
            ("firefox", "firefox", true, snap.join("firefox").join("common").join(".mozilla").join("firefox")),
            ("zen", "firefox", true, home.join(".zen")),
            ("zen", "firefox", true, cfg.join("zen")),
            ("zen", "firefox", true, flatpak.join("app.zen_browser.zen").join(".zen")),
            ("zen", "firefox", true, flatpak.join("io.github.zen_browser.zen").join(".zen")),
            ("librewolf", "firefox", true, home.join(".librewolf")),
            ("librewolf", "firefox", true, flatpak.join("io.gitlab.librewolf-community").join(".librewolf")),
            ("edge", "edge", false, cfg.join("microsoft-edge")),
            ("edge", "edge", false, flatpak.join("com.microsoft.Edge").join("config").join("microsoft-edge")),
            ("chrome", "chrome", false, cfg.join("google-chrome")),
            ("chrome", "chrome", false, flatpak.join("com.google.Chrome").join("config").join("google-chrome")),
            ("brave", "brave", false, cfg.join("BraveSoftware").join("Brave-Browser")),
            ("brave", "brave", false, flatpak.join("com.brave.Browser").join("config").join("BraveSoftware").join("Brave-Browser")),
            ("chromium", "chromium", false, cfg.join("chromium")),
            ("chromium", "chromium", false, flatpak.join("org.chromium.Chromium").join("config").join("chromium")),
            ("chromium", "chromium", false, snap.join("chromium").join("common").join("chromium")),
            ("vivaldi", "vivaldi", false, cfg.join("vivaldi")),
            ("vivaldi", "vivaldi", false, flatpak.join("com.vivaldi.Vivaldi").join("config").join("vivaldi")),
            ("opera", "opera", false, cfg.join("opera")),
            ("opera", "opera", false, flatpak.join("com.opera.Opera").join("config").join("opera")),
        ]
    };

    #[cfg(target_os = "macos")]
    let candidates: Vec<(&'static str, &'static str, bool, PathBuf)> = {
        let sup = home.join("Library").join("Application Support");
        vec![
            ("firefox", "firefox", true, sup.join("Firefox").join("Profiles")),
            ("zen", "firefox", true, sup.join("zen").join("Profiles")),
            ("librewolf", "firefox", true, sup.join("LibreWolf").join("Profiles")),
            ("edge", "edge", false, sup.join("Microsoft Edge")),
            ("chrome", "chrome", false, sup.join("Google").join("Chrome")),
            ("brave", "brave", false, sup.join("BraveSoftware").join("Brave-Browser")),
            ("chromium", "chromium", false, sup.join("Chromium")),
            ("vivaldi", "vivaldi", false, sup.join("Vivaldi")),
            ("opera", "opera", false, sup.join("com.operasoftware.Opera")),
        ]
    };

    #[cfg(target_os = "windows")]
    let candidates: Vec<(&'static str, &'static str, bool, PathBuf)> = {
        let appdata = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join("AppData").join("Roaming"));
        let local = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join("AppData").join("Local"));
        vec![
            ("firefox", "firefox", true, appdata.join("Mozilla").join("Firefox").join("Profiles")),
            ("zen", "firefox", true, appdata.join("zen").join("Profiles")),
            ("librewolf", "firefox", true, appdata.join("librewolf").join("Profiles")),
            ("edge", "edge", false, local.join("Microsoft").join("Edge").join("User Data")),
            ("chrome", "chrome", false, local.join("Google").join("Chrome").join("User Data")),
            ("brave", "brave", false, local.join("BraveSoftware").join("Brave-Browser").join("User Data")),
            ("vivaldi", "vivaldi", false, local.join("Vivaldi").join("User Data")),
            ("opera", "opera", false, appdata.join("Opera Software").join("Opera Stable")),
        ]
    };

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    let candidates: Vec<(&'static str, &'static str, bool, PathBuf)> = Vec::new();

    for (id, ytdlp_name, is_ff, dir) in candidates {
        if found.iter().any(|b| b.id == id) {
            continue;
        }
        let has_db = if is_ff {
            has_firefox_cookies_db(&dir)
        } else {
            has_chromium_cookies_db(&dir)
        };
        if has_db {
            found.push(DetectedBrowser {
                id,
                spec: format!("{ytdlp_name}:{}", dir.to_string_lossy()),
            });
        }
    }
    found
}

fn resolve_cookie_browser_spec(raw: Option<&str>) -> Option<String> {
    let val = raw?.trim().to_ascii_lowercase();
    if val.is_empty() || val == "none" || val == "off" || val == "file" {
        return None;
    }
    let detected = detect_cookie_browsers_with_specs();
    if val == "auto" {
        return detected.into_iter().next().map(|b| b.spec);
    }
    if !ALLOWED_COOKIE_BROWSERS.contains(&val.as_str()) {
        return None;
    }
    detected.into_iter().find(|b| b.id == val).map(|b| b.spec)
}

fn apply_cookies_args(cmd: &mut Command, cookies_browser: Option<&str>, cookies_path: Option<&str>) {
    if let Some(spec) = resolve_cookie_browser_spec(cookies_browser) {
        cmd.args(["--cookies-from-browser", &spec]);
        return;
    }
    if let Some(raw_path) = cookies_path {
        let trimmed = raw_path.trim();
        if !trimmed.is_empty() && Path::new(trimmed).is_file() {
            cmd.args(["--cookies", trimmed]);
        }
    }
}

#[tauri::command]
pub fn detect_cookie_browsers() -> Vec<String> {
    detect_cookie_browsers_with_specs()
        .into_iter()
        .map(|b| b.id.to_string())
        .collect()
}

#[tauri::command]
pub async fn check_ytdlp() -> Result<YtdlpInfo, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let output = Command::new("yt-dlp")
            .arg("--version")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output();
        match output {
            Ok(out) if out.status.success() => {
                let version = String::from_utf8_lossy(&out.stdout).trim().to_string();
                YtdlpInfo {
                    available: true,
                    version: if version.is_empty() { None } else { Some(version) },
                }
            }
            _ => YtdlpInfo {
                available: false,
                version: None,
            },
        }
    })
    .await
    .map_err(|e| format!("Ошибка проверки yt-dlp: {e}"))
}

#[tauri::command]
pub async fn search_ytdlp(
    query: String,
    limit: Option<u32>,
    cookies_browser: Option<String>,
    cookies_path: Option<String>,
) -> Result<Vec<YtdlpSearchItem>, String> {
    let trimmed = query.trim().to_string();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let count = limit.unwrap_or(10).clamp(1, 15);
    tauri::async_runtime::spawn_blocking(move || {
        let target = format!("ytsearch{count}:{trimmed}");
        let mut cmd = Command::new("yt-dlp");
        cmd.args([
            &target,
            "--flat-playlist",
            "--dump-json",
            "--no-warnings",
            "--skip-download",
            "--no-playlist",
        ]);
        apply_cookies_args(&mut cmd, cookies_browser.as_deref(), cookies_path.as_deref());
        let output = cmd
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output()
            .map_err(|e| format!("Не удалось запустить yt-dlp: {e}"))?;

        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Ошибка поиска yt-dlp: {}", err.trim()));
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        let mut items = Vec::new();
        for line in stdout.lines() {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else {
                continue;
            };
            let id = v
                .get("id")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();
            let title = v
                .get("title")
                .and_then(|x| x.as_str())
                .unwrap_or("Без названия")
                .to_string();
            let url = v
                .get("webpage_url")
                .or_else(|| v.get("url"))
                .and_then(|x| x.as_str())
                .map(|raw| {
                    if raw.starts_with("http://") || raw.starts_with("https://") {
                        raw.to_string()
                    } else {
                        format!("https://www.youtube.com/watch?v={raw}")
                    }
                })
                .unwrap_or_else(|| format!("https://www.youtube.com/watch?v={id}"));
            let channel = v
                .get("channel")
                .or_else(|| v.get("uploader"))
                .and_then(|x| x.as_str())
                .map(|s| s.to_string());
            let duration_sec = v.get("duration").and_then(|x| x.as_f64());
            let thumbnail = v
                .get("thumbnail")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string())
                .or_else(|| {
                    v.get("thumbnails")
                        .and_then(|x| x.as_array())
                        .and_then(|arr| arr.last())
                        .and_then(|obj| obj.get("url"))
                        .and_then(|u| u.as_str())
                        .map(|s| s.to_string())
                })
                .or_else(|| {
                    if !id.is_empty() {
                        Some(format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg"))
                    } else {
                        None
                    }
                });

            items.push(YtdlpSearchItem {
                id,
                title,
                url,
                channel,
                duration_sec,
                thumbnail,
            });
        }
        Ok(items)
    })
    .await
    .map_err(|e| format!("Ошибка потока поиска: {e}"))?
}

fn parse_percent_line(line: &str) -> Option<f64> {
    let idx = line.find('%')?;
    let prefix = line[..idx].trim_end();
    let num_str = prefix
        .rsplit(|c: char| !c.is_ascii_digit() && c != '.')
        .next()?;
    let val: f64 = num_str.parse().ok()?;
    if val.is_finite() {
        Some((val / 100.0).clamp(0.0, 0.99))
    } else {
        None
    }
}

#[tauri::command]
pub fn download_ytdlp(
    url: String,
    project_file_path: Option<String>,
    project_name: String,
    mode: String,
    cookies_browser: Option<String>,
    cookies_path: Option<String>,
    app_handle: AppHandle,
    state: State<'_, YtdlpManagerState>,
) -> Result<String, String> {
    let trimmed_url = url.trim().to_string();
    if !(trimmed_url.starts_with("http://") || trimmed_url.starts_with("https://")) {
        return Err("Ссылка должна начинаться с http:// или https://".to_string());
    }
    let (media_dir, is_draft_dir) =
        resolve_media_dir(&app_handle, project_file_path.as_deref(), &project_name)?;

    let job_num = state.counter.fetch_add(1, Ordering::SeqCst);
    let job_id = format!("ytdlp_{job_num}");
    let cancelled = Arc::new(AtomicBool::new(false));
    let child_slot: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));

    {
        let mut jobs = lock_unpoisoned(&state.jobs);
        jobs.insert(
            job_id.clone(),
            YtdlpJobHandle {
                cancelled: cancelled.clone(),
                child: child_slot.clone(),
            },
        );
    }

    let jobs_map = state.jobs.clone();
    let job_id_bg = job_id.clone();
    let output_template = media_dir
        .join("%(title).72s [%(id)s].%(ext)s")
        .to_string_lossy()
        .into_owned();
    let is_audio = mode == "audio";

    std::thread::spawn(move || {
        let mut cmd = Command::new("yt-dlp");
        cmd.args([
            "--no-playlist",
            "--no-warnings",
            "--newline",
            "--progress",
            "--max-filesize",
            "250M",
            "--restrict-filenames",
            "--print",
            "after_move:filepath",
            "-o",
            &output_template,
        ]);
        if is_audio {
            cmd.args(["-f", "bestaudio/best", "-x", "--audio-format", "m4a"]);
        } else {
            cmd.args([
                "-f",
                "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best",
                "--merge-output-format",
                "mp4",
            ]);
        }
        apply_cookies_args(&mut cmd, cookies_browser.as_deref(), cookies_path.as_deref());
        cmd.arg(&trimmed_url);
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                lock_unpoisoned(&jobs_map).remove(&job_id_bg);
                let _ = app_handle.emit(
                    YTDLP_PROGRESS_EVENT,
                    &YtdlpProgressEvent {
                        job_id: job_id_bg,
                        status: "failed".to_string(),
                        progress: 0.0,
                        output_path: None,
                        is_draft_dir,
                        error: Some(format!("Не удалось запустить yt-dlp: {e}")),
                    },
                );
                return;
            }
        };

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        {
            let mut slot = lock_unpoisoned(&child_slot);
            *slot = Some(child);
        }

        let stderr_handle = std::thread::spawn(move || {
            let mut buf = String::new();
            if let Some(mut s) = stderr {
                let _ = s.read_to_string(&mut buf);
            }
            buf
        });

        let mut last_progress = 0.0f64;
        let mut final_path: Option<String> = None;

        if let Some(out) = stdout {
            let reader = BufReader::new(out);
            for line_res in reader.lines() {
                let Ok(line) = line_res else {
                    break;
                };
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if trimmed.starts_with("[download]") {
                    if let Some(p) = parse_percent_line(trimmed) {
                        if (p - last_progress).abs() >= 0.02 || p >= 0.99 {
                            last_progress = p;
                            let _ = app_handle.emit(
                                YTDLP_PROGRESS_EVENT,
                                &YtdlpProgressEvent {
                                    job_id: job_id_bg.clone(),
                                    status: "running".to_string(),
                                    progress: p,
                                    output_path: None,
                                    is_draft_dir,
                                    error: None,
                                },
                            );
                        }
                    }
                } else if Path::new(trimmed).exists() {
                    final_path = Some(trimmed.to_string());
                }
            }
        }

        let stderr_text = stderr_handle.join().unwrap_or_default();
        let was_cancelled = cancelled.load(Ordering::SeqCst);
        let taken_child = lock_unpoisoned(&child_slot).take();
        let exit_status = taken_child.and_then(|mut c| c.wait().ok());
        lock_unpoisoned(&jobs_map).remove(&job_id_bg);

        let (status, error) = if was_cancelled {
            ("cancelled", None)
        } else if matches!(exit_status, Some(s) if s.success()) && final_path.is_some() {
            ("completed", None)
        } else {
            let msg = stderr_text.trim();
            (
                "failed",
                Some(if msg.is_empty() {
                    "Не удалось скачать файл".to_string()
                } else {
                    msg.to_string()
                }),
            )
        };

        let _ = app_handle.emit(
            YTDLP_PROGRESS_EVENT,
            &YtdlpProgressEvent {
                job_id: job_id_bg,
                status: status.to_string(),
                progress: if status == "completed" { 1.0 } else { last_progress },
                output_path: final_path,
                is_draft_dir,
                error,
            },
        );
    });

    Ok(job_id)
}

#[tauri::command]
pub fn cancel_ytdlp_download(
    job_id: String,
    state: State<'_, YtdlpManagerState>,
) -> Result<bool, String> {
    let (cancelled, child_slot) = {
        let jobs = lock_unpoisoned(&state.jobs);
        match jobs.get(&job_id) {
            Some(h) => (h.cancelled.clone(), h.child.clone()),
            None => return Ok(false),
        }
    };
    cancelled.store(true, Ordering::SeqCst);
    let mut slot = lock_unpoisoned(&child_slot);
    if let Some(child) = slot.as_mut() {
        Ok(child.kill().is_ok())
    } else {
        Ok(false)
    }
}
