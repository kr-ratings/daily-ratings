"""금융투자협회 채권정보센터(KOFIA) 단기금융 거래내역.

- ABCP 거래내역공시   : BISABCPTrdAnnSrchSO  (조회일 1일 단위)
- 전자단기사채 정보   : BISITShortPMnyInfoSrchSO (기간 조회)
둘 다 ProFrame XML 서비스(/proframeWeb/XMLSERVICES/)로 호출한다.
"""
from __future__ import annotations

import datetime as dt
import re
from xml.sax.saxutils import escape

import os

from .util import CACHE_DIR, HardTimeout, hard_limit, norm_name, read_json, request, session

URL = "https://www.kofiabond.or.kr/proframeWeb/XMLSERVICES/"
_ROW = re.compile(r"<BISComDspDatDTO>(.*?)</BISComDspDatDTO>", re.S)
_VAL = re.compile(r"<(val\d+)>([^<]*)</\1>")
# 2026-12-07: 요청 하나가 끝나지 않으면 실행 전체가 멈추므로 요청마다 벽시계 한도를 두고,
# 응답이 없으면 이번 실행에서는 KOFIA를 더 부르지 않는다(이미 맞춘 거래금리는 캐시에 그대로 남음).
CALL_MAX_SEC = float(os.environ.get("KOFIA_CALL_MAX_SEC", "150"))


def _call(sess, svc: str, fields: dict) -> list[dict]:
    body = "".join(f"<{k}>{escape(str(v))}</{k}>" for k, v in fields.items())
    xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n<message><proframeHeader>'
        f"<pfmAppName>BIS-KOFIABOND</pfmAppName><pfmSvcName>{svc}</pfmSvcName><pfmFnName>list</pfmFnName>"
        f"</proframeHeader><systemHeader></systemHeader><BISComDspDatDTO>{body}</BISComDspDatDTO></message>"
    )
    with hard_limit(CALL_MAX_SEC, "KOFIA 조회"):
        r = request(sess, "POST", URL, data=xml.encode("utf-8"), timeout=(15, 120),
                    headers={"Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"})
    text = r.content.decode("utf-8", errors="replace")
    return [dict(_VAL.findall(m)) for m in _ROW.findall(text)]


def _d(s: str) -> str | None:
    s = re.sub(r"\D", "", s or "")
    return f"{s[:4]}-{s[4:6]}-{s[6:]}" if len(s) == 8 else None


def _f(s):
    try:
        return float(str(s).replace(",", ""))
    except (TypeError, ValueError):
        return None


def abcp_row(r: dict) -> dict:
    return {
        "trade": _d(r.get("val1")), "name": r.get("val2", ""), "key": norm_name(r.get("val2", "")),
        "type": r.get("val4", ""), "issue": _d(r.get("val6")), "maturity": _d(r.get("val7")),
        "rate": _f(r.get("val9")), "grade": r.get("val11", ""),
    }


def stb_row(r: dict) -> dict:
    t = _d(r.get("val1"))
    return {
        "trade": t, "ab": r.get("val2", ""), "name": r.get("val3", ""), "key": norm_name(r.get("val3", "")),
        "asset": r.get("val4", ""), "type": r.get("val5", ""), "issue": _d(r.get("val7")),
        "maturity": _d(r.get("val8")), "rate": _f(r.get("val9")), "grade": r.get("val11", ""),
    }


# 국내 회선에서 받아 둔 거래(tools/kr_relay.py merge 가 씀). GitHub 실행에서 KOFIA 가 열리지 않는 날 쓴다.
# {"abcp": {"<SPC키>|<거래일>": [rows]}, "stb": {...}} — 키가 있으면(빈 목록이어도) 그날 그 SPC 는 확인된 것.
KR_PATH = CACHE_DIR / "kr" / "kofia_trades.json"


class Trades:
    """요청한 날짜의 거래만 받아 메모리에 보관(실행 중 캐시)."""

    def __init__(self, offline: dict | None = None):
        self.sess = session()
        self.abcp: dict[str, list[dict]] = {}   # 거래일 → rows (받지 못한 날은 들어가지 않음)
        self.stb: dict[str, list[dict]] = {}
        self.errors: list[str] = []
        self.down = False   # 응답이 끝나지 않으면 이번 실행은 더 부르지 않음
        self.offline = offline if offline is not None else read_json(KR_PATH, {})
        self.offline.setdefault("abcp", {})
        self.offline.setdefault("stb", {})
        self.used_offline = 0

    def _safe(self, label: str, svc: str, fields: dict) -> list[dict] | None:
        """받지 못하면 None(빈 목록과 구분: 받지 못한 날을 '거래 없음'으로 확정하지 않게)."""
        if self.down:
            return None
        try:
            return _call(self.sess, svc, fields)
        except (TimeoutError, HardTimeout) as e:
            self.down = True
            self.errors.append(f"{label}: {e} — 이번 실행은 KOFIA 조회 멈춤")
        except Exception as e:  # noqa: BLE001
            self.errors.append(f"{label}: {e}")
            self.down = True
        return None

    def covered(self, kind: str, key: str, day: dt.date) -> bool:
        return f"{key}|{day.isoformat()}" in self.offline["abcp" if kind == "ABCP" else "stb"]

    # ABCP: 하루 단위 조회
    def abcp_on(self, day: dt.date) -> list[dict] | None:
        k = day.isoformat()
        if k not in self.abcp:
            raw = self._safe(f"KOFIA ABCP {k}", "BISABCPTrdAnnSrchSO", {"val21": day.strftime("%Y%m%d"), "val23": "1"})
            if raw is None:
                return None
            self.abcp[k] = [abcp_row(r) for r in raw if r.get("val4") in ("직접매입(할인)", "매출")]
        return self.abcp[k]

    def abcp_for(self, key: str, day: dt.date) -> list[dict] | None:
        """그날 그 SPC 의 ABCP 거래. 국내 회선 자료가 있으면 그것을, 없으면 직접 조회. 못 받으면 None."""
        ok = f"{key}|{day.isoformat()}"
        if ok in self.offline["abcp"]:
            self.used_offline += 1
            return self.offline["abcp"][ok]
        rows = self.abcp_on(day)
        return None if rows is None else [r for r in rows if r["key"] == key]

    def stb_for(self, key: str, day: dt.date) -> list[dict] | None:
        ok = f"{key}|{day.isoformat()}"
        if ok in self.offline["stb"]:
            self.used_offline += 1
            return self.offline["stb"][ok]
        rows = self.stb_on(day)
        return None if rows is None else [r for r in rows if r["key"] == key]

    # 전자단기사채: 기간 조회 → 거래일별로 나눠 담는다
    def stb_range(self, start: dt.date, end: dt.date) -> None:
        need = [start + dt.timedelta(days=i) for i in range((end - start).days + 1)]
        need = [d for d in need if d.isoformat() not in self.stb]
        if not need:
            return
        s, e = min(need), max(need)
        raw = self._safe(f"KOFIA 전단채 {s}~{e}", "BISITShortPMnyInfoSrchSO",
                         {"val1": s.strftime("%Y%m%d"), "val2": e.strftime("%Y%m%d"), "val3": "1"})
        if raw is None:
            return
        got = {s + dt.timedelta(days=i) for i in range((e - s).days + 1)}
        for d in got:
            self.stb.setdefault(d.isoformat(), [])
        for r in raw:
            if r.get("val5") not in ("매출", "직접매입(할인)"):
                continue
            row = stb_row(r)
            self.stb.setdefault(row["trade"], []).append(row)

    def stb_on(self, day: dt.date) -> list[dict] | None:
        self.stb_range(day, day)
        return self.stb.get(day.isoformat())
