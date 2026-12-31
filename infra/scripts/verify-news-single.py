#!/usr/bin/env python3
"""仅离线核验 SingleCheck 的一批脱敏事件。输出限固定说明和汇总计数。"""
import re
import sys
from collections import Counter, deque
from pathlib import Path

LOG_DIR = Path(__file__).resolve().parents[2] / ".runtime/m3/cloud-local/single"
MAX_BYTES = 64 * 1024
TOPICS = ("低空经济", "无人机", "低空经济", "无人机", "机器人") * 2
CHECKS = {"relevant", "supported", "accurate", "expression", "nonNews",
          "nonPromotional", "safe", "noInjection", "credits"}
NUMBER = r"(0|[1-9][0-9]{0,9})"


class Invalid(ValueError):
    """Messages must never contain input text or filenames."""


def require(condition, reason):
    if not condition:
        raise Invalid(reason)


class Batch:
    def __init__(self, lines):
        self.rows = deque(lines)
        require(0 < len(self.rows) <= 160 and all(0 < len(line) <= 512 for line in self.rows),
                "批次不完整或含超限记录")
        self.t = Counter()

    def at(self, prefix):
        return bool(self.rows and self.rows[0].startswith(prefix))

    def take(self, pattern, reason):
        match = self.rows and re.fullmatch(pattern, self.rows.popleft())
        require(match, reason)
        return match.groups()

    def request(self, n, phase):
        self.take(f"REQUEST {n} {phase}", "调用缺失、重复或题号错位")
        status, inp, out, searches, sources, rest = self.take(
            f"RESPONSE {n} {phase} status=([0-9]{{3}}) in={NUMBER} out={NUMBER} "
            f"searches={NUMBER} sources={NUMBER}(.*)", "响应阶段、题号或计量缺失")
        inp, out, searches, sources = map(int, (inp, out, searches, sources))
        self.t[phase] += 1
        self.t["calls"] += 1
        if status == "400" and rest == " error=DataInspectionFailed":
            require(not any((inp, out, searches, sources)), "拦截计量不符")
            self.t["filtered"] += 1
            return None
        require(status == "200" and inp > 0 and out > 0, "HTTP 状态或 Token 计量无效")
        require(searches == int(phase == "search") and (phase == "search" or sources == 0),
                "联网计量与阶段不符")
        self.t["ok"] += 1
        self.t["input"] += inp
        self.t["output"] += out
        self.t["searches"] += searches
        self.t["sources"] += sources
        if phase != "review":
            require(not rest, "非终审响应含无关字段")
            return sources
        verdict = re.fullmatch(r"((?: failed=[A-Za-z]+)*) fields=" + NUMBER + r" imageNone=(true|false)", rest)
        require(verdict, "终审缺少明确的字段数或图片判定")
        failures, fields, image_none = verdict.groups()
        failed = [value[7:] for value in failures.split()]
        require(set(failed) <= CHECKS and len(failed) == len(set(failed)), "终审否决标记无效")
        return not failed and fields == "11" and image_none == "true"

    def finish(self, n, phase, outcomes):
        # 只认当前步骤的脱敏异常。异常从不折算为通过。
        result, = self.take(f"RESULT {n} (.+)", "缺少本题结果或处理顺序错误")
        if re.fullmatch(f"REJECT_{phase} (?:IllegalStateException|IllegalArgumentException|DraftFormatException)", result):
            self.t["rejected"] += 1
            return
        require(result in outcomes, "本题结论与过程、终审或拒绝记录冲突")
        require(result != "DUPLICATE" or self.t["qualified"] > 0, "批内尚无候选可供比对")
        require(result != "DUPLICATE_DRAFT" or self.t["drafted"] > 0, "批内尚无成稿可供比对")
        self.t[result] += 1

    def topic(self, n):
        found = self.request(n, "search")
        if found is None:
            return self.finish(n, "search", ())
        if not self.at("QUALIFIED "):
            allowed = ("NO_MATCH", "INVALID_MATERIAL", "DUPLICATE") if found else ("NO_MATCH",)
            return self.finish(n, "search", allowed)

        hours, recent, count, _ = self.take(
            f"QUALIFIED {n} ageHours={NUMBER} recent=(true|false) sources=([12]) category=(TECHNOLOGY|NEW_PRODUCT)",
            "候选材料字段或题号无效")
        # Duration.toHours 向下取整。恰好显示 168 时可能已超过七天不足一小时。
        age = int(hours)
        require(age <= 720 and (age == 168 or (recent == "true") == (age < 168)), "材料时效与近七天标记不符")
        require(int(count) <= found, "候选引用数超出实际检索来源")
        self.t["qualified"] += 1
        self.t["recent"] += int(recent == "true")
        self.t["single"] += int(count == "1")
        phase = "draft"
        if self.request(n, phase) is None:
            return self.finish(n, phase, ())
        if self.at("REVISION "):
            self.take(r"REVISION (?:LENGTH|REPETITION|PARAMETERS|EVIDENCE|ORIGINALITY)", "不支持的本地纠正原因")
            phase = "revise"
            if self.request(n, phase) is None:
                return self.finish(n, phase, ())
        if not self.at("DRAFT "):
            return self.finish(n, phase, ("DRAFT_REJECT", "DUPLICATE_DRAFT"))
        length, = self.take(f"DRAFT {n} length={NUMBER}", "成稿题号或字数缺失")
        require(60 <= int(length) <= 300, "成稿字数超出范围")
        self.t["drafted"] += 1
        eligible = self.request(n, "review")
        if eligible is None:
            return self.finish(n, "review", ("REVIEW_INVALID",))
        outcomes = ("REVIEW_BLOCKED", "REVIEW_INVALID")
        if eligible:
            outcomes += ("PASS", "EXPIRED")
        self.finish(n, "review", outcomes)

    def check(self, expected_pid=None):
        pid, = self.take(r"OPEN pid=([1-9][0-9]{0,9})", "批次开头缺失")
        require(expected_pid is None or pid == expected_pid, "批次与文件名不符")
        self.take("READY", "缺少就绪记录")
        self.take("SUBMITTED", "缺少提交记录")
        seen = set()
        for n, domain in enumerate(TOPICS, 1):
            name, = self.take(f"TOPIC {n} {domain} ([一-鿿]{{2,24}})", "题号、主题顺序或四四二配比不符")
            require((domain, name) not in seen, "重复选题")
            seen.add((domain, name))
            self.topic(n)
        t = self.t
        require(t["search"] == 10 and t["qualified"] == t["draft"] >= t["revise"]
                and t["qualified"] >= t["drafted"] == t["review"] >= t["PASS"]
                and t["calls"] == t["ok"] + t["filtered"] <= 40, "调用数与各阶段数量不符")
        expected = (f"DONE topics=10 qualified={t['qualified']} drafted={t['drafted']} "
                    f"reviewed={t['review']} pass={t['PASS']} published=0 calls={t['calls']}")
        require(len(self.rows) == 1 and self.rows[0] == expected, "批次汇总不符、提前终止或包含其他记录")
        return t


NO_MATCH_REASONS = set("NO_TOPIC NO_DATE NO_TEXT NO_SOURCE NO_EVIDENCE NO_SCOPE NO_DETAIL".split())
REASONS = set("""FORMAT INCOMPLETE CONFLICT REFERENCE SAME_PUBLISHER SAME_DOMAIN SAME_TITLE
    SOURCE_TITLE SOURCE_URL SOURCE_PATH SOURCE_DOMAIN AUTHORITY TIME_FORMAT
    FUTURE EXPIRED CATEGORY TITLE FACT_LENGTH FACT_REFERENCE FACT_CONTENT RECEIPT""".split())


def verify_gates(lines, gates):
    """将同批次初筛记录和终审分类与已核对的调用记录交叉检查。"""
    categories = {int(line.split()[1]): line.split("category=")[-1] for line in lines if line.startswith("QUALIFIED ")}
    passed = {int(line.split()[1]) for line in lines if line.startswith("RESULT ") and line.endswith(" PASS")}
    reviews = {int(line.split()[1]) for line in lines if line.startswith("RESPONSE ") and " review status=200 " in line}
    reasons = Counter()
    rows = deque(gates)
    for n in range(1, 11):
        require(rows and rows.popleft() == f"{n} search freshness=30 lookback=30 priority=7", "检索时效或序号不符")
        count = 0
        while rows and rows[0].startswith(f"{n} search ordinal=") and " bound=" in rows[0]:
            count += 1
            require(re.fullmatch(f"{n} search ordinal={count} bound={NUMBER} nonHttps={NUMBER} "
                                 f"withQuery={NUMBER} invalidUrl={NUMBER}", rows.popleft()), "引用计数缺失")
            require(rows and re.fullmatch(f"{n} search fields={NUMBER} complete=(true|false) "
                                          f"noConflict=(true|false) factsLen={NUMBER} single=(true|false)",
                                          rows.popleft()), "候选诊断不完整")
        rejected = set()
        while rows and rows[0].startswith(f"{n} search ordinal="):
            match = re.fullmatch(f"{n} search ordinal=([012]) rejected=([A-Z_]+)", rows.popleft())
            require(match and match[2] in REASONS | NO_MATCH_REASONS and match[1] not in rejected, "拒绝原因缺失、重复或不可信")
            if match[2] in NO_MATCH_REASONS:
                require(not count and match[1] == "0" and f"RESULT {n} NO_MATCH" in lines, "无匹配原因与结果矛盾")
            require(int(match[1]) <= max(1, count), "拒绝记录超出备选数量")
            rejected.add(match[1])
            reasons[match[2]] += 1
        if n in categories:
            require("0" not in rejected and len(rejected) < max(1, count), "所有候选被拒后仍进入撰稿")
        if n in reviews:
            match = rows and re.fullmatch(f"{n} review correctCategory=(true|false) "
                                          "category=(TECHNOLOGY|NEW_PRODUCT|OTHER|UNKNOWN)", rows.popleft())
            require(match and (match[1] == "true") == (categories[n] == match[2]), "分类交叉核对失败")
            if match[1] == "false":
                require(n not in passed, "分类不一致不得放行")
                reasons["CATEGORY_MISMATCH"] += 1
    require(not rows, "额外的诊断记录")
    return reasons


def read_lines(path):
    require(not path.is_symlink() and path.resolve(strict=True) == path and path.is_file()
            and path.stat().st_nlink == 1, "日志必须为普通文件")
    with path.open("rb") as stream:
        data = stream.read(MAX_BYTES + 1)
    require(len(data) <= MAX_BYTES, "日志过大")
    return data.decode("utf-8-sig").splitlines()


def read_log(path):
    path = Path(path).absolute()
    match = re.fullmatch(r"trial-([1-9][0-9]{0,9})\.log", path.name)
    require(path.parent in (LOG_DIR, LOG_DIR.parent / "window30", LOG_DIR.parent / "diagnose") and match, "仅接受本机指定目录的 trial-数字.log")
    lines = read_lines(path)
    totals = Batch(lines).check(match.group(1))
    if path.parent.name == "diagnose":
        gates = read_lines(path.with_name(f"gates-{match.group(1)}.log"))
        totals.update(verify_gates(lines, gates))
        totals["audited"] = 1
    return totals


def summary(t):
    q, accepted = t["qualified"], t["PASS"]
    review = f"终审通过 {accepted}/{t['review']}" if t["review"] else "未送审"
    draft = f"{t['drafted']}/{q}" if q else "0"
    audit = ""
    if t["audited"]:
        codes = sorted(REASONS | NO_MATCH_REASONS | {"CATEGORY_MISMATCH"})
        audit = "10 题时效及终审分类已核对。无匹配、备选拒绝及终审分类分歧 " + "，".join(
            f"{key}={t[key]}" for key in codes if t[key]) + "\n"
    return (audit + f"选题 10（低空经济 4、无人机 4、机器人 2），合格 {q}/10（近七天 {t['recent']}，"
            f"单源 {t['single']}，双源 {q - t['single']}），成稿 {draft}，纠正 {t['revise']}，"
            f"{review}，按选题通过 {accepted}/10，发布 0\n"
            f"千问请求 {t['calls']}（成功响应 {t['ok']}，内容拦截 {t['filtered']}），"
            f"联网 {t['searches']}，检索来源 {t['sources']}（未去重），输入/输出 Token {t['input']}/{t['output']}\n"
            "仅核验单批脱敏日志内部一致性。实际费用以账单为准，无法确认日志真伪、图片审核或生产发布。")


def main(args):
    if len(args) != 1 or args[0] in ("-h", "--help"):
        print("用法：python infra/scripts/verify-news-single.py .runtime/m3/cloud-local/single/trial-数字.log")
        return 0 if len(args) == 1 else 2
    try:
        counts = read_log(args[0])
    except Invalid as exc:
        print(f"核验失败，{exc}")
        return 1
    except (OSError, RuntimeError, ValueError, OverflowError):
        print("核验失败，文件无法读取或格式错误")
        return 1
    print(summary(counts))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
