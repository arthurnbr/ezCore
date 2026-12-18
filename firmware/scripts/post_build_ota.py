Import("env")
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import zipfile


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def crc16_ccitt(data, init=0xFFFF):
    """Nordic DFU CRC16-CCITT (bit-reversed polynomial 0x8408, initial 0xFFFF)."""
    crc = init
    for byte in data:
        crc = (crc >> 8 & 0x00FF) | (crc << 8 & 0xFF00)
        crc ^= byte
        crc ^= (crc & 0x00FF) >> 4
        crc ^= (crc << 8) << 4
        crc ^= ((crc & 0x00FF) << 4) << 1
        crc &= 0xFFFF
    return crc


def parse_intel_hex_to_bin(hex_path):
    """Pure-Python Intel HEX -> contiguous binary image converter."""
    segments = {}
    upper_addr = 0
    with open(hex_path, "r", encoding="ascii") as f:
        for line in f:
            line = line.strip()
            if not line or not line.startswith(":"):
                continue
            byte_count = int(line[1:3], 16)
            addr = int(line[3:7], 16)
            rec_type = int(line[7:9], 16)
            payload = bytes.fromhex(line[9 : 9 + byte_count * 2])
            if rec_type == 0x00:
                full_addr = upper_addr + addr
                for i, b in enumerate(payload):
                    segments[full_addr + i] = b
            elif rec_type == 0x01:
                break
            elif rec_type == 0x02:
                upper_addr = int.from_bytes(payload, "big") << 4
            elif rec_type == 0x04:
                upper_addr = int.from_bytes(payload, "big") << 16

    if not segments:
        raise RuntimeError(f"Empty Intel HEX file: {hex_path}")
    min_addr = min(segments.keys())
    max_addr = max(segments.keys())
    buf = bytearray(b"\xFF" * (max_addr - min_addr + 1))
    for a, b in segments.items():
        buf[a - min_addr] = b
    return bytes(buf)


def create_nordic_dfu_zip_fallback(hex_path, zip_path, stem, sd_req=0x0123, hw_ver=52):
    """Creates a valid Adafruit/Nordic Legacy DFU ZIP package (.bin + .dat + manifest.json)."""
    app_bin = parse_intel_hex_to_bin(hex_path)
    app_crc = crc16_ccitt(app_bin)

    # Adafruit/Nordic Legacy DFU init packet (.dat):
    #   uint16 device_type (0x0052 for nRF52)
    #   uint16 device_revision (0xFFFF = any)
    #   uint32 application_version (0xFFFFFFFF = any)
    #   uint16 softdevice_len (1)
    #   uint16 softdevice_req[0] (0x0123 for S140 7.3.0)
    #   uint16 crc16 (Nordic CRC16-CCITT over app_bin)
    init_dat = struct.pack(
        "<HHIHHH",
        hw_ver,
        0xFFFF,
        0xFFFFFFFF,
        1,
        sd_req,
        app_crc,
    )

    bin_name = f"{stem}.bin"
    dat_name = f"{stem}.dat"
    dfu_manifest = {
        "manifest": {
            "application": {
                "bin_file": bin_name,
                "dat_file": dat_name,
                "init_packet_data": {
                    "application_version": 0xFFFFFFFF,
                    "device_revision": 0xFFFF,
                    "device_type": hw_ver,
                    "firmware_crc16": app_crc,
                    "softdevice_req": [sd_req],
                },
            },
            "dfu_version": 0.5,
        }
    }

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(bin_name, app_bin)
        zf.writestr(dat_name, init_dat)
        zf.writestr("manifest.json", json.dumps(dfu_manifest, indent=2))


def find_adafruit_nrfutil(env):
    """Locate adafruit-nrfutil in PlatformIO packages or PATH."""
    candidates = []
    p = shutil.which("adafruit-nrfutil")
    if p:
        candidates.append([p])

    try:
        pkg_dir = env.PioPlatform().get_package_dir("tool-adafruit-nrfutil")
        if pkg_dir:
            for rel in ("adafruit-nrfutil", "adafruit-nrfutil.py", "bin/adafruit-nrfutil"):
                cand = os.path.join(pkg_dir, rel)
                if os.path.isfile(cand):
                    if cand.endswith(".py"):
                        candidates.append([sys.executable, cand])
                    else:
                        candidates.append([cand])
    except Exception:
        pass
    return candidates


def extract_define(env, name, default):
    for item in env.get("CPPDEFINES", []):
        if isinstance(item, (list, tuple)) and len(item) >= 2 and item[0] == name:
            return str(item[1])
        if isinstance(item, str) and item.startswith(name + "="):
            return item.split("=", 1)[1]
    return str(default)


def after_build(source, target, env):
    project_dir = env["PROJECT_DIR"]
    dist_dir = os.path.join(project_dir, "dist")
    os.makedirs(dist_dir, exist_ok=True)

    hex_src = os.path.join(env.subst("$BUILD_DIR"), "firmware.hex")
    if not os.path.exists(hex_src):
        print(f"[ezCORE OTA] WARNING: {hex_src} not found, skipping OTA packaging")
        return

    pioenv = env["PIOENV"]
    board_short = pioenv.replace("ezcore_", "") if pioenv.startswith("ezcore_") else pioenv
    fw_major = extract_define(env, "EZCORE_FW_MAJOR", 0)
    fw_minor = extract_define(env, "EZCORE_FW_MINOR", 1)
    fw_patch = extract_define(env, "EZCORE_FW_PATCH", 0)
    hw_rev = int(extract_define(env, "EZCORE_HW_REV", 0))
    version = f"{fw_major}.{fw_minor}.{fw_patch}"

    stem = f"ezcore_{board_short}_v{version}"
    hex_dst = os.path.join(dist_dir, f"{stem}.hex")
    uf2_dst = os.path.join(dist_dir, f"{stem}.uf2")
    zip_dst = os.path.join(dist_dir, f"{stem}_dfu.zip")

    # 1. Copy HEX
    shutil.copy2(hex_src, hex_dst)
    print(f"[ezCORE OTA] HEX  -> {hex_dst}")

    # 2. Generate UF2 via vendored uf2conv.py (-f 0xADA52840 for nRF52840)
    uf2conv_py = os.path.join(
        project_dir, "upstream", "meshcore", "bin", "uf2conv", "uf2conv.py"
    )
    if os.path.isfile(uf2conv_py):
        cmd = [
            sys.executable,
            uf2conv_py,
            "-f",
            "0xADA52840",
            "-c",
            hex_dst,
            "-o",
            uf2_dst,
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode == 0 and os.path.isfile(uf2_dst):
            print(f"[ezCORE OTA] UF2  -> {uf2_dst}")
        else:
            print(f"[ezCORE OTA] ERROR generating UF2: {res.stderr or res.stdout}")
    else:
        print(f"[ezCORE OTA] WARNING: uf2conv.py not found at {uf2conv_py}")

    # 3. Generate Nordic DFU ZIP (adafruit-nrfutil if available, else pure-Python Nordic DFU packer)
    dfu_generated = False
    for tool_cmd in find_adafruit_nrfutil(env):
        cmd = tool_cmd + [
            "dfu",
            "genpkg",
            "--dev-type",
            "0x0052",
            "--sd-req",
            "0x0123",
            "--application",
            hex_dst,
            zip_dst,
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode == 0 and os.path.isfile(zip_dst):
            print(f"[ezCORE OTA] DFU  -> {zip_dst} (via adafruit-nrfutil)")
            dfu_generated = True
            break

    if not dfu_generated:
        create_nordic_dfu_zip_fallback(hex_dst, zip_dst, stem, sd_req=0x0123, hw_ver=52)
        print(f"[ezCORE OTA] DFU  -> {zip_dst} (via built-in Nordic DFU packer)")

    # 4. Update aggregated firmware/dist/manifest.json
    manifest_path = os.path.join(dist_dir, "manifest.json")
    manifest = {"schema_version": 1, "targets": {}}
    if os.path.isfile(manifest_path):
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                existing = json.load(f)
            if isinstance(existing, dict) and isinstance(existing.get("targets"), dict):
                manifest = existing
        except Exception:
            pass

    def file_meta(path):
        if not os.path.isfile(path):
            return None
        return {
            "filename": os.path.basename(path),
            "size": os.path.getsize(path),
            "sha256": sha256_file(path),
        }

    manifest["targets"][pioenv] = {
        "board": board_short,
        "hw_rev": hw_rev,
        "version": version,
        "softdevice": "s140_7.3.0",
        "sd_req": "0x0123",
        "hex": file_meta(hex_dst),
        "uf2": file_meta(uf2_dst),
        "dfu_zip": file_meta(zip_dst),
    }

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print(f"[ezCORE OTA] Manifest updated -> {manifest_path}")


env.AddPostAction("$BUILD_DIR/firmware.hex", after_build)
