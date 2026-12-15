"""국내 회선(운영자 PC 브라우저)에서 받은 NICE · KOFIA 자료를 캐시에 합친다.

GitHub 실행(해외 회선)에서는 NICE 등급 목록 · 유동화회사 상세와 KOFIA 단기금융 거래가 열리지 않는다.
예약 작업이 PC 브라우저 탭에서 tools/kr_browser.js 로 받아 줄 글로 옮기고, 이 스크립트가 캐시에 합친다.
수집(collector.build)은 직접 접속이 안 되는 날 이 캐시를 쓴다.

  python3 tools/kr_relay.py plan-nice              → 브라우저에 넘길 NICE 범위(JSON)
  python3 tools/kr_relay.py merge-nice  <덤프…>     → cache/list_NICE.json · cache/kr/meta_NICE.json
  python3 tools/kr_relay.py plan-detail            → 상세를 아직 모르는 회사 코드(JSON 목록)
  python3 tools/kr_relay.py merge-detail <덤프…>    → cache/nice_spc.json
  python3 tools/kr_relay.py plan-kofia             → KOFIA 조회 범위 · SPC 키(JSON), 계획은 cache/kr/kofia_plan.json
  python3 tools/kr_relay.py merge-kofia <덤프…>     → cache/kr/kofia_trades.json
  python3 tools/kr_relay.py check <덤프>            → 줄 수 · FNV 값(브라우저 __KRHASH 와 맞춰 봄)
  python3 tools/kr_relay.py pack <폴더>             → 국내 회선 자료만 폴더로(kr-cache 브랜치에 올릴 것)
  python3 tools/kr_relay.py unpack <폴더>           → kr-cache 브랜치 자료를 cache/ 에 합침(수집 전에 워크플로가 부름)

국내 회선 자료는 main 이 아니라 kr-cache 브랜치에 올리고(봇 자료 커밋과 부딪히지 않게),
수집 워크플로가 수집 직전에 unpack 으로 붙인 뒤 수집 결과와 함께 main 에 커밋한다.

덤프는 KR_BEGIN … KR_END 사이의 탭 구분 줄(형식은 tools/kr_browser.js 머리말).
"""
from __future__ import annotations

import datetime as dt
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from collector.kofia import KR_PATH, abcp_row, stb_row  # noqa: E402
from collector.util import (CACHE_DIR, add_bdays, clean_grade, is_bday, norm_name, now_kst_str,  # noqa: E402
                            parse_date, read_json, to_num, today_kst, write_json)

KR_DIR = CACHE_DIR / "kr"
LIST = CACHE_DIR / "list_NICE.json"
META = KR_DIR / "meta_NICE.json"
SPC = CACHE_DIR / "nice_spc.json"
PLAN = KR_DIR / "kofia_plan.json"
SPC_SKIP = KR_DIR / "nice_spc_skip.json"  # 상세 페이지가 서버 오류로 열리지 않은 회사 → 며칠 뒤 다시
SKIP_DAYS = 7
LOOKBACK = int(os.environ.get("EVAL_LOOKBACK_DAYS", "120"))
WINDOW = int(os.environ.get("ISSUE_WINDOW_DAYS", "30"))
KEEP_DAYS = 45  # KOFIA 거래 캐시 보관


def iso6(s: str) -> str | None:
    s = (s or "").strip()
    if len(s) == 6 and s.isdigit():
        return f"20{s[:2]}-{s[2:4]}-{s[4:]}"
    d = parse_date(s)
    return d.isoformat() if d else None


def read_dumps(paths: list[str]) -> list[list[str]]:
    out = []
    for p in paths:
        text = Path(p).read_text("utf-8")
        if "KR_BEGIN" in text:
            text = text.split("KR_BEGIN", 1)[1]
        if "KR_END" in text:
            text = text.rsplit("KR_END", 1)[0]
        for line in text.splitlines():
            if line.strip():
                out.append(line.rstrip("\r").split("\t"))
    return out


# ------------------------------------------------------------------ NICE 목록
def plan_nice() -> dict:
    today = today_kst()
    meta = read_json(META, {})
    rows = read_json(LIST, [])
    last = meta.get("end") or max((r["eval_date"] for r in rows if r.get("eval_date")), default=None)
    start = (dt.date.fromisoformat(last) - dt.timedelta(days=3)) if last else today - dt.timedelta(days=LOOKBACK)
    start = max(start, today - dt.timedelta(days=LOOKBACK))
    issue_from = today - dt.timedelta(days=WINDOW + 5)
    return {"start": start.isoformat(), "end": today.isoformat(), "issueFrom": issue_from.isoformat()}


def merge_nice(paths: list[str]) -> str:
    lines = read_dumps(paths)
    oks = [l for l in lines if l[0] == "OK" and len(l) >= 4 and l[1] == "NICE"]
    if not oks:
        errs = [" ".join(l[1:]) for l in lines if l[0] == "ERR"]
        raise SystemExit(f"NICE 목록을 받지 못함: {errs[:1] or '완료 표시 없음'}")
    start, end = oks[-1][2], oks[-1][3]
    new, spc = [], ""
    for l in lines:
        if l[0] != "N":
            continue
        if len(l) != 11:
            raise SystemExit(f"NICE 줄 칸 수가 맞지 않음({len(l)}): {l[:3]}")
        _, name, ref, series, kind, etype, grade, ev, iss, mat, amt = l
        spc = name or spc
        new.append({
            "agency": "NICE", "spc": spc, "kind": "ABSTB" if kind == "S" else "ABCP", "eval_type": etype,
            "grade": clean_grade(grade), "eval_date": iso6(ev), "series": series, "issue_date": iso6(iss),
            "maturity": iso6(mat), "amount": to_num(amt), "ref": ref or None, "doc": None,
        })
    today = today_kst()
    floor = (today - dt.timedelta(days=LOOKBACK)).isoformat()
    old = read_json(LIST, [])
    # 받아 온 평가일 범위 안은 새 목록으로 바꾸고(이전 문서 번호는 같은 회차에 남김), 그 밖은 그대로
    docs = {(r["spc"], r["series"], r["eval_date"]): r.get("doc") for r in old if r.get("doc")}
    for r in new:
        r["doc"] = docs.get((r["spc"], r["series"], r["eval_date"]))
    keep = [r for r in old if r.get("eval_date") and floor <= r["eval_date"] < start]
    merged = new + keep
    merged.sort(key=lambda r: (r.get("eval_date") or ""), reverse=True)
    write_json(LIST, merged)
    KR_DIR.mkdir(parents=True, exist_ok=True)
    write_json(META, {"fetched": now_kst_str(), "start": start, "end": end, "rows": len(new)})
    return f"NICE 목록: 평가일 {start}~{end} {len(new)}건 + 이전 {len(keep)}건 → {len(merged)}건"


# ------------------------------------------------------------------ NICE 유동화회사 상세
def plan_detail() -> list[str]:
    today = today_kst()
    known = read_json(SPC, {})
    since = (today - dt.timedelta(days=WINDOW)).isoformat()
    refs = {r["ref"] for r in read_json(LIST, []) if r.get("ref") and (r.get("issue_date") or "") >= since}
    retry = (today - dt.timedelta(days=SKIP_DAYS)).isoformat()
    skip = {r for r, d in read_json(SPC_SKIP, {}).items() if d > retry}
    return sorted(r for r in refs if r not in known and r not in skip)


def merge_detail(paths: list[str]) -> str:
    spc = read_json(SPC, {})
    skip = read_json(SPC_SKIP, {})
    n = n_skip = 0
    for l in read_dumps(paths):
        if l[0] == "X" and len(l) > 1:   # 상세 페이지 서버 오류
            skip[l[1]] = today_kst().isoformat()
            n_skip += 1
            continue
        if l[0] != "D" or len(l) < 2:
            continue
        info = {}
        for part in (l[2] if len(l) > 2 else "").split("|"):
            if "=" in part:
                k, v = part.split("=", 1)
                info[k] = v
        spc[l[1]] = info
        skip.pop(l[1], None)
        n += 1
    write_json(SPC, spc)
    write_json(SPC_SKIP, skip)
    return f"NICE 상세: {n}개사 추가" + (f" · 열리지 않음 {n_skip}개사({SKIP_DAYS}일 뒤 다시)" if n_skip else "")


# ------------------------------------------------------------------ KOFIA 거래
def kofia_days(kind: str, issue: dt.date, today: dt.date) -> list[dt.date]:
    if kind == "ABCP":
        return [issue] if issue <= today else []
    last = min(add_bdays(issue, 2), today)
    return [issue + dt.timedelta(days=i) for i in range((last - issue).days + 1) if is_bday(issue + dt.timedelta(days=i))]


def plan_kofia() -> dict:
    """금리를 아직 못 맞춘 회차(대기, 또는 기간 안의 '없음')와 NICE 목록의 기간 안 회차 → 봐야 할 (SPC, 거래일)."""
    today = today_kst()
    since = today - dt.timedelta(days=WINDOW)
    want: set[tuple[str, str, str]] = set()   # (kind, key, issue)
    for ck, v in read_json(CACHE_DIR / "kofia_rows.json", {}).items():
        kind, key, iss = ck.split("|")
        d = parse_date(iss)
        if d and d >= since and v.get("status") in ("pending", "none"):
            want.add((kind, key, iss))
    for r in read_json(LIST, []):
        d = parse_date(r.get("issue_date"))
        if d and since <= d <= today and r.get("kind") in ("ABSTB", "ABCP"):
            want.add((r["kind"], norm_name(r["spc"]), d.isoformat()))
    have = read_json(KR_PATH, {})
    fresh = (today - dt.timedelta(days=1)).isoformat()   # 어제 · 오늘 거래는 늦게 올라오는 공시가 있어 다시 봄
    pairs = set()
    for kind, key, iss in want:
        bucket = "abcp" if kind == "ABCP" else "stb"
        for d in kofia_days(kind, dt.date.fromisoformat(iss), today):
            k = f"{key}|{d.isoformat()}"
            if k not in have.get(bucket, {}) or d.isoformat() >= fresh:
                pairs.add((bucket, key, d.isoformat()))
    stb_days = sorted({d for b, _, d in pairs if b == "stb"})
    ranges, cur = [], None
    for d in stb_days:   # 이어지는 날짜를 7일 이하 구간으로
        dd = dt.date.fromisoformat(d)
        if cur and (dd - cur[1]).days <= 3 and (dd - cur[0]).days < 7:
            cur[1] = dd
        else:
            cur = [dd, dd]
            ranges.append(cur)
    plan = {"made": now_kst_str(), "pairs": sorted(pairs)}
    KR_DIR.mkdir(parents=True, exist_ok=True)
    write_json(PLAN, plan)
    return {"stb": [[a.isoformat(), b.isoformat()] for a, b in ranges],
            "abcp": sorted({d for b, _, d in pairs if b == "abcp"}),
            "keys": sorted({k for _, k, _ in pairs})}


def merge_kofia(paths: list[str]) -> str:
    plan = read_json(PLAN, {})
    if not plan.get("pairs"):
        raise SystemExit("KOFIA 계획(kofia_plan.json)이 없음 — plan-kofia 를 먼저")
    lines = read_dumps(paths)
    ok_stb, ok_abcp = set(), set()
    for l in lines:
        if l[0] == "OK" and len(l) >= 4 and l[1] in ("STB", "ABCP"):
            a, b = dt.date.fromisoformat(l[2]), dt.date.fromisoformat(l[3])
            days = {(a + dt.timedelta(days=i)).isoformat() for i in range((b - a).days + 1)}
            (ok_stb if l[1] == "STB" else ok_abcp).update(days)
    rows = {"stb": {}, "abcp": {}}
    name = ""   # 브라우저가 앞줄과 같은 SPC 이름을 비워 보냄. 날짜는 YYMMDD
    full = lambda d: ("20" + d) if d and d != "-" else ""  # noqa: E731
    for l in lines:
        if l[0] == "S" and len(l) == 6:
            name = l[2] or name
            # 발행일 · 금리가 '-' 면 그날 PF AB 거래가 있었다는 표시만(매출 아님)
            sale = l[4] not in ("", "-")
            r = stb_row({"val1": full(l[1]), "val2": "PF AB" if l[3] == "P" else "", "val3": name,
                         "val5": "매출" if sale else "직접매입(할인)", "val7": full(l[4]), "val9": l[5] if sale else ""})
            rows["stb"].setdefault(f'{r["key"]}|{r["trade"]}', []).append(r)
        elif l[0] == "A" and len(l) == 4:
            name = l[2] or name
            r = abcp_row({"val1": full(l[1]), "val2": name, "val4": "직접매입(할인)", "val6": full(l[1]), "val9": l[3]})
            rows["abcp"].setdefault(f'{r["key"]}|{r["trade"]}', []).append(r)
    have = read_json(KR_PATH, {})
    have.setdefault("stb", {})
    have.setdefault("abcp", {})
    n_pairs = n_rows = 0
    for bucket, key, d in plan["pairs"]:
        if d not in (ok_stb if bucket == "stb" else ok_abcp):
            continue   # 받지 못한 날은 비워 둠(수집이 '없음'으로 굳히지 않음)
        got = rows[bucket].get(f"{key}|{d}", [])
        have[bucket][f"{key}|{d}"] = got
        n_pairs += 1
        n_rows += len(got)
    floor = (today_kst() - dt.timedelta(days=KEEP_DAYS)).isoformat()
    for bucket in ("stb", "abcp"):
        have[bucket] = {k: v for k, v in sorted(have[bucket].items()) if k.rsplit("|", 1)[1] >= floor}
    have["fetched"] = now_kst_str()
    write_json(KR_PATH, have)
    missed = len(plan["pairs"]) - n_pairs
    return f"KOFIA: (SPC, 거래일) {n_pairs}건 확인 · 거래 {n_rows}줄" + (f" · 받지 못함 {missed}건" if missed else "")


def fnv32(text: str) -> str:
    """FNV-1a 32비트 — tools/kr_browser.js __KRHASH 와 같은 계산(UTF-16 단위)."""
    h = 0x811C9DC5
    for unit in text.encode("utf-16-le").hex(" ", 2).split():
        h ^= int(unit[2:] + unit[:2], 16)
        h = (h * 16777619) & 0xFFFFFFFF
    return format(h, "x")


def check(path: str) -> str:
    body = Path(path).read_text(encoding="utf-8").split("KR_BEGIN\n", 1)[1].rsplit("\nKR_END", 1)[0]
    return f"{len(body.split(chr(10)))} {fnv32(body)}"


# ------------------------------------------------------------------ kr-cache 브랜치 주고받기
PACK = {"list_NICE.json": LIST, "nice_spc.json": SPC, "meta_NICE.json": META,
        "kofia_trades.json": KR_PATH, "nice_spc_skip.json": SPC_SKIP}


def pack(folder: str) -> str:
    out = Path(folder)
    out.mkdir(parents=True, exist_ok=True)
    n = 0
    for name, src in PACK.items():
        if src.exists():
            write_json(out / name, read_json(src, None))
            n += 1
    return f"kr-cache: {n}개 파일 → {out}"


def unpack(folder: str) -> str:
    src = Path(folder)
    if not (src / "meta_NICE.json").exists() and not (src / "kofia_trades.json").exists():
        return "kr-cache: 붙일 자료 없음"
    msg = []
    # NICE 목록: kr-cache 쪽이 더 최근에 받은 것이면 통째로
    km, lm = read_json(src / "meta_NICE.json", {}), read_json(META, {})
    if km.get("fetched", "") > lm.get("fetched", "") and (src / "list_NICE.json").exists():
        write_json(LIST, read_json(src / "list_NICE.json", []))
        write_json(META, km)
        msg.append(f"NICE 목록({km.get('fetched')} 받음)")
    # 회사 상세: 합집합(같은 출처라 kr-cache 값 우선)
    if (src / "nice_spc.json").exists():
        spc = read_json(SPC, {})
        add = {k: v for k, v in read_json(src / "nice_spc.json", {}).items() if k not in spc}
        spc.update(read_json(src / "nice_spc.json", {}))
        write_json(SPC, spc)
        msg.append(f"상세 새 {len(add)}곳")
    if (src / "nice_spc_skip.json").exists():
        write_json(SPC_SKIP, read_json(src / "nice_spc_skip.json", {}))
    # KOFIA 거래: (SPC, 거래일) 키 합집합, kr-cache 값 우선
    if (src / "kofia_trades.json").exists():
        kt, lt = read_json(src / "kofia_trades.json", {}), read_json(KR_PATH, {})
        for b in ("stb", "abcp"):
            lt.setdefault(b, {}).update(kt.get(b, {}))
        lt["fetched"] = max(kt.get("fetched", ""), lt.get("fetched", ""))
        write_json(KR_PATH, lt)
        msg.append(f"KOFIA ({kt.get('fetched')})")
    return "kr-cache 붙임: " + " · ".join(msg)


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    cmd, rest = argv[0], argv[1:]
    if cmd == "plan-nice":
        print(json.dumps(plan_nice(), ensure_ascii=False))
    elif cmd == "merge-nice":
        print(merge_nice(rest))
    elif cmd == "plan-detail":
        print(json.dumps(plan_detail(), ensure_ascii=False))
    elif cmd == "merge-detail":
        print(merge_detail(rest))
    elif cmd == "plan-kofia":
        print(json.dumps(plan_kofia(), ensure_ascii=False))
    elif cmd == "merge-kofia":
        print(merge_kofia(rest))
    elif cmd == "check" and rest:
        print(check(rest[0]))
    elif cmd == "pack" and rest:
        print(pack(rest[0]))
    elif cmd == "unpack" and rest:
        print(unpack(rest[0]))
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
