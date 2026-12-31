#!/usr/bin/env python3
"""Offline consistency check of explicitly selected, redacted CloudCheck ten-run logs."""
import argparse
import re
from collections import Counter, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path

LOG_DIR = Path(__file__).resolve().parents[2] / ".runtime/m3/cloud-local"
BEIJING = timezone(timedelta(hours=8))
TOPICS = ("LOW_ALTITUDE", "DRONE", "LOW_ALTITUDE", "DRONE", "ROBOT") * 2
EVENTS = set("""TEN_START TEN_SEARCH_DONE TEN_DONE MODEL_SEND GREEN_SEND response
    INITIAL_REJECT NO_ELIGIBLE_STORY ONE_SOURCE TWO_SOURCES DRAFT_START REVISION_START
    BRIEF_REVIEW DRAFT_CONSISTENT fact RECHECK_NOT_REQUIRED recheck liveText
    NOT_ACCEPTED CANDIDATE_RESULT""".split())


class Invalid(ValueError):
    pass


def require(ok, message):
    if not ok:
        raise Invalid(message)


def flag(fields, key):
    require(fields.get(key) in ("true", "false"), "布尔标记缺失或无效")
    return fields[key] == "true"


def events(lines):
    """Retain only counters and control events; never echo untrusted diagnostic text."""
    result = deque()
    previous = day = None
    for line in lines:
        stamp, _, message = line.partition(" ")
        require(stamp.endswith("Z") and message, "时间戳缺失")
        now = datetime.fromisoformat(stamp[:-1] + "+00:00").astimezone(BEIJING)
        require(previous is None or previous <= now, "日志时间倒序")
        previous = now
        require(not re.search(r"mock|sample|fixture|synthetic|simulat|fake|stub|dry.?run|模拟|样例|测试",
                              message, re.I), "样例或模拟记录")
        tag = message.split(" ", 1)[0].split("=", 1)[0]
        if tag == "正在检索":
            result.append(("query", {"topic": message}))
        elif tag in EVENTS:
            if tag == "TEN_START":
                day = now.date()
            if tag == "TEN_DONE":
                require(day == now.date(), "跨北京时间自然日")
            parts = message.split()[0 if tag == "response" else 1:]
            fields = dict(part.split("=", 1) for part in parts)
            require(len(fields) == len(parts), "事件重复字段")
            result.append((tag, fields))
        else:
            require(tag not in {"FAILED", "MODEL_LIMIT"} and "published=" not in message and
                    not tag.startswith("TEN_"), "存在其他任务或异常")
    require(day and result and result[-1][0] == "TEN_DONE", "缺少完整 TEN_START / TEN_DONE")
    return day, result


class Batch:
    def __init__(self, lines):
        self.day, self.queue = events(lines)
        self.total = Counter()

    def at(self, tag):
        return self.queue and self.queue[0][0] == tag

    def take(self, tag, **checks):
        require(self.at(tag), f"事件缺失或顺序有误，预期 {tag}")
        fields = self.queue.popleft()[1]
        require(all(fields.get(k) == str(v) for k, v in checks.items()), f"{tag} 字段或计数不符")
        return fields

    def request(self, web=False, green=False):
        t = self.total
        name = "textCalls" if green else "modelCalls"
        t[name] += 1
        require(t[name] <= (10 if green else 60), "单批调用超限")
        self.take("GREEN_SEND" if green else "MODEL_SEND", number=t[name])
        t["responses"] += 1
        r = self.take("response", response=t["responses"], http=200, provider="GREEN" if green else "QWEN")
        require("error" not in r, "云端返回错误")
        if green:
            require(r["code"] == "200" and flag(r, "dataId") and int(r["results"]) > 0, "文字审核无有效回执")
            return flag(r, "riskNone")
        require(int(r["input"]) > 0 and int(r["output"]) > 0 and
                (int(r["searches"]) > 0 if web else r["searches"] == "0"), "千问计量或联网状态不符")
        t["inputTokens"] += int(r["input"])
        t["outputTokens"] += int(r["output"])
        t["webSearches"] += int(r["searches"])
        return int(r["sources"])

    def receipt(self, tag):
        r = self.take(tag, reused="false")
        accepted = flag(r, "accepted")
        require(flag(r, "receipt") or (tag != "liveText" and not accepted), "缺少审核回执")
        return accepted

    def candidate(self, number, sources, needs, repeated):
        t = self.total
        self.take("DRAFT_START", number=number)
        t["draftsAttempted"] += 1
        start = t["modelCalls"]
        revised = False
        first = final = "NONE"
        while self.at("MODEL_SEND"):
            self.request()
            if not revised and self.at("REVISION_START"):
                revised = True
                first = self.take("REVISION_START")["reason"]
                require(first != "NONE" and self.at("MODEL_SEND"), "返工记录缺失")
        calls = t["modelCalls"] - start
        require(1 + revised <= calls <= (4 if revised else 2), "候选撰写或返工调用数异常")
        t["revisions"] += revised
        fact = review = text = "SKIPPED"
        consistent = verified = False
        if self.at("BRIEF_REVIEW"):
            final = self.take("BRIEF_REVIEW", revised=str(revised).lower(), firstIssue=first)["finalIssue"]
            if self.at("DRAFT_CONSISTENT"):
                self.take("DRAFT_CONSISTENT")
                consistent = True
            fact = "PASS" if self.receipt("fact") else "FAILED"
        if fact == "PASS":
            require(consistent and final == "NONE" and calls >= 2 + revised, "事实核验缺少独立调用")
            t["revisedPass" if revised else "firstPass"] += 1
            if needs == "true":
                count = self.request(web=True)
                review = "PASS" if self.receipt("recheck") else "FAILED"
                require(count > 0 or review == "FAILED", "联网复核缺少来源")
            else:
                self.take("RECHECK_NOT_REQUIRED")
                review = "NOT_REQUIRED"
            verified = review != "FAILED"
        if verified:
            t["qwenVerified"] += 1
            t["textAttempted"] += 1
            safe = self.request(green=True)
            text = "PASS" if self.receipt("liveText") else "FAILED"
            require(safe or text == "FAILED", "风险文字被计为通过")
        if self.at("NOT_ACCEPTED"):
            require(fact == "SKIPPED", "候选异常与核验状态冲突")
            self.take("NOT_ACCEPTED", number=number)
        r = self.take("CANDIDATE_RESULT", number=number, sourceCount=sources, needsRecheck=needs,
                      revised=str(revised).lower(), firstIssue=first, finalIssue=final,
                      fact=fact, recheck=review, text=text, modelCalls=t["modelCalls"] - start,
                      textCalls=int(verified))
        phase = ("COMPLETE" if text == "PASS" else "TEXT" if verified else
                 "RECHECK" if review == "FAILED" else None)
        require(r["phase"] == phase if phase else r["phase"] in {"COMPOSE", "REVISE", "FACT", "CONSISTENCY"},
                "候选终态不符")
        duplicate = any([repeated, flag(r, "sameHeader"), flag(r, "sameBody")])
        require(flag(r, "duplicate") == duplicate, "候选重复标记不符")
        t["duplicates"] += duplicate
        if text == "PASS":
            t["textAccepted"] += 1
            t["acceptedDuplicates"] += duplicate
            t["revisedAccepted" if revised else "firstAccepted"] += 1

    def check(self):
        self.take("TEN_START", allCandidates="true", textEnabled="true", maxModel=60)
        pending = deque()
        t = self.total
        for n, topic in enumerate(TOPICS, 1):
            self.take("query", topic=f"正在检索 {n}/10 {topic}…")
            count = self.request(web=True)
            t["searches"] += 1
            t["initialHits"] += count
            if self.at("INITIAL_REJECT") or self.at("NO_ELIGIBLE_STORY"):
                self.take(self.queue[0][0], number=n)
            else:
                sources = 1 if self.at("ONE_SOURCE") else 2
                row = self.take("ONE_SOURCE" if sources == 1 else "TWO_SOURCES", number=n)
                repeated = any([flag(row, k) for k in ("sameTitle", "samePrimary", "sameSecondary")])
                require(count >= sources and flag(row, "duplicate") == repeated, "来源或重复标记不符")
                flag(row, "needsRecheck")
                pending.append((n, sources, row["needsRecheck"], repeated))
                t["candidates"] += 1
                t["single" if sources == 1 else "dual"] += 1
                t["needsRecheck"] += int(row["needsRecheck"] == "true")
            if n == 10:
                self.take("TEN_SEARCH_DONE", searches=10, candidates=t["candidates"], attempts=t["modelCalls"])
            # Both ten-all and ten-each process candidates in query order.
            while pending and self.at("DRAFT_START"):
                self.candidate(*pending.popleft())
        require(not pending, "候选未逐条完成")
        done = self.take("TEN_DONE", halted="false", published=0)
        keys = """searches candidates draftsAttempted qwenVerified modelCalls textAttempted textCalls
                  textAccepted duplicates acceptedDuplicates firstPass revisions revisedPass
                  firstAccepted revisedAccepted responses""".split()
        require(not self.queue and all(done.get(k) == str(t[k]) for k in keys), "批次汇总与明细不符")
        t["net"] = t["textAccepted"] - t["acceptedDuplicates"]
        return self.day, t


def read_log(path):
    # Reject paths outside the dedicated local directory before any filesystem probe.
    path = path.absolute()
    require(path.parent == LOG_DIR and re.fullmatch(r"check-[0-9]+\.log", path.name), "仅限本机指定目录的 check-数字.log")
    require(not path.is_symlink() and path.resolve() == path and path.is_file(), "日志不存在或为链接")
    return Batch(path.read_text(encoding="utf-8-sig").splitlines()).check()


def summary(t):
    batches = t['searches'] // 10
    return (f"检索 {t['searches']}（低空/无人机/机器人 {4*batches}/{4*batches}/{2*batches}），"
            f"初检结果 {t['initialHits']} 条（未去重），候选 {t['candidates']}（单源 {t['single']}，双源 {t['dual']}），"
            f"需联网复核 {t['needsRecheck']}，返工 {t['revisions']}，"
            f"千问核验通过 {t['qwenVerified']}，文字通过 {t['textAccepted']}/{t['textCalls']}，"
            f"批内重复 {t['duplicates']}（通过后扣除 {t['acceptedDuplicates']}），净通过 {t['net']}，"
            f"千问请求 {t['modelCalls']}，联网搜索 {t['webSearches']}，"
            f"输入/输出 Token {t['inputTokens']}/{t['outputTokens']}，总响应 {t['responses']}，发布 0")


def report(paths, preflight=False):
    days, total = set(), Counter()
    for i, path in enumerate(paths, 1):
        try:
            day, counts = read_log(path)
            require(day not in days, "北京时间日期重复，整批不计")
        except Invalid as error:
            print(f"批次 {i} 无效，{error}")
        except (OSError, ValueError, OverflowError, KeyError, RuntimeError):
            print(f"批次 {i} 无效，无法读取或格式错误")
        else:
            print(f"批次 {i} 北京时间 {day}，{summary(counts)}")
            days.add(day)
            total.update(counts)
    expected = {min(days) + timedelta(days=i) for i in range(7)} if days else set()
    missing = "、".join(map(str, sorted(expected - days))) if days else "尚无起始日"
    print(f"合计 {len(days)} 日，{summary(total)}")
    print("从首个有效日起连续七天缺口", missing or "无")
    print("仅校验脱敏日志一致性，无法独立证明日志真伪、素材授权、图片审核、跨批去重、费用或生产发布。样例与模拟不得计入。")
    if preflight:
        ok = len(days) == len(paths) == 1
        print("单日预检通过，不代表七日达标" if ok else "单日预检失败")
    else:
        ok = len(days) == len(paths) == 7 and days == expected and total["textCalls"] > 0
        print("连续七日日志核验通过" if ok else "连续七日证据不完整或缺少文字审核回执")
    return 0 if ok else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="离线核验连续七个北京时间自然日的全候选联调日志")
    parser.add_argument("--preflight", action="store_true", help="仅预检一个自然日")
    parser.add_argument("logs", type=Path, nargs="+", help=".runtime/m3/cloud-local/check-数字.log")
    args = parser.parse_args()
    raise SystemExit(report(args.logs, args.preflight))
