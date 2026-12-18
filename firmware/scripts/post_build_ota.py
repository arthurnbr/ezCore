Import("env")
import os
import shutil

# Hook post-build PlatformIO : prépare firmware/dist/ pour les artéfacts UF2 et BLE DFU ZIP.
def after_build(source, target, env):
    dist_dir = os.path.join(env["PROJECT_DIR"], "dist")
    os.makedirs(dist_dir, exist_ok=True)
    hex_path = os.path.join(env.subst("$BUILD_DIR"), "firmware.hex")
    env_name = env["PIOENV"]
    if os.path.exists(hex_path):
        shutil.copy2(hex_path, os.path.join(dist_dir, f"{env_name}.hex"))
        print(f"[ezCORE OTA] Copied {env_name}.hex -> firmware/dist/")
        # TODO: appeler uf2conv.py -> .uf2 et adafruit-nrfutil -> _dfu.zip

env.AddPostAction("$BUILD_DIR/firmware.hex", after_build)
