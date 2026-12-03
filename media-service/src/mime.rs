//! Extension -> Content-Type mapping (mirrors Apache AddType in server/config.conf plus common video types).

pub fn mime_for_ext(ext: &str) -> &'static str {
    match ext.to_ascii_lowercase().as_str() {
        "m3u8" => "application/vnd.apple.mpegurl",
        "ts" => "video/mp2t",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "mov" => "video/quicktime",
        "m4s" => "video/iso.segment",
        "vtt" => "text/vtt",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "json" => "application/json",
        "log" | "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

pub fn mime_for_path(path: &std::path::Path) -> &'static str {
    mime_for_ext(path.extension().and_then(|e| e.to_str()).unwrap_or(""))
}

/// Minimal magic-byte sniffing for the allowed upload types (replacement for PHP finfo).
pub fn sniff_video_mime(head: &[u8]) -> &'static str {
    if head.len() >= 12 && &head[4..8] == b"ftyp" {
        return if &head[8..12] == b"qt  " { "video/quicktime" } else { "video/mp4" };
    }
    if head.len() >= 8 && matches!(&head[4..8], b"moov" | b"mdat" | b"free" | b"wide" | b"skip") {
        return "video/quicktime";
    }
    if head.len() >= 4 && head[..4] == [0x1A, 0x45, 0xDF, 0xA3] {
        let window = &head[..head.len().min(64)];
        return if window.windows(4).any(|w| w == b"webm") { "video/webm" } else { "video/x-matroska" };
    }
    if head.len() >= 12 && &head[..4] == b"RIFF" && &head[8..12] == b"AVI " {
        return "video/x-msvideo";
    }
    "application/octet-stream"
}

pub const ALLOWED_EXT: [&str; 5] = ["mp4", "mkv", "avi", "mov", "webm"];
pub const ALLOWED_MIME: [&str; 5] =
    ["video/mp4", "video/x-matroska", "video/x-msvideo", "video/quicktime", "video/webm"];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_known_types() {
        assert_eq!(mime_for_ext("m3u8"), "application/vnd.apple.mpegurl");
        assert_eq!(mime_for_ext("TS"), "video/mp2t");
        assert_eq!(mime_for_ext("mp4"), "video/mp4");
        assert_eq!(mime_for_ext("webm"), "video/webm");
        assert_eq!(mime_for_ext("mkv"), "video/x-matroska");
        assert_eq!(mime_for_ext("xyz"), "application/octet-stream");
        assert_eq!(mime_for_path(std::path::Path::new("a/b/c.m3u8")), "application/vnd.apple.mpegurl");
    }

    #[test]
    fn sniffs() {
        let mut mp4 = vec![0, 0, 0, 0x18];
        mp4.extend_from_slice(b"ftypisom");
        mp4.extend_from_slice(b"isom");
        assert_eq!(sniff_video_mime(&mp4), "video/mp4");
        let mut webm = vec![0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x82, 0x84];
        webm.extend_from_slice(b"webm");
        assert_eq!(sniff_video_mime(&webm), "video/webm");
        assert_eq!(sniff_video_mime(b"<?php echo 1; ?>....."), "application/octet-stream");
    }
}
