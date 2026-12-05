/* namepf 앱 설치(홈 화면에 추가) — 다섯 사이트 공통.
   휴대폰에서만 머리글 오른쪽에 '앱 설치' 버튼을 보여 줌.
   안드로이드 크롬처럼 바로 설치를 띄울 수 있으면 바로 띄우고,
   아이폰처럼 안 되는 곳은 추가하는 방법을 아래에서 올라오는 안내로 보여 줌. */
(function () {
  var nav = navigator, ua = nav.userAgent || '', D = document;
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || nav.standalone === true;

  // 홈 화면 아이콘으로 연 경우: 버튼은 숨기고, 오래 두었다 다시 열면 새 자료로 다시 불러옴
  // (홈 화면 앱에는 새로고침 버튼이 없으므로)
  if (standalone) {
    var t0 = Date.now();
    D.addEventListener('visibilitychange', function () {
      if (D.visibilityState === 'visible' && Date.now() - t0 > 30 * 60 * 1000) location.reload();
    });
    return;
  }

  var isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  var isAndroid = /Android/.test(ua);
  if (!isIOS && !isAndroid) return;
  var isKakao = /KAKAOTALK/i.test(ua);
  var inApp = isKakao || /NAVER\(inapp|Instagram|FBAN|FBAV|FB_IAB|Line\/|DaumApps|BAND\//.test(ua);

  var meta = D.querySelector('meta[name="apple-mobile-web-app-title"]');
  var NAME = meta ? meta.content : 'namepf';
  var deferred = null;

  var I = {
    dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M7 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-1"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    vmore: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
    add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>'
  };
  function k(svg) { return '<span class="npf-k">' + svg + '</span>'; }

  function steps() {
    var q = '‘' + NAME + '’';
    if (inApp) {
      var app = isKakao ? '카카오톡' : '이 앱';
      return {
        lead: app + ' 안의 화면에서는 홈 화면에 추가할 수 없습니다. ' + (isIOS ? 'Safari' : '크롬 같은 브라우저') + '로 열어 주세요.',
        list: [
          '화면 아래(또는 위)의 ' + k(I.more) + ' 또는 ' + k(I.share) + ' 버튼을 누르세요.',
          '‘다른 브라우저로 열기’' + (isIOS ? ' 또는 ‘Safari로 열기’' : '') + '를 누르세요.',
          '열린 화면에서 다시 ‘앱 설치’를 누르세요.'
        ],
        open: isKakao ? 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href) : ''
      };
    }
    if (isIOS) {
      return {
        lead: '홈 화면에 ' + q + ' 아이콘이 생기고, 누르면 앱처럼 바로 열립니다.',
        list: [
          '화면 아래(또는 위)의 공유 버튼 ' + k(I.share) + '을 누르세요. 안 보이면 ' + k(I.more) + ' 버튼을 먼저 누르세요.',
          '목록에서 ‘홈 화면에 추가’ ' + k(I.add) + '를 누르세요. 안 보이면 목록을 아래로 내려 보세요.',
          '이름이 ' + q + '인지 확인하고 오른쪽 위 ‘추가’를 누르세요.'
        ]
      };
    }
    return {
      lead: '홈 화면에 ' + q + ' 아이콘이 생기고, 누르면 앱처럼 바로 열립니다.',
      list: [
        '브라우저 오른쪽 위(또는 아래)의 메뉴 ' + k(I.vmore) + ' 또는 ≡ 버튼을 누르세요.',
        '‘앱 설치’ 또는 ‘홈 화면에 추가’를 누르세요. 삼성 인터넷은 ‘현재 페이지 추가 → 홈 화면’입니다.',
        '‘설치’ 또는 ‘추가’를 누르세요.'
      ]
    };
  }

  var btn, sheet, lastFocus;
  function openSheet() {
    var s = steps();
    if (!sheet) {
      sheet = D.createElement('div');
      sheet.className = 'npf-sheet';
      sheet.hidden = true;
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-labelledby', 'npf-sheet-t');
      D.body.appendChild(sheet);
      sheet.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) closeSheet(); });
      D.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
    }
    sheet.innerHTML =
      '<div class="npf-sheet-bg" data-close></div>' +
      '<div class="npf-sheet-in">' +
        '<div class="npf-sheet-hd"><img src="/icon-192.png" alt="" width="48" height="48">' +
          '<div><b id="npf-sheet-t">홈 화면에 추가</b><span>' + s.lead + '</span></div>' +
          '<button type="button" class="npf-sheet-x" aria-label="닫기" data-close><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
        '<ol class="npf-steps">' + s.list.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ol>' +
        (s.open ? '<a class="npf-sheet-go" href="' + s.open + '">' + (isIOS ? 'Safari로 열기' : '브라우저로 열기') + '</a>' : '') +
        '<button type="button" class="npf-sheet-ok" data-close>확인</button>' +
      '</div>';
    lastFocus = D.activeElement;
    sheet.hidden = false;
    D.documentElement.classList.add('npf-lock');
    var x = sheet.querySelector('.npf-sheet-x'); if (x) x.focus();
  }
  function closeSheet() {
    sheet.hidden = true;
    D.documentElement.classList.remove('npf-lock');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; });
  window.addEventListener('appinstalled', function () { deferred = null; if (btn) btn.hidden = true; });

  function build() {
    var bar = D.querySelector('.npf-in');
    if (!bar || D.querySelector('.npf-app')) return;
    btn = D.createElement('button');
    btn.type = 'button';
    btn.className = 'npf-app';
    btn.innerHTML = I.dl + '<span>앱 설치</span>';
    btn.addEventListener('click', function () {
      if (deferred && !inApp) {
        var p = deferred; deferred = null;
        p.prompt();
        if (p.userChoice) p.userChoice.then(function (r) { if (r && r.outcome === 'accepted') btn.hidden = true; });
        return;
      }
      openSheet();
    });
    bar.appendChild(btn);
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', build); else build();
})();
