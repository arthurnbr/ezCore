//! MeshCore USB CDC framing (`<` host->tag, `>` tag->host, 2-byte LE length).

use alloc::vec::Vec;

use crate::{MAX_FRAME_PAYLOAD, ProtoError};

pub const FRAME_START_HOST_TO_TAG: u8 = b'<'; // 0x3C
pub const FRAME_START_TAG_TO_HOST: u8 = b'>'; // 0x3E

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrameDirection {
    HostToTag,
    TagToHost,
}

impl FrameDirection {
    pub fn start_byte(self) -> u8 {
        match self {
            Self::HostToTag => FRAME_START_HOST_TO_TAG,
            Self::TagToHost => FRAME_START_TAG_TO_HOST,
        }
    }
}

/// Encode a payload into a MeshCore USB CDC frame.
pub fn encode_usb_frame(direction: FrameDirection, payload: &[u8]) -> Result<Vec<u8>, ProtoError> {
    if payload.is_empty() || payload.len() > MAX_FRAME_PAYLOAD {
        return Err(ProtoError::InvalidLength(payload.len()));
    }
    let len = payload.len() as u16;
    let mut out = Vec::with_capacity(3 + payload.len());
    out.push(direction.start_byte());
    out.extend_from_slice(&len.to_le_bytes());
    out.extend_from_slice(payload);
    Ok(out)
}

/// Decode a single complete USB CDC frame from a byte slice.
pub fn decode_usb_frame(bytes: &[u8]) -> Result<(FrameDirection, &[u8]), ProtoError> {
    if bytes.len() < 4 {
        return Err(ProtoError::Truncated);
    }
    let dir = match bytes[0] {
        FRAME_START_HOST_TO_TAG => FrameDirection::HostToTag,
        FRAME_START_TAG_TO_HOST => FrameDirection::TagToHost,
        other => return Err(ProtoError::InvalidStartByte(other)),
    };
    let len = u16::from_le_bytes([bytes[1], bytes[2]]) as usize;
    if len == 0 || len > MAX_FRAME_PAYLOAD {
        return Err(ProtoError::InvalidLength(len));
    }
    if bytes.len() < 3 + len {
        return Err(ProtoError::Truncated);
    }
    Ok((dir, &bytes[3..3 + len]))
}

/// Incremental streaming decoder for USB CDC byte streams.
#[derive(Debug, Default)]
pub struct FrameDecoder {
    buf: Vec<u8>,
}

impl FrameDecoder {
    pub fn new() -> Self {
        Self { buf: Vec::new() }
    }

    pub fn push(&mut self, data: &[u8]) {
        self.buf.extend_from_slice(data);
    }

    /// Pop the next complete frame from the internal buffer, skipping any leading noise bytes.
    pub fn next_frame(&mut self) -> Option<(FrameDirection, Vec<u8>)> {
        loop {
            let start_pos = self
                .buf
                .iter()
                .position(|&b| b == FRAME_START_HOST_TO_TAG || b == FRAME_START_TAG_TO_HOST)?;
            if start_pos > 0 {
                self.buf.drain(..start_pos);
            }
            if self.buf.len() < 3 {
                return None;
            }
            let len = u16::from_le_bytes([self.buf[1], self.buf[2]]) as usize;
            if len == 0 || len > MAX_FRAME_PAYLOAD {
                // Corrupt header: drop start byte and resync.
                self.buf.remove(0);
                continue;
            }
            if self.buf.len() < 3 + len {
                return None;
            }
            let dir = if self.buf[0] == FRAME_START_HOST_TO_TAG {
                FrameDirection::HostToTag
            } else {
                FrameDirection::TagToHost
            };
            let payload = self.buf[3..3 + len].to_vec();
            self.buf.drain(..3 + len);
            return Some((dir, payload));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_usb_frame() {
        let payload = [0xE0, 0x01, 0x02];
        let encoded = encode_usb_frame(FrameDirection::HostToTag, &payload).expect("encode");
        assert_eq!(encoded, [b'<', 3, 0, 0xE0, 0x01, 0x02]);
        let (dir, decoded) = decode_usb_frame(&encoded).expect("decode");
        assert_eq!(dir, FrameDirection::HostToTag);
        assert_eq!(decoded, &payload);
    }

    #[test]
    fn streaming_decoder_handles_noise_and_split_chunks() {
        let f1 = encode_usb_frame(FrameDirection::TagToHost, &[0x00]).expect("encode f1");
        let f2 =
            encode_usb_frame(FrameDirection::TagToHost, &[0xE0, 0xE1, 0x42]).expect("encode f2");

        let mut dec = FrameDecoder::new();
        dec.push(&[0xFF, 0x00]); // leading noise
        dec.push(&f1[..2]);
        assert!(dec.next_frame().is_none());
        dec.push(&f1[2..]);
        dec.push(&f2);

        let (d1, p1) = dec.next_frame().expect("frame 1");
        assert_eq!(d1, FrameDirection::TagToHost);
        assert_eq!(p1, [0x00]);

        let (d2, p2) = dec.next_frame().expect("frame 2");
        assert_eq!(d2, FrameDirection::TagToHost);
        assert_eq!(p2, [0xE0, 0xE1, 0x42]);
        assert!(dec.next_frame().is_none());
    }
}
