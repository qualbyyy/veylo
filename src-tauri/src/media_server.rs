use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

const CHUNK_SIZE: usize = 64 * 1024;
const MAX_HEADER_BYTES: usize = 16 * 1024;

const ALLOWED_EXTENSIONS: &[&str] = &[
    "mp4", "mov", "mkv", "webm", "avi", "m4v", "mp3", "wav", "flac", "ogg", "m4a", "aac", "opus",
    "png", "jpg", "jpeg", "webp", "gif", "bmp", "svg",
];

struct MediaServerInner {
    port: u16,
    token: String,
    counter: AtomicU64,
    by_path: Mutex<HashMap<PathBuf, String>>,
    by_id: Mutex<HashMap<String, PathBuf>>,
}

#[derive(Clone)]
pub struct MediaServerState {
    inner: Arc<MediaServerInner>,
}

fn generate_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id() as u128;
    let mixed = nanos ^ (pid.wrapping_mul(0x9e37_79b9_7f4a_7c15_u128));
    let mut h1 = mixed ^ 0x517c_c1b7_2722_0a95_u128;
    let mut h2 = std::collections::hash_map::RandomState::new();
    use std::hash::{BuildHasher, Hash, Hasher};
    let mut hasher = h2.build_hasher();
    nanos.hash(&mut hasher);
    pid.hash(&mut hasher);
    let r = hasher.finish();
    h1 ^= (r as u128) << 64;
    let _ = &mut h2;
    format!("{:016x}{:016x}", (h1 >> 64) as u64, h1 as u64)
}

fn content_type_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "ogg" | "opus" => "audio/ogg",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

fn parse_range_header(raw: &str, total: u64) -> Option<(u64, u64)> {
    let trimmed = raw.trim();
    let spec = trimmed.strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;
    if total == 0 {
        return None;
    }
    if start_s.is_empty() {
        let suffix: u64 = end_s.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix);
        return Some((start, total - 1));
    }
    let start: u64 = start_s.trim().parse().ok()?;
    if start >= total {
        return None;
    }
    let end = if end_s.trim().is_empty() {
        total - 1
    } else {
        end_s.trim().parse::<u64>().ok()?.min(total - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

fn write_cors_headers(out: &mut impl Write) -> std::io::Result<()> {
    out.write_all(
        b"Access-Control-Allow-Origin: *\r\n\
Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
Access-Control-Allow-Headers: Range, Content-Type\r\n\
Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n\
Accept-Ranges: bytes\r\n\
Cache-Control: no-store\r\n\
Connection: close\r\n",
    )
}

fn handle_client(mut stream: TcpStream, inner: Arc<MediaServerInner>) {
    let _ = stream.set_nodelay(true);
    let Ok(reader_stream) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(reader_stream);

    let mut request_line = String::new();
    if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
        return;
    }
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_target = parts.next().unwrap_or("");
    let target = raw_target.split('?').next().unwrap_or("");

    let mut range_header: Option<String> = None;
    let mut read_total = request_line.len();
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line).unwrap_or(0);
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        read_total += n;
        if read_total > MAX_HEADER_BYTES {
            return;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("range") {
                range_header = Some(v.trim().to_string());
            }
        }
    }

    if method == "OPTIONS" {
        let _ = stream.write_all(b"HTTP/1.1 204 No Content\r\n");
        let _ = write_cors_headers(&mut stream);
        let _ = stream.write_all(b"\r\n");
        return;
    }

    if method != "GET" && method != "HEAD" {
        let _ = stream.write_all(b"HTTP/1.1 405 Method Not Allowed\r\n");
        let _ = write_cors_headers(&mut stream);
        let _ = stream.write_all(b"Content-Length: 0\r\n\r\n");
        return;
    }

    let expected_prefix = format!("/{}/", inner.token);
    let Some(id) = target.strip_prefix(&expected_prefix) else {
        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\n");
        let _ = write_cors_headers(&mut stream);
        let _ = stream.write_all(b"Content-Length: 0\r\n\r\n");
        return;
    };

    let path = {
        let map = match inner.by_id.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        map.get(id).cloned()
    };
    let Some(path) = path else {
        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\n");
        let _ = write_cors_headers(&mut stream);
        let _ = stream.write_all(b"Content-Length: 0\r\n\r\n");
        return;
    };

    let mut file = match File::open(&path) {
        Ok(f) => f,
        Err(_) => {
            let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\n");
            let _ = write_cors_headers(&mut stream);
            let _ = stream.write_all(b"Content-Length: 0\r\n\r\n");
            return;
        }
    };

    let total_len = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => return,
    };
    let mime = content_type_for_path(&path);

    let (status_line, start, end) = if let Some(ref rh) = range_header {
        match parse_range_header(rh, total_len) {
            Some((s, e)) => ("HTTP/1.1 206 Partial Content", s, e),
            None => {
                let _ = stream.write_all(b"HTTP/1.1 416 Range Not Satisfiable\r\n");
                let _ = write_cors_headers(&mut stream);
                let _ = write!(stream, "Content-Range: bytes */{total_len}\r\nContent-Length: 0\r\n\r\n");
                return;
            }
        }
    } else {
        ("HTTP/1.1 200 OK", 0, total_len.saturating_sub(1))
    };

    let content_len = if total_len == 0 {
        0
    } else {
        end.saturating_sub(start) + 1
    };

    if write!(stream, "{status_line}\r\nContent-Type: {mime}\r\nContent-Length: {content_len}\r\n").is_err() {
        return;
    }
    if range_header.is_some()
        && total_len > 0
        && write!(stream, "Content-Range: bytes {start}-{end}/{total_len}\r\n").is_err()
    {
        return;
    }
    if write_cors_headers(&mut stream).is_err() || stream.write_all(b"\r\n").is_err() {
        return;
    }

    if method == "HEAD" || content_len == 0 {
        return;
    }

    if file.seek(SeekFrom::Start(start)).is_err() {
        return;
    }
    let mut remaining = content_len;
    let mut buf = vec![0u8; CHUNK_SIZE];
    while remaining > 0 {
        let to_read = (remaining as usize).min(CHUNK_SIZE);
        match file.read(&mut buf[..to_read]) {
            Ok(0) => break,
            Ok(n) => {
                if stream.write_all(&buf[..n]).is_err() {
                    break;
                }
                remaining -= n as u64;
            }
            Err(_) => break,
        }
    }
}

pub fn start_media_server() -> Result<MediaServerState, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Не удалось запустить локальный медиасервер: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Не удалось получить порт медиасервера: {e}"))?
        .port();

    let inner = Arc::new(MediaServerInner {
        port,
        token: generate_token(),
        counter: AtomicU64::new(1),
        by_path: Mutex::new(HashMap::new()),
        by_id: Mutex::new(HashMap::new()),
    });

    let thread_inner = inner.clone();
    std::thread::spawn(move || {
        for incoming in listener.incoming() {
            let Ok(stream) = incoming else {
                continue;
            };
            let cloned = thread_inner.clone();
            std::thread::spawn(move || handle_client(stream, cloned));
        }
    });

    Ok(MediaServerState { inner })
}

#[tauri::command]
pub fn register_media_url(
    path: String,
    state: tauri::State<'_, MediaServerState>,
) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Пустой путь к медиафайлу".to_string());
    }
    let canonical = Path::new(trimmed)
        .canonicalize()
        .map_err(|e| format!("Файл не найден: {e}"))?;
    if !canonical.is_file() {
        return Err("Указанный путь не является файлом".to_string());
    }
    let ext = canonical
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if !ALLOWED_EXTENSIONS.contains(&ext.as_str()) {
        return Err("Неподдерживаемый формат медиафайла".to_string());
    }

    let inner = &state.inner;
    {
        let map = match inner.by_path.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        if let Some(existing_id) = map.get(&canonical) {
            return Ok(format!("http://127.0.0.1:{}/{}/{}", inner.port, inner.token, existing_id));
        }
    }

    let id = format!("m{}", inner.counter.fetch_add(1, Ordering::SeqCst));
    {
        let mut by_path = match inner.by_path.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        let mut by_id = match inner.by_id.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        by_path.insert(canonical.clone(), id.clone());
        by_id.insert(id.clone(), canonical);
    }

    Ok(format!("http://127.0.0.1:{}/{}/{}", inner.port, inner.token, id))
}
