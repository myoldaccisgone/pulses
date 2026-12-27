use std::{env, fs, path::PathBuf};

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = !0u32;
    for &byte in bytes {
        crc ^= byte as u32;
        for _ in 0..8 {
            crc = (crc >> 1) ^ (0xedb88320 & (0u32.wrapping_sub(crc & 1)));
        }
    }
    !crc
}

fn adler32(bytes: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &byte in bytes {
        a = (a + byte as u32) % 65521;
        b = (b + a) % 65521;
    }
    (b << 16) | a
}

fn png_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let mut checksum = Vec::with_capacity(4 + data.len());
    checksum.extend_from_slice(kind);
    checksum.extend_from_slice(data);
    out.extend_from_slice(&crc32(&checksum).to_be_bytes());
}

fn make_icon() -> Vec<u8> {
    const SIZE: usize = 64;
    let mut raw = Vec::with_capacity(SIZE * (1 + SIZE * 4));
    for y in 0..SIZE {
        raw.push(0);
        for x in 0..SIZE {
            let dx = x as f32 - 31.5;
            let dy = y as f32 - 31.5;
            let radius = (dx * dx + dy * dy).sqrt();
            let (r, g, b) = if (radius - 21.0).abs() < 2.0 {
                (66, 214, 197)
            } else if radius < 6.0 {
                (225, 255, 250)
            } else {
                (8, 11, 16)
            };
            raw.extend_from_slice(&[r, g, b, 255]);
        }
    }

    // A valid zlib stream using uncompressed DEFLATE blocks (small icon payload).
    let mut zlib = vec![0x78, 0x01, 0x01];
    let len = raw.len() as u16;
    zlib.extend_from_slice(&len.to_le_bytes());
    zlib.extend_from_slice(&(!len).to_le_bytes());
    zlib.extend_from_slice(&raw);
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&(SIZE as u32).to_be_bytes());
    ihdr.extend_from_slice(&(SIZE as u32).to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    png_chunk(&mut png, b"IHDR", &ihdr);
    png_chunk(&mut png, b"IDAT", &zlib);
    png_chunk(&mut png, b"IEND", &[]);
    png
}

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let icon_dir = manifest_dir.join("icons");
    let icon_path = icon_dir.join("icon.png");
    if !icon_path.exists() {
        fs::create_dir_all(&icon_dir).expect("create Tauri icon directory");
        fs::write(&icon_path, make_icon()).expect("generate fallback PULSES app icon");
    }
    println!("cargo:rerun-if-changed=build.rs");
    tauri_build::build();
}
