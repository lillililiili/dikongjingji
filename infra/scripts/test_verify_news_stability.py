"""离线验证七天试跑，所有样例均来自测试目录或内存。"""
import importlib.util
import io
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch


def load(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


single = load("test_verify_news_single")
week = load("verify-news-stability")
START = datetime(2023, 12, 29, 17, 30, tzinfo=timezone.utc)
HEADER = "OPEN pid=71\nREADY\n"
IMAGE = """SUBMITTED
IMAGE_START
IMAGE_READ
IMAGE_STORE_READY
IMAGE_SERVICE_READY
IMAGE_STORED
IMAGE_UPLOAD sourceBytes=44092 storedBytes=44092 controlled=true
IMAGE_REVIEW_START
REQUEST 0 image
IMAGE_RESPONSE status=200 imageTokens=39
RESPONSE 0 image status=200 in=978 out=125 searches=0 sources=0
IMAGE_REVIEW_RETURN
IMAGE_RESULT passed=true receipt=true imageTokens=39 published=0
"""
DONE = "OBSERVATION_DONE published=0\n"


def day(n, at=None):
    stamp = (at or START + timedelta(days=n-1)).isoformat().replace("+00:00", "Z")
    return (f"DAY_START day={n} at={stamp}\n" + single.sample().split("SUBMITTED\n")[1]
            .replace("DONE ", f"DAY_DONE day={n} ") + "\n")


def gates():
    rows = []
    for n in range(1, 11):
        rows.append(f"{n} search freshness=30 lookback=30 priority=7\n")
        if n == 1:
            rows.append("1 review correctCategory=true category=TECHNOLOGY\n")
        if n == 2:
            rows.append("2 review correctCategory=false category=OTHER\n")
        if n >= 5:
            rows.append(f"{n} search ordinal=0 rejected=NO_DATE\n")
    return "".join(rows)


WEEK = HEADER + IMAGE + "".join(day(n) for n in range(1, 8)) + DONE


def duplicates(count):
    values = [(1, "TITLE"), (1, "SOURCE"), (1, "SOURCE"), (1, "APPROVED"),
              (2, "TITLE"), (2, "SOURCE"), (3, "TITLE"), (3, "SOURCE"), (3, "SOURCE")]
    return "".join(f"{d} {n} {kind} {i:064x} repeated={str(d > 1).lower()}\n"
                   for d in range(1, count + 1) for i, (n, kind) in enumerate(values))


class StabilityTest(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory())).resolve()
        self.enterContext(patch.object(week, "LOG_DIR", root))
        self.path = root / "trial-71.log"
        self.gates = root / "gates-71.log"
        self.fingerprints = root / "duplicates-71.log"

    def check(self, trial=WEEK, report=None, code=1, args=(), records=None):
        self.path.write_text(trial, encoding="utf8")
        if records is None:
            records = duplicates(trial.count("DAY_DONE "))
        self.fingerprints.write_text(records, encoding="utf8")
        if report is not None:
            self.gates.write_text(report, encoding="utf8")
        else:
            self.gates.unlink(missing_ok=True)
        with redirect_stdout(io.StringIO()) as result:
            actual = week.main(["verify-news-stability.py", *args])
        self.assertEqual(actual, code, result.getvalue())
        return result.getvalue()

    def test_complete_including_valid_rejections_and_revisions(self):
        summary = self.check(WEEK, gates()*7, 0, [str(self.path), "--complete"])
        for item in ["7/7", "70 题", "终审通过 7/14", "发布 0", "跨日重复来源 30、标题 18、通过稿正文 6"]:
            self.assertIn(item, summary)

    def test_missing_changed_or_extra_fingerprints(self):
        rows = duplicates(7)
        for records in ["", rows.replace("true", "false", 1), rows.replace("1 TITLE", "2 TITLE", 1),
                        rows.replace("APPROVED", "SOURCE", 1), rows + rows, rows.replace("0000", "ffff", 1)]:
            self.check(WEEK, gates()*7, records=records)

    def test_escaped_separators_allowed_only_in_fingerprints(self):
        self.check(WEEK, gates()*7, 0, records=duplicates(7).replace("\n", r"\n"))
        self.check(WEEK, gates().replace("\n", r"\n")*7)
        self.check(WEEK.replace("\n", r"\n"), gates()*7)

    def test_unfinished_no_premature_success(self):
        self.assertIn("等待", self.check(HEADER, code=2))
        self.assertIn("图片", self.check(HEADER + IMAGE.split("REQUEST")[0], code=2))
        today = day(1, datetime.now(timezone.utc) - timedelta(seconds=1))
        start = HEADER + IMAGE
        self.assertIn("进行中", self.check(start + today.split("RESPONSE")[0], gates().splitlines()[0], 2))
        self.assertIn("1/7", self.check(start + today, gates(), 2))
        self.check(start + today, gates(), 1, ["--complete"])
        self.check(WEEK.removesuffix(DONE), gates()*7, 2)

    def test_beijing_dates_and_sequence(self):
        # UTC 跨日而北京时间同日，重复。UTC 同日但北京时间跨日，可以计作次日。
        self.check(WEEK.replace(day(2), day(2, START + timedelta(hours=8))), gates()*7)
        self.check(WEEK.replace(day(1), day(1, START + timedelta(hours=22))), gates()*7, 0)
        for replacement in (day(2)*2, day(1), day(2, START + timedelta(days=2)),
                            day(2, datetime.now(timezone.utc) + timedelta(days=1)), ""):
            self.check(WEEK.replace(day(2), replacement), gates()*7)
        self.check(HEADER + IMAGE + day(1, datetime.now(timezone.utc) + timedelta(hours=2)), gates())
        self.check(HEADER + IMAGE + day(1), gates())

    def test_image_must_have_positive_consistent_usage_and_approved_receipt(self):
        for before, after in [("passed=true", "passed=false"), ("receipt=true", "receipt=false"),
                              ("imageTokens=39", "imageTokens=0"), ("imageTokens=39", "imageTokens=40"),
                              ("controlled=true", "controlled=false"), ("storedBytes=44092", "storedBytes=12"),
                              ("REQUEST 0 image\n", ""), ("searches=0", "searches=1"),
                              ("IMAGE_STORED\n", ""), ("published=0", "published=1")]:
            with self.subTest(after=after):
                self.check(WEEK.replace(before, after, 1), gates()*7)

    def test_no_forged_completion_or_stage_mismatch(self):
        for before, after in [("DAY_DONE", "HALTED"), (DONE, "OBSERVATION_HALTED published=0"),
                              ("pass=1", "pass=2"), ("published=0 calls", "published=1 calls"),
                              ("REQUEST 1 review\n", ""), ("RESULT 2 REVIEW_BLOCKED", "RESULT 2 PASS"),
                              ("fields=11", "fields=12"), ("TOPIC 1 低空经济", "TOPIC 1 机器人"),
                              (DONE, DONE*2), ("OPEN pid=71", "OPEN pid=1"), (day(7), "")]:
            with self.subTest(after=after):
                self.check(WEEK.replace(before, after, 1), gates()*7)

    def test_daily_gates_must_match_trial(self):
        for report in [None, gates()*6, gates()*8, gates()*6 + gates().replace("priority=7", "priority=8"),
                       (gates()*7).replace("5 search ordinal=0 rejected=NO_DATE\n", "", 1),
                       (gates()*7).replace("true category=TECHNOLOGY", "false category=OTHER", 1)]:
            self.check(WEEK, report)

    def test_no_unredacted_errors_or_data(self):
        secret = "untrusted-value"
        self.assertNotIn(secret, self.check(args=[str(self.path.parent / secret)]))
        self.assertNotIn(secret, self.check(WEEK.replace("IMAGE_STORED", secret), gates()*7))
        self.check("")


if __name__ == "__main__":
    unittest.main()
