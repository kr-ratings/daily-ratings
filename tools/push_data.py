"""방금 만든 자료 커밋(HEAD)을 origin/main 에 올린다 — 수집 · 금리 빠른 갱신 공통.

두 작업이 같은 때 돌면 서로 같은 자료 파일을 바꾼다. git 의 줄 단위 병합은 JSON 을 섞어 버리거나(rates.json),
겹쳐서 멈추므로 쓰지 않고, 저장소가 그 사이 바뀌었으면 최신본 위에 이번 실행이 바꾼 것만 다시 얹는다.

- status.json: 항목 단위 3자 병합. 이번 실행이 바꾼 항목만 이번 값으로, 나머지는 최신본 값 그대로
  (금리 빠른 갱신은 ECOS · rates_updated 만 바꾸므로 수집이 막 올린 generated · 출처 상태를 되돌리지 않음).
- 그 밖의 파일: 이번 실행이 바꾼 파일만 방금 만든 것으로 통째로(JSON 을 줄 단위로 섞지 않음). 지운 파일은 지움.
- 파일 이름은 NUL 로 구분해 읽는다(한글 캐시 파일 이름이 따옴표 · 8진수로 바뀌어 못 찾던 문제 방지).
- push 가 밀리면(그 사이 또 올라옴) 다시 받아 같은 방법으로 최대 4번까지.

사용: git commit 직후 python3 tools/push_data.py
"""
import json, os, subprocess, sys, time

FIELD_MERGE = {"site/data/status.json"}


def git(*a, check=True, text=False):
    r = subprocess.run(["git", *a], capture_output=True, text=text)
    if check and r.returncode:
        sys.stderr.write((r.stderr if text else r.stderr.decode("utf-8", "replace")))
        raise SystemExit(f"git {' '.join(a[:2])} 실패")
    return r


def blob(rev, path):
    r = git("show", f"{rev}:{path}", check=False)
    return r.stdout if r.returncode == 0 else None


def merge3(base, mine, theirs):
    """이번 실행이 바꾼 것(base→mine)만 최신본(theirs)에 얹는다."""
    if isinstance(mine, dict) and isinstance(theirs, dict):
        base = base if isinstance(base, dict) else {}
        out = dict(theirs)
        for k in set(base) | set(mine):
            if k not in mine:  # 이번 실행이 지운 항목
                if k in out and out[k] == base.get(k):
                    del out[k]
            elif k not in base or mine[k] != base[k]:
                out[k] = merge3(base.get(k), mine[k], theirs[k]) if k in theirs else mine[k]
        return out
    return mine if mine != base else theirs


def changed(base, mine):
    raw = git("diff", "--name-status", "-z", "--no-renames", base, mine).stdout.split(b"\0")
    raw = [x for x in raw if x]
    return [(raw[i].decode(), raw[i + 1].decode("utf-8")) for i in range(0, len(raw), 2)]


def rebuild():
    mine = git("rev-parse", "HEAD", text=True).stdout.strip()
    msg = git("log", "-1", "--format=%B", mine, text=True).stdout
    files = changed(f"{mine}^", mine)
    git("reset", "-q", "--hard", "origin/main")
    for st, path in files:
        if st == "D":
            git("rm", "-q", "--ignore-unmatch", "--", path)
            continue
        data = blob(mine, path)
        if path in FIELD_MERGE:
            b, t = blob(f"{mine}^", path), blob("HEAD", path)
            try:
                merged = merge3(json.loads(b) if b else {}, json.loads(data), json.loads(t)) if t else None
            except ValueError:
                merged = None
            if merged is not None:
                data = json.dumps(merged, ensure_ascii=False, indent=1).encode()
                print(f"[올리기] {path}: 항목 단위로 합침")
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
        git("add", "--", path)
    if git("diff", "--cached", "--quiet", check=False).returncode:
        git("commit", "-q", "-m", msg.strip())
        print(f"[올리기] 최신본 위에 다시 얹음({len(files)}개 파일)")
    else:
        print("[올리기] 최신본과 같아 올릴 것 없음")


def main():
    for i in range(4):
        git("fetch", "-q", "origin", "main")
        if git("merge-base", "--is-ancestor", "origin/main", "HEAD", check=False).returncode:
            rebuild()
        if git("push", "origin", "HEAD:main", check=False).returncode == 0:
            print("[올리기] 완료")
            return 0
        time.sleep(5 + 5 * i)
    raise SystemExit("[올리기] 네 번 모두 밀림")


if __name__ == "__main__":
    raise SystemExit(main())
