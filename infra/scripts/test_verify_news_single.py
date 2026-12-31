"""In-memory checks for the redacted ten-topic single-review format. No cloud or trial data."""
import importlib.util
import io
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("single", Path(__file__).with_name("verify-news-single.py"))
single = importlib.util.module_from_spec(spec)
spec.loader.exec_module(single)

KEYWORDS = ("测绘设备", "行业应用", "设备维护", "相机功能", "工业应用",
            "载荷技术", "配件兼容", "技术科普", "技术资料", "机器人新品")


def request(n, phase, suffix=""):
    usage = "searches=1 sources=4" if phase == "search" else "searches=0 sources=0"
    return (f"REQUEST {n} {phase}\n"
            f"RESPONSE {n} {phase} status=200 in=8 out=3 {usage}{suffix}")


def sample():
    rows = ["OPEN pid=71", "READY", "SUBMITTED"]
    for n, (topic, keyword) in enumerate(zip(single.TOPICS, KEYWORDS), 1):
        rows.extend([f"TOPIC {n} {topic} {keyword}", request(n, "search")])
        if n == 1:
            rows.extend(["QUALIFIED 1 ageHours=48 recent=true sources=2 category=TECHNOLOGY",
                         request(1, "draft"), "REVISION EVIDENCE", request(1, "revise"),
                         "DRAFT 1 length=99", request(1, "review", " fields=11 imageNone=true"), "RESULT 1 PASS"])
        elif n == 2:
            rows.extend(["QUALIFIED 2 ageHours=499 recent=false sources=1 category=NEW_PRODUCT",
                         request(2, "draft"), "DRAFT 2 length=60",
                         request(2, "review", " failed=nonNews failed=safe fields=12 imageNone=true"),
                         "RESULT 2 REVIEW_BLOCKED"])
        elif n == 3:
            rows.extend(["QUALIFIED 3 ageHours=720 recent=false sources=2 category=TECHNOLOGY",
                         request(3, "draft"), "RESULT 3 DRAFT_REJECT"])
        elif n == 4:
            rows.append("RESULT 4 REJECT_search IllegalStateException")
        else:
            rows.append(f"RESULT {n} NO_MATCH")
    rows.append("DONE topics=10 qualified=3 drafted=2 reviewed=2 pass=1 published=0 calls=16")
    return "\n".join(rows)


def parse(text):
    return single.Batch(text.splitlines()).check()


class SingleReviewTest(unittest.TestCase):
    def rejects(self, *changes):
        for old, new in changes:
            with self.subTest(original=old):
                self.assertIn(old, sample())
                with self.assertRaises(single.Invalid):
                    parse(sample().replace(old, new, 1))

    def test_reconciles_candidate_rejections_window_and_category_with_the_batch(self):
        rows = sample().replace("REVISION EVIDENCE", "REVISION ORIGINALITY").splitlines()
        self.assertEqual(single.Batch(rows).check()["PASS"], 1)
        gates = []
        for n in range(1, 11):
            gates.append(f"{n} search freshness=30 lookback=30 priority=7")
            if n == 1:
                gates.append("1 review correctCategory=true category=TECHNOLOGY")
            elif n == 2:
                gates.append("2 review correctCategory=false category=OTHER")
            elif n == 4:
                gates.extend(["4 search ordinal=1 bound=2 nonHttps=0 withQuery=0 invalidUrl=0",
                              "4 search fields=10 complete=true noConflict=true factsLen=90 single=false",
                              "4 search ordinal=1 rejected=SAME_DOMAIN"])
            elif n == 5:
                gates.append("5 search ordinal=0 rejected=NO_DATE")
        self.assertEqual(single.verify_gates(rows, gates), {"SAME_DOMAIN": 1, "CATEGORY_MISMATCH": 1, "NO_DATE": 1})
        for before, after in [("freshness=30", "freshness=7"), ("SAME_DOMAIN", "SECRET"),
                              ("true category=TECHNOLOGY", "false category=OTHER"),
                              ("false category=OTHER", "true category=OTHER")]:
            with self.assertRaises(single.Invalid):
                single.verify_gates(rows, [s.replace(before, after) for s in gates])

    def test_offline_counts_and_distinct_denominators(self):
        t = parse(sample())
        self.assertEqual((10, 3, 1, 2, 1), tuple(t[k] for k in ("search", "draft", "revise", "review", "PASS")))
        self.assertEqual((16, 128, 48, 10, 40), tuple(t[k] for k in ("calls", "input", "output", "searches", "sources")))
        self.assertEqual((1, 1), (t["recent"], t["single"]))
        self.assertIn("终审通过 1/2", single.summary(t))
        self.assertIn("按选题通过 1/10", single.summary(t))

    def test_topic_ids_distribution_and_batch_boundaries(self):
        self.rejects(("TOPIC 1 低空经济", "TOPIC 1 机器人"), ("TOPIC 3", "TOPIC 2"),
                     ("测绘设备", "设备维护"), ("TOPIC 10", "TOPIC 11"),
                     ("READY\n", ""), ("DONE", "HALTED"), ("calls=16", "calls=16\nTOPIC 11 机器人 新品"),
                     ("READY", "READY\n任意外部材料"), ("SUBMITTED", "SUBMITTED\nSUBMITTED"))

    def test_mandatory_requests_unique_phases_and_corresponding_results(self):
        self.rejects(("REQUEST 1 search", "REQUEST 2 search"), ("RESPONSE 1 search", "RESPONSE 1 draft"),
                     (request(4, "search"), request(4, "search") + "\n" + request(4, "search")),
                     ("REQUEST 1 draft\n", ""), ("QUALIFIED 2", "QUALIFIED 1"),
                     ("DRAFT 1", "DRAFT 2"), ("RESULT 2", "RESULT 1"),
                     ("REJECT_search", "REJECT_draft"), ("RESULT 3 DRAFT_REJECT", "RESULT 3 PASS"),
                     ("RESULT 7 NO_MATCH", "RESULT 7 REVIEW_BLOCKED"),
                     ("REVISION EVIDENCE\n", ""), ("REVISION EVIDENCE", "REVISION UNSAFE"),
                     ("REVISION EVIDENCE", "REVISION EVIDENCE\n" + request(1, "revise") + "\nREVISION LENGTH"),
                     ("RESULT 1 PASS", request(1, "review", " fields=11 imageNone=true") + "\nRESULT 1 PASS"))

    def test_failed_or_missing_review_never_counts_even_if_totals_are_changed(self):
        normal = sample()
        for altered in (
            normal.replace(request(1, "review", " fields=11 imageNone=true") + "\n", "")
            .replace("reviewed=2", "reviewed=1").replace("calls=16", "calls=15"),
            normal.replace("RESULT 2 REVIEW_BLOCKED", "RESULT 2 PASS").replace("pass=1", "pass=2"),
            normal.replace("RESULT 3 DRAFT_REJECT", "RESULT 3 PASS").replace("pass=1", "pass=2"),
            normal.replace("RESULT 5 NO_MATCH", "RESULT 5 PASS").replace("pass=1", "pass=2"),
        ):
            with self.assertRaises(single.Invalid):
                parse(altered)
        self.rejects(("fields=11", "fields=12"), ("fields=11", "failed=accurate fields=11"),
                     ("fields=11", "failed=accurate failed=accurate fields=11"),
                     ("fields=11", "fields=11 fields=11"), ("fields=11", "parseError"),
                     ("imageNone=true", "imageNone=false"), (" imageNone=true", ""),
                     ("failed=safe", "failed=unknown"))

    def test_no_implicit_approval_for_clean_looking_but_blocked_response(self):
        data = sample().replace(" failed=nonNews failed=safe", "")
        self.assertEqual(parse(data)["PASS"], 1)
        self.assertEqual(parse(data.replace("fields=12", "fields=11"))["PASS"], 1)
        refused = data.replace("RESULT 1 PASS", "RESULT 1 REVIEW_INVALID").replace("pass=1", "pass=0")
        self.assertEqual(parse(refused)["PASS"], 0)

    def test_no_candidates_no_approval_or_repeated_story(self):
        rows = ["OPEN pid=71", "READY", "SUBMITTED"]
        for n, (topic, keyword) in enumerate(zip(single.TOPICS, KEYWORDS), 1):
            rows.extend([f"TOPIC {n} {topic} {keyword}", request(n, "search"), f"RESULT {n} NO_MATCH"])
        rows.append("DONE topics=10 qualified=0 drafted=0 reviewed=0 pass=0 published=0 calls=10")
        data = "\n".join(rows)
        summary = single.summary(parse(data))
        self.assertIn("未送审", summary)
        self.assertNotIn("0/0", summary)
        with self.assertRaises(single.Invalid):
            parse(data.replace("NO_MATCH", "DUPLICATE", 1))
        with self.assertRaises(single.Invalid):
            parse(data.replace("pass=0", "pass=1"))

    def test_duplicate_drafts_and_candidates_do_not_count_twice(self):
        batch = sample().replace("RESULT 3 DRAFT_REJECT", "RESULT 3 DUPLICATE_DRAFT")
        counts = parse(batch.replace("RESULT 5 NO_MATCH", "RESULT 5 DUPLICATE"))
        self.assertEqual((3, 2, 1), (counts["qualified"], counts["drafted"], counts["PASS"]))

    def test_material_dates_citations_lengths_and_phase_counts(self):
        self.rejects(("ageHours=48", "ageHours=169"), ("ageHours=499", "ageHours=12"),
                     ("ageHours=720", "ageHours=721"), ("ageHours=48", "ageHours=-1"),
                     ("sources=4", "sources=1"), ("sources=2 category", "sources=3 category"),
                     ("category=TECHNOLOGY", "category=POLICY"), ("length=99", "length=301"),
                     ("length=60", "length=59"))
        self.assertEqual(parse(sample().replace("ageHours=48", "ageHours=168"))["recent"], 1)
        self.assertEqual(parse(sample().replace("ageHours=499", "ageHours=168"))["recent"], 1)

    def test_http_and_usage_metering(self):
        self.rejects(("status=200", "status=403"), ("status=200", "status=429"),
                     ("status=200", "status=500"), ("status=200", "status=400"),
                     ("in=8", "in=0"), ("out=3", "out=-1"), ("out=3", "out=0"),
                     ("in=8", "in=8 in=8"), ("searches=1", "searches=0"), ("searches=1", "searches=2"),
                     ("searches=0", "searches=1"), ("sources=0", "sources=5"),
                     ("sources=4", "sources=4 error=InvalidParameter"))

    def test_known_content_block_requires_the_corresponding_refusal(self):
        block = "status=400 in=0 out=0 searches=0 sources=0 error=DataInspectionFailed"
        blocked = sample().replace(request(4, "search"), "REQUEST 4 search\nRESPONSE 4 search " + block)
        counts = parse(blocked)
        self.assertEqual((1, 15, 9), (counts["filtered"], counts["ok"], counts["searches"]))
        for other in (blocked.replace("REJECT_search IllegalStateException", "NO_MATCH"),
                      blocked.replace("in=0", "in=1"),
                      sample().replace(request(1, "review", " fields=11 imageNone=true"),
                                       "REQUEST 1 review\nRESPONSE 1 review " + block)):
            with self.assertRaises(single.Invalid):
                parse(other)

    def test_done_must_be_exact_and_unpublished(self):
        self.rejects(("topics=10", "topics=9"), ("qualified=3", "qualified=4"),
                     ("drafted=2", "drafted=1"), ("reviewed=2", "reviewed=1"),
                     ("pass=1", "pass=2"), ("published=0", "published=1"),
                     ("calls=16", "calls=15"), ("calls=16", "calls=16 calls=16"))

    def test_unsupported_paths_and_malformed_data_never_reach_output(self):
        marker = "external-private-value"
        with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as errors:
            with patch.object(Path, "open", side_effect=AssertionError("unexpected file read")):
                self.assertNotEqual(single.main([marker]), 0)
                self.assertNotEqual(single.main([str(single.LOG_DIR / "../trial-71.log")]), 0)
                self.assertNotEqual(single.main([str(single.LOG_DIR / "check-71.log")]), 0)
            with patch.object(single, "read_log", side_effect=OSError(marker)):
                self.assertNotEqual(single.main(["input"]), 0)
            with patch.object(single, "read_log", side_effect=lambda _: parse(sample() + "\n" + marker)):
                self.assertNotEqual(single.main(["input"]), 0)
            with patch.object(single, "read_log", return_value=parse(sample())):
                self.assertEqual(single.main(["input"]), 0)
        self.assertNotIn(marker, out.getvalue() + errors.getvalue())
        self.assertNotIn(KEYWORDS[0], out.getvalue())
        with self.assertRaises(single.Invalid):
            single.Batch(sample().splitlines()).check("72")


if __name__ == "__main__":
    unittest.main()
