use ezcore_proto::{
    ActiveTransport, BattAndStorage, BleControlAction, ButtonConfig, DfuMode, EzCapabilities,
    EzCommand, EzEvent, EzFeatures, EzPeerCaps, EzPeerCapsEntry, EzResponse, EzRichPayload,
    EzRichPush, EzRichTarget, EzStatus, FrameDirection, HardwareRev, IncomingFrame, LedConfig,
    MeshCoreCommand, MeshCoreErrCode, PowerFlags, PowerProfile, SentAck, compute_msg_id_32,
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
    let cases: [(&str, EzCommand); 12] = [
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
        ("get_peer_caps", EzCommand::GetPeerCaps),
        (
            "send_rich_channel_reaction",
            EzCommand::SendRich {
                target: EzRichTarget::Channel(0),
                payload: EzRichPayload::reaction_add(0x4C92_1090, "👍"),
            },
        ),
        (
            "send_rich_direct_reply",
            EzCommand::SendRich {
                target: EzRichTarget::Direct([0x11, 0x22, 0x33, 0x44, 0x55, 0x66]),
                payload: EzRichPayload::reply_link(0x4C92_1090, 0x1234_5678),
            },
        ),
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

#[test]
fn verify_msg_id_32_and_rich_vectors() {
    let root = load_vectors();

    let id_v = find_vec(&root, "msg_id_32", "hello_ezcore");
    let prefix_bytes =
        hex::decode(id_v["sender_prefix_hex"].as_str().expect("prefix_hex")).expect("hex");
    let prefix: [u8; 6] = prefix_bytes.try_into().expect("6-byte prefix");
    let ts = id_v["timestamp"].as_u64().expect("ts") as u32;
    let text = id_v["text"].as_str().expect("text");
    let expected_id = id_v["msg_id_32"].as_u64().expect("msg_id_32") as u32;
    assert_eq!(compute_msg_id_32(&prefix, ts, text), expected_id);

    let react_v = find_vec(&root, "ez_rich_payloads", "reaction_add_thumbs_up");
    let react_hex = hex::decode(react_v["hex"].as_str().expect("hex")).expect("hex");
    let react = EzRichPayload::reaction_add(expected_id, "👍");
    assert_eq!(react.encode(), react_hex);
    let react_dec = EzRichPayload::decode(&react_hex).expect("decode react");
    assert_eq!(react_dec, react);
    assert_eq!(react_dec.emoji_str(), Some("👍"));

    let reply_v = find_vec(&root, "ez_rich_payloads", "reply_link");
    let reply_hex = hex::decode(reply_v["hex"].as_str().expect("hex")).expect("hex");
    let reply = EzRichPayload::reply_link(expected_id, 0x1234_5678);
    assert_eq!(reply.encode(), reply_hex);
    let reply_dec = EzRichPayload::decode(&reply_hex).expect("decode reply");
    assert_eq!(reply_dec, reply);
    assert_eq!(reply_dec.reply_msg_id(), Some(0x1234_5678));

    let peer_caps_v = find_vec(&root, "ez_rich_responses", "peer_caps_two_nodes");
    let peer_caps_bytes =
        hex::decode(peer_caps_v["payload_hex"].as_str().expect("hex")).expect("hex");
    let expected_peer_caps = EzResponse::PeerCaps(vec![
        EzPeerCapsEntry {
            pub_key_prefix: [0xA1, 0xB2, 0xC3, 0xD4, 0xE5, 0xF6],
            caps: EzPeerCaps::TRAVELER_V1,
        },
        EzPeerCapsEntry {
            pub_key_prefix: [0x11, 0x22, 0x33, 0x44, 0x55, 0x66],
            caps: EzPeerCaps::new(true, true, true, 1, 2),
        },
    ]);
    assert_eq!(expected_peer_caps.to_bytes(), peer_caps_bytes);
    assert_eq!(
        EzResponse::from_bytes(&peer_caps_bytes).expect("decode peer caps"),
        expected_peer_caps
    );

    let push_ch_v = find_vec(&root, "ez_rich_responses", "push_rich_channel_reaction");
    let push_ch_bytes =
        hex::decode(push_ch_v["payload_hex"].as_str().expect("hex")).expect("hex");
    let expected_push_ch = EzResponse::PushRich(EzRichPush {
        target: EzRichTarget::Channel(0),
        sender_prefix: [0xA1, 0xB2, 0xC3, 0xD4, 0xE5, 0xF6],
        payload: react,
    });
    assert_eq!(expected_push_ch.to_bytes(), push_ch_bytes);
    assert_eq!(
        EzResponse::from_bytes(&push_ch_bytes).expect("decode push ch"),
        expected_push_ch
    );

    let push_dm_v = find_vec(&root, "ez_rich_responses", "push_rich_direct_reply");
    let push_dm_bytes =
        hex::decode(push_dm_v["payload_hex"].as_str().expect("hex")).expect("hex");
    let expected_push_dm = EzResponse::PushRich(EzRichPush {
        target: EzRichTarget::Direct([0x11, 0x22, 0x33, 0x44, 0x55, 0x66]),
        sender_prefix: [0xA1, 0xB2, 0xC3, 0xD4, 0xE5, 0xF6],
        payload: reply,
    });
    assert_eq!(expected_push_dm.to_bytes(), push_dm_bytes);
    assert_eq!(
        EzResponse::from_bytes(&push_dm_bytes).expect("decode push dm"),
        expected_push_dm
    );
}
