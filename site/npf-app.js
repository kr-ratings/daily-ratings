/* 알약 모양(완전히 둥근) 버튼 묶음 · 수집 시각 표시가 좁은 화면에서 두 줄 이상이 되면
   npf-wrap 표시를 붙여 덜 둥근 모서리로 바꿈(둥근 끝에 첫 버튼이 잘리지 않게). npf.css와 짝. */
(function () {
  var D = document, SEL = '.seg, .updated';
  function multi(el) {
    if (el.classList.contains('seg')) {
      var t = null, k = el.children;
      for (var i = 0; i < k.length; i++) {
        if (!k[i].offsetParent) continue;
        var y = k[i].offsetTop;
        if (t === null) t = y; else if (Math.abs(y - t) > 4) return true;
      }
      return false;
    }
    var cs = getComputedStyle(el), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
    return el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) > lh * 1.5;
  }
  function check(el) { if (el.offsetParent) el.classList.toggle('npf-wrap', multi(el)); }
  function all() { D.querySelectorAll(SEL).forEach(check); }
  var ro = window.ResizeObserver ? new ResizeObserver(function (es) { es.forEach(function (e) { check(e.target); }); }) : null;
  function watch() { D.querySelectorAll(SEL).forEach(function (el) { if (ro && !el.__npfW) { el.__npfW = 1; ro.observe(el); } }); all(); }
  var raf = 0;
  function soon() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; watch(); }); }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', watch); else watch();
  window.addEventListener('load', all);
  window.addEventListener('resize', soon);
  if (D.fonts && D.fonts.ready) D.fonts.ready.then(all);
  if (window.MutationObserver) new MutationObserver(soon).observe(D.documentElement, { childList: true, subtree: true });
})();

/* namepf 앱 설치(홈 화면에 추가) — 다섯 사이트 공통.
   앱은 namepf 하나: 어느 사이트에서 '앱 설치'를 눌러도 namepf 홈(namepf.com)으로 와서
   홈 화면에 namepf 하나만 추가되게 함. 앱 정보(manifest)는 namepf 홈에만 있음.
   휴대폰에서만 머리글 오른쪽에 버튼을 보여 주고, 앱으로 연 상태에서는 어디서도 숨김. */
(function () {
  var nav = navigator, ua = nav.userAgent || '', D = document, L = location;
  var HUB = 'https://namepf.com/';
  var isHub = !!D.querySelector('link[rel="manifest"]');
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || nav.standalone === true;

  // 주소의 표시(src=app: 앱 안에서 연 화면, app=install: 설치 안내 열기)를 읽고 주소에서는 지움
  var fromApp = false, wantInstall = false;
  try {
    var q = new URLSearchParams(L.search);
    fromApp = q.get('src') === 'app';
    wantInstall = q.get('app') === 'install';
    if (fromApp || wantInstall) {
      q.delete('src'); q.delete('app');
      var s = q.toString();
      history.replaceState(history.state, '', L.pathname + (s ? '?' + s : '') + L.hash);
    }
  } catch (e) {}
  try {
    if (fromApp) sessionStorage.setItem('npf-app', '1');
    fromApp = fromApp || sessionStorage.getItem('npf-app') === '1';
  } catch (e) {}

  // 앱 안에서 다른 대시보드로 옮겨 갈 때도 '앱 안'이라는 표시를 이어 붙임
  function keepAppMark() {
    D.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || a.hasAttribute('download')) return;
      try {
        var u = new URL(a.href, L.href);
        if (u.origin !== L.origin && /(^|\.)namepf\.com$/.test(u.hostname)) {
          u.searchParams.set('src', 'app');
          a.href = u.toString();
        }
      } catch (err) {}
    }, true);
  }

  if (standalone || fromApp) {
    keepAppMark();
    // 홈 화면 앱에는 새로고침 버튼이 없으므로, 오래 두었다 다시 열면 새 자료로 다시 불러옴
    if (standalone) {
      var t0 = Date.now();
      D.addEventListener('visibilitychange', function () {
        if (D.visibilityState === 'visible' && Date.now() - t0 > 30 * 60 * 1000) L.reload();
      });
    }
    return;
  }

  var isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  var isAndroid = /Android/.test(ua);
  if (!isIOS && !isAndroid) return;
  var isKakao = /KAKAOTALK/i.test(ua);
  var inApp = isKakao || /NAVER\(inapp|Instagram|FBAN|FBAV|FB_IAB|Line\/|DaumApps|BAND\//.test(ua);
  var deferred = null;

  var I = {
    dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M7 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-1"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    vmore: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
    add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>'
  };
  function k(svg) { return '<span class="npf-k">' + svg + '</span>'; }
  var LEAD = '홈 화면에 ‘namepf’ 아이콘이 생기고, 누르면 namepf 홈이 열립니다. 아래 탭으로 유동화 · 시공사 · 아파트 · 데이터센터를 바로 오갈 수 있습니다.';

  function steps() {
    if (inApp) {
      return {
        lead: (isKakao ? '카카오톡' : '이 앱') + ' 안의 화면에서는 홈 화면에 추가할 수 없습니다. ' + (isIOS ? 'Safari' : '크롬 같은 브라우저') + '로 열어 주세요.',
        list: [
          '화면 아래(또는 위)의 ' + k(I.more) + ' 또는 ' + k(I.share) + ' 버튼을 누르세요.',
          '‘다른 브라우저로 열기’' + (isIOS ? ' 또는 ‘Safari로 열기’' : '') + '를 누르세요.',
          '열린 화면에서 다시 ‘앱 설치’를 누르세요.'
        ],
        open: isKakao ? 'kakaotalk://web/openExternal?url=' + encodeURIComponent(HUB + '?app=install') : ''
      };
    }
    if (deferred) return { lead: LEAD, list: [], install: true };
    if (isIOS) {
      return {
        lead: LEAD,
        list: [
          '화면 아래(또는 위)의 공유 버튼 ' + k(I.share) + '을 누르세요. 안 보이면 ' + k(I.more) + ' 버튼을 먼저 누르세요.',
          '목록에서 ‘홈 화면에 추가’ ' + k(I.add) + '를 누르세요. 안 보이면 목록을 아래로 내려 보세요.',
          '이름이 ‘namepf’인지 확인하고 오른쪽 위 ‘추가’를 누르세요.'
        ]
      };
    }
    return {
      lead: LEAD,
      list: [
        '브라우저 오른쪽 위(또는 아래)의 메뉴 ' + k(I.vmore) + ' 또는 ≡ 버튼을 누르세요.',
        '‘앱 설치’ 또는 ‘홈 화면에 추가’를 누르세요. 삼성 인터넷은 ‘현재 페이지 추가 → 홈 화면’입니다.',
        '‘설치’ 또는 ‘추가’를 누르세요.'
      ]
    };
  }

  function prompt() {
    if (!deferred) return;
    var p = deferred; deferred = null;
    p.prompt();
    if (p.userChoice) p.userChoice.then(function (r) { if (r && r.outcome === 'accepted' && btn) btn.hidden = true; });
  }

  var btn, sheet, lastFocus;
  function render() {
    var s = steps();
    sheet.innerHTML =
      '<div class="npf-sheet-bg" data-close></div>' +
      '<div class="npf-sheet-in" tabindex="-1">' +
        '<div class="npf-sheet-hd"><img src="/icon-192.png" alt="" width="48" height="48">' +
          '<div><b id="npf-sheet-t">namepf 앱 설치</b><span>' + s.lead + '</span></div>' +
          '<button type="button" class="npf-sheet-x" aria-label="닫기" data-close><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
        (s.list.length ? '<ol class="npf-steps">' + s.list.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ol>' : '') +
        (s.install ? '<button type="button" class="npf-sheet-go" data-install>설치</button>' : '') +
        (s.open ? '<a class="npf-sheet-go" href="' + s.open + '">' + (isIOS ? 'Safari로 열기' : '브라우저로 열기') + '</a>' : '') +
        '<button type="button" class="npf-sheet-ok" data-close>' + (s.install ? '나중에' : '확인') + '</button>' +
      '</div>';
  }
  function openSheet() {
    if (!sheet) {
      sheet = D.createElement('div');
      sheet.className = 'npf-sheet';
      sheet.hidden = true;
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-labelledby', 'npf-sheet-t');
      D.body.appendChild(sheet);
      sheet.addEventListener('click', function (e) {
        if (e.target.closest('[data-install]')) { closeSheet(); prompt(); return; }
        if (e.target.closest('[data-close]')) closeSheet();
      });
      D.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
    }
    render();
    lastFocus = D.activeElement;
    sheet.hidden = false;
    D.documentElement.classList.add('npf-lock');
    var box = sheet.querySelector('.npf-sheet-in'); if (box) box.focus({ preventScroll: true });
  }
  function closeSheet() {
    sheet.hidden = true;
    D.documentElement.classList.remove('npf-lock');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  if (isHub) {
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault(); deferred = e;
      if (sheet && !sheet.hidden && !inApp) render();
    });
    window.addEventListener('appinstalled', function () { deferred = null; if (btn) btn.hidden = true; });
  }

  function build() {
    var bar = D.querySelector('.npf-in');
    if (!bar || D.querySelector('.npf-app')) return;
    btn = D.createElement('button');
    btn.type = 'button';
    btn.className = 'npf-app';
    btn.innerHTML = I.dl + '<span>앱 설치</span>';
    btn.addEventListener('click', function () {
      if (!isHub && !inApp) { L.href = HUB + '?app=install'; return; }  // 앱은 namepf 하나: 홈에서 설치
      if (deferred && !inApp) { prompt(); return; }
      openSheet();
    });
    bar.appendChild(btn);
    if (isHub && wantInstall) openSheet();
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', build); else build();
})();

/* 휴대폰에서만 접히는 설명(details.mfold): 휴대폰이면 접고, PC면 펼침 */
(function(){
  var mq=window.matchMedia("(max-width:760px)");
  function all(){ document.querySelectorAll("details.mfold").forEach(function(d){ d.open=!mq.matches; }); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",all); else all();
  if(mq.addEventListener) mq.addEventListener("change",all); else if(mq.addListener) mq.addListener(all);
})();

/* 넓은 표: 옆으로 더 볼 내용이 남아 있으면 오른쪽 끝을 살짝 흐리게(끝까지 밀면 사라짐) */
(function(){
  function px(v){ return parseFloat(v)||0; }
  function setup(tb){
    if(tb.parentNode && tb.parentNode.classList && tb.parentNode.classList.contains("sx-wrap")) return;
    var w=document.createElement("div"); w.className="sx-wrap";
    tb.parentNode.insertBefore(w,tb); w.appendChild(tb);
    var raf=0;
    function upd(){
      raf=0;
      var cs=getComputedStyle(tb), bl=px(cs.borderLeftWidth), br=px(cs.borderRightWidth), bt=px(cs.borderTopWidth), bb=px(cs.borderBottomWidth);
      var sbw=Math.max(0,tb.offsetWidth-tb.clientWidth-bl-br), sbh=Math.max(0,tb.offsetHeight-tb.clientHeight-bt-bb);
      w.style.setProperty("--sx-r",(br+sbw)+"px"); w.style.setProperty("--sx-b",(bb+sbh)+"px"); w.style.setProperty("--sx-t",bt+"px");
      w.style.setProperty("--sx-rad",sbw?"0px":Math.max(0,px(cs.borderTopRightRadius)-br)+"px");
      w.classList.toggle("more", tb.scrollWidth-tb.clientWidth-tb.scrollLeft>2);
    }
    function q(){ if(!raf) raf=requestAnimationFrame(upd); }
    tb.addEventListener("scroll",q,{passive:true});
    window.addEventListener("resize",q);
    if(window.ResizeObserver){ var ro=new ResizeObserver(q); ro.observe(tb); if(tb.firstElementChild) ro.observe(tb.firstElementChild); }
    if(window.MutationObserver) new MutationObserver(q).observe(tb,{childList:true,subtree:true});
    q();
  }
  function all(){ document.querySelectorAll(".table-box").forEach(setup); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",all); else all();
})();
