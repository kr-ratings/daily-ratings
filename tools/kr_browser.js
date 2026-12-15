/* 국내 회선 브라우저에서 NICE 등급 목록 · 유동화회사 상세 · KOFIA 단기금융 거래를 받아 짧은 줄로 정리한다.
 * GitHub 실행(해외 회선)에서 두 곳이 열리지 않아, 운영자 PC 브라우저 탭에서 같은 주소를 부른다(같은 사이트 탭에서 실행).
 * 결과는 window.__KR 에 쌓고, __KRDUMP(시작줄, 끝줄) 로 페이지에 KR_BEGIN … KR_END 를 띄워 옮긴다.
 * 줄 형식(탭 구분) — tools/kr_relay.py merge 가 읽음:
 *   N  spc(앞줄과 같으면 빈칸) ref 회차 종류(S=ABSTB·C=ABCP) 평정 등급 평가일 발행일 만기일(YYMMDD) 발행액
 *   D  ref 항목=값|항목=값 …                                                   (NICE 유동화회사 상세)
 *   X  ref 내용                                                                         (상세 페이지가 서버 오류로 안 열림)
 *   S  거래일 SPC명 PF(P/빈칸) 발행일 매출최고금리   (KOFIA 전단채. 발행일 · 금리가 '-' 면 PF AB 표시만)
 *   A  거래일 SPC명 직접매입최고금리                    (KOFIA ABCP, 그날 발행분)
 *      S · A 의 날짜는 YYMMDD, SPC명은 앞줄과 같으면 빈칸
 *   OK kind 범위                                                                        (받기에 성공한 범위)
 *   ERR 내용
 */
(function () {
  const W = window;
  W.__KR = W.__KR || { lines: [], st: {} };
  const clean = (s) => (s || "").replace(/[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  const ymd = (d) => d.replace(/-/g, "");
  const KEY_DROP = /\(주\)|㈜|주식회사|\(유\)|유한회사|유동화전문|유동화전문유한회사|\s+/g;
  const key = (n) => (n || "").replace(KEY_DROP, "").trim();
  const push = (l) => W.__KR.lines.push(l);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function getText(url, opt, ms) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms || 90000);
    try {
      const r = await fetch(url, { ...(opt || {}), signal: c.signal, credentials: "include" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.text();
    } finally { clearTimeout(t); }
  }

  // ---------------------------------------------------------------- NICE (www.nicerating.com 탭)
  // 평가일 start~end 목록 중 수집이 쓸 ABSTB · ABCP 회차만(발행일이 issueFrom 이후 · 평가일 뒤 aheadDays 안)
  const yymmdd = (s) => { const d = (s || "").replace(/\D/g, ""); return d.length === 8 ? d.slice(2) : ""; };
  const toDate = (s) => { const d = (s || "").replace(/\D/g, ""); return new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`); };
  W.__KRNICE = function (start, end, issueFrom, aheadDays) {
    const st = (W.__KR.st.nice = { fin: false, rows: 0, err: [] });
    (async () => {
      try {
        const q = new URLSearchParams({ today: end, secuTyp: "ABS", strDate: start, endDate: end });
        const html = await getText("/disclosure/dayRatingNews.do?" + q, null, 180000);
        const doc = new DOMParser().parseFromString(html, "text/html");
        const table = [...doc.querySelectorAll("table")].find((t) => t.textContent.includes("유동화회사명"));
        if (!table) throw new Error("NICE 자산유동화증권 표 없음");
        let prev = "";
        [...table.querySelectorAll("tr")].slice(1).forEach((tr) => {
          const tds = [...tr.querySelectorAll("td")];
          if (tds.length < 11) return;
          const c = tds.map((td) => clean(td.textContent));
          if (c[2] !== "ABSTB" && c[2] !== "ABCP") return;
          if (yymmdd(c[8]) < yymmdd(issueFrom)) return;  // 이미 지난 회차는 수집이 쓰지 않음
          // 평가일보다 aheadDays 넘게 뒤에 발행할 회차도 뺌: 그 날이 오면 이 평가는 수집의 평가 기간(120일) 밖
          if ((toDate(c[8]) - toDate(c[6])) / 864e5 > (aheadDays || 120)) return;
          const a = tds[0].querySelector("a");
          let ref = "";
          const href = a ? a.getAttribute("href") || "" : "";
          if (href.includes("goView")) { const p = href.split("'"); ref = p.length > 3 ? p[3] : ""; }
          const same = c[0] + "\u0001" + ref === prev;
          prev = c[0] + "\u0001" + ref;
          push(["N", same ? "" : c[0], ref, c[1], c[2] === "ABSTB" ? "S" : "C", c[3],
                c[5].replace("(sf)", "").replace(/ /g, ""), yymmdd(c[6]), yymmdd(c[8]), yymmdd(c[9]), c[10]].join("\t"));
          st.rows++;
        });
        push(["OK", "NICE", start, end].join("\t"));
      } catch (e) { st.err.push(String(e.message || e)); push("ERR\tNICE\t" + clean(String(e.message || e))); }
      st.fin = true;
    })();
    return "started";
  };
  // 유동화회사 상세(기초자산 · 주관사 등) — 아직 모르는 회사 코드만
  W.__KRNICED = function (refs) {
    const st = (W.__KR.st.niced = { fin: false, done: 0, err: [] });
    (async () => {
      for (const ref of refs || []) {
        try {
          const h = await getText("/disclosure/securitizationCompanyGrade.do?cmpCd=" + encodeURIComponent(ref), null, 45000);
          const d = new DOMParser().parseFromString(h, "text/html");
          const info = [];
          [...d.querySelectorAll("table")].slice(0, 3).forEach((t) => {
            const rows = [...t.querySelectorAll("tr")];
            if (rows.length < 2) return;
            const heads = [...rows[0].querySelectorAll("th,td")].map((x) => clean(x.textContent));
            const vals = [...rows[1].querySelectorAll("th,td")].map((x) => clean(x.textContent));
            heads.forEach((hd, i) => {
              if (["기초자산", "자산보유자", "주관사", "시공사", "신용공여기관"].includes(hd) && vals[i])
                info.push(hd + "=" + vals[i].replace(/\|/g, "/"));
            });
          });
          push(["D", ref, info.join("|")].join("\t"));
        } catch (e) {
          st.err.push("상세 " + ref + ": " + e.message);
          if (/^HTTP 5/.test(e.message)) push(["X", ref, e.message].join("\t"));
        }
        st.done++;
        await sleep(300);
      }
      st.fin = true;
    })();
    return "started";
  };

  // ---------------------------------------------------------------- KOFIA (www.kofiabond.or.kr 탭)
  const ROW = /<BISComDspDatDTO>([\s\S]*?)<\/BISComDspDatDTO>/g;
  const VAL = /<(val\d+)>([^<]*)<\/\1>/g;
  async function kofia(svc, fields) {
    const body = Object.entries(fields).map(([k, v]) => `<${k}>${v}</${k}>`).join("");
    const xml = '<?xml version="1.0" encoding="utf-8"?>\n<message><proframeHeader>' +
      `<pfmAppName>BIS-KOFIABOND</pfmAppName><pfmSvcName>${svc}</pfmSvcName><pfmFnName>list</pfmFnName>` +
      `</proframeHeader><systemHeader></systemHeader><BISComDspDatDTO>${body}</BISComDspDatDTO></message>`;
    const t = await getText("/proframeWeb/XMLSERVICES/", {
      method: "POST", body: xml, headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
    }, 150000);
    const out = [];
    for (const m of t.matchAll(ROW)) {
      const v = {};
      for (const x of m[1].matchAll(VAL)) v[x[1]] = x[2];
      out.push(v);
    }
    return out;
  }
  // stbRanges: [["2026-12-01","2026-12-05"], …], abcpDays: ["2026-12-10", …], keys: 필요한 SPC 키(norm_name)
  // 같은 회차가 여러 줄로 나오므로, 수집이 쓰는 값만 모아 짧게 보낸다(수집은 그중 가장 높은 금리를 씀):
  //   전단채: (거래일, SPC, 발행일)별 매출 최고 금리 + 그날 그 SPC 에 PF AB 거래가 있었는지
  //   ABCP : (거래일, SPC)별 그날 발행분 직접매입(할인) 최고 금리
  const ydiff = (a, b) => (Date.parse(a.replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3")) - Date.parse(b.replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3"))) / 864e5;
  const up = (m, k, r) => { if (!m.has(k) || r > m.get(k)) m.set(k, r); };
  W.__KRKOFIA = function (stbRanges, abcpDays, keys) {
    const st = (W.__KR.st.kofia = { fin: false, stb: 0, abcp: 0, done: 0, err: [] });
    const want = new Set(keys || []);
    const S = new Map(), A = new Map(), ok = [];
    (async () => {
      for (const [s, e] of stbRanges || []) {
        try {
          const rows = await kofia("BISITShortPMnyInfoSrchSO", { val1: ymd(s), val2: ymd(e), val3: "1" });
          rows.forEach((v) => {
            const t = clean(v.val1), n = clean(v.val3), iss = clean(v.val7);
            if (!want.has(key(n))) return;
            const k = t + "\t" + n;
            if (v.val5 === "직접매입(할인)" && clean(v.val2) === "PF AB") { const x = S.get(k) || { pf: false, m: new Map() }; x.pf = true; S.set(k, x); }
            if (v.val5 !== "매출") return;
            const x = S.get(k) || { pf: false, m: new Map() };
            if (clean(v.val2) === "PF AB") x.pf = true;
            if (iss && iss <= t && ydiff(t, iss) <= 7) up(x.m, iss, parseFloat(v.val9));
            S.set(k, x);
            st.stb++;
          });
          ok.push(["OK", "STB", s, e].join("\t"));
        } catch (err) { st.err.push(`전단채 ${s}~${e}: ${err.message}`); }
        st.done++;
        await sleep(500);
      }
      for (const d of abcpDays || []) {
        try {
          const rows = await kofia("BISABCPTrdAnnSrchSO", { val21: ymd(d), val23: "1" });
          rows.forEach((v) => {
            const t = clean(v.val1), n = clean(v.val2);
            if (v.val4 !== "직접매입(할인)" || clean(v.val6) !== t || !want.has(key(n))) return;
            up(A, t + "\t" + n, parseFloat(v.val9));
            st.abcp++;
          });
          ok.push(["OK", "ABCP", d, d].join("\t"));
        } catch (err) { st.err.push(`ABCP ${d}: ${err.message}`); }
        st.done++;
        await sleep(300);
      }
      // 줄로 정리: 날짜는 YYMMDD, SPC 이름은 앞줄과 같으면 빈칸
      const y = (x) => (x ? x.slice(2) : "");
      const byName = (p, q) => p.split("\t")[1].localeCompare(q.split("\t")[1]) || p.localeCompare(q);
      let pn = "";
      const nm = (n) => { const o = n === pn ? "" : n; pn = n; return o; };
      [...S.keys()].sort(byName).forEach((k) => {
        const [t, n] = k.split("\t"), x = S.get(k);
        if (!x.m.size) { if (x.pf) push(["S", y(t), nm(n), "P", "-", "-"].join("\t")); return; }
        [...x.m.keys()].sort().forEach((iss) => push(["S", y(t), nm(n), x.pf ? "P" : "", y(iss), String(x.m.get(iss))].join("\t")));
      });
      [...A.keys()].sort(byName).forEach((k) => { const [t, n] = k.split("\t"); push(["A", y(t), nm(n), String(A.get(k))].join("\t")); });
      ok.forEach(push);
      st.fin = true;
    })();
    return "started";
  };

  // ---------------------------------------------------------------- 옮기기
  W.__KRDUMP = function (from, to) {
    const L = W.__KR.lines.slice(from || 0, to == null ? undefined : to);
    const text = "KR_BEGIN\n" + L.join("\n") + "\nKR_END";
    // KOFIA 첫 화면은 프레임 묶음이라 본문이 없음 → 빈 문서로 바꿔 띄움(window.__KR 은 그대로 남음)
    if (!document.body || document.body.tagName === "FRAMESET") {
      document.open(); document.write("<html><body></body></html>"); document.close();
    }
    document.body.innerHTML = "";
    const pre = document.createElement("pre");
    pre.textContent = text;
    document.body.appendChild(pre);
    return { lines: L.length, total: W.__KR.lines.length, chars: text.length };
  };
  // 옮겨 적은 줄이 맞는지 맞춰 보는 FNV-1a 32비트(tools/kr_relay.py check 와 같은 계산)
  W.__KRHASH = function (from, to) {
    const s = W.__KR.lines.slice(from || 0, to == null ? undefined : to).join("\n");
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16);
  };
  W.__KRRESET = function () { W.__KR = { lines: [], st: {} }; return "reset"; };
})();
