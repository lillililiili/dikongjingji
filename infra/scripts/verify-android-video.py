"""Check the final DCloud 5.15 customer APK, independent of the uni-app build directory.

Usage: python infra/scripts/verify-android-video.py path/to/customer.apk
"""
import argparse
import json
import re
import struct
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import BadZipFile, ZipFile


def defined_classes(dex):
    # A shell missing the player still contains its name in reflection strings.
    # Follow class_defs -> type_ids -> string_ids and only accept actual definitions.
    if not dex.startswith(b"dex\n"):
        raise ValueError("invalid DEX header")

    def uint(offset):
        return struct.unpack_from("<I", dex, offset)[0]

    strings, types = uint(60), uint(68)
    count, start = uint(96), uint(100)
    for offset in range(start, start + 32 * count, 32):
        descriptor = uint(types + 4 * uint(offset))
        pos = uint(strings + 4 * descriptor)
        while dex[pos] & 0x80:  # skip the ULEB128 UTF-16 length
            pos += 1
        yield dex[pos + 1:dex.index(b"\0", pos + 1)]


def check(apk):
    errors = []
    with ZipFile(apk) as archive:
        files = set(archive.namelist())
        manifests = [p for p in files if re.fullmatch(r"assets/apps/[^/]+/www/manifest\.json", p)]
        if len(manifests) != 1:
            raise ValueError("expected a single embedded uni-app manifest")
        manifest = json.loads(archive.read(manifests[0]))
        if "VideoPlayer" not in manifest.get("permissions", {}):
            errors.append("App-Plus manifest lacks VideoPlayer")

        props = ET.fromstring(archive.read("assets/data/dcloud_properties.xml"))
        entries = [f.get("value") for f in props.findall(".//features/feature")
                   if f.get("name", "").lower() == "videoplayer"]
        if entries != ["io.dcloud.media.MediaFeatureImpl"]:
            errors.append("missing or incorrect native VideoPlayer registration")

        required = {
            b"Lio/dcloud/media/MediaFeatureImpl;",
            b"Lio/dcloud/media/video/VideoPlayerMgr;",
            b"Lio/dcloud/media/video/ijkplayer/media/IjkVideoView;",
            b"Ltv/danmaku/ijk/media/player/IjkMediaPlayer;",
            b"Lmaster/flame/danmaku/ui/widget/DanmakuView;",
        }
        for name in files:
            if re.fullmatch(r"classes\d*\.dex", name):
                required.difference_update(defined_classes(archive.read(name)))
        errors.extend("missing DEX class " + item.decode("ascii") for item in sorted(required))

        if "res/layout/video_layout_player_view.xml" not in files:
            errors.append("missing native player layout")
        abis = {p.split("/")[1] for p in files if re.fullmatch(r"lib/[^/]+/[^/]+\.so", p)}
        if not abis:
            errors.append("no native Android libraries")
        for abi in sorted(abis):
            for lib in ("ijkffmpeg", "ijkplayer", "ijksdl"):
                name = f"lib/{abi}/lib{lib}.so"
                if name not in files or not archive.read(name).startswith(b"\x7fELF"):
                    errors.append(f"missing or invalid {name}")
    if errors:
        raise ValueError("\n".join(errors))
    print("VideoPlayer manifest, registration, DEX classes, layout and IJK libraries verified for "
          + ", ".join(sorted(abis)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    try:
        check(parser.parse_args().apk)
    except (OSError, BadZipFile, ValueError, KeyError, ET.ParseError, IndexError, struct.error) as error:
        sys.exit(f"VideoPlayer APK check failed: {error}")
