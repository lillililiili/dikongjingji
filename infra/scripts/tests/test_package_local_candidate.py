import io
import runpy
import unittest
from pathlib import Path
from zipfile import ZipFile


candidate = runpy.run_path(str(Path(__file__).resolve().parents[1] / "package-local-candidate.py"))
members = candidate["members"]


class SpringBootArchiveTest(unittest.TestCase):
    def inspect(self, name, content, backend):
        buffer = io.BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr(name, content)
        with ZipFile(buffer) as archive:
            return members(archive, spring_boot_jar=backend)

    def test_empty_spring_boot_marker_in_executable_jar(self):
        self.assertIn("META-INF/BOOT.SF", self.inspect("META-INF/BOOT.SF", b"", True))

    def test_marker_exception_is_limited_to_the_real_boot_entry(self):
        for name, content, backend in [
            ("META-INF/BOOT.SF", b"unexpected content", True),
            ("META-INF/OTHER.SF", b"", True),
            ("META-INF/BOOT.SF", b"", False),
            ("META-INF/BOOT.RSA", b"", True),
        ]:
            with self.subTest(name=name, content=content, backend=backend), self.assertRaises(ValueError):
                self.inspect(name, content, backend)

    def test_compiled_key_format_hint_without_key_material(self):
        heading = b"-----BEGIN PRIVATE KEY-----"
        def inspect(data):
            candidate["stream_file"](io.BytesIO(data), private_key_pattern=candidate["CLASS_PRIVATE_KEY"])
        inspect(heading + ", PKCS#8".encode())
        for separator in (b"\n", b"\\n"):
            with self.assertRaises(ValueError):
                inspect(heading + separator + b"A" * 64)


if __name__ == "__main__":
    unittest.main()
