"""In-memory parser tests. These do not create trial evidence or call providers."""
import importlib.util
import io
import unittest
from contextlib import redirect_stdout
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("trial", Path(__file__).with_name("verify-news-trial.py"))
trial = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trial)


def batch():
    rows = ["TEN_START maxModel=60 textEnabled=true allCandidates=true"]

    def qwen(n, web):
        rows.extend([f"MODEL_SEND number={n}",
                     f"response={n} http=200 provider=QWEN searches={int(web)} sources={int(web)} input=2 output=1"])

    for i, topic in enumerate(trial.TOPICS, 1):
        rows.append(f"正在检索 {i}/10 {topic}…")
        qwen(i, True)
        if i < 10:
            rows.append(f"NO_ELIGIBLE_STORY number={i}")
    rows.extend(["ONE_SOURCE number=10 needsRecheck=true duplicate=false sameTitle=false samePrimary=false sameSecondary=false",
                 "TEN_SEARCH_DONE searches=10 candidates=1 attempts=10", "DRAFT_START number=10"])
    qwen(11, False)
    qwen(12, False)
    rows.extend(["BRIEF_REVIEW revised=false firstIssue=NONE finalIssue=NONE", "DRAFT_CONSISTENT",
                 "fact receipt=true accepted=true reused=false"])
    qwen(13, True)
    rows.extend(["recheck receipt=true accepted=true reused=false", "GREEN_SEND number=1",
                 "response=14 http=200 provider=GREEN code=200 dataId=true results=1 riskNone=true",
                 "liveText receipt=true accepted=true reused=false",
                 "CANDIDATE_RESULT number=10 sourceCount=1 needsRecheck=true phase=COMPLETE fact=PASS "
                 "revised=false firstIssue=NONE finalIssue=NONE recheck=PASS text=PASS duplicate=false "
                 "sameHeader=false sameBody=false modelCalls=3 textCalls=1",
                 "TEN_DONE searches=10 candidates=1 draftsAttempted=1 qwenVerified=1 modelCalls=13 "
                 "textAttempted=1 textCalls=1 textAccepted=1 duplicates=0 acceptedDuplicates=0 "
                 "firstPass=1 revisions=0 revisedPass=0 firstAccepted=1 revisedAccepted=0 responses=14 "
                 "halted=false published=0"])
    return "\n".join("2026-12-31T16:00:00.000000001Z " + row for row in rows)


def parse(data):
    return trial.Batch(data.splitlines()).check()


class TrialTest(unittest.TestCase):
    def test_beijing_date_and_conditional_recheck(self):
        day, t = parse(batch())
        self.assertEqual(day, date(2027, 1, 1))
        self.assertEqual((t["net"], t["responses"]), (1, 14))

    def test_rejects_missing_or_inconsistent_evidence(self):
        for key, value in [
            ("allCandidates=true", "allCandidates=false"), ("textEnabled=true", "textEnabled=false"),
            ("TEN_DONE", "SAMPLE_DONE"), ("maxModel=60", "maxModel=61"), ("halted=false", "halted=true"),
            ("published=0", "published=1"), ("2/10 DRONE", "2/10 ROBOT"), ("9/10", "8/10"),
            ("searches=1 ", "searches=0 "), ("provider=QWEN", "provider=MOCK"), ("response=13", "response=12"),
            ("fact receipt=true", "fact receipt=false"), ("recheck receipt", "ignored receipt"),
            ("liveText receipt", "ignored receipt"), ("reused=false", "reused=true"),
            ("dataId=true", "dataId=false"), ("riskNone=true", "riskNone=false"),
            ("http=200", "http=503"), ("DRAFT_START", "discard"), ("CANDIDATE_RESULT", "discard"),
            ("modelCalls=3", "modelCalls=4"), ("draftsAttempted=1", "draftsAttempted=0"),
            ("sameBody=false", "sameBody=true"), ("responses=14", "responses=13"),
        ]:
            with self.subTest(field=key), self.assertRaises(trial.Invalid):
                parse(batch().replace(key, value))

    def test_trial_log_excludes_marked_simulation(self):
        with self.assertRaises(trial.Invalid):
            parse("2026-12-31T16:00:00Z SIMULATED\n" + batch())

    def test_batch_request_limits(self):
        for key, limit, green in [("modelCalls", 60, False), ("textCalls", 10, True)]:
            run = trial.Batch(batch().splitlines())
            run.total[key] = limit
            with self.assertRaisesRegex(trial.Invalid, "超限"):
                run.request(green=green)

    def test_usage_and_sources_separate_initial_search_from_recheck(self):
        _, counts = parse(batch())
        self.assertEqual((counts["initialHits"], counts["webSearches"]), (10, 11))
        self.assertEqual((counts["inputTokens"], counts["outputTokens"]), (26, 13))
        self.assertEqual((counts["single"], counts["dual"], counts["needsRecheck"]), (1, 0, 1))
        self.assertIn("输入/输出 Token 52/26", trial.summary(counts + counts))

    def test_repeated_story_excluded_from_net_count(self):
        text = batch().replace("duplicate=false sameTitle=false", "duplicate=true sameTitle=true")
        text = text.replace("text=PASS duplicate=false", "text=PASS duplicate=true")
        text = text.replace("duplicates=0 acceptedDuplicates=0", "duplicates=1 acceptedDuplicates=1")
        _, t = parse(text)
        self.assertEqual((t["textAccepted"], t["net"]), (1, 0))

    def test_no_arbitrary_path_or_raw_log_output(self):
        with redirect_stdout(io.StringIO()) as output:
            self.assertEqual(trial.report([Path("private-note.txt")], True), 1)
        self.assertNotIn("private-note", output.getvalue())

    def test_seven_distinct_consecutive_days_required(self):
        day, totals = parse(batch())
        for offsets, preflight, code in [
            ([0], True, 0), ([0], False, 1), ([0, 1], True, 1), (range(6, -1, -1), False, 0),
            ([0, 0, 1, 2, 3, 4, 5], False, 1), ([0, 1, 2, 4, 5, 6, 7], False, 1), (range(8), False, 1)
        ]:
            readings = [(day + timedelta(days=n), totals) for n in offsets]
            with patch.object(trial, "read_log", side_effect=readings), redirect_stdout(io.StringIO()) as output:
                self.assertEqual(trial.report(offsets, preflight), code)
            if code and 3 not in offsets:
                self.assertIn("2027-01-04", output.getvalue())


if __name__ == "__main__":
    unittest.main()
