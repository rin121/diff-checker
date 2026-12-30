use std::path::Path;

use serde::{Deserialize, Serialize};

const MAX_FILE_BYTES: u64 = 50 * 1024 * 1024;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Eol {
    #[default]
    Lf,
    Crlf,
    Cr,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Encoding {
    #[default]
    Utf8,
    Utf8Bom,
    Utf16Le,
    Utf16Be,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub name: String,
    pub content: String,
    pub eol: Eol,
    pub encoding: Encoding,
}

fn decode(bytes: &[u8]) -> Result<(String, Encoding), String> {
    let utf16 = |rest: &[u8], conv: fn([u8; 2]) -> u16| {
        if rest.len() % 2 != 0 {
            return Err("Invalid UTF-16 file".to_string());
        }
        let units: Vec<u16> = rest.chunks_exact(2).map(|c| conv([c[0], c[1]])).collect();
        String::from_utf16(&units).map_err(|_| "Invalid UTF-16 file".to_string())
    };
    let utf8 = |b: &[u8]| {
        if b.iter().take(8000).any(|&c| c == 0) {
            return Err("This looks like a binary file".to_string());
        }
        String::from_utf8(b.to_vec()).map_err(|_| "Only UTF-8 and UTF-16 text files are supported".to_string())
    };
    match bytes {
        [0xEF, 0xBB, 0xBF, rest @ ..] => Ok((utf8(rest)?, Encoding::Utf8Bom)),
        [0xFF, 0xFE, rest @ ..] => Ok((utf16(rest, u16::from_le_bytes)?, Encoding::Utf16Le)),
        [0xFE, 0xFF, rest @ ..] => Ok((utf16(rest, u16::from_be_bytes)?, Encoding::Utf16Be)),
        _ => Ok((utf8(bytes)?, Encoding::Utf8)),
    }
}

fn detect_eol(text: &str) -> Eol {
    match text.find(['\r', '\n']) {
        Some(i) if text[i..].starts_with("\r\n") => Eol::Crlf,
        Some(i) if text[i..].starts_with('\r') => Eol::Cr,
        _ => Eol::Lf,
    }
}

fn normalize_eol(text: String) -> String {
    if text.contains('\r') {
        text.replace("\r\n", "\n").replace('\r', "\n")
    } else {
        text
    }
}

fn encode(content: &str, eol: Eol, encoding: Encoding) -> Vec<u8> {
    let text = match eol {
        Eol::Lf => content.to_string(),
        Eol::Crlf => content.replace('\n', "\r\n"),
        Eol::Cr => content.replace('\n', "\r"),
    };
    match encoding {
        Encoding::Utf8 => text.into_bytes(),
        Encoding::Utf8Bom => [&[0xEF, 0xBB, 0xBF][..], text.as_bytes()].concat(),
        Encoding::Utf16Le => [0xFF, 0xFE]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_le_bytes))
            .collect(),
        Encoding::Utf16Be => [0xFE, 0xFF]
            .into_iter()
            .chain(text.encode_utf16().flat_map(u16::to_be_bytes))
            .collect(),
    }
}

pub fn file_name(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string())
}

pub fn read(path: &str) -> Result<TextFile, String> {
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("Please choose a file".into());
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err("File is larger than 50 MB".into());
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    let (text, encoding) = decode(&bytes)?;
    Ok(TextFile {
        name: file_name(path),
        eol: detect_eol(&text),
        content: normalize_eol(text),
        encoding,
    })
}

pub fn write(path: &str, content: &str, eol: Eol, encoding: Encoding) -> Result<String, String> {
    std::fs::write(path, encode(content, eol, encoding)).map_err(|e| e.to_string())?;
    Ok(file_name(path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_eol_and_encoding() {
        for eol in [Eol::Lf, Eol::Crlf, Eol::Cr] {
            for enc in [Encoding::Utf8, Encoding::Utf8Bom, Encoding::Utf16Le, Encoding::Utf16Be] {
                let (text, decoded) = decode(&encode("Tiếng Việt\nhai\n", eol, enc)).unwrap();
                assert_eq!(decoded, enc);
                assert_eq!(detect_eol(&text), eol);
                assert_eq!(normalize_eol(text), "Tiếng Việt\nhai\n");
            }
        }
    }

    #[test]
    fn rejects_binary() {
        assert!(decode(&[0x89, 0x50, 0x00, 0x01]).is_err());
    }
}
