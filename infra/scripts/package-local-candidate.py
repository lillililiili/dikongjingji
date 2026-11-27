"""Build and verify the offline inspection release candidate. See 'pack --help'.

The version identifies this candidate. The Git revision and API origin are supplied by
the build operator. Checksums detect changes to the packaged files. Compare the printed
ZIP digest with the one recorded at handover when transporting a candidate.
"""

import argparse
import hashlib
import ipaddress
import json
import os
from pathlib import Path, PureWindowsPath
import re
import shutil
import stat
import sys
import tempfile
from html.parser import HTMLParser
from urllib.parse import urlsplit
from zipfile import BadZipFile, ZIP_DEFLATED, ZIP_STORED, ZipFile


WEB = ("admin", "customer/h5", "pilot/h5")
APPS = {"customer/app": "__UNI__A608B14", "pilot/app": "__UNI__78D04B1"}
CLIENTS = ("customer/h5", "pilot/h5", *APPS)
DIRECTORIES = {"admin": "admin_dist", "customer/h5": "customer_h5", "customer/app": "customer_app",
               "pilot/h5": "pilot_h5", "pilot/app": "pilot_app"}
BACKEND = "backend/bootstrap.jar"
METADATA = "candidate.json"
CHECKLISTS = {"acceptance/checklist.md", "acceptance/checklist.json"}
PRIVATE_KEY = re.compile(rb"-----BEGIN (?:[A-Z0-9 -]+ )?PRIVATE KEY-----")
# JVM diagnostics can quote a PEM heading to explain a required key format.
# A PEM in a class constant includes an encoded body following that heading.
CLASS_PRIVATE_KEY = re.compile(PRIVATE_KEY.pattern + rb"(?:\s|\\[rn])*[A-Za-z0-9+/=]{20,}")
BLOCKED = {".env", ".git", ".ssh", ".runtime", "node_modules", "secrets", "credentials",
           "credentials.json", "signing.properties", "keystore.properties", "key.properties",
           "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"}
BLOCKED_EXT = {".env", ".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".mobileprovision",
               ".p8", ".pkcs8", ".pkcs12", ".der", ".sig", ".p7s", ".asc", ".sf", ".rsa", ".dsa",
               ".ec", ".apk", ".aab", ".ipa"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_path(name):
    parts = name.split("/")
    for part in parts:
        lower = part.lower()
        require(part and part not in {".", ".."} and not re.search(r'[\x00-\x1f\\:"<>|?*]', part)
                and not part.endswith((".", " ")) and not PureWindowsPath(part).is_reserved(),
                f"Invalid archive path: {name!r}")
        require(lower not in BLOCKED and not lower.startswith(".env.")
                and Path(lower).suffix not in BLOCKED_EXT, f"Sensitive or unexpected path: {name!r}")


def no_links(path):
    for ancestor in (path, *path.parents):
        info = ancestor.lstat()
        require(not stat.S_ISLNK(info.st_mode) and not (getattr(info, "st_file_attributes", 0)
                & stat.FILE_ATTRIBUTE_REPARSE_POINT), f"Linked source or output path: {ancestor}")


def validate_identity(version, commit, origin):
    require(isinstance(version, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.+-]{0,95}", version),
            "Invalid candidate version")
    require(isinstance(commit, str) and re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", commit),
            "Expected a full lowercase Git revision")
    require(isinstance(origin, str), "Missing local API origin")
    parsed = urlsplit(origin)
    host = parsed.hostname or ""
    try:
        loopback = ipaddress.ip_address(host).is_loopback
    except ValueError:
        loopback = host == "localhost" or host.endswith(".localhost")
    authority = f"[{host}]" if ":" in host else host
    if parsed.port is not None:
        authority += ":" + str(parsed.port)
    require(loopback and parsed.netloc.lower() == authority and parsed.scheme in {"http", "https"} and not parsed.path and not parsed.query
            and not parsed.fragment and parsed.username is None and parsed.password is None
            and not re.search(r"[\s\\?#]", origin) and parsed.port != 0, "Expected a loopback HTTP(S) API origin")


def stream_file(source, target=None, marker=None, private_key_pattern=PRIVATE_KEY):
    digest = hashlib.sha256()
    size, tail, found = 0, b"", False
    while block := source.read(1024 * 1024):
        digest.update(block)
        size += len(block)
        if target is not None:
            target.write(block)
        data = tail + block
        require(not private_key_pattern.search(data), "A file contains private key material")
        if marker:
            found = found or marker.search(data) is not None
        tail = data[-max(128, len(marker.pattern) if marker else 0):]
    return {"size": size, "sha256": digest.hexdigest()}, found


def regular_files(folder):
    for entry in sorted(folder.iterdir(), key=lambda p: p.name):
        no_links(entry)
        check_path(entry.name)
        if entry.is_dir():
            yield from regular_files(entry)
        else:
            require(entry.is_file(), f"Expected a regular file: {entry}")
            yield entry


def members(archive, spring_boot_jar=False):
    names, folded = {}, set()
    for info in archive.infolist():
        directory = info.is_dir()
        name = info.filename[:-1] if directory else info.filename
        # Spring Boot adds an empty META-INF/BOOT.SF marker to executable JARs.
        # Any nonempty signature file, or one supplied in a client bundle, is still rejected.
        if not (spring_boot_jar and name == "META-INF/BOOT.SF" and not directory and info.file_size == 0):
            check_path(name)
        require(name.casefold() not in folded, f"Duplicate archive path: {name}")
        folded.add(name.casefold())
        kind = stat.S_IFMT(info.external_attr >> 16)
        require(kind in {0, stat.S_IFREG, stat.S_IFDIR} and not info.flag_bits & 1,
                f"Linked or encrypted member: {name}")
        require(spring_boot_jar or not directory, f"Unexpected directory record: {name}")
        if not directory:
            names[name] = info
    return names


class EntryScripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []

    def handle_starttag(self, tag, attrs):
        src = dict(attrs).get("src")
        if tag == "script" and src:
            self.scripts.append(src)


def verify_entries(archive, names, origin_hits):
    require(origin_hits == set(CLIENTS), "Local API origin missing in JavaScript for: "
            + ", ".join(sorted(set(CLIENTS) - origin_hits)))
    for prefix in WEB:
        parser = EntryScripts()
        parser.feed(archive.read(f"{prefix}/index.html").decode("utf-8-sig"))
        require(parser.scripts, f"Missing JavaScript entry: {prefix}")
        for src in parser.scripts:
            parsed = urlsplit(src)
            require(not parsed.netloc and not parsed.scheme, f"External JavaScript entry: {prefix}")
            rel = parsed.path.removeprefix("/").removeprefix("./")
            check_path(rel)
            require(names[f"{prefix}/{rel}"].file_size > 0, f"Empty JavaScript entry: {prefix}/{rel}")
    for prefix, app_id in APPS.items():
        manifest = json.loads(archive.read(f"{prefix}/manifest.json"))
        require(manifest.get("id") == app_id, f"Wrong native client: {prefix}")
        for entry in ("app-service.js", "app-config-service.js", "__uniappview.html"):
            require(names[f"{prefix}/{entry}"].file_size > 0, f"Missing native entry: {prefix}/{entry}")
    with archive.open(BACKEND) as source, tempfile.TemporaryFile() as tmp:
        shutil.copyfileobj(source, tmp)
        with ZipFile(tmp) as jar:
            jar_names = members(jar, spring_boot_jar=True)
            manifest = jar.read("META-INF/MANIFEST.MF").decode().replace("\r\n ", "").splitlines()
            app = "com.lowaltitude.inspection.bootstrap.BootstrapApplication"
            require(f"Start-Class: {app}" in manifest and any(line.startswith("Main-Class: ") for line in manifest)
                    and f"BOOT-INF/classes/{app.replace('.', '/')}.class" in jar_names,
                    "Expected the executable inspection Spring Boot JAR")
            for name in jar_names:
                if name.startswith("BOOT-INF/classes/"):
                    with jar.open(name) as source:
                        stream_file(source, private_key_pattern=CLASS_PRIVATE_KEY if name.endswith(".class") else PRIVATE_KEY)
            require(jar.testzip() is None, "JAR CRC failure")


def verify(path, version, commit=None):
    no_links(path)
    with ZipFile(path) as archive:
        names = members(archive)
        metadata = json.loads(archive.read(METADATA))
        require(metadata.get("format") == 1 and metadata.get("purpose") == "local-acceptance",
                "Unexpected candidate format or purpose")
        origin = metadata.get("apiOrigin")
        validate_identity(metadata.get("version"), metadata.get("sourceCommit"), origin)
        require(metadata["version"] == version and (commit is None or metadata["sourceCommit"] == commit),
                "Candidate version or Git revision mismatch")
        files = metadata.get("files")
        require(isinstance(files, dict) and set(files) == names.keys() - {METADATA}, "Manifest does not match ZIP members")
        require(len(CHECKLISTS & files.keys()) == 1 and BACKEND in files, "Expected one checklist and one backend")
        # Match a URL literal. A longer port or a hostname starting with the expected origin is a different endpoint.
        origin_literal = re.compile(rb"""["'\x60]""" + re.escape(origin.encode()) + rb"""/?["'\x60]""")
        hits = set()
        for name, expected in files.items():
            group = next((prefix for prefix in DIRECTORIES if name.startswith(prefix + "/")), None)
            require(group or name == BACKEND or name in CHECKLISTS, f"Unexpected file: {name}")
            marker = origin_literal if group in CLIENTS and name.endswith(".js") else None
            with archive.open(name) as source:
                actual, found = stream_file(source, marker=marker)
            require(actual == expected, f"File size or SHA-256 mismatch: {name}")
            if found:
                hits.add(group)
            if name in CHECKLISTS:
                data = archive.read(name).decode("utf-8-sig")
                require(data.strip(), "Empty acceptance checklist")
                if name.endswith(".json"):
                    json.loads(data)
        verify_entries(archive, names, hits)
    return metadata


def pack(args):
    validate_identity(args.version, args.source_commit, args.api_origin)
    output = args.output.absolute()
    no_links(output.parent)
    require(output.suffix.lower() == ".zip" and not output.exists(), "Choose a new .zip output path")
    checklist = args.checklist.absolute()
    require(checklist.suffix.lower() in {".md", ".json"}, "Checklist must be UTF-8 Markdown or JSON")
    sources = {BACKEND: args.backend_jar.absolute(), "acceptance/checklist" + checklist.suffix.lower(): checklist}
    require(sources[BACKEND].suffix.lower() == ".jar", "Expected --backend-jar to point to a JAR")
    for name, path in sources.items():
        no_links(path)
        check_path(path.name)
        require(path.is_file(), f"Expected a file for {name}")
    for prefix, field in DIRECTORIES.items():
        root = getattr(args, field).absolute()
        no_links(root)
        require(root.is_dir() and not output.resolve().is_relative_to(root.resolve()),
                f"Expected a separate build directory for {prefix}")
        for source in regular_files(root):
            sources[prefix + "/" + source.relative_to(root).as_posix()] = source
    with tempfile.NamedTemporaryFile(dir=output.parent, suffix=".partial", delete=False) as handle:
        tmp = Path(handle.name)
    try:
        files = {}
        with ZipFile(tmp, "w", ZIP_DEFLATED, compresslevel=6) as archive:
            for name, path in sorted(sources.items()):
                archive.write(path, name, compress_type=ZIP_STORED if name == BACKEND else ZIP_DEFLATED)
                with path.open("rb") as source:
                    files[name], _ = stream_file(source)
            metadata = {"format": 1, "purpose": "local-acceptance", "version": args.version,
                        "sourceCommit": args.source_commit, "apiOrigin": args.api_origin, "files": files}
            archive.writestr(METADATA, json.dumps(metadata, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
        verify(tmp, args.version, args.source_commit)
        os.link(tmp, output)  # Publish only a verified, complete ZIP; never overwrite another candidate.
    finally:
        tmp.unlink(missing_ok=True)
    return output, metadata


def main():
    cli = argparse.ArgumentParser(description="Package or verify local acceptance artifacts")
    commands = cli.add_subparsers(dest="command", required=True)
    build = commands.add_parser("pack", help="Create a new ZIP from the six explicit artifacts and a checklist")
    inspect = commands.add_parser("verify", help="Recheck the candidate ZIP without extracting it")
    for command in (build, inspect):
        command.add_argument("--version", required=True, help="Expected candidate version")
        command.add_argument("--source-commit", required=command is build, help="Full source Git revision")
    build.add_argument("--api-origin", required=True, help="Loopback API origin embedded in all four client bundles")
    for flag in ("backend-jar", "admin-dist", "customer-h5", "customer-app", "pilot-h5", "pilot-app", "checklist", "output"):
        build.add_argument("--" + flag, required=True, type=Path)
    inspect.add_argument("zip", type=Path)
    args = cli.parse_args()
    try:
        if args.command == "pack":
            path, metadata = pack(args)
        else:
            path = args.zip.absolute()
            metadata = verify(path, args.version, args.source_commit)
        with path.open("rb") as candidate:
            digest = hashlib.file_digest(candidate, "sha256").hexdigest()
        print(f"{metadata['version']}  {metadata['sourceCommit']}  {len(metadata['files'])} files")
        print(f"SHA256 {digest}  {path}")
    except (OSError, ValueError, BadZipFile, KeyError, AttributeError, TypeError, RuntimeError) as error:
        cli.exit(1, f"Invalid candidate: {error}\n")


if __name__ == "__main__":
    main()
