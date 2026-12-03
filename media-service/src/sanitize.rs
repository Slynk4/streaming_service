//! Filename / path sanitising, ported 1:1 from upload.php and shared/video_utils.php.
//! PHP `preg_replace` without /u works on bytes, so non-ASCII chars become one `_` per UTF-8 byte.

use percent_encoding::{utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};

/// PHP rawurlencode: keep only A-Za-z0-9 - _ . ~
const RAW: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'_').remove(b'.').remove(b'~');

pub fn rawurlencode(s: &str) -> String {
    utf8_percent_encode(s, RAW).to_string()
}

pub fn php_trim(s: &str) -> &str {
    s.trim_matches(|c| matches!(c, ' ' | '\t' | '\n' | '\r' | '\0' | '\x0B'))
}

pub fn php_basename(s: &str) -> &str {
    let t = s.trim_end_matches('/');
    t.rsplit('/').next().unwrap_or("")
}

/// PHP pathinfo(..., PATHINFO_EXTENSION) (on the basename).
pub fn php_ext(s: &str) -> &str {
    let b = php_basename(s);
    match b.rfind('.') {
        Some(i) => &b[i + 1..],
        None => "",
    }
}

/// PHP pathinfo(..., PATHINFO_FILENAME).
pub fn php_filename(s: &str) -> &str {
    let b = php_basename(s);
    match b.rfind('.') {
        Some(i) => &b[..i],
        None => b,
    }
}

/// Replace every byte outside [A-Za-z0-9-_] with '_' (byte-wise like PHP without /u).
pub fn sanitize_name(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' { b as char } else { '_' })
        .collect()
}

/// preg_replace('/[\x00-\x1F\x7F]/u', '', ...)
pub fn strip_control(s: &str) -> String {
    s.chars().filter(|c| !matches!(*c as u32, 0..=0x1F | 0x7F)).collect()
}

/// buildFilmDirName()
pub fn film_dir_name(file_name: &str) -> String {
    let s = sanitize_name(php_filename(file_name));
    if s.is_empty() { "film".into() } else { s }
}

/// buildHlsFilename(): replace last extension with .m3u8, else append.
pub fn hls_filename(file_name: &str) -> String {
    if let Some(i) = file_name.rfind('.') {
        let tail = &file_name[i + 1..];
        if !tail.is_empty() && !tail.contains('/') && !tail.contains('\\') {
            return format!("{}.m3u8", &file_name[..i]);
        }
    }
    format!("{file_name}.m3u8")
}

/// Target filename when the client sent `filename`. Err => 422 "Nome file non valido."
pub fn requested_target_name(requested: &str, ext: &str) -> Result<String, ()> {
    let mut unique = strip_control(php_basename(requested));
    if php_trim(&unique).is_empty() || unique == "." || unique == ".." {
        return Err(());
    }
    if !unique.to_lowercase().ends_with(&format!(".{ext}")) {
        unique.push('.');
        unique.push_str(ext);
    }
    Ok(unique)
}

/// Target filename derived from the original upload name (no `filename` field).
pub fn generated_target_name(original: &str, ext: &str, uniq: &str) -> String {
    format!("{}_{}.{}", sanitize_name(php_filename(original)).to_lowercase(), uniq, ext)
}

/// PHP (int) cast of a string.
pub fn php_intval(s: &str) -> i64 {
    let t = s.trim_start_matches(|c: char| c.is_ascii_whitespace());
    let (neg, rest) = match t.as_bytes().first() {
        Some(b'-') => (true, &t[1..]),
        Some(b'+') => (false, &t[1..]),
        _ => (false, t),
    };
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    let v = digits.parse::<i64>().unwrap_or(if digits.is_empty() { 0 } else { i64::MAX });
    if neg { -v } else { v }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn basics() {
        assert_eq!(php_ext("Movie.MP4"), "MP4");
        assert_eq!(php_ext("noext"), "");
        assert_eq!(php_ext(".mp4"), "mp4");
        assert_eq!(php_filename("a.b.mp4"), "a.b");
        assert_eq!(php_basename("../../etc/passwd"), "passwd");
        assert_eq!(php_basename("dir/"), "dir");
    }

    #[test]
    fn dir_names() {
        assert_eq!(film_dir_name("My Movie (2020).mp4"), "My_Movie__2020_");
        assert_eq!(film_dir_name(".mp4"), "film");
        assert_eq!(sanitize_name("Serie/../x"), "Serie____x");
        // non-ASCII: one underscore per UTF-8 byte, like PHP without /u
        assert_eq!(sanitize_name("é"), "__");
    }

    #[test]
    fn hls_names() {
        assert_eq!(hls_filename("movie.mp4"), "movie.m3u8");
        assert_eq!(hls_filename("a.b.mkv"), "a.b.m3u8");
        assert_eq!(hls_filename("noext"), "noext.m3u8");
        assert_eq!(hls_filename("x."), "x..m3u8");
    }

    #[test]
    fn requested_names() {
        assert_eq!(requested_target_name("../../evil.mp4", "mp4").unwrap(), "evil.mp4");
        assert_eq!(requested_target_name("ep01", "mp4").unwrap(), "ep01.mp4");
        assert_eq!(requested_target_name("EP01.MP4", "mp4").unwrap(), "EP01.MP4");
        assert_eq!(requested_target_name("a\u{0}b\n.mp4", "mp4").unwrap(), "ab.mp4");
        assert!(requested_target_name("..", "mp4").is_err());
        assert!(requested_target_name("dir/", "mp4").is_ok()); // basename "dir" -> "dir.mp4"
        assert!(requested_target_name("\u{1}", "mp4").is_err());
    }

    #[test]
    fn generated_and_enc() {
        assert_eq!(generated_target_name("Big Film.MKV", "mkv", "abc"), "big_film_abc.mkv");
        assert_eq!(rawurlencode("a b+c.mp4"), "a%20b%2Bc.mp4");
    }

    #[test]
    fn intval() {
        assert_eq!(php_intval("12abc"), 12);
        assert_eq!(php_intval("abc"), 0);
        assert_eq!(php_intval(" -3"), -3);
        assert_eq!(php_intval(""), 0);
    }
}
