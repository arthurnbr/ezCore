use ezcore_proto::{
    ActiveTransport, BattAndStorage, BleControlAction, ButtonConfig, DfuMode, EzCapabilities,
    EzCommand, EzEvent, EzFeatures, EzStatus, FrameDirection, HardwareRev, IncomingFrame,
    LedConfig, MeshCoreCommand, MeshCoreErrCode, PowerFlags, PowerProfile, SentAck,
    decode_usb_frame, encode_usb_frame,
};
use serde_json::Value;

fn load_vectors() -> Value {
    let raw = include_str!("../../../protocol/test_vectors.json");
    serde_json::from_str(raw).expect("valid test_vectors.json")
}

fn find_vec<'a>(root: &'a Value, group: &str, name: &str) -> &'a Value {
    root[group]
        .as_array()
        .expect("array group")
        .iter()
        .find(|v| v["name"].as_str() == Some(name))
        .expect("named vector exists")
}

#[test]
fn verify_usb_frame_vectors() {
    let root = load_vectors();
    for v in root["usb_frames"].as_array().expect("usb_frames") {
        let dir = match v["direction"].as_str().expect("dir") {
            "host_to_tag" => FrameDirection::HostToTag,
            "tag_to_host" => FrameDirection::TagToHost,
            other => panic!("unexpected dir {other}"),
        };
        let payload = hex::decode(v["payload_hex"].as_str().expect("payload_hex")).expect("hex");
        let expected_frame = hex::decode(v["frame_hex"].as_str().expect("frame_hex")).expect("hex");

        let encoded = encode_usb_frame(dir, &payload).expect("encode");
        assert_eq!(encoded, expected_frame, "vector {}", v["name"]);

        let (dec_dir, dec_payload) = decode_usb_frame(&encoded).expect("decode");
        assert_eq!(dec_dir, dir);
        assert_eq!(dec_payload, payload.as_slice());
    }
}

#[test]
fn verify_ez_command_vectors() {
    let root = load_vectors();
    let cases: [(&str, EzCommand); 9] = [
        ("get_caps", EzCommand::GetCaps),
        ("get_status", EzCommand::GetStatus),
        (
            "set_power_profile_watch",
            EzCommand::SetPowerProfile(PowerProfile::BalancedWatch),
        ),
        (
            "set_led_config_80pct",
            EzCommand::SetLedConfig(LedConfig {
                enabled: true,
                brightness: 80,
                unread_blink: true,
            }),
        ),
        (
            "set_button_config",
            EzCommand::SetButtonConfig(ButtonConfig {
                double_click_action: 1,
                triple_click_action: 2,
            }),
        ),
        (
            "ble_control_pairing_60s",
            EzCommand::BleControl(BleControlAction::EnterPairing60s),
        ),
        (
            "enter_dfu_ble_safe",
            EzCommand::EnterDfu {
                mode: DfuMode::BleOtaDfu,
                force_low_batt: false,
            },
        ),
        (
            "enter_dfu_usb_serial_forced",
            EzCommand::EnterDfu {
                mode: DfuMode::UsbSerialDfu,
                force_low_batt: true,
            },
        ),
        ("power_off", EzCommand::PowerOff),
    ];

    for (name, cmd) in cases {
        let vec = find_vec(&root, "ez_commands", name);
        let expected = hex::decode(vec["hex"].as_str().expect("hex")).expect("valid hex");
        assert_eq!(cmd.to_bytes(), expected, "encode mismatch for {name}");
        assert_eq!(
            EzCommand::from_bytes(&expected).expect("decode"),
            cmd,
            "decode mismatch for {name}"
        );
    }
}

#[test]
fn verify_ez_response_and_event_vectors() {
    let root = load_vectors();

    let caps_v = find_vec(&root, "ez_responses", "ez_caps_v5_v0_1_0");
    let caps_bytes = hex::decode(caps_v["payload_hex"].as_str().expect("hex")).expect("hex");
    let expected_caps = EzCapabilities {
        proto_ver: 1,
        hw_rev: HardwareRev::EzCoreV5,
        fw_major: 0,
        fw_minor: 1,
        fw_patch: 0,
        features_mask: EzFeatures::BLE_WATCH_LOW_POWER
            | EzFeatures::USB_ARBITER
            | EzFeatures::BLE_OTA_DFU
            | EzFeatures::USB_SERIAL_DFU
            | EzFeatures::PWM_LEDS
            | EzFeatures::PERSISTENT_QUEUE
            | EzFeatures::HW_WATCHDOG,
    };
    assert_eq!(expected_caps.to_response_payload(), caps_bytes);
    assert_eq!(
        IncomingFrame::from_bytes(&caps_bytes).expect("parse caps"),
        IncomingFrame::EzCaps(expected_caps)
    );

    let st_v = find_vec(&root, "ez_responses", "ez_status_usb_charging");
    let st_bytes = hex::decode(st_v["payload_hex"].as_str().expect("hex")).expect("hex");
    let expected_st = EzStatus {
        batt_mv: 4120,
        batt_pct: 92,
        power_flags: PowerFlags(
            PowerFlags::VBUS_PRESENT | PowerFlags::USB_CDC_READY | PowerFlags::CHARGING,
        ),
        ble_state: 1,
        unread_count: 3,
        active_transport: ActiveTransport::Usb,
    };
    assert_eq!(expected_st.to_response_payload(), st_bytes);
    assert_eq!(
        IncomingFrame::from_bytes(&st_bytes).expect("parse status"),
        IncomingFrame::EzStatus(expected_st)
    );

    let ev_cases: [(&str, EzEvent); 5] = [
        ("usb_attached", EzEvent::UsbAttached),
        ("usb_detached", EzEvent::UsbDetached),
        ("button_double_click", EzEvent::ButtonPressed(2)),
        ("charge_started", EzEvent::ChargeChanged(true)),
        ("low_battery_12pct", EzEvent::LowBattery(12)),
    ];
    for (name, ev) in ev_cases {
        let vec = find_vec(&root, "ez_events", name);
        let bytes = hex::decode(vec["payload_hex"].as_str().expect("hex")).expect("hex");
        assert_eq!(ev.to_push_payload().as_slice(), bytes.as_slice());
        assert_eq!(
            IncomingFrame::from_bytes(&bytes).expect("parse event"),
            IncomingFrame::EzEvent(ev)
        );
    }
}

#[test]
fn verify_meshcore_vectors() {
    let root = load_vectors();

    let app_start = MeshCoreCommand::AppStart {
        app_name: "ezCORE".into(),
    };
    let expected_as = hex::decode(
        find_vec(&root, "meshcore_frames", "cmd_app_start_ezcore")["hex"]
            .as_str()
            .expect("hex"),
    )
    .expect("hex");
    assert_eq!(app_start.to_bytes(), expected_as);

    let adv = MeshCoreCommand::SendSelfAdvert { flood: true };
    let expected_adv = hex::decode(
        find_vec(&root, "meshcore_frames", "cmd_send_self_advert_flood")["hex"]
            .as_str()
            .expect("hex"),
    )
    .expect("hex");
    assert_eq!(adv.to_bytes(), expected_adv);

    let batt_bytes = hex::decode(
        find_vec(&root, "meshcore_frames", "resp_batt_and_storage")["payload_hex"]
            .as_str()
            .expect("hex"),
    )
    .expect("hex");
    assert_eq!(
        IncomingFrame::from_bytes(&batt_bytes).expect("parse batt"),
        IncomingFrame::BattAndStorage(BattAndStorage {
            batt_mv: 3980,
            used_kb: 16,
            total_kb: 512,
        })
    );

    let sent_bytes = hex::decode(
        find_vec(&root, "meshcore_frames", "resp_sent_direct")["payload_hex"]
            .as_str()
            .expect("hex"),
    )
    .expect("hex");
    assert_eq!(
        IncomingFrame::from_bytes(&sent_bytes).expect("parse sent"),
        IncomingFrame::Sent(SentAck {
            is_flood: false,
            expected_ack: 0x1234_5678,
            est_timeout_ms: 1500,
        })
    );

    let wait_bytes = hex::decode(
        find_vec(&root, "meshcore_frames", "push_msg_waiting")["payload_hex"]
            .as_str()
            .expect("hex"),
    )
    .expect("hex");
    assert_eq!(
        IncomingFrame::from_bytes(&wait_bytes).expect("parse wait"),
        IncomingFrame::PushMsgWaiting
    );

    let err_bytes = hex::decode(
        find_vec(&root, "meshcore_frames", "resp_err_low_batt")["payload_hex"]
            .as_str()
            .expect("hex"),
    )
    .expect("hex");
    assert_eq!(
        IncomingFrame::from_bytes(&err_bytes).expect("parse err"),
        IncomingFrame::Err(MeshCoreErrCode::EzLowBattery)
    );
}
