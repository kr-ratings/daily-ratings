"""게시 전 자료 점검(공통) — 새로 모은 자료가 직전 커밋보다 크게 줄었거나 비었으면 그 파일만 직전 것으로 되돌린다.

원 출처가 잠깐 빈 응답을 주거나 화면 형식이 바뀌어 수집이 '0건'으로 끝나도, 틀린 숫자('0곳 · 0MW' 같은)가
사이트에 올라가지 않게 하려는 안전장치다. 되돌린 파일은 다음 수집 때 다시 점검한다.

사용: python tools/data_guard.py <파일 또는 폴더> ...
- 비교 대상: git HEAD 에 있는 같은 파일(JSON 만, 바뀐 파일만)
- 줄어듦 판정: 직전에 MIN개 이상이던 목록 · 묶음(사전)이 새 파일에서 없어지거나 RATIO 미만으로 줄면
- 목록 안의 항목까지 들어가 비교하지는 않는다(순서 · 수가 자연스럽게 바뀌므로) — 목록은 길이만 본다
- 세 단계 안쪽(예: a.b.c)까지만 본다. 회사 하나 · 단지 하나처럼 더 깊은 곳의 자연스러운 증감은 보지 않는다
- 오류 · 진행상황 기록(errors, done 등)과 state/ · cache/ 아래 파일은 줄어드는 게 정상이라 보지 않는다
- GUARD_OFF=1 이면 점검 결과만 알리고 되돌리지 않는다(구조를 일부러 바꾼 날 수동 실행용)
"""
import json, os, subprocess, sys

MIN = int(os.environ.get("GUARD_MIN", "20"))
RATIO = float(os.environ.get("GUARD_RATIO", "0.5"))
OFF = os.environ.get("GUARD_OFF") == "1"
MAXD = int(os.environ.get("GUARD_DEPTH", "3"))
SKIP_KEYS = {"errors", "error", "errs", "warnings", "warn", "fails", "failed", "skipped", "done", "retry", "pending", "todo", "queue", "log"}
SKIP_DIRS = ("state/", "cache/")


def git(*a):
    return subprocess.run(["git", *a], capture_output=True)


def load_head(path):
    r = git("show", f"HEAD:{path}")
    if r.returncode:
        return None
    try:
        return json.loads(r.stdout)
    except Exception:
        return None


def size(x):
    return len(x) if isinstance(x, (list, dict)) else None


def walk(old, new, path, out, depth=0):
    if depth > MAXD:
        return
    so = size(old)
    if so is not None and so >= MIN:
        sn = size(new) if isinstance(new, type(old)) else 0
        if not sn or sn < so * RATIO:
            out.append((path or "(전체)", so, sn or 0))
            return
    if isinstance(old, dict) and isinstance(new, dict) and depth < MAXD:
        for k, v in old.items():
            if str(k).lower() in SKIP_KEYS:
                continue
            p = f"{path}.{k}" if path else str(k)
            if k in new:
                walk(v, new[k], p, out, depth + 1)
            elif (size(v) or 0) >= MIN:
                out.append((p, size(v), 0))


def check(path):
    old = load_head(path)
    if old is None:
        return []
    try:
        new = json.load(open(path, encoding="utf-8"))
    except Exception:
        return [("(파일을 읽을 수 없음)", size(old) or 0, 0)]
    out = []
    walk(old, new, "", out)
    return out


def targets(args):
    files = []
    for a in args:
        r = git("diff", "--name-only", "HEAD", "--", a)
        files += [f for f in r.stdout.decode().split()
                  if f.endswith(".json") and os.path.exists(f) and not any(d in f for d in SKIP_DIRS)]
    return sorted(set(files))


def main():
    bad = 0
    for f in targets(sys.argv[1:] or ["."]):
        v = check(f)
        if not v:
            continue
        bad += 1
        what = "; ".join(f"{p} {o}→{n}" for p, o, n in v[:5])
        if OFF:
            print(f"::warning::[자료 점검] {f}: 크게 줄었음({what}) — GUARD_OFF 라 그대로 둠")
        else:
            git("checkout", "HEAD", "--", f)
            print(f"::warning::[자료 점검] {f}: 크게 줄었음({what}) — 이번 수집분은 올리지 않고 직전 자료 유지")
    print(f"[자료 점검] 끝 — 되돌린 파일 {0 if OFF else bad}개")


if __name__ == "__main__":
    main()
