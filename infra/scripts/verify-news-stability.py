#!/usr/bin/env python3
"""离线核对连续七天的脱敏记录。返回 0 表示齐全，1 表示异常，2 表示尚未完成。"""
import importlib.util
import re
import sys
from collections import Counter, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location("single", Path(__file__).with_name("verify-news-single.py"))
single = importlib.util.module_from_spec(spec)
spec.loader.exec_module(single)
require, Invalid = single.require, single.Invalid

LOG_DIR = single.LOG_DIR.parent / "stability"
BEIJING = timezone(timedelta(hours=8))
MAX_BYTES = 128 * 1024
DONE = "OBSERVATION_DONE published=0"
FIRST_GATE = "1 search freshness=30 lookback=30 priority=7"
POS = r"[1-9][0-9]{0,9}"


def read_lines(path):
    require(not path.is_symlink() and path.resolve(strict=True) == path and path.is_file()
            and path.stat().st_nlink == 1, "日志必须为普通文件")
    with path.open("rb") as stream:
        data = stream.read(MAX_BYTES + 1)
    require(len(data) <= MAX_BYTES, "观察日志过大")
    # 本机首批的摘要文件用两个字符反斜杠和 n 分隔。其余日志仅接受真实换行。
    if path.name.startswith("duplicates-"):
        data = data.replace(b"\\n", b"\n")
    lines = data.decode("utf-8-sig").splitlines()
    require(all(0 < len(line) <= 512 for line in lines), "记录为空或超长")
    return lines


def verify_image(rows):
    """按实际顺序核对运营存储、图像计量、终审回执。允许正在追加的前缀。"""
    patterns = [
        "IMAGE_START", "IMAGE_READ", "IMAGE_STORE_READY", "IMAGE_SERVICE_READY", "IMAGE_STORED",
        rf"IMAGE_UPLOAD sourceBytes=({POS}) storedBytes=\1 controlled=true",
        "IMAGE_REVIEW_START", "REQUEST 0 image",
        rf"IMAGE_RESPONSE status=200 imageTokens=(?P<tokens>{POS})",
        rf"RESPONSE 0 image status=200 in={POS} out={POS} searches=0 sources=0",
        "IMAGE_REVIEW_RETURN",
        rf"IMAGE_RESULT passed=(?P<passed>true|false) receipt=true imageTokens=(?P<result>{POS}) published=0",
    ]
    values = {}
    for pattern in patterns:
        if not rows:
            return None
        match = re.fullmatch(pattern, rows.popleft())
        require(match, "图片链路顺序、存储、计量或回执异常")
        values.update(match.groupdict())
    require(values["tokens"] == values["result"], "图片计量与终审回执不一致")
    return values["passed"] == "true"


def verify_duplicates(day, batch, records, prior):
    """只比对同类摘要。批内重复不计为跨日重复，不能据此判断语义雷同。"""
    expected = Counter()
    for line in batch:
        if line.startswith("QUALIFIED "):
            n = int(line.split()[1])
            expected[n, "TITLE"] = 1
            expected[n, "SOURCE"] = int(line.split("sources=")[1].split()[0])
        elif line.startswith("RESULT ") and line.endswith(" PASS"):
            expected[int(line.split()[1]), "APPROVED"] = 1
    seen, repeats, actual = set(), Counter(), Counter()
    while records and records[0].startswith(f"{day} "):
        match = re.fullmatch(r"[1-7] ([1-9]|10) (SOURCE|TITLE|APPROVED) ([0-9a-f]{64}) repeated=(true|false)",
                             records.popleft())
        require(match, "跨日摘要格式异常")
        n, kind, digest, flag = match.groups()
        key = (kind, digest)
        require((flag == "true") == (key in prior), "跨日重复标记与历史不符")
        require((n, key) not in seen, "同项摘要重复记录")
        seen.add((n, key))
        actual[int(n), kind] += 1
        if key in prior:
            repeats["repeat_" + kind] += 1
    # 批内重复在进入 QUALIFIED 前被过滤，也会记录其来源和标题。
    for line in batch:
        if line.startswith("RESULT ") and line.endswith(" DUPLICATE"):
            n = int(line.split()[1])
            require(actual[n, "SOURCE"] in (1, 2), "批内重复缺少来源摘要")
            expected[n, "TITLE"] = 1
            expected[n, "SOURCE"] = actual[n, "SOURCE"]
    require(actual == expected, "来源、标题或通过稿摘要与本日记录不符")
    prior.update(key for _, key in seen)
    return repeats


def verify_days(header, rows, gates, records):
    now = datetime.now(BEIJING)
    previous = None
    prior = set()
    totals = Counter()
    for day in range(1, 8):
        if not rows:
            require(not gates and not records, "缺少本日选题记录")
            require(not previous or (now.date() - previous).days <= 1, "缺少连续自然日记录")
            return False, totals
        start = re.fullmatch(rf"DAY_START day={day} at=(\d{{4}}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{{1,9}})?)?)Z",
                             rows.popleft())
        require(start, "缺少日开始记录或观察日顺序异常")
        stamp = datetime.fromisoformat(start[1] + "+00:00").astimezone(BEIJING)
        require(stamp <= now, "观察日时间在未来")
        require(previous is None or (stamp.date() - previous).days == 1, "北京时间日期重复、倒序或不连续")
        previous = stamp.date()
        batch = list(header)
        while rows and not rows[0].startswith("DAY_DONE "):
            require(rows[0].startswith(("TOPIC ", "REQUEST ", "RESPONSE ", "QUALIFIED ", "REVISION ",
                                        "DRAFT ", "RESULT ")) and "published=" not in rows[0], "本日记录异常或未正常结束")
            batch.append(rows.popleft())
        if not rows:
            require((now.date() - previous).days <= 1, "本日记录中断")
            return False, totals
        prefix = f"DAY_DONE day={day} "
        summary = rows.popleft()
        require(summary.startswith(prefix), "日汇总与观察日不符")
        batch.append("DONE " + summary[len(prefix):])
        totals.update(single.Batch(batch).check())
        require(gates and gates[0] == FIRST_GATE, "缺少本日初筛记录")
        daily = [gates.popleft()]
        while gates and gates[0] != FIRST_GATE:
            daily.append(gates.popleft())
        totals.update(single.verify_gates(batch, daily))
        # 新窗口的 found=false 一定有题级原因，模型没有说明时也记录 NO_DETAIL。
        for line in batch:
            if line.startswith("RESULT ") and line.endswith(" NO_MATCH"):
                n = line.split()[1]
                require(any(row.startswith(f"{n} search ordinal=0 rejected=NO_") for row in daily),
                        "无匹配选题缺少题级原因")
        totals.update(verify_duplicates(day, batch, records, prior))
        totals["days"] += 1
    require(not gates and not records and (not rows or list(rows) == [DONE]), "结束标记异常或有额外记录")
    return bool(rows), totals


def verify(path, require_complete=False):
    path = Path(path).absolute()
    name = re.fullmatch(rf"trial-({POS})\.log", path.name)
    require(path.parent == LOG_DIR and name, "仅接受本机 stability 目录的 trial-数字.log")
    pid = name[1]
    lines = read_lines(path)
    header = [f"OPEN pid={pid}", "READY", "SUBMITTED"]
    require(len(lines) >= 2 and lines[:3] == header[:len(lines)], "窗口编号或启动记录不符")
    require(not any("HALTED" in line or "LOCAL_ERROR" in line for line in lines), "观察已暂停或本地运行异常")
    other = path.with_name(f"gates-{pid}.log")
    gates = deque(read_lines(other) if other.exists() else [])
    duplicates = path.with_name(f"duplicates-{pid}.log")
    records = deque(read_lines(duplicates) if duplicates.exists() else [])
    rows = deque(lines[3:])
    image = verify_image(rows)
    complete, totals = verify_days(header, rows, gates, records)
    if image is False:
        state, code = "图片终审拒绝", 1
    elif complete:
        state, code = "七日记录齐全，图片终审通过", 0
    elif len(lines) == 2:
        state, code = "等待提交", 2
    elif image is None:
        state, code = "图片联调未完成", 2
    else:
        state, code = "图片终审通过，观察进行中", 2
    if require_complete and code == 2:
        code = 1
    review = (f"终审通过 {totals['PASS']}/{totals['review']}" if totals["review"] else "尚无文字终审")
    reasons = "，".join(f"{key} {totals[key]}" for key in sorted(single.NO_MATCH_REASONS) if totals[key])
    unmatched = f"无匹配 {totals['NO_MATCH']} 题" + (f"（{reasons}）" if reasons else "")
    return code, (f"{state}，已核对 {totals['days']}/7 天，处理 {totals['search']} 题，"
                  f"合格 {totals['qualified']}，成稿 {totals['drafted']}，返工 {totals['revise']}，"
                  f"{review}，选题调用 {totals['calls']} 次，发布 0。"
                  f"选题检索来源 {totals['sources']} 条，输入 {totals['input']}、输出 {totals['output']} Token。"
                  f"{unmatched}。"
                  f"跨日重复来源 {totals['repeat_SOURCE']}、标题 {totals['repeat_TITLE']}、通过稿正文 {totals['repeat_APPROVED']}。"
                  "仅核对日志一致性。")


def main(argv):
    try:
        args = argv[1:]
        complete = "--complete" in args
        if complete:
            args.remove("--complete")
        require(len(args) <= 1 and "--complete" not in args, "用法为 verify-news-stability.py [trial-数字.log] [--complete]")
        path = args[0] if args else max(LOG_DIR.glob("trial-*.log"), key=lambda p: p.stat().st_mtime_ns, default=None)
        require(path, "尚无观察日志")
        code, summary = verify(path, complete)
        print(summary)
        return code
    except Invalid as error:
        print(f"核验失败，{error}")
    except (OSError, RuntimeError, ValueError, OverflowError):
        print("核验失败，文件无法读取或格式错误")
    return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
