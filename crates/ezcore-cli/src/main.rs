//! Developer CLI for ezCORE (`ezcore`).
//!
//! Lets you test framing, protocol commands, USB/BLE discovery, and DFU triggers
//! on the Seeed devkit today and on ezCORE V5 once assembled.

use ezcore_core::MIN_OTA_BATTERY_PCT;
use ezcore_proto::{DfuMode, EzCommand, FrameDirection, encode_usb_frame};

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("inspect") => {
            let cmd = EzCommand::GetCaps;
            let frame = encode_usb_frame(FrameDirection::HostToTag, &cmd.to_bytes())
                .expect("valid frame");
            println!("EZ_GET_CAPS USB frame: {:02X?}", frame);
            let dfu = EzCommand::EnterDfu {
                mode: DfuMode::BleOtaDfu,
                force_low_batt: false,
            };
            let dfu_frame = encode_usb_frame(FrameDirection::HostToTag, &dfu.to_bytes())
                .expect("valid frame");
            println!(
                "EZ_ENTER_DFU(BLE) USB frame: {:02X?} (seuil batterie min: {}%)",
                dfu_frame, MIN_OTA_BATTERY_PCT
            );
        }
        Some("version") | Some("--version") | Some("-V") => {
            println!("ezcore-cli {}", env!("CARGO_PKG_VERSION"));
        }
        _ => {
            println!(
                "ezcore — compagnon CLI ezCORE\n\n\
                 Commandes :\n\
                   ezcore inspect   Affiche des trames de référence USB/BLE\n\
                   ezcore version   Affiche la version\n\n\
                 Specs : docs/specs/00-architecture.md"
            );
        }
    }
}
