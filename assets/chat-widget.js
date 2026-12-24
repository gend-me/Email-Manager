/**
 * Chat Widget (slice 3a).
 *
 * Floating chat surface available on every page once logged in.
 *
 * Desktop (≥ 720px):
 *   ┌─ Launcher (top-left since 2026-11-23) ── opens the Messages window
 *   └─ Chat boxes (stacked from the right) for each open conversation
 *      with header / message scroll / compose input
 *
 * Mobile (< 720px):
 *   ┌─ Launcher (top-left) — same affordance
 *   └─ Tapping opens a full-screen drawer (switcher + active chat)
 *
 * Uses wp.element (preact-compat) + htm so this matches the inbox
 * SPA's build-free pattern.
 */
(function () {
    if (!window.wp || !wp.element) return;
    if (!window.EM_CHAT_CONFIG) return;

    var cfg = window.EM_CHAT_CONFIG;
    var EM_SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
    var EM_ASSET_BASE = EM_SCRIPT_SRC.replace(/chat-widget\.js.*$/, '');
    var EM_ASSET_VER = (EM_SCRIPT_SRC.match(/[?&]ver=([^&]+)/) || [])[1] || '';

    // Calendar tab (2026-11-23): brand the embedded calendar from here, so only the widget's copy changes.
    // Same-origin iframe: add chat-calendar.css, mark <html>, and set the title's year in italics like the mockup.
    function emStyleCalendarFrame(frame) {
        var d;
        try { d = frame && frame.contentDocument; } catch (e) { return; }
        if (!d || !d.documentElement || !EM_ASSET_BASE) return;
        d.documentElement.classList.add('em-cw-cal');
        if (!d.getElementById('em-cw-cal-css')) {
            var l = d.createElement('link');
            l.id = 'em-cw-cal-css'; l.rel = 'stylesheet';
            l.href = EM_ASSET_BASE + 'chat-calendar.css' + (EM_ASSET_VER ? '?ver=' + encodeURIComponent(EM_ASSET_VER) : '');
            (d.head || d.documentElement).appendChild(l);
        }
        var app = d.getElementById('gs-calendar-app');
        if (!app || app.__emYear) return;
        app.__emYear = true;
        function yearItalic() {
            var t = app.querySelector('.gs-cal-range__main');
            if (!t || t.querySelector('em')) return;
            var m = String(t.textContent || '').match(/^(.*\S)\s+(\d{4})$/);
            if (!m) return;
            t.textContent = m[1] + ' ';
            var em = d.createElement('em'); em.textContent = m[2]; t.appendChild(em);
        }
        yearItalic();
        try { new (frame.contentWindow.MutationObserver || MutationObserver)(yearItalic).observe(app, { childList: true, subtree: true, characterData: true }); } catch (e) {}
    }
    // v8.2 Phase 45+: the "Add new Agent" flow reuses gend-society + projects
    // REST routes that live OUTSIDE this widget's em/v1/chat root. Derive the
    // wp-json root from restRoot so we can reach gs/v1 + psoo/v1.
    var wpJsonRoot = String(cfg.restRoot || '').replace(/em\/v1\/chat\/?$/, '');
    var gsRoot   = wpJsonRoot + 'gs/v1';
    var psooRoot = wpJsonRoot + 'psoo/v1';
    // PM "chatflow" task-type — launched-chatflow status list (LaunchedChatflows
    // below). Lives under em/v1 (bare), not this widget's own em/v1/chat/ root.
    var emRoot   = wpJsonRoot + 'em/v1';
    var html = window.htm
        ? htm.bind(wp.element.createElement)
        : null;
    if (! html) {
        // Inline-minified htm v3.1.1 — same vendored copy the inbox SPA uses.
        // (Avoids depending on the inbox script load order.)
        var n=function(t,s,r,e){var u;s[0]=0;for(var h=1;h<s.length;h++){var p=s[h++],a=s[h]?(s[0]|=p?1:2,r[s[h++]]):s[++h];3===p?e[0]=a:4===p?e[1]=Object.assign(e[1]||{},a):5===p?(e[1]=e[1]||{})[s[++h]]=a:6===p?e[1][s[++h]]+=a+"":p?(u=t.apply(a,n(t,a,r,["",null])),e.push(u),a[0]?s[0]|=2:(s[h-2]=0,s[h]=u)):e.push(a)}return e},t=new Map;function e(s){var r=t.get(this);return r||(r=new Map,t.set(this,r)),(r=n(this,r.get(s)||(r.set(s,r=function(n){for(var t,s,r=1,e="",u="",h=[0],p=function(n){1===r&&(n||(e=e.replace(/^\s*\n\s*|\s*\n\s*$/g,"")))?h.push(0,n,e):3===r&&(n||e)?(h.push(3,n,e),r=2):2===r&&"..."===e&&n?h.push(4,n,0):2===r&&e&&!n?h.push(5,0,!0,e):r>=5&&((e||!n&&5===r)&&(h.push(r,0,e,s),r=6),n&&(h.push(r,n,0,s),r=6)),e=""},a=0;a<n.length;a++){a&&(1===r&&p(),p(a));for(var l=0;l<n[a].length;l++)t=n[a][l],1===r?"<"===t?(p(),h=[h],r=3):e+=t:4===r?"--"===e&&">"===t?(r=1,e=""):e=t+e[0]:u?t===u?u="":e+=t:'"'===t||"'"===t?u=t:">"===t?(p(),r=1):r&&("="===t?(r=5,s=e,e=""):"/"===t&&(r<5||">"===n[a][l+1])?(p(),3===r&&(h=h[0]),r=h,(h=h[0]).push(2,0,r),r=0):" "===t||"\t"===t||"\n"===t||"\r"===t?(p(),r=2):e+=t),3===r&&"!--"===e&&(r=4,h=h[0])}return p(),h}(s)),r),arguments,[])).length>1?r:r[0]}
            window.htm=e;
            html = e.bind(wp.element.createElement);
    }
    var useState = wp.element.useState;
    var useEffect = wp.element.useEffect;
    var useRef = wp.element.useRef || function (init) { return { current: init }; };
    // createPortal lets the "Add new Agent" modal render at document.body so it
    // escapes the chat panel (which has overflow:hidden + a transformed/filtered
    // ancestor that would otherwise trap a position:fixed child inside the widget).
    var createPortal = wp.element.createPortal || null;

    // ── Error boundary ──────────────────────────────────────────────────────
    // A render exception anywhere inside the nested sequence editor would, with
    // no boundary, bubble to the widget root and BLANK the entire widget until
    // reload. This boundary contains it: it renders the error text inside the
    // modal (so it's visible + reportable) and keeps the rest of the widget
    // alive. Built on wp.element.Component (preact compat).
    var Component = wp.element.Component;
    function SeqErrorBoundary() { Component.apply(this, arguments); this.state = { err: null }; }
    if (Component) {
        SeqErrorBoundary.prototype = Object.create(Component.prototype);
        SeqErrorBoundary.prototype.constructor = SeqErrorBoundary;
        SeqErrorBoundary.prototype.componentDidCatch = function (err) {
            try { console.error('[gend] sequence editor crashed:', err); } catch (e) {}
            this.setState({ err: err });
        };
        SeqErrorBoundary.prototype.render = function () {
            var self = this;
            if (this.state && this.state.err) {
                var e = this.state.err;
                var msg = (e && (e.stack || e.message)) ? String(e.stack || e.message) : String(e);
                return html`
                  <div class="em-chat-agent-modal em-chat-seq-modal" role="dialog" aria-modal="true">
                    <div class="em-chat-agent-backdrop" onClick=${function () { self.props.onClose && self.props.onClose(); }}></div>
                    <div class="em-chat-agent-dialog em-chat-seq-dialog">
                      <header class="em-chat-agent-head">
                        <span class="em-chat-agent-title">Sequence builder error</span>
                        <button type="button" class="em-chat-agent-x" onClick=${function () { self.props.onClose && self.props.onClose(); }} aria-label="Close">×</button>
                      </header>
                      <div class="em-chat-agent-body" style=${{ whiteSpace: 'pre-wrap', fontSize: '12px', color: '#ffb8bd', padding: '16px', fontFamily: 'monospace' }}>${msg}</div>
                    </div>
                  </div>`;
            }
            return this.props.children;
        };
    }

    var apiFetch = wp.apiFetch || function (opts) {
        return fetch(opts.url, {
            method: opts.method || 'GET',
            headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
            credentials: 'same-origin',
            body: opts.data ? JSON.stringify(opts.data) : undefined,
        }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        });
    };
    // Slice 3e.1: ensure our X-WP-Nonce rides every wp.apiFetch call.
    // Without this, wp.apiFetch ships requests with no nonce → cookie
    // auth fails → wp-oauth-server's "block unauthenticated REST"
    // filter denies with `rest_not_authorized: Authorization is required.`
    if (wp.apiFetch && wp.apiFetch.createNonceMiddleware && cfg.nonce) {
        try { wp.apiFetch.use(wp.apiFetch.createNonceMiddleware(cfg.nonce)); } catch (e) {}
    }

    // Styled confirmation dialog (owner 2026-11-20: no native confirm() boxes). Shared by the chat widget and the
    // inbox; whichever loads first defines it. gendConfirm(message, { title, ok, cancel, danger }) -> Promise<boolean>.
    if (!window.gendConfirm) {
        window.gendConfirm = function (message, opts) {
            opts = opts || {};
            return new Promise(function (resolve) {
                if (!document.getElementById('gend-confirm-css')) {
                    var st = document.createElement('style');
                    st.id = 'gend-confirm-css';
                    st.textContent = ''
                        + '.gend-confirm{border:0;padding:0;margin:auto;background:transparent;color:#e5e7eb;max-width:min(440px,calc(100vw - 32px));width:100%;height:fit-content;overflow:visible}'
                        + '.gend-confirm::backdrop{background:rgba(5,6,12,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}'
                        + '.gend-confirm-card{position:relative;padding:26px 24px 20px;border-radius:20px;border:1px solid rgba(182,8,201,.38);'
                        + 'background:linear-gradient(160deg,rgba(182,8,201,.16) 0%,rgba(37,99,235,.10) 55%,rgba(10,12,20,0) 100%),#0d1018;'
                        + 'box-shadow:0 24px 60px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.04) inset;font:400 14px/1.5 Inter,"Segoe UI",system-ui,sans-serif;'
                        + 'animation:gendConfirmIn .22s cubic-bezier(.16,1,.3,1) both}'
                        + '.gend-confirm.is-danger .gend-confirm-card{border-color:rgba(244,63,94,.42);background:linear-gradient(160deg,rgba(244,63,94,.16) 0%,rgba(182,8,201,.08) 55%,rgba(10,12,20,0) 100%),#0d1018}'
                        + '.gend-confirm-ico{width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:20px;margin:0 0 14px;'
                        + 'background:linear-gradient(135deg,#b608c9 0%,#2563eb 100%);box-shadow:0 6px 18px rgba(182,8,201,.35)}'
                        + '.gend-confirm.is-danger .gend-confirm-ico{background:linear-gradient(135deg,#f43f5e 0%,#b608c9 100%);box-shadow:0 6px 18px rgba(244,63,94,.35)}'
                        + '.gend-confirm-title{margin:0 0 6px;font-size:17px;font-weight:700;color:#fff;letter-spacing:.01em}'
                        + '.gend-confirm-msg{margin:0;color:#aeb6c8;white-space:pre-line;overflow-wrap:anywhere}'
                        + '.gend-confirm-acts{display:flex;justify-content:flex-end;gap:10px;margin-top:22px;flex-wrap:wrap}'
                        + '.gend-confirm-btn{appearance:none;cursor:pointer;border-radius:999px;padding:10px 20px;font:600 14px/1 Inter,"Segoe UI",system-ui,sans-serif;'
                        + 'border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#e5e7eb;transition:background .15s ease,border-color .15s ease,transform .1s ease}'
                        + '.gend-confirm-btn:hover{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.24)}'
                        + '.gend-confirm-btn:active{transform:scale(.97)}'
                        + '.gend-confirm-btn:focus-visible{outline:2px solid #e879f9;outline-offset:2px}'
                        + '.gend-confirm-btn.is-ok{border-color:transparent;color:#fff;background:linear-gradient(135deg,#b608c9 0%,#2563eb 100%);box-shadow:0 6px 18px rgba(182,8,201,.32)}'
                        + '.gend-confirm.is-danger .gend-confirm-btn.is-ok{background:linear-gradient(135deg,#f43f5e 0%,#be123c 100%);box-shadow:0 6px 18px rgba(244,63,94,.32)}'
                        + '.gend-confirm-btn.is-ok:hover{filter:brightness(1.08)}'
                        + '@keyframes gendConfirmIn{from{opacity:0;transform:translateY(8px) scale(.97)}to{opacity:1;transform:none}}'
                        + '@media (prefers-reduced-motion:reduce){.gend-confirm-card{animation:none}}'
                        + '@media (max-width:480px){.gend-confirm-acts{flex-direction:column-reverse}.gend-confirm-btn{width:100%;padding:13px 20px}}';
                    document.head.appendChild(st);
                }
                var danger = !!opts.danger;
                var dlg = document.createElement('dialog');
                dlg.className = 'gend-confirm' + (danger ? ' is-danger' : '');
                dlg.setAttribute('aria-labelledby', 'gend-confirm-t');
                dlg.setAttribute('aria-describedby', 'gend-confirm-m');
                var card = document.createElement('div'); card.className = 'gend-confirm-card';
                var ico = document.createElement('div'); ico.className = 'gend-confirm-ico'; ico.setAttribute('aria-hidden', 'true'); ico.textContent = danger ? '🗑' : '?';
                var h = document.createElement('h2'); h.className = 'gend-confirm-title'; h.id = 'gend-confirm-t'; h.textContent = opts.title || (danger ? 'Are you sure?' : 'Please confirm');
                var p = document.createElement('p'); p.className = 'gend-confirm-msg'; p.id = 'gend-confirm-m'; p.textContent = String(message || '');
                var acts = document.createElement('div'); acts.className = 'gend-confirm-acts';
                var no = document.createElement('button'); no.type = 'button'; no.className = 'gend-confirm-btn'; no.textContent = opts.cancel || 'Cancel';
                var yes = document.createElement('button'); yes.type = 'button'; yes.className = 'gend-confirm-btn is-ok'; yes.textContent = opts.ok || (danger ? 'Delete' : 'OK');
                acts.appendChild(no); acts.appendChild(yes);
                card.appendChild(ico); card.appendChild(h); card.appendChild(p); card.appendChild(acts);
                dlg.appendChild(card);
                document.body.appendChild(dlg);
                var done = false;
                function finish(v) {
                    if (done) return; done = true;
                    try { dlg.close(); } catch (e) {}
                    if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
                    resolve(v);
                }
                no.addEventListener('click', function () { finish(false); });
                yes.addEventListener('click', function () { finish(true); });
                dlg.addEventListener('cancel', function (e) { e.preventDefault(); finish(false); }); // Esc
                dlg.addEventListener('click', function (e) { if (e.target === dlg) finish(false); }); // backdrop
                if (typeof dlg.showModal === 'function') {
                    dlg.showModal();
                } else { // very old browsers: fall back to the native box
                    finish(window.confirm(String(message || '')));
                    return;
                }
                (danger ? no : yes).focus();
            });
        };
    }

    function restGet(path) {
        return apiFetch({ url: cfg.restRoot + path, method: 'GET' });
    }
    function restPost(path, data) {
        return apiFetch({ url: cfg.restRoot + path, method: 'POST', data: data || {} });
    }

    // Slice 3e.5: thread-GET prefetch. The inbox row handler calls
    // emChatPrefetchThread(id) on mousedown/touchstart so the network
    // round-trip races the click — by the time ChatBox.load() runs,
    // the response is either already here or close to it. We dedupe
    // by id and expire entries after 10s so a stale prefetch can't
    // out-vote a fresh refresh.
    var __emPrefetch = {};
    window.emChatPrefetchThread = function (id) {
        id = parseInt(id, 10);
        if (! id || __emPrefetch[id]) return;
        var p = restGet('threads/' + id);
        __emPrefetch[id] = { promise: p, at: Date.now() };
        p.then(function (d) {
            // Park the resolved value so a later consumer doesn't
            // re-hit the network. takeCachedThread() pulls + expires it.
            __emPrefetch[id] = { value: d, at: Date.now() };
            setTimeout(function () {
                var e = __emPrefetch[id];
                if (e && (Date.now() - e.at) >= 10000) delete __emPrefetch[id];
            }, 10000);
        }, function () { delete __emPrefetch[id]; });
    };
    function takeCachedThread(id) {
        var entry = __emPrefetch[id];
        if (! entry) return null;
        delete __emPrefetch[id];
        if (entry.value) return Promise.resolve(entry.value);
        return entry.promise || null;
    }

    // Some server errors (PHP fatals) come back as an HTML body. Strip
    // tags so the chat panel never renders raw markup as the error
    // message — show a clean human string instead.
    // Message excerpts/subjects arrive HTML-entity-escaped (&quot; &#039; &#x23f8;);
    // render them as plain text instead of showing the raw entities.
    function emDecode(str) {
        if (!str) return '';
        var ta = document.createElement('textarea');
        ta.innerHTML = String(str);
        return ta.value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    }
    function emShortDate(iso) {
        if (!iso) return '';
        var d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        var now = new Date();
        if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
        var diff = (now - d) / 86400000;
        if (diff < 6) return d.toLocaleDateString(undefined, { weekday: 'short' });
        return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: '2-digit' });
    }

    function cleanError(e) {
        var m = (e && e.message) ? String(e.message) : 'Something went wrong';
        if (/<[a-z!\/][\s\S]*?>/i.test(m)) {
            return 'Chat is temporarily unavailable. Please try again in a moment.';
        }
        return m;
    }

    function formatTime(s) {
        if (!s) return '';
        var d = new Date(s);
        if (isNaN(d)) return s;
        var now = new Date();
        if (d.toDateString() === now.toDateString()) {
            return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }
        return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }

    // ── Brand line icons (2026-11-23 restyle: no emoji in the widget chrome) ──
    var EM_ICO = {
        chat: '<path d="M21 12a8 8 0 0 1-11.6 7.14L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/>',
        close: '<path d="M6 6l12 12M18 6 6 18"/>',
        mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
        users: '<path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20"/><circle cx="10" cy="8" r="3.5"/><path d="M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.6a3.5 3.5 0 0 1 0 6.8"/>',
        apps: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
        bot: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M2 13v2M22 13v2"/>',
        calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
        search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
        send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
        socials: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/>',
        ig: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".8" fill="currentColor" stroke="none"/>',
        fb: '<path d="M14.5 8.5H17V5h-2.5A3.5 3.5 0 0 0 11 8.5V11H8.5v3.5H11V21h3.5v-6.5H17l.5-3.5h-3V9a.5.5 0 0 1 .5-.5z"/>',
    };
    // gend.me couture wordmark (white, Violet Glow d, Magenta dot), cropped to the glyphs.
    var EM_WORDMARK = '<svg viewBox="50 60 1470 420" role="img" aria-label="gend.me" xmlns="http://www.w3.org/2000/svg"><path d="M151.0 472.0Q133.0 472.0 116.1 469.2Q99.2 466.4 85.7 460.4Q72.2 454.4 64.3 444.9Q56.4 435.4 56.4 422.0Q56.4 409.4 63.7 401.2Q71.0 393.2 81.6 388.6Q92.2 384.0 102.8 382.2Q113.4 380.4 120.2 380.4H121.2Q112.2 385.6 108.6 394.8Q105.0 404.0 105.0 416.8Q105.0 429.8 110.8 442.1Q116.6 454.4 128.9 462.2Q141.2 470.2 160.8 470.2Q174.4 470.2 187.9 466.7Q201.4 463.4 212.6 456.9Q223.8 450.4 230.6 440.5Q237.4 430.6 237.4 417.6Q237.4 403.8 229.2 396.0Q221.0 388.2 208.5 384.9Q196.0 381.6 183.0 381.6Q178.8 381.6 169.6 381.6Q160.4 381.6 151.2 381.6Q142.0 381.6 137.6 381.6Q107.0 381.6 88.1 372.7Q69.2 363.8 69.2 343.8Q69.2 331.6 76.1 323.5Q83.0 315.4 94.5 310.6Q106.0 305.8 119.9 303.7Q133.8 301.6 148.0 301.6V302.6Q142.2 302.6 134.9 303.5Q127.6 304.4 120.6 306.7Q113.6 309.0 109.1 312.6Q104.6 316.2 104.6 321.6Q104.6 329.6 114.5 331.9Q124.4 334.2 140.8 334.2Q147.8 334.2 154.7 334.1Q161.6 334.0 168.2 333.9Q174.8 333.8 180.4 333.8Q191.6 333.8 203.4 336.7Q215.2 339.6 225.2 346.9Q235.2 354.2 241.4 367.2Q247.6 380.4 247.6 400.8Q247.6 419.8 240.0 433.3Q232.4 446.8 219.1 455.3Q205.8 463.8 188.3 467.9Q170.8 472.0 151.0 472.0ZM147.8 302.6Q133.8 302.6 119.4 299.2Q105.0 295.8 93.0 288.6Q81.0 281.4 73.6 269.7Q66.2 258.0 66.2 241.3Q66.2 224.7 73.6 213.2Q81.0 201.6 93.0 194.3Q105.0 187.0 119.4 183.6Q133.8 180.2 147.8 180.2Q162.0 180.2 176.2 183.6Q190.4 187.0 202.2 194.3Q214.0 201.6 221.2 213.2Q228.4 224.7 228.4 241.3Q228.4 258.0 221.2 269.7Q214.0 281.4 202.2 288.6Q190.4 295.8 176.2 299.2Q162.0 302.6 147.8 302.6ZM147.8 301.6Q156.2 301.6 161.4 292.9Q166.6 284.2 169.0 270.4Q171.4 256.6 171.4 241.3Q171.4 225.0 169.0 211.3Q166.6 197.6 161.4 189.3Q156.2 181.2 147.8 181.2Q139.6 181.2 134.4 189.3Q129.2 197.6 126.6 211.3Q124.2 225.0 124.2 241.3Q124.2 256.6 125.6 270.4Q127.0 284.2 132.0 292.9Q137.0 301.6 147.8 301.6ZM265.4 244.2Q255.8 244.2 248.0 237.7Q240.2 231.2 240.2 219.0Q240.2 206.7 248.1 201.0Q256.0 195.3 265.4 195.3Q274.4 195.3 282.8 201.0Q291.2 206.7 291.2 217.2H290.6Q290.6 204.3 280.7 193.7Q270.8 183.0 252.4 183.0Q243.4 183.0 233.2 187.2Q223.0 191.3 214.7 201.2Q206.4 211.0 202.4 228.0L201.6 227.6Q205.6 210.0 214.2 200.0Q222.8 190.0 233.1 186.0Q243.4 182.0 252.4 182.0Q265.2 182.0 273.9 187.2Q282.6 192.3 287.1 200.5Q291.6 208.6 291.6 217.2Q291.6 232.2 283.4 238.2Q275.2 244.2 265.4 244.2Z" fill="#FFFFFF"/><path d="M393.0 372.0Q364.8 372.0 342.6 360.9Q320.4 349.8 307.6 328.4Q294.8 307.0 294.8 276.0Q294.8 245.0 307.3 223.6Q319.8 202.2 341.6 191.1Q363.4 180.0 391.6 180.0Q421.4 180.0 440.9 191.8Q460.4 203.7 469.9 223.0Q479.4 242.2 479.4 264.0H321.6V263.0H420.0Q420.0 249.6 419.1 235.3Q418.2 221.2 415.4 208.7Q412.6 196.3 406.9 188.7Q401.2 181.0 391.6 181.0Q381.4 181.0 374.6 188.7Q367.8 196.3 363.9 209.3Q360.0 222.4 358.4 238.6Q356.8 254.8 356.8 272.0Q356.8 291.4 358.7 308.9Q360.6 326.4 365.6 339.9Q370.6 353.4 379.6 361.2Q388.6 369.2 402.6 369.2Q431.2 369.2 451.3 352.5Q471.4 335.8 478.8 310.8H479.8Q472.0 336.8 450.6 354.4Q429.2 372.0 393.0 372.0Z" fill="#FFFFFF"/><path d="M565.6 184.0V367.0H585.8V368.0H483.6V367.0H509.8V185.0H483.6V184.0ZM687.8 240.3V367.0H713.8V368.0H611.8V367.0H631.6V241.0Q631.6 224.2 630.3 213.0Q629.0 201.7 624.9 196.2Q620.8 190.6 612.4 190.6Q597.6 190.6 588.4 199.2Q579.2 207.7 574.2 221.2Q569.2 234.7 567.4 250.0Q565.6 265.2 565.6 278.8L564.6 279.8Q564.6 265.0 566.7 247.8Q568.8 230.6 575.3 215.2Q581.8 199.7 595.1 189.8Q608.4 180.0 630.8 180.0Q653.4 180.0 665.7 187.8Q678.0 195.6 682.9 209.3Q687.8 223.0 687.8 240.3Z" fill="#FFFFFF"/><path d="M853.6 372.0Q839.6 372.0 833.0 364.4Q826.4 356.8 826.4 344.8Q826.4 343.2 826.5 340.2Q826.6 337.2 827.2 334.0L831.8 308.4L842.0 274.8L845.0 251.0L893.8 69.0H858.8V68.0H926.0L849.4 355.4Q848.6 358.6 848.6 361.8Q848.6 365.0 850.4 367.6Q852.2 370.2 856.8 370.2Q868.2 370.2 877.6 363.7Q887.0 357.4 895.6 343.2Q904.2 329.0 912.6 306.6L913.4 306.8Q904.8 329.8 896.2 344.2Q887.6 358.6 877.3 365.3Q867.0 372.0 853.6 372.0ZM766.8 372.0Q740.0 372.0 728.0 354.9Q716.0 337.8 716.0 307.0Q716.0 284.0 724.4 261.5Q732.8 239.0 747.0 220.6Q761.2 202.2 778.5 191.1Q795.8 180.0 813.4 180.0Q827.4 180.0 834.5 188.2Q841.6 196.3 843.9 209.7Q846.2 223.0 846.2 238.4Q846.2 251.6 843.7 266.6Q841.2 281.6 836.4 296.6Q831.6 311.6 824.7 325.1Q817.8 338.6 808.9 349.2Q800.0 359.8 789.5 365.9Q779.0 372.0 766.8 372.0ZM773.6 368.0Q785.6 368.0 796.4 359.8Q807.2 351.6 816.1 337.7Q825.0 323.8 831.5 306.8Q838.0 289.8 841.6 272.0Q845.2 254.2 845.2 238.4Q845.2 222.7 842.9 210.0Q840.6 197.3 834.5 189.8Q828.4 182.3 817.2 182.3Q806.8 182.3 796.5 191.5Q786.4 200.7 777.4 216.2Q768.4 231.6 761.4 250.0Q754.4 268.4 750.4 287.0Q746.4 305.6 746.4 321.0Q746.4 345.0 753.8 356.5Q761.2 368.0 773.6 368.0Z" fill="#E06BFF"/><path d="M965.4 372.0Q955.4 372.0 947.3 367.1Q939.1 362.2 934.3 354.0Q929.4 345.8 929.4 336.0Q929.4 326.2 934.3 317.9Q939.1 309.6 947.3 304.7Q955.4 299.8 965.4 299.8Q975.1 299.8 983.5 304.7Q991.8 309.6 996.5 317.9Q1001.4 326.2 1001.4 336.0Q1001.4 345.8 996.5 354.0Q991.8 362.2 983.5 367.1Q975.1 372.0 965.4 372.0Z" fill="#B608C9"/><path d="M1072.2 184.0V367.0H1096.2V368.0H1012.0V367.0H1036.4V185.0H1012.0V184.0ZM1186.4 240.3V367.0H1210.4V368.0H1126.2V367.0H1150.4V244.8Q1150.4 228.0 1149.5 213.7Q1148.6 199.3 1143.8 190.7Q1139.0 182.0 1128.0 182.0Q1109.6 182.0 1098.6 191.8Q1087.6 201.7 1081.8 217.1Q1076.0 232.4 1074.1 248.8Q1072.2 265.4 1072.2 278.8L1071.2 280.6Q1071.2 266.6 1072.9 249.3Q1074.6 232.0 1080.6 216.2Q1086.6 200.3 1098.8 190.2Q1111.0 180.0 1131.4 180.0Q1152.4 180.0 1164.4 187.8Q1176.4 195.6 1181.4 209.3Q1186.4 223.0 1186.4 240.3ZM1300.2 240.3V367.0H1324.2V368.0H1240.0V367.0H1264.2V244.8Q1264.2 228.0 1263.2 213.7Q1262.2 199.3 1257.6 190.7Q1253.0 182.0 1241.8 182.0Q1223.6 182.0 1212.5 191.8Q1201.4 201.7 1195.8 217.1Q1190.2 232.4 1188.3 248.8Q1186.4 265.4 1186.4 278.8L1185.4 280.6Q1185.4 266.6 1187.1 249.3Q1188.8 232.0 1194.7 216.2Q1200.6 200.3 1212.7 190.2Q1224.8 180.0 1245.4 180.0Q1266.4 180.0 1278.4 187.8Q1290.4 195.6 1295.3 209.3Q1300.2 223.0 1300.2 240.3Z" fill="#FFFFFF"/><path d="M1431.2 372.0Q1405.0 372.0 1383.9 360.5Q1362.8 349.0 1350.4 327.5Q1338.0 306.0 1338.0 276.0Q1338.0 246.0 1350.1 224.5Q1362.2 203.0 1383.0 191.5Q1403.8 180.0 1430.0 180.0Q1459.6 180.0 1477.8 191.8Q1496.0 203.7 1504.3 223.0Q1512.6 242.2 1512.6 264.0H1364.8V262.8H1470.2Q1470.4 251.2 1469.0 237.2Q1467.6 223.2 1463.5 210.3Q1459.4 197.6 1451.3 189.3Q1443.2 181.0 1430.0 181.0Q1415.2 181.0 1405.5 189.3Q1395.8 197.6 1390.1 211.3Q1384.6 225.2 1382.3 242.0Q1380.0 258.8 1380.0 276.0Q1380.0 293.0 1382.3 309.9Q1384.6 326.8 1390.5 340.4Q1396.4 354.0 1406.9 362.3Q1417.4 370.6 1433.8 370.6Q1464.8 370.6 1484.6 353.1Q1504.6 335.6 1512.0 311.0H1513.0Q1505.2 337.0 1484.9 354.5Q1464.6 372.0 1431.2 372.0Z" fill="#FFFFFF"/></svg>';
    function emIco(name, cls) {
        return html`<svg class=${'em-ico' + (cls ? ' ' + cls : '')} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"
          dangerouslySetInnerHTML=${{ __html: EM_ICO[name] || '' }}></svg>`;
    }
    // The launcher's speech bubble: line bubble + three Violet Glow dots.
    function emBubbleIco() {
        return html`<svg class="em-ico em-ico--bubble" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false"
          dangerouslySetInnerHTML=${{ __html: '<path d="M20 11.5c0 3.9-3.6 7-8 7-1.1 0-2.2-.2-3.1-.6L4.5 19.5l1.2-3.6C4.6 14.7 4 13.2 4 11.5c0-3.9 3.6-7 8-7s8 3.1 8 7z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle class="em-ico-dot" cx="8.6" cy="11.6" r="1.15"/><circle class="em-ico-dot" cx="12" cy="11.6" r="1.15"/><circle class="em-ico-dot" cx="15.4" cy="11.6" r="1.15"/>' }}></svg>`;
    }
    function emInitials(name) {
        return String(name || '?').split(/\s+/).map(function (s) { return s.charAt(0); }).join('').slice(0, 2).toUpperCase();
    }

    // ── New-message preview (state 04): a glass card under the launcher ──
    // Shows the newest message that arrived while the window was closed. Reply opens
    // that conversation's chat box; Later hides the card. Auto-hides after 20 s.
    function MessagePeek(props) {
        var it = props.item;
        useEffect(function () {
            if (!it) return;
            var h = setTimeout(function () { props.onLater(it); }, 20000);
            return function () { clearTimeout(h); };
        }, [it && (it.thread_id + '|' + it.last_at)]);
        if (!it) return null;
        return html`
          <div class="em-chat-peek" role="status" aria-live="polite">
            <div class="em-chat-peek-top">
              <span class="em-chat-peek-av">${it.avatar_url ? html`<img src=${it.avatar_url} alt="" loading="lazy" />` : emInitials(it.display_name)}</span>
              <span class="em-chat-peek-name">${it.display_name || 'New message'}</span>
              <span class="em-chat-peek-time">now</span>
            </div>
            ${it.excerpt && html`<p class="em-chat-peek-text">${emDecode(it.excerpt)}</p>`}
            <div class="em-chat-peek-acts">
              <button type="button" class="em-chat-peek-btn is-primary" onClick=${function () { props.onReply(it); }}>Reply</button>
              <button type="button" class="em-chat-peek-btn" onClick=${function () { props.onLater(it); }}>Later</button>
            </div>
          </div>`;
    }

    // ── Live unread dock (slice 3e) ──────────────────────────────────
    // A horizontal stack of avatars rendered LEFT of the launcher.
    // Each chip represents a sender with unread messages; clicking it
    // opens that specific thread. Entrance is staggered so the dock
    // appears to "build itself" as senders come in. Each chip also
    // carries an unread-count badge and a pulse halo while it lives.
    function UnreadDock(props) {
        var items = props.items || [];
        if (! items.length) return null;
        return html`
          <div class="em-chat-dock" role="list" aria-label="Unread conversations">
            ${items.map(function (it, i) {
                var n = it.unread > 99 ? '99+' : String(it.unread);
                var initials = String(it.display_name || '?')
                    .split(/\s+/).map(function (s) { return s.charAt(0); }).join('').slice(0, 2).toUpperCase();
                return html`
                  <button
                    type="button"
                    role="listitem"
                    key=${it.thread_id}
                    class=${'em-chat-dock-chip' + (it.is_agent ? ' is-agent' : (it.project_id ? ' is-project' : ''))}
                    style=${{ '--em-i': i }}
                    title=${it.display_name + (it.excerpt ? ' — ' + emDecode(it.excerpt) : '')}
                    aria-label=${it.display_name + ' sent ' + n + ' new message' + (it.unread === 1 ? '' : 's')}
                    onClick=${function () { props.onOpen(it); }}>
                    <span class="em-chat-dock-halo" aria-hidden="true"></span>
                    <span class="em-chat-dock-ring" aria-hidden="true"></span>
                    <span class="em-chat-dock-avatar">
                      ${it.avatar_url
                        ? html`<img src=${it.avatar_url} alt="" loading="lazy" />`
                        : html`<span class="em-chat-dock-initials">${initials}</span>`}
                    </span>
                    <span class="em-chat-dock-badge">${n}</span>
                  </button>
                `;
            })}
          </div>
        `;
    }

    // ── "New email" preview popups (shown over the launcher while the chat is closed) ──
    function EmailToast(props) {
        var it = props.it;
        useEffect(function () {
            var h = setTimeout(function () { props.onDismiss(it); }, 15000);
            return function () { clearTimeout(h); };
        }, []);
        var initials = String(it.from_name || '?').split(/\s+/).map(function (s) { return s.charAt(0); }).join('').slice(0, 2).toUpperCase();
        return html`
          <div class="em-chat-toast" role="button" tabindex="0"
            aria-label=${'New email from ' + it.from_name + ': ' + it.subject}
            onClick=${function () { props.onOpen(it); }}
            onKeyDown=${function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); props.onOpen(it); } }}>
            <span class="em-chat-toast-av">
              ${it.avatar_url ? html`<img src=${it.avatar_url} alt="" loading="lazy" />` : html`<span>${initials}</span>`}
              <i class="em-chat-toast-ico" aria-hidden="true">✉</i>
            </span>
            <span class="em-chat-toast-body">
              <span class="em-chat-toast-kicker">New email · ${it.inbox}</span>
              <span class="em-chat-toast-from">${it.from_name}</span>
              <span class="em-chat-toast-subject">${emDecode(it.subject) || '(no subject)'}</span>
              ${it.excerpt && html`<span class="em-chat-toast-excerpt">${emDecode(it.excerpt)}</span>`}
            </span>
            <button type="button" class="em-chat-toast-x" aria-label="Dismiss"
              onClick=${function (e) { e.stopPropagation(); props.onDismiss(it); }}>×</button>
          </div>
        `;
    }
    function EmailToasts(props) {
        var items = props.items || [];
        if (! items.length) return null;
        return html`
          <div class="em-chat-toasts" aria-live="polite">
            ${items.map(function (it) {
                return html`<${EmailToast} key=${it._key} it=${it} onOpen=${props.onOpen} onDismiss=${props.onDismiss} />`;
            })}
          </div>
        `;
    }

    // ── Launcher button + global widget ──────────────────────────────
    function Widget() {
        var openState     = useState(false);
        var open          = openState[0], setOpen = openState[1];
        var unreadState   = useState(0);
        var unread        = unreadState[0], setUnread = unreadState[1];
        var dockState     = useState([]);   // per-sender unread items
        var dock          = dockState[0], setDock = dockState[1];
        var emailState    = useState({ unread: 0, items: [] });   // unread EMAIL (inbox suite), separate from chat unread
        var email         = emailState[0], setEmail = emailState[1];
        var toastsState   = useState([]);   // "new email" preview popups
        var toasts        = toastsState[0], setToasts = toastsState[1];
        var emailSeenRef  = useRef(null);   // thread_id:received_at already seen (null until the first poll sets the baseline)
        var socialState   = useState({ unread: 0, items: [] });  // Socials tab (2026-12-01): unread Instagram/Facebook DMs + comments
        var social        = socialState[0], setSocial = socialState[1];
        var socialSeenRef = useRef(null);
        var openRef       = useRef(false);
        var dockSeenRef   = useRef({});     // thread_id -> animation seq number
        var dockSeqRef    = useRef(0);
        var autoSeenRef   = useRef(null);   // thread_id|last_at seen by the unread poll (null until the first poll)
        var peekState     = useState(null); // newest message that arrived while the window was closed (preview card)
        var peek          = peekState[0], setPeek = peekState[1];
        var openBoxesState= useState([]); // array of thread summaries
        var openBoxes     = openBoxesState[0], setOpenBoxes = openBoxesState[1];
        var isMobileState = useState(window.innerWidth < 720);
        var isMobile      = isMobileState[0], setIsMobile = isMobileState[1];

        // Resize listener — flip layout between desktop chat-boxes
        // and mobile drawer.
        useEffect(function () {
            function onResize() { setIsMobile(window.innerWidth < 720); }
            window.addEventListener('resize', onResize);
            return function () { window.removeEventListener('resize', onResize); };
        }, []);

        // Poll unread count every 30s while visible (was 15s — halved the
        // background request rate; gend.me's response times run 5-10s+
        // under load, so a 15s cadence routinely overlapped a still-inflight
        // previous poll, piling up connections against the site's limited
        // per-origin budget). The in-flight guard below stops a slow
        // response from ever having two of these outstanding at once.
        // The endpoint returns a per-sender items[] used by the live
        // notification dock.
        useEffect(function () {
            var inFlight = false;
            function tick() {
                if (document.visibilityState !== 'visible') return;
                if (inFlight) return;
                inFlight = true;
                restGet('unread-count').then(function (d) {
                    inFlight = false;
                    setUnread(Number(d.unread || 0));
                    var items = Array.isArray(d.items) ? d.items : [];
                    // Stamp each item with a stable sequence number on
                    // first appearance so its entrance animation only
                    // fires once (and never re-fires across polls).
                    var seen = dockSeenRef.current;
                    items.forEach(function (it) {
                        var k = String(it.thread_id);
                        if (! (k in seen)) { seen[k] = dockSeqRef.current++; }
                        it._seq = seen[k];
                    });
                    // Reap stale sequence numbers for threads that
                    // dropped off the unread list (so a future re-arrival
                    // gets a fresh entrance).
                    var liveKeys = {};
                    items.forEach(function (it) { liveKeys[String(it.thread_id)] = 1; });
                    Object.keys(seen).forEach(function (k) { if (! liveKeys[k]) delete seen[k]; });
                    // Sort: newest seq last (so it animates in at the
                    // outer end of the stack), preserving display order.
                    items.sort(function (a, b) { return a._seq - b._seq; });
                    setDock(items);
                    // Workspace group chats (2026-11-12): a NEW message while the panel is closed opens that
                    // workspace's chat box at the bottom. The first poll is only a baseline.
                    if (autoSeenRef.current === null) {
                        autoSeenRef.current = {};
                        items.forEach(function (it) { autoSeenRef.current[it.thread_id + '|' + it.last_at] = 1; });
                    } else {
                        items.forEach(function (it) {
                            var k = it.thread_id + '|' + it.last_at;
                            if (autoSeenRef.current[k]) return;
                            autoSeenRef.current[k] = 1;
                            // Direct messages: show the newest one as a preview card under the launcher.
                            if (!it.is_group && !openRef.current) { setPeek(it); }
                            if (!it.is_group || it.muted || openRef.current) return;
                            setOpenBoxes(function (cur) {
                                if (cur.some(function (b) { return b.id === it.thread_id; })) return cur;
                                var max = window.innerWidth < 720 ? 1 : 3;
                                return cur.slice(0, max - 1).concat([{ id: it.thread_id, is_group: true, project_id: it.project_id,
                                    project_title: it.display_name, project_avatar: it.avatar_url, others: [] }]);
                            });
                        });
                    }
                }).catch(function () { inFlight = false; });
            }
            tick();
            var h = setInterval(tick, 60000); // 60 s: every poll costs a full WordPress boot; tabs also refresh on focus
            function onVis() { if (document.visibilityState === 'visible') tick(); }
            document.addEventListener('visibilitychange', onVis);
            return function () { clearInterval(h); document.removeEventListener('visibilitychange', onVis); };
        }, []);

        // Unread EMAIL poll (same cadence). The first answer is only a baseline — popups appear for mail that
        // arrives AFTER the page loaded, and only while the chat panel is closed.
        useEffect(function () {
            if (! cfg.hasInbox) return;
            var inFlight = false;
            function tickEmail() {
                if (document.visibilityState !== 'visible' || inFlight) return;
                inFlight = true;
                restGet('email-unread').then(function (d) {
                    inFlight = false;
                    var items = Array.isArray(d.items) ? d.items : [];
                    setEmail({ unread: Number(d.unread || 0), items: items });
                    var seen = emailSeenRef.current;
                    if (seen === null) {
                        seen = {};
                        items.forEach(function (it) { seen[it.thread_id + ':' + it.at] = 1; });
                        emailSeenRef.current = seen;
                        return;
                    }
                    var fresh = [];
                    items.forEach(function (it) {
                        var k = it.thread_id + ':' + it.at;
                        if (! seen[k]) { seen[k] = 1; it._key = k; fresh.push(it); }
                    });
                    if (fresh.length && ! openRef.current) {
                        setToasts(function (cur) { return cur.concat(fresh).slice(-3); });
                    }
                }).catch(function () { inFlight = false; });
            }
            tickEmail();
            var h = setInterval(tickEmail, 60000);
            function onVis() { if (document.visibilityState === 'visible') tickEmail(); }
            document.addEventListener('visibilitychange', onVis);
            return function () { clearInterval(h); document.removeEventListener('visibilitychange', onVis); };
        }, []);
        // Unread SOCIAL poll (owners, 2026-12-01). First answer = baseline; newer ones show the preview card while closed.
        useEffect(function () {
            if (! cfg.hasSocials) return;
            var inFlight = false;
            function tickSocial() {
                if (document.visibilityState !== 'visible' || inFlight) return;
                inFlight = true;
                apiFetch({ url: cfg.socialsRoot + 'unread', method: 'GET' }).then(function (d) {
                    inFlight = false;
                    var items = Array.isArray(d.items) ? d.items : [];
                    setSocial({ unread: Number(d.unread || 0), items: items });
                    var seen = socialSeenRef.current;
                    if (seen === null) {
                        seen = {};
                        items.forEach(function (it) { seen[it.id + ':' + it.at] = 1; });
                        socialSeenRef.current = seen;
                        return;
                    }
                    var fresh = items.filter(function (it) { var k = it.id + ':' + it.at; if (seen[k]) return false; seen[k] = 1; return true; });
                    if (fresh.length && ! openRef.current) {
                        var it = fresh[0];
                        setPeek({ social_id: it.id, thread_id: 's' + it.id, last_at: it.at, display_name: it.name + ' · ' + (it.platform === 'instagram' ? 'Instagram' : 'Facebook'),
                            avatar_url: it.avatar, excerpt: (it.kind === 'comment' ? 'Comment: ' : '') + (it.excerpt || '') });
                    }
                }).catch(function () { inFlight = false; });
            }
            tickSocial();
            var h = setInterval(tickSocial, 60000);
            function onVis() { if (document.visibilityState === 'visible') tickSocial(); }
            document.addEventListener('visibilitychange', onVis);
            window.addEventListener('em-chat:social-refresh', tickSocial);
            return function () { clearInterval(h); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('em-chat:social-refresh', tickSocial); };
        }, []);
        function openSocial(it) {
            window.EM_SOCIAL_OPEN_THREAD = (it && it.social_id) || 0;
            window.__emPendingView = 'socials';
            setPeek(null);
            setOpen(true);
            window.dispatchEvent(new CustomEvent('em-chat:open-email'));
        }
        openRef.current = open;
        useEffect(function () { if (open) { setToasts([]); setPeek(null); } }, [open]);
        function dismissToast(it) { setToasts(function (cur) { return cur.filter(function (x) { return x._key !== it._key; }); }); }
        function openEmail(it) {
            // Open the panel on Messages → Email, with that mail's inbox preselected.
            try { if (it && it.inbox) window.EM_INBOX_PRESELECT = it.inbox; window.EM_INBOX_OPEN_THREAD = (it && it.thread_id) || 0; } catch (e) {}
            window.__emPendingView = 'email';
            setToasts([]);
            setOpen(true);
            window.dispatchEvent(new CustomEvent('em-chat:open-email'));
        }

        // Listen for site-wide "open chat with user" events fired by
        // other modules (e.g. profile "Message" buttons).
        useEffect(function () {
            function onOpen(e) {
                var detail = e.detail || {};
                if (detail.thread) {
                    pushBox(detail.thread);
                } else if (detail.user_id) {
                    // Start a fresh thread in a virtual box (no id yet).
                    pushBox({ id: 0, others: [{ user_id: detail.user_id, display_name: detail.display_name || '', avatar_url: detail.avatar_url || '' }] });
                }
            }
            window.addEventListener('em-chat:open', onOpen);
            return function () { window.removeEventListener('em-chat:open', onOpen); };
        }, [openBoxes]);

        // Site-wide "open the sequence studio" (e.g. the Davinci Architect
        // page's Add/Edit sequence buttons). The action detail rides
        // window.__emSeqPending (set by emSeqStudioOpen); SwitcherPanel and
        // AgentSequencesPane route to Agents → Sequences and open the right
        // popup once mounted. headless deep-links GHOST the panel (mounted
        // but invisible) so only the body-portaled sequence popup shows; the
        // pane fires em-seq:ghost-done when its popups close and the panel
        // fully closes again.
        var seqGhostState = useState(false); var seqGhost = seqGhostState[0], setSeqGhost = seqGhostState[1];
        useEffect(function () {
            function onSeqNav() {
                var pnd = window.__emSeqPending || {};
                setSeqGhost(!!pnd.headless);
                setOpen(true);
            }
            function onGhostDone() { setSeqGhost(false); setOpen(false); }
            window.addEventListener('em-seq:nav', onSeqNav);
            window.addEventListener('em-seq:ghost-done', onGhostDone);
            return function () {
                window.removeEventListener('em-seq:nav', onSeqNav);
                window.removeEventListener('em-seq:ghost-done', onGhostDone);
            };
        }, []);
        // A normal open (launcher click) must never inherit a stale ghost.
        useEffect(function () { if (!open && seqGhost) { setSeqGhost(false); } }, [open]);

        function pushBox(thread) {
            // Avoid duplicate boxes for the same thread id.
            if (thread.id) {
                if (openBoxes.some(function (b) { return b.id === thread.id; })) {
                    return;
                }
            }
            // Cap concurrent boxes (desktop only).
            var max = isMobile ? 1 : 3;
            var next = openBoxes.slice(0, max - 1).concat([thread]);
            setOpenBoxes(next);
            // On mobile we collapse the switcher panel.
            if (isMobile) setOpen(false);
        }
        // 2026-12-15: a box closes after its exit animation, so it is found again by identity (or thread id) in the
        // list as it stands then, not by an index from an earlier render.
        function closeBox(idx, th) {
            setOpenBoxes(function (cur) {
                var k = th ? cur.indexOf(th) : -1;
                if (k < 0 && th && th.id) k = cur.findIndex(function (b) { return b.id === th.id; });
                if (k < 0 && !th) k = idx;
                if (k < 0 || k >= cur.length) return cur;
                var next = cur.slice();
                next.splice(k, 1);
                return next;
            });
        }
        function openSwitcher(thread) {
            pushBox(thread);
        }

        function openThreadById(item) {
            pushBox(item.is_group ? {
                id: item.thread_id, is_group: true, project_id: item.project_id,
                project_title: item.display_name, project_avatar: item.avatar_url, others: [],
            } : {
                id: item.thread_id,
                others: [{
                    user_id: item.user_id,
                    display_name: item.display_name,
                    avatar_url: item.avatar_url,
                }],
            });
            // Optimistically drop this sender's dock chip — the next
            // poll will reconcile if there are still unread messages.
            setDock(dock.filter(function (d) { return d.thread_id !== item.thread_id; }));
            delete dockSeenRef.current[String(item.thread_id)];
        }

        // Launcher summary for the hover pill: "2 chats · 201 emails".
        var chatN = dock.length || unread;
        var summary = [];
        if (chatN > 0) summary.push(chatN + ' chat' + (chatN === 1 ? '' : 's'));
        if (email.unread > 0) summary.push(email.unread + ' email' + (email.unread === 1 ? '' : 's'));
        if (social.unread > 0) summary.push(social.unread + ' social');
        var summaryText = summary.length ? summary.join(' · ') : 'No new messages';
        return html`
          <div class=${'em-chat-widget em-chat-widget--tl ' + (isMobile ? 'is-mobile' : 'is-desktop') + (open ? ' is-open' : '')}>
            <button
              type="button"
              class=${'em-chat-launcher ' + (open ? 'is-active' : '') + ((unread > 0 || email.unread > 0 || social.unread > 0) ? ' has-unread' : '') + ((email.unread > 0 && social.unread > 0) ? ' has-two-badges' : '')}
              aria-expanded=${open ? 'true' : 'false'}
              aria-label=${open ? 'Close messages' : ('Open messages' + (unread ? ' (' + unread + ' unread message' + (unread === 1 ? '' : 's') + ')' : '') + (email.unread ? ' (' + email.unread + ' unread email' + (email.unread === 1 ? '' : 's') + ')' : ''))}
              onClick=${function () {
                  // Only email waiting? Land straight on the inbox.
                  if (! open && email.unread > 0 && unread === 0) { window.__emPendingView = 'email'; window.dispatchEvent(new CustomEvent('em-chat:open-email')); }
                  else if (! open && social.unread > 0 && unread === 0 && email.unread === 0) { window.__emPendingView = 'socials'; window.dispatchEvent(new CustomEvent('em-chat:open-email')); }
                  setOpen(! open);
              }}>
              <span class="em-chat-launcher-icon">${open ? emIco('close') : emBubbleIco()}</span>
              ${!open && html`<span class="em-chat-launcher-label" aria-hidden="true"><b>Messages</b><small>${summaryText}</small></span>`}
              ${!open && unread > 0 && html`<span class="em-chat-launcher-badge" title=${unread + ' unread message' + (unread === 1 ? '' : 's')}>${unread > 99 ? '99+' : unread}</span>`}
              ${!open && social.unread > 0 && html`<span class="em-chat-launcher-badge em-chat-launcher-badge--social" title=${social.unread + ' unread social message' + (social.unread === 1 ? '' : 's')}>${emIco('socials')}${social.unread > 99 ? '99+' : social.unread}</span>`}
              ${!open && email.unread > 0 && html`<span class="em-chat-launcher-badge em-chat-launcher-badge--email" title=${email.unread + ' unread email' + (email.unread === 1 ? '' : 's')}>${emIco('mail')}${email.unread > 99 ? '99+' : email.unread}</span>`}
            </button>
            ${!open && html`<${MessagePeek} item=${peek}
              onReply=${function (it) { setPeek(null); if (it && it.social_id) { openSocial(it); return; } if (isMobile) { setOpen(true); } else { openThreadById(it); } }}
              onLater=${function () { setPeek(null); }} />`}
            ${!open && !peek && html`<${EmailToasts} items=${toasts} onOpen=${openEmail} onDismiss=${dismissToast} />`}
            ${open && html`<${SwitcherPanel}
              seqGhost=${seqGhost}
              chatUnread=${unread}
              emailUnread=${email.unread}
              socialUnread=${social.unread}
              isMobile=${isMobile}
              onClose=${function () { setOpen(false); }}
              onOpenThread=${openSwitcher} />`}
            <div class="em-chat-boxes">
              ${openBoxes.map(function (th, i) {
                return html`<${ChatBox}
                  key=${th.id || ('new-' + i)}
                  thread=${th}
                  onClose=${function () { closeBox(i, th); }}
                  onUpdate=${function (updated) {
                      var next = openBoxes.slice();
                      next[i] = updated;
                      setOpenBoxes(next);
                  }} />`;
              })}
            </div>
          </div>
        `;
    }

    // v8.2 Phase 45: classify a thread for the Members/Agents/Projects tabs.
    // Mirrors the hub Messages-page semantics (gs_chat_prune_threads_by_tab):
    //   members  → any thread whose other participant is NOT an agent
    //   agents   → threads with an agent participant
    //   projects → threads attached to a project (Phase-44 linkage)
    // Members + Projects intentionally overlap (a project-attached human
    // thread shows under both), exactly as the hub page behaves.
    function emThreadMatchesTab(t, tab) {
        if (tab === 'email')    return false; // Email tab hosts the inbox suite, not chat threads
        if (tab === 'agents')   return !!t.is_agent;
        if (tab === 'projects') return !!t.project_id;
        return !t.is_agent; // 'members' (default)
    }

    // Agents → Chat: the group's agent DIRECTORY, rendered below the unread
    // thread list. Distinct from the thread list above (which only shows
    // agents you've ALREADY messaged) — this is the full roster, so a member
    // can find an agent they've never chatted with, filter by department,
    // fix its role/department, and start (or resume) a conversation.
    // Reads gs/v1/agent-roster (user_id + avatar + role + department per
    // agent); Edit saves through the SAME psoo/v1/agents/update endpoint the
    // desktop app uses. Follows the ONE group selector at the top of the
    // widget — no picker of its own.
    // v8.6.2: Agents → Organization — the Agent Directory rebuilt as the
    // desktop app's Organization tab: department sections (pill + agent
    // count + parent select + Edit/×/"+ Add agent") with agent cards
    // (name + prompt count) inside each. Reads AND writes the SAME
    // psoo/v1/org-chart store the desktop syncs (departments, agents,
    // bound sequences), so the two surfaces are in sync with the gend.me
    // group by construction. gs/v1/agent-roster is fetched alongside only
    // to hydrate each agent's ROLE/title for the edit modal (not part of
    // the org payload).
    function AgentRosterPane(props) {
        var gid = (props && Number(props.ctxGid)) || 0;
        var orgState = useState({ loading: false, departments: [], agents: [], err: '' });
        var org = orgState[0], setOrg = orgState[1];
        var roleMapState = useState({}); var roleMap = roleMapState[0], setRoleMap = roleMapState[1];
        var qState = useState('');    var q = qState[0], setQ = qState[1];
        var deptState = useState(''); var dept = deptState[0], setDept = deptState[1];
        var editState = useState(null); var editing = editState[0], setEditing = editState[1];
        var formState = useState({ name: '', role: '', department: '' });
        var form = formState[0], setForm = formState[1];
        var savingState = useState(false); var saving = savingState[0], setSaving = savingState[1];
        var saveErrState = useState(''); var saveErr = saveErrState[0], setSaveErr = saveErrState[1];
        var orgNoteState = useState(null); var orgNote = orgNoteState[0], setOrgNote = orgNoteState[1];

        function loadOrg() {
            if (!gid) { setOrg({ loading: false, departments: [], agents: [], err: '' }); return; }
            setOrg(function (cur) { return { loading: true, departments: cur.departments, agents: cur.agents, err: '' }; });
            apiFetch({ url: psooRoot + '/org-chart?group_id=' + gid, method: 'GET' })
                .then(function (d) {
                    setOrg({
                        loading: false,
                        departments: (d && d.departments) || [],
                        agents: (d && d.agents) || [],
                        err: '',
                    });
                })
                .catch(function (e) { setOrg({ loading: false, departments: [], agents: [], err: cleanError(e) }); });
        }
        useEffect(loadOrg, [gid]);
        useEffect(function () {
            if (!gid) { setRoleMap({}); return; }
            apiFetch({ url: gsRoot + '/agent-roster?group_id=' + gid, method: 'GET' })
                .then(function (d) {
                    var m = {};
                    ((d && d.agents) || []).forEach(function (a) { if (a && a.user_id != null) { m[String(a.user_id)] = a.role || ''; } });
                    setRoleMap(m);
                })
                .catch(function () { setRoleMap({}); });
        }, [gid]);

        function orgFail(e) { setOrgNote({ ok: false, text: cleanError(e) || 'Not allowed — group admins manage the organization.' }); }

        // ── Department CRUD — the same org-chart routes the desktop calls ──
        var deptModalState = useState(null); // null | {mode:'create'} | {mode:'edit', dep}
        var deptModal = deptModalState[0], setDeptModal = deptModalState[1];
        function addDepartment() {
            if (!gid) { setOrgNote({ ok: false, text: 'Pick a business group from the selector at the top of the chat first.' }); return; }
            setDeptModal({ mode: 'create' });
        }
        function submitDepartment(nm) {
            var body = { group_id: gid, name: nm };
            if (deptModal && deptModal.mode === 'edit') {
                body.id = deptModal.dep.id;
                body.parent = deptModal.dep.parent || '';
            }
            return apiFetch({ url: psooRoot + '/org-chart/department', method: 'POST', data: body })
                .then(function () { setDeptModal(null); loadOrg(); });
        }
        function deleteDepartment(dep) {
            window.gendConfirm('Delete department "' + dep.name + '"? Its agents move to its parent level.', { danger: true, ok: 'Delete' }).then(function (ok) {
                if (!ok) return;
                apiFetch({ url: psooRoot + '/org-chart/department/delete', method: 'POST', data: { group_id: gid, id: dep.id } })
                    .then(loadOrg)
                    .catch(orgFail);
            });
        }
        function reparentDepartment(dep, parentId) {
            apiFetch({ url: psooRoot + '/org-chart/department', method: 'POST', data: { group_id: gid, id: dep.id, name: dep.name, parent: parentId || '' } })
                .then(loadOrg)
                .catch(orgFail);
        }

        // ── Agent edit modal (unchanged surface: psoo/v1/agents/update) ────
        function openEdit(a) {
            setEditing(a);
            setForm({
                name: a.name || '',
                role: a.role || roleMap[String(a.id)] || '',
                department: a.department || '',
                reports_to: a.reports_to || '',
                description: a.description || '',
                system_prompt: a.system_prompt || '',
            });
            setSaveErr('');
        }
        function saveEdit() {
            if (!editing || saving) return;
            setSaving(true);
            setSaveErr('');
            apiFetch({
                url: psooRoot + '/agents/update',
                method: 'POST',
                data: {
                    group_id: gid, slug: editing.slug,
                    name: form.name, role: form.role, department: form.department,
                    reports_to: form.reports_to, description: form.description,
                    system_prompt: form.system_prompt,
                }
            }).then(function () {
                setSaving(false);
                setEditing(null);
                var m = Object.assign({}, roleMap); m[String(editing.id)] = form.role; setRoleMap(m);
                loadOrg();
            }).catch(function (e) {
                setSaving(false);
                setSaveErr(cleanError(e) || 'Could not save — you may not have permission to edit this agent.');
            });
        }
        function deleteAgent() {
            if (!editing || saving) return;
            window.gendConfirm('Delete agent "' + editing.name + '"? It is deactivated on the group (its history stays).', { danger: true, ok: 'Delete' }).then(function (ok) {
                if (!ok) return;
                setSaving(true);
                apiFetch({ url: psooRoot + '/agents/deactivate', method: 'POST', data: { group_id: gid, slug: editing.slug } })
                    .then(function () { setSaving(false); setEditing(null); loadOrg(); })
                    .catch(function (e) { setSaving(false); setSaveErr(cleanError(e) || 'Could not delete this agent.'); });
            });
        }
        function startChat(a) {
            props.onOpenThread({
                id: 0,
                others: [{ user_id: a.id, display_name: a.name, avatar_url: a.avatar }],
            });
        }

        // ── Grouping: departments ordered parent-first (level, then name),
        // plus an UNASSIGNED bucket for agents without a department. ────────
        var needle = q.trim().toLowerCase();
        function agentMatches(a) {
            if (!needle) return true;
            var hay = ((a.name || '') + ' ' + (roleMap[String(a.id)] || '')).toLowerCase();
            return hay.indexOf(needle) !== -1;
        }
        var deps = org.departments.slice().sort(function (a, b) {
            return (a.level - b.level) || String(a.name).localeCompare(String(b.name));
        });
        var deptNames = deps.map(function (d) { return d.name; });
        function agentsFor(name) {
            return org.agents.filter(function (a) { return (a.department || '') === name && agentMatches(a); });
        }
        var unassigned = org.agents.filter(function (a) {
            return (!a.department || deptNames.indexOf(a.department) === -1) && agentMatches(a);
        });
        function deptById(id) { return deps.filter(function (d) { return String(d.id) === String(id); })[0] || null; }
        function parentName(dep) { var p = deptById(dep.parent); return p ? p.name : ''; }

        function renderAgentCard(a) {
            // No prompt counts here — agents carry SETTINGS + their place in
            // the org structure (for task reviews), not prompts of their own.
            var role = a.role || roleMap[String(a.id)] || '';
            return html`
              <div class="em-chat-org-agent" key=${a.id} role="listitem">
                <button type="button" class="em-chat-org-agent-main" title="Edit agent"
                  onClick=${function () { openEdit(a); }}>
                  ${a.avatar && html`<img class="em-chat-org-agent-ava" src=${a.avatar} alt="" />`}
                  <span class="em-chat-org-agent-name">${a.name}</span>
                  ${role && html`<span class="em-chat-org-agent-prompts">${role}</span>`}
                </button>
                <button type="button" class="em-chat-agent-roster-btn em-chat-agent-roster-btn--chat"
                  onClick=${function () { startChat(a); }}>Chat</button>
              </div>`;
        }

        function renderDeptSection(dep) {
            if (dept && dep.name !== dept) { return null; }
            var list = agentsFor(dep.name);
            if (needle && list.length === 0) { return null; }
            return html`
              <div class="em-chat-org-dept" key=${dep.id}>
                <div class="em-chat-org-dept-head">
                  ${dep.parent && html`<span class="em-chat-org-dept-branch" aria-hidden="true">↳</span>`}
                  <span class="em-chat-org-dept-pill">${dep.name}</span>
                  <span class="em-chat-org-dept-count">${list.length} agent${list.length === 1 ? '' : 's'}</span>
                  <select class="em-chat-org-dept-parent" value=${dep.parent || ''} aria-label="Parent department"
                    onChange=${function (e) { reparentDepartment(dep, e.target.value); }}>
                    <option value="">— top-level</option>
                    ${deps.filter(function (d) { return String(d.id) !== String(dep.id); }).map(function (d) {
                      return html`<option key=${d.id} value=${d.id}>${d.name}</option>`;
                    })}
                  </select>
                  <span class="em-chat-org-dept-actions">
                    <button type="button" class="em-chat-agent-roster-btn" onClick=${function () { setDeptModal({ mode: 'edit', dep: dep }); }}>Edit</button>
                    <button type="button" class="em-chat-agent-roster-btn em-chat-org-dept-del" aria-label="Delete department"
                      onClick=${function () { deleteDepartment(dep); }}>×</button>
                    <button type="button" class="em-chat-agent-roster-btn" onClick=${function () { props.onAddAgent && props.onAddAgent(); }}>＋ Add agent</button>
                  </span>
                </div>
                <div class="em-chat-org-dept-body" role="list">
                  ${list.length === 0 && html`<div class="em-chat-org-empty">No agents in this department yet.</div>`}
                  ${list.map(renderAgentCard)}
                </div>
              </div>`;
        }

        // Edit-agent modal — desktop-Organization-edit parity: direct
        // reports, name + role side-by-side, department, reports-to,
        // description, Personality (the canonical hub system prompt the
        // desktop caches for offline runs), and Delete agent. The GROUP is
        // the source of truth: every field round-trips psoo/v1/agents/update
        // hub meta, which the desktop links into and pulls on sync.
        var editModal = editing && (function () {
            var reports = org.agents.filter(function (x) { return x.reports_to && editing.slug && x.reports_to === editing.slug; });
            function reportCountOf(slug) {
                return org.agents.filter(function (x) { return x.reports_to === slug; }).length;
            }
            return html`
          <div class="em-chat-agent-modal" role="dialog" aria-modal="true" aria-label=${'Edit ' + (editing.name || 'agent')}>
            <div class="em-chat-agent-backdrop" onClick=${function () { setEditing(null); }}></div>
            <div class="em-chat-agent-dialog em-chat-org-edit-dialog">
              <header class="em-chat-agent-head">
                <span class="em-chat-agent-title">Edit ${editing.name}</span>
                <button type="button" class="em-chat-agent-x" onClick=${function () { setEditing(null); }} aria-label="Close">×</button>
              </header>
              <div class="em-chat-agent-body em-chat-org-edit-body">
                ${reports.length > 0 && html`
                  <div class="em-chat-org-edit-reports">
                    <div class="em-chat-seq-sub-head">Responsible for: ${reports.length} direct report${reports.length === 1 ? '' : 's'}</div>
                    <div class="em-chat-org-edit-reportgrid">
                      ${reports.map(function (r) {
                        var rc = reportCountOf(r.slug);
                        return html`
                          <button type="button" class="em-chat-org-edit-report" key=${r.id}
                            title="Open this agent" onClick=${function () { openEdit(r); }}>
                            <span class="em-chat-org-edit-report-name">${r.name}</span>
                            ${(r.role || roleMap[String(r.id)]) && html`<span class="em-chat-org-edit-report-role">${r.role || roleMap[String(r.id)]}</span>`}
                            ${rc > 0 && html`<span class="em-chat-org-edit-report-meta">${rc} report${rc === 1 ? '' : 's'}</span>`}
                          </button>`;
                      })}
                    </div>
                  </div>
                `}
                <div class="em-chat-org-edit-row">
                  <label class="em-chat-agent-field">
                    <span>Name</span>
                    <input type="text" value=${form.name} onInput=${function (e) { setForm(Object.assign({}, form, { name: e.target.value })); }} />
                  </label>
                  <label class="em-chat-agent-field">
                    <span>Role / title</span>
                    <input type="text" value=${form.role} placeholder="e.g. VP" onInput=${function (e) { setForm(Object.assign({}, form, { role: e.target.value })); }} />
                  </label>
                </div>
                <div class="em-chat-org-edit-row">
                  <label class="em-chat-agent-field">
                    <span>Department</span>
                    <input type="text" list="em-org-edit-depts" value=${form.department}
                      placeholder="Pick from existing or type a new one"
                      onInput=${function (e) { setForm(Object.assign({}, form, { department: e.target.value })); }} />
                    <datalist id="em-org-edit-depts">
                      ${deptNames.map(function (d) { return html`<option key=${d} value=${d} />`; })}
                    </datalist>
                  </label>
                  <label class="em-chat-agent-field">
                    <span>Reports to</span>
                    <select value=${form.reports_to} onChange=${function (e) { setForm(Object.assign({}, form, { reports_to: e.target.value })); }}>
                      <option value="">— no one (top of the org)</option>
                      ${org.agents.filter(function (x) { return x.slug && x.slug !== editing.slug; }).map(function (x) {
                        return html`<option key=${x.slug} value=${x.slug}>${x.name}</option>`;
                      })}
                    </select>
                  </label>
                </div>
                <label class="em-chat-agent-field">
                  <span>Description</span>
                  <textarea rows="2" value=${form.description} placeholder="What this agent is responsible for"
                    onInput=${function (e) { setForm(Object.assign({}, form, { description: e.target.value })); }}></textarea>
                </label>
                <label class="em-chat-agent-field">
                  <span>Personality (system prompt)</span>
                  <textarea rows="5" value=${form.system_prompt}
                    placeholder="System prompt / persona"
                    onInput=${function (e) { setForm(Object.assign({}, form, { system_prompt: e.target.value })); }}></textarea>
                  <small class="em-chat-agent-help">Canonical on the group — the desktop app links into it and applies it when this agent runs there while online.</small>
                </label>
              </div>
              <footer class="em-chat-agent-foot em-chat-org-edit-foot">
                <button type="button" class="em-chat-org-edit-delete" disabled=${saving} onClick=${deleteAgent}>Delete agent</button>
                ${saveErr && html`<span class="em-chat-agent-status is-err">${saveErr}</span>`}
                <button type="button" class="em-chat-agent-cancel" onClick=${function () { setEditing(null); }}>Cancel</button>
                <button type="button" class="em-chat-agent-submit" disabled=${saving} onClick=${saveEdit}>
                  ${saving ? '…' : 'Save'}
                </button>
              </footer>
            </div>
          </div>`;
        })();

        var roster = html`
          <div class="em-chat-agent-roster">
            <div class="em-chat-agent-roster-head">
              <span class="em-chat-agent-roster-head-title">Organization</span>
            </div>
            ${orgNote && html`<div class=${'em-chat-seq-note ' + (orgNote.ok ? 'is-ok' : 'is-err')}>${orgNote.text}</div>`}
            ${!gid && html`<div class="em-chat-panel-empty">Pick a business group from the selector at the top of the chat to see its organization.</div>`}
            ${!!gid && html`
              <div class="em-chat-agent-roster-filters em-chat-deptsel em-chat-deptsel--row">
                <select class="em-chat-proj-select" value=${dept} aria-label="Jump to department"
                  onChange=${function (e) { setDept(e.target.value); }}>
                  <option value="">All departments</option>
                  ${deptNames.map(function (d) { return html`<option key=${d} value=${d}>${d}</option>`; })}
                </select>
                <button type="button" class="em-chat-agent-roster-addbtn em-chat-agent-roster-addbtn--ghost" onClick=${addDepartment}>＋ Add new Department</button>
              </div>
              <div class="em-chat-panel-search">
                <input type="search" placeholder="Search agents…" value=${q} onChange=${function (e) { setQ(e.target.value); }} />
              </div>
            `}
            <div class="em-chat-org-scroll">
              ${!!gid && org.loading && org.agents.length === 0 && html`<div class="em-chat-panel-empty">Loading the organization…</div>`}
              ${!!gid && org.err && html`<div class="em-chat-panel-empty em-chat-err">${org.err}</div>`}
              ${!!gid && !org.loading && !org.err && deps.length === 0 && org.agents.length === 0 && html`
                <div class="em-chat-panel-empty">No departments or agents yet — add a department or an agent to start the org chart.</div>
              `}
              ${deps.map(renderDeptSection)}
              ${unassigned.length > 0 && (!dept) && html`
                <div class="em-chat-org-dept">
                  <div class="em-chat-org-dept-head">
                    <span class="em-chat-org-dept-pill em-chat-org-dept-pill--muted">Unassigned</span>
                    <span class="em-chat-org-dept-count">${unassigned.length} agent${unassigned.length === 1 ? '' : 's'}</span>
                  </div>
                  <div class="em-chat-org-dept-body" role="list">
                    ${unassigned.map(renderAgentCard)}
                  </div>
                </div>
              `}
            </div>
          </div>
        `;
        var portal = editing ? (createPortal ? createPortal(editModal, document.body) : editModal) : null;
        var deptModalNode = deptModal ? html`
          <${EmPromptModal}
            title=${deptModal.mode === 'edit' ? 'Rename department' : 'New department'}
            label="Department name"
            placeholder="e.g. Marketing"
            initial=${deptModal.mode === 'edit' ? deptModal.dep.name : ''}
            submitLabel=${deptModal.mode === 'edit' ? 'Save' : 'Create department'}
            onSubmit=${submitDepartment}
            onCancel=${function () { setDeptModal(null); }} />
        ` : null;
        return [roster, portal, deptModalNode];
    }

    // v8.3.1: Email tab — the FULL member inbox suite mounted NATIVELY
    // into the panel (no iframe, no duplicate page chrome/Leo widget).
    // inbox-app.js + its config are enqueued alongside this widget for
    // inbox-access users; its window.emInboxMount(el) mounts the React
    // SPA into any element. The dropdown of connected inboxes drives the
    // SPA's initial selection via window.EM_INBOX_PRESELECT + a fresh
    // remount (a new child element each time, so React roots never clash).
    function EmailInboxPane() {
        // The suite ships its own inbox selector, so the pane is just the
        // mount host — no duplicate dropdown, no full-page link.
        var hostRef = wp.element.useRef ? wp.element.useRef(null) : { current: null };

        useEffect(function () {
            var host = hostRef.current;
            if (!host) return;
            if (!window.emInboxMount || !window.EM_INBOX_CONFIG) {
                host.textContent = 'The email inbox is unavailable on this page.';
                return;
            }
            host.innerHTML = '';
            var el = document.createElement('div');
            // em-inbox-wrap classes so the SPA's scoped styles apply here.
            el.className = 'em-inbox-wrap em-inbox-wrap--frontend em-inbox-embed';
            host.appendChild(el);
            window.emInboxMount(el);
            return function () { try { host.innerHTML = ''; } catch (e) {} };
        }, []);

        return html`
          <div class="em-chat-email-pane">
            <div class="em-chat-email-host" ref=${hostRef}></div>
          </div>
        `;
    }

    // v8.4.2: open the projects plugin's workspace popup IN PLACE — no
    // visible page hop. The PM SPA (pm-admin.js) needs three things that
    // normally come from the group Business Plan page: the server-rendered
    // drawer/task-modal markup, the PSOO_PM boot config, and its own
    // JS/CSS. Fetch that page in the background ONCE, graft those pieces
    // into the current document, and from then on PM.openProjectDrawer(id)
    // pops the workspace right here. Falls back to the deep-link
    // navigation if any piece is missing (no jQuery, fetch failure,
    // markup drift).
    var emPmLoad = null;
    // Opened from the chat: the drawer is a popup here, not a step inside Projects, so it gets a
    // centered title and a close icon instead of "Back to Projects" (class is dropped when it closes).
    function emOpenPmDrawer(id) {
        window.PM.openProjectDrawer(id);
        var d = document.getElementById('psoo-pm-project-drawer');
        if (!d) return;
        d.classList.add('em-pm-from-chat');
        var head = d.querySelector('.psoo-pm-drawer__header');
        if (head && !head.querySelector('.em-pm-chat-close')) {
            var b = document.createElement('button');
            b.type = 'button'; b.className = 'em-pm-chat-close'; b.setAttribute('aria-label', 'Close');
            b.textContent = '×';
            b.addEventListener('click', function () {
                var back = document.getElementById('psoo-pm-drawer-close');
                if (back) back.click();
            });
            head.appendChild(b);
        }
        if (!d.__emFromChatObs && window.MutationObserver) {
            d.__emFromChatObs = new MutationObserver(function () { if (d.hasAttribute('hidden')) d.classList.remove('em-pm-from-chat'); });
            d.__emFromChatObs.observe(d, { attributes: true, attributeFilter: ['hidden'] });
        }
    }
    function emLoadPmWorkspace(groupId) {
        if (window.PM && window.PM.openProjectDrawer && document.getElementById('psoo-pm-project-drawer')) {
            return Promise.resolve(true);
        }
        if (emPmLoad) return emPmLoad;
        // pm-admin.js is a jQuery SPA — if the host page has no jQuery
        // (block-theme fronts), load core jQuery instead of bailing to a
        // full navigation.
        var jqReady = window.jQuery
            ? Promise.resolve(true)
            : new Promise(function (resolve) {
                var el = document.createElement('script');
                el.src = (wpJsonRoot.replace(/wp-json\/?$/, '') || '/') + 'wp-includes/js/jquery/jquery.min.js';
                el.onload = function () { resolve(!!window.jQuery); };
                el.onerror = function () { resolve(false); };
                document.head.appendChild(el);
            });
        emPmLoad = jqReady.then(function (haveJq) {
            if (!haveJq) { emPmLoad = null; return false; }
            return emLoadPmFragment(groupId);
        });
        return emPmLoad;
    }
    // Chat messages carry "Open project" links to the group page
    // (/groups/<slug>/…/?pm_project=<id>). Open the project slide-out in
    // place instead of navigating: resolve the group from the slug, load the
    // workspace fragment, open the drawer. Resolves false (→ caller lets the
    // normal navigation happen) when anything is missing.
    function emParseProjectLink(href) {
        var u;
        try { u = new URL(href, window.location.href); } catch (e) { return null; }
        var pid = parseInt(u.searchParams.get('pm_project'), 10);
        var m = u.pathname.match(/\/groups\/([^\/]+)/);
        if (!pid || !m || u.host !== window.location.host) { return null; }
        return { pid: pid, slug: m[1] };
    }
    // Group slug → id, looked up once per page (the lookup used to run on every click).
    var emGroupIdBySlug = {};
    function emGroupIdForSlug(slug) {
        if (!emGroupIdBySlug[slug]) {
            emGroupIdBySlug[slug] = apiFetch({ url: wpJsonRoot + 'buddypress/v1/groups?slug=' + encodeURIComponent(slug) + '&per_page=1', method: 'GET' })
                .then(function (list) { var g = list && list[0]; return (g && g.id) ? Number(g.id) : 0; })
                .catch(function () { delete emGroupIdBySlug[slug]; return 0; });
        }
        return emGroupIdBySlug[slug];
    }
    function emOpenProjectLink(href) {
        var p = emParseProjectLink(href);
        if (!p) { return Promise.resolve(false); }
        return emGroupIdForSlug(p.slug)
            .then(function (gid) {
                if (!gid) { return false; }
                return emLoadPmWorkspace(gid).then(function (ok) {
                    if (!ok || !window.PM || !window.PM.openProjectDrawer) { return false; }
                    emOpenPmDrawer(p.pid);
                    return true;
                });
            })
            .catch(function () { return false; });
    }
    // Warm-up for a project link that is on screen or under the finger: resolve the group and download the
    // workspace fragment + its scripts into the HTTP cache. Network only — nothing is added to the page until
    // the member actually clicks, so this has no visible side effects.
    function emWarmProjectLink(href) {
        var p = emParseProjectLink(href);
        if (!p || (window.PM && window.PM.openProjectDrawer && document.getElementById('psoo-pm-project-drawer'))) { return; }
        emGroupIdForSlug(p.slug).then(function (gid) { if (gid) { emFetchPmFragment(gid).then(emPreloadPmScripts, function () {}); } });
    }
    function emChatLinkWarm(e) {
        var a = e.target && e.target.closest ? e.target.closest('a[href*="pm_project="]') : null;
        if (a) { emWarmProjectLink(a.href); }
    }
    function emChatLinkClick(e) {
        var a = e.target && e.target.closest ? e.target.closest('a[href*="pm_project="]') : null;
        if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey) { return; }
        e.preventDefault();
        // Already opening: a second tap must not start a second load.
        if (a.getAttribute('aria-busy') === 'true') { return; }
        var href = a.href;
        var label = a.textContent;
        a.setAttribute('aria-busy', 'true');
        a.classList.add('em-pm-opening');
        a.textContent = 'Opening project…';
        function done() {
            a.removeAttribute('aria-busy');
            a.classList.remove('em-pm-opening');
            a.textContent = label;
        }
        emOpenProjectLink(href).then(function (ok) {
            if (ok) { done(); return; }
            // Falling back to the full page: keep the busy state while the browser navigates.
            window.location.href = href;
            setTimeout(done, 15000);
        });
    }

    // Fragment HTML per group, fetched once (shared by the warm-up and the click).
    var emPmFragmentText = {};
    function emFetchPmFragment(groupId) {
        if (!emPmFragmentText[groupId]) {
            // Dedicated lightweight fragment endpoint (projects plugin) — the
            // shortcode output + PSOO_PM boot + SPA script tags, WITHOUT a whole
            // group page render around it.
            var ajaxUrl = wpJsonRoot.replace(/wp-json\/?$/, '') + 'wp-admin/admin-ajax.php';
            emPmFragmentText[groupId] = fetch(ajaxUrl + '?action=psoo_pm_workspace_fragment&group_id=' + encodeURIComponent(groupId), { credentials: 'same-origin' })
                .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
                .catch(function (e) { delete emPmFragmentText[groupId]; throw e; });
        }
        return emPmFragmentText[groupId];
    }
    // Download the workspace's scripts and styles ahead of the click (rel=preload: fetched, not run).
    var emPmPreloaded = {};
    function emPreloadPmScripts(txt) {
        try {
            var doc = new DOMParser().parseFromString(txt, 'text/html');
            doc.querySelectorAll('script[src], link[rel="stylesheet"]').forEach(function (n) {
                var src = n.getAttribute('src') || n.getAttribute('href') || '';
                if (!src || /jquery/i.test(src) || emPmPreloaded[src]) return;
                emPmPreloaded[src] = 1;
                var l = document.createElement('link');
                l.rel = 'preload';
                l.as = n.tagName === 'SCRIPT' ? 'script' : 'style';
                l.href = src;
                document.head.appendChild(l);
            });
        } catch (e) { /* warm-up only */ }
    }
    function emLoadPmFragment(groupId) {
        return emFetchPmFragment(groupId)
            .then(function (txt) {
                var doc = new DOMParser().parseFromString(txt, 'text/html');
                var drawer = doc.getElementById('psoo-pm-project-drawer');
                var taskModal = doc.getElementById('psoo-pm-task-modal');
                if (!drawer) { emPmLoad = null; return false; }
                // Inject EVERY stylesheet the fragment carries (deduped per
                // href) — the old "skip everything once pm-admin.css exists"
                // gate left the workspace popup half-unstyled.
                var haveHrefs = {};
                document.querySelectorAll('link[rel="stylesheet"]').forEach(function (x) {
                    haveHrefs[(x.href || '').split('?')[0]] = 1;
                });
                doc.querySelectorAll('link[rel="stylesheet"]').forEach(function (l) {
                    var href = l.getAttribute('href') || '';
                    if (!href) return;
                    var abs;
                    try { abs = new URL(href, window.location.href).href.split('?')[0]; } catch (e) { abs = href.split('?')[0]; }
                    if (haveHrefs[abs]) return;
                    haveHrefs[abs] = 1;
                    var link = document.createElement('link');
                    link.rel = 'stylesheet';
                    link.href = href;
                    document.head.appendChild(link);
                });
                document.body.appendChild(drawer);
                if (taskModal) document.body.appendChild(taskModal);
                // Boot config — wp_localize emits `var PSOO_PM = {…};`;
                // rescope to window so pm-admin.js can see it.
                var boot = '';
                doc.querySelectorAll('script:not([src])').forEach(function (s) {
                    if (!boot && /PSOO_PM\s*=/.test(s.textContent || '')) boot = s.textContent;
                });
                if (!boot) { emPmLoad = null; return false; }
                try {
                    (new Function(boot.replace(/var\s+PSOO_PM\b/, 'window.PSOO_PM')))();
                } catch (e) { emPmLoad = null; return false; }
                if (!window.PSOO_PM) { emPmLoad = null; return false; }
                // External scripts in fragment order (sortablejs → pm-admin);
                // never re-load jQuery over the host page's copy.
                var srcs = [];
                doc.querySelectorAll('script[src]').forEach(function (s) {
                    var src = s.getAttribute('src') || '';
                    if (src && !/jquery/i.test(src)) srcs.push(src);
                });
                if (!srcs.length) { emPmLoad = null; return false; }
                // All scripts download in parallel; async=false keeps them RUNNING in fragment order
                // (sortablejs before pm-admin), so this is the old one-by-one chain without the waits.
                return Promise.all(srcs.map(function (src) {
                    return new Promise(function (resolve) {
                        var el = document.createElement('script');
                        el.async = false;
                        el.src = src;
                        el.onload = function () { resolve(true); };
                        el.onerror = function () { resolve(false); };
                        document.body.appendChild(el);
                    });
                })).then(function (res) { return res.every(Boolean); }).then(function (ok) {
                    if (!ok) { emPmLoad = null; return false; }
                    // pm-admin binds on document.ready — already past, so its
                    // init runs synchronously on load; give it a tick.
                    return new Promise(function (resolve) {
                        setTimeout(function () { resolve(!!(window.PM && window.PM.openProjectDrawer)); }, 90);
                    });
                });
            })
            .catch(function () { emPmLoad = null; return false; });
    }

    // Global group context — a selector bar at the TOP of the widget
    // (above the Projects/Agents/Members/Email tabs) with the group icon.
    // The picked group scopes the group-content panes (Sequences, Projects)
    // and is remembered for the session.
    function GroupContextBar(props) {
        var gState = useState(null); var groups = gState[0], setGroups = gState[1];
        var openState = useState(false); var open = openState[0], setOpen = openState[1];
        var qState = useState('');    var q = qState[0], setQ = qState[1];
        var searchState = useState({ loading: false, items: null }); // items:null = no search active, show `groups`
        var search = searchState[0], setSearch = searchState[1];
        var inputRef = wp.element.useRef ? wp.element.useRef(null) : { current: null };
        var CACHE_KEY = 'emCtxGroups.' + cfg.currentUserId;

        function mapGroups(list) {
            return (Array.isArray(list) ? list : []).map(function (g) {
                return {
                    id: Number(g.id),
                    name: g.name || ('Group #' + g.id),
                    avatar: (g.avatar_urls && (g.avatar_urls.thumb || g.avatar_urls.full)) || ''
                };
            });
        }

        useEffect(function () {
            try {
                var c = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
                if (c && Array.isArray(c.groups) && (Date.now() - c.t) < 600000) { setGroups(c.groups); return; }
            } catch (e) { /* no cache */ }
            // Staggered on purpose: on a cold widget-open, several panes
            // (threads, project-cards, this groups list) all mount in the
            // same tick and would otherwise fire simultaneously, competing
            // for gend.me's limited per-origin connection slots — a real
            // cause of requests hanging behind each other. A small delay
            // here lets the thread list's request (the primary visible
            // content) get a head start.
            var cancelled = false;
            var h = setTimeout(function () {
                if (cancelled) return;
                apiFetch({ url: wpJsonRoot + 'buddypress/v1/groups?user_id=' + cfg.currentUserId + '&per_page=50', method: 'GET' })
                    .then(function (list) {
                        list = mapGroups(list);
                        setGroups(list);
                        try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), groups: list })); } catch (e) {}
                    })
                    .catch(function () { setGroups([]); });
            }, 200);
            return function () { cancelled = true; clearTimeout(h); };
        }, []);

        // AJAX search — debounced, server-side (buddypress/v1/groups?search=),
        // scoped to the SAME user_id so results never include groups the
        // member doesn't belong to. Clearing the box reverts to the full
        // (cached) list rather than an empty "no results" state.
        useEffect(function () {
            var clean = q.trim();
            if (!clean) { setSearch({ loading: false, items: null }); return; }
            setSearch({ loading: true, items: search.items });
            var handle = setTimeout(function () {
                apiFetch({
                    url: wpJsonRoot + 'buddypress/v1/groups?user_id=' + cfg.currentUserId
                        + '&per_page=50&search=' + encodeURIComponent(clean),
                    method: 'GET'
                })
                    .then(function (list) { setSearch({ loading: false, items: mapGroups(list) }); })
                    .catch(function () { setSearch({ loading: false, items: [] }); });
            }, 250);
            return function () { clearTimeout(handle); };
        }, [q]);

        var wrapRef = wp.element.useRef ? wp.element.useRef(null) : { current: null };
        useEffect(function () {
            if (open && inputRef.current) { setTimeout(function () { inputRef.current.focus(); }, 30); }
            if (!open) { setQ(''); setSearch({ loading: false, items: null }); return; }
            function onDocClick(e) {
                if (wrapRef.current && !wrapRef.current.contains(e.target)) { setOpen(false); }
            }
            document.addEventListener('mousedown', onDocClick, true);
            document.addEventListener('touchstart', onDocClick, true);
            return function () {
                document.removeEventListener('mousedown', onDocClick, true);
                document.removeEventListener('touchstart', onDocClick, true);
            };
        }, [open]);

        var current = (groups || []).filter(function (g) { return g.id === props.gid; })[0] || null;
        var shown = search.items !== null ? search.items : (groups || []);

        function pick(id) {
            setOpen(false);
            try { sessionStorage.setItem('emGroupCtx.' + cfg.currentUserId, String(id)); } catch (e) {}
            props.onPick(id);
        }
        return html`
          <div class="em-chat-groupbar" ref=${wrapRef}>
            <button type="button" class="em-chat-groupbar-btn" aria-haspopup="listbox" aria-expanded=${open ? 'true' : 'false'}
              onClick=${function () { setOpen(!open); }}>
              ${current && current.avatar
                ? html`<img class="em-chat-groupbar-ava" src=${current.avatar} alt="" />`
                : html`<span class="em-chat-groupbar-ava em-chat-groupbar-ava--all" aria-hidden="true">◎</span>`}
              <span class="em-chat-groupbar-name">${current ? current.name : 'All groups'}</span>
              <span class="em-chat-groupbar-caret" aria-hidden="true">▾</span>
            </button>
            ${open && html`
              <div class="em-chat-groupbar-list" role="listbox">
                <div class="em-chat-groupbar-search">
                  <input
                    ref=${inputRef}
                    type="search"
                    placeholder="Search groups…"
                    value=${q}
                    onClick=${function (e) { e.stopPropagation(); }}
                    onChange=${function (e) { setQ(e.target.value); }} />
                </div>
                ${!q && html`
                  <button type="button" class=${'em-chat-groupbar-item' + (!props.gid ? ' is-current' : '')} onClick=${function () { pick(0); }}>
                    <span class="em-chat-groupbar-ava em-chat-groupbar-ava--all" aria-hidden="true">◎</span>
                    <span>All groups</span>
                  </button>
                `}
                ${groups === null && search.items === null && html`<div class="em-chat-panel-empty">Loading groups…</div>`}
                ${search.loading && html`<div class="em-chat-panel-empty">Searching…</div>`}
                ${!search.loading && q && shown.length === 0 && html`<div class="em-chat-panel-empty">No groups match "${q}".</div>`}
                ${shown.map(function (g) {
                  return html`
                    <button type="button" key=${g.id} class=${'em-chat-groupbar-item' + (props.gid === g.id ? ' is-current' : '')}
                      onClick=${function () { pick(g.id); }}>
                      ${g.avatar
                        ? html`<img class="em-chat-groupbar-ava" src=${g.avatar} alt="" />`
                        : html`<span class="em-chat-groupbar-ava em-chat-groupbar-ava--all" aria-hidden="true">#</span>`}
                      <span>${g.name}</span>
                    </button>
                  `;
                })}
              </div>
            `}
          </div>
        `;
    }

    // v8.5.1: Agents → Sequences sub-tab (the DEFAULT agents view) — the
    // desktop app's Brain → Agents → SEQUENCES tab cards, mirrored to this
    // group. The desktop pushes compact snapshots of its local
    // sequence-project store (gend-projects.json: one workspace per
    // sequence, with launch triggers + task progress) to
    // psoo-pm/v1/groups/{id}/sequence-workspaces (`_psoo_sequence_workspaces`
    // groupmeta). Two PRIOR versions of this pane showed the wrong store:
    // the group's PM project cards (duplicated the Projects tab) and then
    // `_psoo_sequences` (the ORG-CHART roster — one entry per AGENT, so it
    // read as "all the AI agents", not the runnable sequences). A sequence
    // built with a triggered start creates/links a hub Project Workspace in
    // this group when it fires; hubProjectId records that link, so those
    // cards offer "Open project workspace →" via the same emLoadPmWorkspace
    // + openProjectDrawer flow the Projects tab uses. Group selection is
    // NOT duplicated here — this pane follows the ONE group selector at the
    // top of the chat widget (GroupContextBar / props.ctxGid).
    function AgentSequencesPane(props) {
        var pmRoot = wpJsonRoot + 'psoo-pm/v1';
        var seqState = useState({ loading: false, rows: [], err: '' });
        var seqs = seqState[0], setSeqs = seqState[1];
        var openingState = useState(0); var opening = openingState[0], setOpening = openingState[1];
        var gid = (props && Number(props.ctxGid)) || 0;

        // Sequence DEFINITIONS (`_psoo_sequences` — the store the desktop
        // two-way syncs) + the member's connected devices: together they power
        // the step-studio editor each card opens. Clicking a card edits the
        // definition matched by the workspace's sequenceId; Save POSTs the
        // merged definition back through the LWW-by-updatedAt upsert route,
        // and the desktop reconciles it on its next pull — so edits made here
        // flow back to the desktop app and vice-versa.
        var defsState = useState({ loading: false, byId: {}, list: [] });
        var defs = defsState[0], setDefs = defsState[1];
        var devState = useState([]); var devices = devState[0], setDevices = devState[1];
        var editState = useState(null); var editing = editState[0], setEditing = editState[1];
        // The workspace whose editor is open — tracked by id and re-derived
        // from rows each render so optimistic op patches show immediately.
        var editWsState = useState(null); var editingWsId = editWsState[0], setEditingWsId = editWsState[1];
        var noteState = useState(null); var note = noteState[0], setNote = noteState[1];

        useEffect(function () {
            if (!gid) { setSeqs({ loading: false, rows: [], err: '' }); setDefs({ loading: false, byId: {}, list: [] }); return; }
            setSeqs({ loading: true, rows: [], err: '' });
            apiFetch({ url: pmRoot + '/groups/' + gid + '/sequence-workspaces', method: 'GET' })
                .then(function (d) {
                    setSeqs({ loading: false, rows: (d && d.workspaces) || [], err: '' });
                })
                .catch(function (e) { setSeqs({ loading: false, rows: [], err: cleanError(e) }); });
            setDefs({ loading: true, byId: {}, list: [] });
            apiFetch({ url: psooRoot + '/business-plan/sequences?group_id=' + gid, method: 'GET' })
                .then(function (d) {
                    var list = (d && d.sequences) || [];
                    var byId = {};
                    list.forEach(function (s) { if (s && s.id != null) byId[String(s.id)] = s; });
                    setDefs({ loading: false, byId: byId, list: list });
                })
                .catch(function () { setDefs({ loading: false, byId: {}, list: [] }); });
        }, [gid]);

        useEffect(function () {
            // Group-scoped: every connected server/desktop/mobile of the
            // group's ADMINS (hub group: the super admins' signed-in
            // devices) — not just the caller's own registry.
            apiFetch({ url: psooRoot + '/devices' + (gid ? '?group_id=' + encodeURIComponent(gid) : ''), method: 'GET' })
                .then(function (d) {
                    var items = (d && Array.isArray(d.devices)) ? d.devices : (Array.isArray(d) ? d : []);
                    setDevices(items);
                })
                .catch(function () { setDevices([]); });
        }, [gid]);

        function deviceById(id) {
            for (var i = 0; i < devices.length; i++) {
                var d = devices[i];
                if (d && String(d.device_id != null ? d.device_id : d.id) === String(id)) { return d; }
            }
            return null;
        }

        // Resolve a workspace card to its sequence definition: sequenceId
        // first, then an exact name match (older workspaces predate the id
        // link on the hub side).
        function defForWorkspace(w) {
            var hit = w.sequenceId != null ? defs.byId[String(w.sequenceId)] : null;
            if (hit) return hit;
            var want = String(w.name || '').trim().toLowerCase();
            if (!want) return null;
            return defs.list.filter(function (s) {
                return String(s.name || '').trim().toLowerCase() === want;
            })[0] || null;
        }

        // "＋ New Sequence" — creates the sequence DEFINITION on the hub right
        // away (and opens the step-studio editor on it), then queues a
        // workspace.create op so the desktop app materializes the bound
        // workspace card (its next snapshot push makes it appear here).
        var seqModalState = useState(false); var seqModal = seqModalState[0], setSeqModal = seqModalState[1];
        // Deep-linked action from other surfaces (Davinci Architect →
        // Sequences): 'new' opens the ＋New Sequence prompt immediately;
        // 'edit' waits for the rows, then opens that workspace's editor.
        useEffect(function () {
            var pnd = window.__emSeqPending;
            if (!pnd || (pnd.ts && Date.now() - pnd.ts > 30000)) { return; }
            if (pnd.action === 'new') {
                window.__emSeqPending = null;
                window.__emSeqGhostActive = !!pnd.headless;
                createSequence();
                return;
            }
            if (pnd.action === 'edit' && pnd.workspaceId != null) {
                if (seqs.loading) { return; }
                var row = (seqs.rows || []).filter(function (w) { return String(w.id) === String(pnd.workspaceId); })[0];
                if (row) { window.__emSeqPending = null; window.__emSeqGhostActive = !!pnd.headless; openEditor(row); }
                else if ((seqs.rows || []).length) { window.__emSeqPending = null; }
            }
        }, [seqs]);
        // Ghost session lifecycle: once a popup has been open and BOTH the
        // editor and the ＋New Sequence prompt are closed again, tell the
        // root to drop the invisible panel.
        var ghostSeenRef = useRef(false);
        useEffect(function () {
            if (!window.__emSeqGhostActive) { ghostSeenRef.current = false; return; }
            if (editing || seqModal) { ghostSeenRef.current = true; return; }
            if (ghostSeenRef.current) {
                ghostSeenRef.current = false;
                window.__emSeqGhostActive = false;
                window.dispatchEvent(new CustomEvent('em-seq:ghost-done'));
            }
        }, [editing, seqModal]);

        function createSequence() {
            if (!gid) { setNote({ ok: false, text: 'Pick a business group from the selector at the top of the chat first.' }); return; }
            setNote(null);
            setSeqModal(true);
        }
        function submitNewSequence(name) {
            var defId = 'web-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
            var def = {
                id: defId,
                name: name,
                description: '',
                prompts: [{ id: 'p1', text: '' }],
                updatedAt: new Date().toISOString(),
            };
            return apiFetch({
                url: psooRoot + '/business-plan/sequences/' + encodeURIComponent(defId),
                method: 'POST',
                data: Object.assign({ group_id: gid }, def),
            })
                .then(function (d) {
                    if (!d || !d.ok) { throw new Error((d && d.error) || 'create failed'); }
                    var saved = d.sequence || def;
                    var byId = Object.assign({}, defs.byId); byId[String(saved.id)] = saved;
                    setDefs({ loading: false, byId: byId, list: defs.list.concat([saved]) });
                    // Queue the desktop-side workspace creation, bound to this def.
                    apiFetch({
                        url: pmRoot + '/groups/' + gid + '/sequence-workspaces/ops',
                        method: 'POST',
                        data: { workspaceId: defId, op: 'workspace.create', payload: { name: name, bindSequenceId: defId } },
                    }).catch(function () {});
                    // Optimistic card so the list reflects it immediately; the
                    // desktop's first push replaces it with the real workspace.
                    setSeqs(function (cur) {
                        return Object.assign({}, cur, { rows: cur.rows.concat([{
                            id: defId, name: name, description: '', status: 'active',
                            sequenceId: defId, sequenceName: name, sequenceRole: '',
                            triggers: [], taskLists: [], tasks: [], promptSteps: [],
                            tasksTotal: 0, tasksDone: 0, hubProjectId: 0, lastRunAt: '',
                        }]) });
                    });
                    setEditing(Object.assign({}, saved, {
                        prompts: (saved.prompts || []).map(function (p) { return Object.assign({}, p); }),
                    }));
                    setEditingWsId(defId);
                    setSeqModal(false);
                    setNote({ ok: true, text: 'Sequence created — the desktop app picks it up and creates its workspace within a minute.' });
                });
        }

        function openEditor(w) {
            setNote(null);
            var def = defForWorkspace(w);
            if (!def) {
                // STANDALONE workspace ("+ New Sequence" on the desktop creates
                // a bare project with NO sequence definition — its steps are
                // just local prompt/task rows). Create the definition right
                // here: a stable id keyed to the workspace, seeded from the
                // snapshot's promptSteps (real step texts when the desktop has
                // pushed them; one empty step otherwise), and carrying
                // projectId = the LOCAL desktop project id — the desktop's
                // sequence pull binds project.sequenceId from that, making the
                // pair fully two-way from then on.
                var steps = (w.promptSteps || []).filter(function (s) { return s && (s.text || s.title); });
                def = {
                    id: 'ws-' + w.id,
                    name: w.name || 'Untitled sequence',
                    description: w.description || '',
                    projectId: String(w.id),
                    prompts: steps.length
                        ? steps.map(function (s, i) { return { id: s.id || ('p' + (i + 1)), text: s.text || s.title || '' }; })
                        : [{ id: 'p1', text: '' }],
                };
            }
            setEditing(Object.assign({}, def, {
                prompts: (def.prompts || []).map(function (p) { return Object.assign({}, p); }),
            }));
            setEditingWsId(w.id);
        }

        // Queue a web→desktop workspace edit op (trigger toggle, task edits…)
        // and patch the local rows optimistically so the editor reflects the
        // change instantly; the desktop applies the op to its local store on
        // its next ops poll and pushes back the authoritative snapshot.
        function sendWsOp(wsId, op, payload, patchRow) {
            setSeqs(function (cur) {
                return Object.assign({}, cur, {
                    rows: cur.rows.map(function (w) { return w.id === wsId && patchRow ? patchRow(w) : w; }),
                });
            });
            apiFetch({
                url: pmRoot + '/groups/' + gid + '/sequence-workspaces/ops',
                method: 'POST',
                data: { workspaceId: wsId, op: op, payload: payload || {} },
            }).catch(function (e) { setNote({ ok: false, text: 'Edit not queued: ' + cleanError(e) }); });
        }

        // ── Manual launch from a workspace card: connected chatflow first,
        // else ask for a kick-off prompt (EmPromptModal below) and queue a
        // sequence.launch op for the desktop.
        var launchAskState = useState(null); var launchAskWs = launchAskState[0], setLaunchAskWs = launchAskState[1];
        function launchWorkspace(w) {
            var ts = w.triggers || [];
            var isCf = function (t) { return t.chatflowId && (t.type === 'chatflow' || !t.type); };
            var trg = ts.filter(function (t) { return t.enabled && isCf(t); })[0]
                || ts.filter(isCf)[0];
            if (trg) {
                apiFetch({ url: emRoot + '/chatflows/launch' + (gid ? ('?group_id=' + encodeURIComponent(gid)) : ''), method: 'POST', data: { chatflow_id: trg.chatflowId, task_id: 'seq-' + String(w.id || '') } })
                    .then(function () { setNote({ ok: true, text: '💬 "' + (trg.chatflowTitle || trg.name || 'Chatflow') + '" launched for "' + (w.name || 'sequence') + '" — open the chat to run it.' }); })
                    .catch(function (e) { setNote({ ok: false, text: 'Chatflow launch failed: ' + cleanError(e) }); });
            } else {
                setLaunchAskWs(w);
            }
        }

        // Save from the step-studio editor: merge the edited fields over the
        // FULL existing definition (the upsert route re-normalizes the whole
        // body — a partial payload would wipe role/department/agentSlug) and
        // POST with a fresh updatedAt so both the hub store and the desktop's
        // next LWW pull take this version.
        function saveEditedSequence(draft) {
            // Base = the stored definition when one exists, else the editing
            // seed (which carries projectId for a freshly-created standalone
            // definition — the editor's save() only returns id/name/
            // description/prompts, so the seed's extra fields must survive).
            var base = defs.byId[String(draft.id)] || editing || {};
            var merged = Object.assign({}, base, {
                id: draft.id,
                name: draft.name,
                description: draft.description,
                prompts: draft.prompts,
                updatedAt: new Date().toISOString(),
            });
            apiFetch({
                url: psooRoot + '/business-plan/sequences/' + encodeURIComponent(draft.id),
                method: 'POST',
                data: Object.assign({ group_id: gid }, merged),
            })
                .then(function (d) {
                    if (!d || !d.ok) { throw new Error((d && d.error) || 'save failed'); }
                    var saved = d.sequence || merged;
                    var byId = Object.assign({}, defs.byId); byId[String(saved.id)] = saved;
                    var replaced = false;
                    var list = defs.list.map(function (s) {
                        if (String(s.id) === String(saved.id)) { replaced = true; return saved; }
                        return s;
                    });
                    if (!replaced) { list = list.concat([saved]); }
                    setDefs({ loading: false, byId: byId, list: list });
                    setEditing(null);
                    setEditingWsId(null);
                    setNote({ ok: true, text: 'Sequence saved — synced to the group; the desktop app picks it up on its next sync.' });
                })
                .catch(function (e) { setNote({ ok: false, text: cleanError(e) }); });
        }

        function openHubProject(w) {
            if (opening || !w.hubProjectId) return;
            apiFetch({ url: pmRoot + '/me/active-project', method: 'POST', data: { project_id: w.hubProjectId } }).catch(function () {});
            setOpening(w.hubProjectId);
            emLoadPmWorkspace(gid).then(function (ok) {
                setOpening(0);
                if (ok && window.PM && window.PM.openProjectDrawer) {
                    // Drawer paints above the panel (see ProjectCardsPane note).
                    emOpenPmDrawer(w.hubProjectId);
                }
            });
        }

        return html`
          <div class="em-chat-seq-pane">
            ${note && html`<div class=${'em-chat-seq-note ' + (note.ok ? 'is-ok' : 'is-err')}>${note.text}</div>`}
            ${!!gid && html`
              <div class="em-chat-seq-addbar">
                <button type="button" class="em-chat-proj-newbtn" onClick=${createSequence}>＋ New Sequence</button>
              </div>
            `}
            ${seqModal && html`
              <${EmPromptModal}
                title="New sequence"
                label="Sequence name"
                placeholder="e.g. Weekly content pipeline"
                submitLabel="Create sequence"
                hint="Opens the sequence editor right away; the desktop app creates the bound workspace card on its next sync."
                onSubmit=${submitNewSequence}
                onCancel=${function () { setSeqModal(false); }} />
            `}
            <div class="em-chat-proj-cards" role="list">
              ${!gid && html`<div class="em-chat-panel-empty">Pick a business group from the selector at the top of the chat to see its sequences.</div>`}
              ${seqs.loading && html`<div class="em-chat-panel-empty">Loading sequences…</div>`}
              ${seqs.err && html`<div class="em-chat-panel-empty em-chat-err">${seqs.err}</div>`}
              ${!!gid && !seqs.loading && !seqs.err && seqs.rows.length === 0 && html`
                <div class="em-chat-panel-empty">
                  No sequences synced from the desktop app yet. Open the desktop
                  app's Brain → Agents → Sequences tab with this group's
                  membership active — your sequence workspaces sync here
                  automatically.
                </div>
              `}
              ${seqs.rows.map(function (w) {
                var total = Number(w.tasksTotal) || 0;
                var done = Number(w.tasksDone) || 0;
                var archived = w.status === 'archived';
                var triggers = w.triggers || [];
                var enabledTriggers = triggers.filter(function (t) { return t.enabled; }).length;
                return html`
                  <div key=${w.id} class="em-chat-proj-card em-chat-seq-card" role="listitem">
                    <button type="button" class="em-chat-seq-card-main"
                      title="Open the sequence editor"
                      onClick=${function () { openEditor(w); }}>
                      <span class="em-chat-proj-card-title">⚡ ${w.name || 'Untitled sequence'}</span>
                      ${(w.sequenceRole || w.description) && html`<span class="em-chat-seq-card-desc">${w.sequenceRole || w.description}</span>`}
                      <span class="em-chat-proj-card-meta">
                        <span class=${'em-chat-proj-card-status' + (archived ? ' is-archived' : ' is-active')}>${archived ? 'ARCHIVED' : 'ACTIVE'}</span>
                        <span class="em-chat-proj-card-progress">✓ ${done}/${total}</span>
                        ${triggers.length > 0 && html`
                          <span class="em-chat-proj-card-cat em-chat-seq-card-trigger">⚡ ${enabledTriggers}/${triggers.length} trigger${triggers.length === 1 ? '' : 's'}</span>
                        `}
                        ${w.lastRunAt && html`<span class="em-chat-proj-card-cat" title="Last triggered run">last run ${String(w.lastRunAt).slice(0, 10)}</span>`}
                      </span>
                      <span class="em-chat-proj-card-cta">✎ Edit sequence</span>
                    </button>
                    <button type="button" class="em-chat-proj-card-cta em-chat-seq-card-launch"
                      title=${(triggers.filter(function (t) { return t.chatflowId; }).length > 0)
                        ? 'Launches the connected chatflow'
                        : 'Asks for a kick-off prompt and runs the sequence on the desktop'}
                      onClick=${function () { launchWorkspace(w); }}>🚀 Launch</button>
                    ${w.hubProjectId
                      ? html`
                        <button type="button" class="em-chat-proj-card-cta em-chat-seq-card-open"
                          onClick=${function () { openHubProject(w); }}>
                          ${opening === w.hubProjectId ? 'Opening workspace…' : 'Open project workspace →'}
                        </button>`
                      : html`<span class="em-chat-seq-card-note">${triggers.length > 0
                          ? 'Triggered runs create a project workspace in this group to track and approve each step.'
                          : 'No launch trigger yet — open \u270e Edit sequence to connect a chatflow, or hit \ud83d\ude80 Launch to kick it off from a prompt.'}</span>`}
                  </div>
                `;
              })}
            </div>
            ${launchAskWs && html`<${EmPromptModal}
              title=${'Kick off — ' + (launchAskWs.name || 'sequence')}
              label="Kick-off prompt"
              placeholder="What should this run start from?"
              onCancel=${function () { setLaunchAskWs(null); }}
              onSubmit=${function (v) {
                sendWsOp(launchAskWs.id, 'sequence.launch', { prompt: v }, null);
                setLaunchAskWs(null);
                setNote({ ok: true, text: '🚀 Kick-off queued — the desktop app runs the sequence on its next sync (within ~a minute while online).' });
              }}
            />`}
            ${editing && (function () {
              // The step-studio editor, portaled to <body> so it overlays the
              // whole page instead of clipping inside the chat panel. This is
              // a FIRST-level portal (the pane itself is not portaled), so the
              // nested-portal preact bug the AgentCreate flow works around
              // doesn't apply here.
              var editingWs = seqs.rows.filter(function (r) { return r.id === editingWsId; })[0] || null;
              var closeEditor = function () { setEditing(null); setEditingWsId(null); };
              var inner = html`<${SequenceEditor}
                seq=${editing}
                allDevices=${devices}
                deviceById=${deviceById}
                homeGroup=${gid}
                workspace=${editingWs}
                onWorkspaceOp=${function (op, payload, patchRow) { if (editingWs) sendWsOp(editingWs.id, op, payload, patchRow); }}
                onSave=${saveEditedSequence}
                onCancel=${closeEditor} />`;
              var wrapped = Component
                ? html`<${SeqErrorBoundary} onClose=${closeEditor}>${inner}</${SeqErrorBoundary}>`
                : inner;
              return createPortal ? createPortal(wrapped, document.body) : wrapped;
            })()}
          </div>
        `;
    }

    // v8.4.1: Projects tab — every project the member can reach, as CARDS
    // aggregated across their business groups. Clicking a card records it
    // as the active project and opens the projects plugin's own workspace
    // popup right here (see emLoadPmWorkspace above).
    function ProjectCardsPane(props) {
        var pmRoot = wpJsonRoot + 'psoo-pm/v1';
        var st = useState({ loading: true, cards: [], err: '' });
        var state = st[0], setState = st[1];
        var openingState = useState(0); var opening = openingState[0], setOpening = openingState[1];
        // Toolbar filters matching the group page's Projects panel: search
        // box + status filter + category pills.
        var qState = useState(''); var q = qState[0], setQ = qState[1];
        var stFilterState = useState('all'); var stFilter = stFilterState[0], setStFilter = stFilterState[1];
        var catState = useState(''); var cat = catState[0], setCat = catState[1];
        // The plugin's FIXED category set (slug → label) from the cards
        // payload — pills render from it even when no project is categorized
        // yet, matching the group page. Plus the "＋ New Project" popup state.
        var catMapState = useState({}); var catMap = catMapState[0], setCatMap = catMapState[1];
        var showNewState = useState(false); var showNew = showNewState[0], setShowNew = showNewState[1];

        // Session cache (5 min): the cards need groups + per-group project
        // fetches, so reopening the widget was slow. Cached cards paint
        // instantly; a background refresh keeps them current. v2 key: the
        // card payload grew desktop-parity fields (description/progress/
        // members/category) — old cached shapes must not paint.
        var CARDS_CACHE_KEY = 'emProjCards2.' + cfg.currentUserId;
        useEffect(function () {
            try {
                var cached = JSON.parse(sessionStorage.getItem(CARDS_CACHE_KEY) || 'null');
                if (cached && Array.isArray(cached.cards) && (Date.now() - cached.t) < 300000) {
                    setState({ loading: false, cards: cached.cards, err: '' });
                }
            } catch (e) { /* no cache */ }
            // Fast path: ONE aggregate call (psoo-pm/v1/me/project-cards).
            // Falls back to the legacy 1+N per-group fan-out if the live
            // endpoint is missing.
            // 'projects' is the default tab, so on a cold widget-open this
            // fires in the SAME tick as the thread list + groups list —
            // staggered so it doesn't compete with that first burst for
            // gend.me's limited per-origin connection slots (cached cards
            // above already painted instantly, so this delay is invisible
            // when a cache hit exists).
            var cancelled = false;
            var h = setTimeout(function () {
                if (cancelled) return;
                apiFetch({ url: pmRoot + '/me/project-cards', method: 'GET' })
                    .then(function (d) {
                        if (!d || !Array.isArray(d.cards)) throw new Error('bad payload');
                        setState({ loading: false, cards: d.cards, err: '' });
                        if (d.categories && typeof d.categories === 'object') { setCatMap(d.categories); }
                        try { sessionStorage.setItem(CARDS_CACHE_KEY, JSON.stringify({ t: Date.now(), cards: d.cards })); } catch (e) {}
                    })
                    .catch(function () { legacyLoad(); });
            }, 400);
            function legacyLoad() {
            apiFetch({ url: wpJsonRoot + 'buddypress/v1/groups?user_id=' + cfg.currentUserId + '&per_page=50', method: 'GET' })
                .then(function (groups) {
                    groups = Array.isArray(groups) ? groups : [];
                    if (!groups.length) { setState({ loading: false, cards: [], err: '' }); return; }
                    var remaining = groups.length;
                    var cards = [];
                    groups.forEach(function (g) {
                        var done = function () {
                            remaining--;
                            if (remaining === 0) {
                                cards.sort(function (a, b) { return a.groupName.localeCompare(b.groupName) || a.title.localeCompare(b.title); });
                                setState({ loading: false, cards: cards, err: '' });
                                try { sessionStorage.setItem(CARDS_CACHE_KEY, JSON.stringify({ t: Date.now(), cards: cards })); } catch (e) {}
                            }
                        };
                        apiFetch({ url: pmRoot + '/groups/' + g.id + '/projects', method: 'GET' })
                            .then(function (d) {
                                ((d && d.projects) || []).forEach(function (p) {
                                    var base = String(g.link || '').replace(/\/+$/, '') + '/business-plan/';
                                    cards.push({
                                        id: Number(p.id),
                                        title: p.title || ('Project #' + p.id),
                                        groupId: Number(g.id),
                                        groupName: g.name || '',
                                        avatar: (g.avatar_urls && (g.avatar_urls.thumb || g.avatar_urls.full)) || '',
                                        link: base + '?pm_project=' + p.id,
                                    });
                                });
                            })
                            .catch(function () { /* group without PM — skip */ })
                            .then(done);
                    });
                })
                .catch(function (e) { setState({ loading: false, cards: [], err: cleanError(e) }); });
            }
            return function () { cancelled = true; clearTimeout(h); };
        }, []);

        function open(card) {
            if (opening) return;
            // Remember the pick (same active-project store the desktop uses).
            apiFetch({ url: pmRoot + '/me/active-project', method: 'POST', data: { project_id: card.id } }).catch(function () {});
            setOpening(card.id);
            emLoadPmWorkspace(card.groupId).then(function (ok) {
                setOpening(0);
                if (ok && window.PM && window.PM.openProjectDrawer) {
                    // Leave the chat panel open — chat-widget.css pins the
                    // drawer ABOVE the widget (body .psoo-pm-drawer z-index
                    // override), so it always paints on top of the panel.
                    emOpenPmDrawer(card.id);
                } else {
                    // Fallback: deep-linked navigation still auto-opens the
                    // drawer on the group page.
                    window.location.href = card.link;
                }
            });
        }

        // Warm the (cached) workspace fragment while the pointer is still
        // hovering — by click time the drawer is usually ready, instead of
        // a multi-second "Opening workspace…" stall.
        function prefetch(card) {
            emLoadPmWorkspace(card.groupId);
        }
        // …and pre-warm as soon as the tab shows cards at all: the fragment
        // is one cached load per page, so doing it in the background while
        // the member is still LOOKING at the cards makes the eventual click
        // near-instant. Delayed so it never competes with the card fetch.
        var preCtx = (props && Number(props.ctxGid)) || 0;
        useEffect(function () {
            var g = preCtx || (state.cards[0] && state.cards[0].groupId) || 0;
            if (!g) { return; }
            var h = setTimeout(function () { emLoadPmWorkspace(g); }, 1500);
            return function () { clearTimeout(h); };
        }, [preCtx, state.cards.length]);

        // Widget-level group context (top selector bar) scopes the cards —
        // no separate picker needed inside this pane. On top of that, the
        // toolbar filters mirror the group page's Projects panel: search,
        // status (active/archived), and category pills (built from whatever
        // categories the visible projects actually carry).
        var ctxGid = (props && Number(props.ctxGid)) || 0;
        var scoped = ctxGid ? state.cards.filter(function (c) { return c.groupId === ctxGid; }) : state.cards;
        var cats = Object.keys(catMap).map(function (k) { return catMap[k]; });
        scoped.forEach(function (c) {
            if (c.category && cats.indexOf(c.category) === -1) { cats.push(c.category); }
        });
        var qClean = q.trim().toLowerCase();
        var visibleCards = scoped.filter(function (c) {
            if (stFilter === 'active' && Number(c.status) === 1) return false;
            if (stFilter === 'archived' && Number(c.status) !== 1) return false;
            if (cat && c.category !== cat) return false;
            if (qClean && String(c.title || '').toLowerCase().indexOf(qClean) === -1
                && String(c.description || '').toLowerCase().indexOf(qClean) === -1) return false;
            return true;
        });

        return html`
          <div class="em-chat-projects-pane">
            <div class="em-chat-proj-toolbar">
              <button type="button" class="em-chat-proj-newbtn" onClick=${function () { setShowNew(true); }}>＋ New Project</button>
              <input type="search" class="em-chat-proj-search" placeholder="🔍 Search projects…"
                value=${q} onInput=${function (e) { setQ(e.target.value); }} />
              <select class="em-chat-proj-select em-chat-proj-statussel" value=${stFilter} aria-label="Status filter"
                onChange=${function (e) { setStFilter(e.target.value); }}>
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            ${cats.length > 0 && html`
              <div class="em-chat-proj-catpills" role="tablist" aria-label="Project category">
                ${[['', 'All']].concat(cats.map(function (c) { return [c, c]; })).map(function (p) {
                  return html`
                    <button type="button" key=${p[0] || 'all'} role="tab" aria-selected=${cat === p[0] ? 'true' : 'false'}
                      class=${'em-chat-proj-catpill' + (cat === p[0] ? ' is-on' : '')}
                      onClick=${function () { setCat(p[0]); }}>${p[1]}</button>
                  `;
                })}
              </div>
            `}
            <div class="em-chat-proj-cards" role="list">
              ${state.loading && html`<div class="em-chat-panel-empty">Loading your projects…</div>`}
              ${state.err && html`<div class="em-chat-panel-empty em-chat-err">${state.err}</div>`}
              ${!state.loading && !state.err && visibleCards.length === 0 && html`
                <div class="em-chat-panel-empty">${ctxGid ? 'No projects match here yet.' : 'No projects yet — create one from a business group’s workspace.'}</div>
              `}
              ${visibleCards.map(function (c) {
                var total = Number(c.tasksTotal) || 0;
                var done = Number(c.tasksDone) || 0;
                var pct = total > 0 ? Math.round((done / total) * 100) : 0;
                var archived = Number(c.status) === 1;
                return html`
                  <button type="button" key=${c.id} class="em-chat-proj-card em-chat-proj-card--rich" role="listitem"
                    style=${c.color ? { '--em-proj-color': c.color } : null}
                    onMouseEnter=${function () { prefetch(c); }}
                    onClick=${function () { open(c); }}>
                    ${!ctxGid && html`
                      <span class="em-chat-proj-card-head">
                        ${c.avatar && html`<img class="em-chat-proj-card-avatar" src=${c.avatar} alt="" />`}
                        <span class="em-chat-proj-card-group">${c.groupName}</span>
                      </span>
                    `}
                    <span class="em-chat-proj-card-title">${c.title}</span>
                    ${c.description && html`<span class="em-chat-proj-card-desc">${c.description}</span>`}
                    <span class="em-chat-proj-card-progressbar" aria-hidden="true">
                      <span class="em-chat-proj-card-progressfill" style=${{ width: pct + '%' }}></span>
                    </span>
                    <span class="em-chat-proj-card-meta">
                      <span class=${'em-chat-proj-card-status' + (archived ? ' is-archived' : ' is-active')}>${archived ? 'ARCHIVED' : 'ACTIVE'}</span>
                      <span class="em-chat-proj-card-progress">✔ ${done}/${total}</span>
                      <span class="em-chat-proj-card-progress">👥 ${Number(c.members) || 0}</span>
                      ${c.category && html`<span class="em-chat-proj-card-cat">${c.category}</span>`}
                    </span>
                    <span class="em-chat-proj-card-cta">${opening === c.id ? 'Opening workspace…' : 'Open workspace →'}</span>
                  </button>
                `;
              })}
            </div>
            ${showNew && html`
              <${ProjNewModal}
                ctxGid=${ctxGid}
                categories=${catMap}
                onClose=${function () { setShowNew(false); }}
                onCreated=${function (card) {
                  setShowNew(false);
                  var next = [card].concat(state.cards);
                  setState({ loading: false, cards: next, err: '' });
                  try { sessionStorage.setItem(CARDS_CACHE_KEY, JSON.stringify({ t: Date.now(), cards: next })); } catch (e) {}
                }} />
            `}
          </div>
        `;
    }


    // Inbox picker for the Messages tab (2026-11-20): "All inboxes" or one inbox the user may read + answer as —
    // their own, the connected Web App's agents, inboxes shared with them. Same look as the e-mail inbox picker.
    function ChatIdentityPicker(props) {
        var openState = useState(false); var open = openState[0], setOpen = openState[1];
        var qState = useState(''); var q = qState[0], setQ = qState[1];
        var items = props.items || [];
        var isAll = props.value === 'all';
        var me = items.filter(function (x) { return x.kind === 'self'; })[0] || items[0] || {};
        var sel = isAll ? null : (items.filter(function (x) { return String(x.user_id) === String(props.value); })[0] || me);
        var allUnread = items.reduce(function (a, x) { return a + (Number(x.unread) || 0); }, 0);
        var needle = q.trim().toLowerCase();
        var shown = items.filter(function (x) {
            return !needle || ((x.display_name || '') + ' ' + (x.email || '')).toLowerCase().indexOf(needle) !== -1;
        });
        var KIND = { self: 'You', agent: 'Agent', shared: 'Shared with you' };
        function pick(v) { props.onChange(v); setOpen(false); setQ(''); }
        var unread = isAll ? allUnread : (Number(sel && sel.unread) || 0);
        return html`
          <div class=${'em-chat-idpick' + (open ? ' is-open' : '')}>
            <button type="button" class="em-chat-idpick-card" aria-expanded=${open ? 'true' : 'false'} onClick=${function () { setOpen(!open); }}>
              ${isAll
                ? html`<span class="em-chat-idpick-face is-all" aria-hidden="true">⌘</span>`
                : html`<img class="em-chat-idpick-face" src=${sel.avatar_url} alt="" />`}
              <span class="em-chat-idpick-id">
                <span class="em-chat-idpick-name">${isAll ? 'All inboxes' : sel.display_name}</span>
                <span class="em-chat-idpick-sub">${isAll ? 'Merged view across every inbox you can read' : (sel.email || KIND[sel.kind] || '')}</span>
              </span>
              ${unread > 0 && html`<span class="em-chat-idpick-unread">${unread} unread</span>`}
              <span class="em-chat-idpick-caret" aria-hidden="true">${open ? '▴' : '▾'}</span>
            </button>
            ${open && html`
              <div class="em-chat-idpick-menu">
                <input type="search" class="em-chat-idpick-filter" placeholder="Filter inboxes by name or address…"
                  value=${q} onInput=${function (e) { setQ(e.target.value); }} autoFocus />
                <div class="em-chat-idpick-list" role="listbox">
                  ${(!needle || 'all inboxes'.indexOf(needle) !== -1) && html`
                    <button type="button" role="option" aria-selected=${isAll ? 'true' : 'false'}
                      class=${'em-chat-idpick-item' + (isAll ? ' is-active' : '')} onClick=${function () { pick('all'); }}>
                      <span class="em-chat-idpick-face is-all" aria-hidden="true">⌘</span>
                      <span class="em-chat-idpick-id">
                        <span class="em-chat-idpick-name">All inboxes</span>
                        <span class="em-chat-idpick-sub">${items.length} inboxes merged</span>
                      </span>
                      ${allUnread > 0 && html`<span class="em-chat-idpick-unread">${allUnread}</span>`}
                    </button>`}
                  ${shown.map(function (x) {
                    var active = !isAll && sel && String(sel.user_id) === String(x.user_id);
                    return html`
                      <button type="button" role="option" key=${x.user_id} aria-selected=${active ? 'true' : 'false'}
                        class=${'em-chat-idpick-item' + (active ? ' is-active' : '')} onClick=${function () { pick(x.kind === 'self' ? '' : String(x.user_id)); }}>
                        <img class="em-chat-idpick-face" src=${x.avatar_url} alt="" loading="lazy" />
                        <span class="em-chat-idpick-id">
                          <span class="em-chat-idpick-name">${x.display_name}<span class=${'em-chat-idpick-kind is-' + x.kind}>${KIND[x.kind] || ''}${x.kind === 'shared' && !x.can_send ? ' · read only' : ''}</span></span>
                          <span class="em-chat-idpick-sub">${x.email || ''}</span>
                        </span>
                        ${Number(x.unread) > 0 && html`<span class="em-chat-idpick-unread">${x.unread}</span>`}
                      </button>`;
                  })}
                  ${shown.length === 0 && needle && html`<div class="em-chat-panel-empty">No inboxes match "${q}".</div>`}
                </div>
              </div>`}
          </div>`;
    }

    // Apps tab hub filter (owner 2026-11-23): "All hubs" or one hub (group) → only that hub's
    // chat channels and project workspaces. Same look as the inbox picker.
    function HubPicker(props) {
        var openState = useState(false); var open = openState[0], setOpen = openState[1];
        var qState = useState(''); var q = qState[0], setQ = qState[1];
        var items = props.items || [];
        var isAll = !props.value;
        var sel = isAll ? null : items.filter(function (x) { return String(x.group_id) === String(props.value); })[0];
        if (!isAll && !sel) { isAll = true; }
        var allUnread = items.reduce(function (a, x) { return a + (Number(x.unread) || 0); }, 0);
        var needle = q.trim().toLowerCase();
        var shown = items.filter(function (x) { return !needle || String(x.name || '').toLowerCase().indexOf(needle) !== -1; });
        function pick(v) { props.onChange(v); setOpen(false); setQ(''); }
        function face(x) {
            return x.avatar ? html`<img class="em-chat-idpick-face is-hub" src=${x.avatar} alt="" loading="lazy" />`
                : html`<span class="em-chat-idpick-face is-hub is-letter" aria-hidden="true">${String(x.name || '?').charAt(0)}</span>`;
        }
        useEffect(function () {
            if (!open) return;
            function onDoc(e) { if (!e.target.closest || !e.target.closest('.em-chat-hubpick')) setOpen(false); }
            function onKey(e) { if (e.key === 'Escape') setOpen(false); }
            document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey);
            return function () { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
        }, [open]);
        return html`
          <div class=${'em-chat-idpick em-chat-hubpick' + (open ? ' is-open' : '')}>
            <button type="button" class="em-chat-idpick-card" aria-haspopup="listbox" aria-expanded=${open ? 'true' : 'false'} onClick=${function () { setOpen(!open); }}>
              ${isAll ? html`<span class="em-chat-idpick-face is-all" aria-hidden="true">⌘</span>` : face(sel)}
              <span class="em-chat-idpick-id">
                <span class="em-chat-idpick-name">${isAll ? 'All hubs' : sel.name}</span>
                <span class="em-chat-idpick-sub">${isAll ? 'Every hub you belong to' : 'Group chats and projects in this hub'}</span>
              </span>
              <span class="em-chat-idpick-caret" aria-hidden="true">${open ? '▴' : '▾'}</span>
            </button>
            ${open && html`
              <div class="em-chat-idpick-menu">
                ${items.length > 6 && html`<input type="search" class="em-chat-idpick-filter" placeholder="Filter hubs…"
                  value=${q} onInput=${function (e) { setQ(e.target.value); }} autoFocus />`}
                <div class="em-chat-idpick-list" role="listbox" aria-label="Hubs">
                  ${(!needle || 'all hubs'.indexOf(needle) !== -1) && html`
                    <button type="button" role="option" aria-selected=${isAll ? 'true' : 'false'}
                      class=${'em-chat-idpick-item' + (isAll ? ' is-active' : '')} onClick=${function () { pick(''); }}>
                      <span class="em-chat-idpick-face is-all" aria-hidden="true">⌘</span>
                      <span class="em-chat-idpick-id">
                        <span class="em-chat-idpick-name">All hubs</span>
                        <span class="em-chat-idpick-sub">${items.length} hub${items.length === 1 ? '' : 's'}</span>
                      </span>
                      ${allUnread > 0 && html`<span class="em-chat-idpick-unread">${allUnread}</span>`}
                    </button>`}
                  ${shown.map(function (x) {
                    var on = !isAll && String(sel.group_id) === String(x.group_id);
                    return html`
                      <button type="button" role="option" key=${x.group_id} aria-selected=${on ? 'true' : 'false'}
                        class=${'em-chat-idpick-item' + (on ? ' is-active' : '')} onClick=${function () { pick(String(x.group_id)); }}>
                        ${face(x)}
                        <span class="em-chat-idpick-id">
                          <span class="em-chat-idpick-name">${x.name}</span>
                          <span class="em-chat-idpick-sub">${[x.channels ? x.channels + ' channel' + (x.channels === 1 ? '' : 's') : '', x.projects ? x.projects + ' project' + (x.projects === 1 ? '' : 's') : ''].filter(Boolean).join(' · ')}</span>
                        </span>
                        ${Number(x.unread) > 0 && html`<span class="em-chat-idpick-unread">${x.unread}</span>`}
                      </button>`;
                  })}
                  ${shown.length === 0 && needle && html`<div class="em-chat-panel-empty">No hubs match "${q}".</div>`}
                </div>
              </div>`}
          </div>`;
    }

    // v8.6.4: Messages → Members — profile-messages parity
    // (/members/{me}/messages/): Inbox / Starred / Sent / Compose /
    // Notices / Search pill tabs, "Search members to start a new
    // conversation…", a FROM / SUBJECT / ☆ / ACTIONS table with unread
    // pills, star toggles, read-unread + delete actions, and bulk
    // actions. Backed by the same BP messages store through em/v1/chat
    // (threads?box=, star, unread, delete, notices).
    function MembersMessagesPane(props) {
        var boxState = useState('inbox'); var box = boxState[0], setBox = boxState[1];
        var thState = useState({ loading: true, items: [], err: '' });
        var th = thState[0], setTh = thState[1];
        var ntState = useState(null); var notices = ntState[0], setNotices = ntState[1];
        var selState = useState({}); var sel = selState[0], setSel = selState[1];
        var bulkState = useState(''); var bulk = bulkState[0], setBulk = bulkState[1];
        var filterState = useState(''); var filter = filterState[0], setFilter = filterState[1];
        var showFilterState = useState(false); var showFilter = showFilterState[0], setShowFilter = showFilterState[1];
        var mqState = useState(''); var mq = mqState[0], setMq = mqState[1];
        var mResState = useState({ loading: false, items: [] });
        var mRes = mResState[0], setMRes = mResState[1];
        var searchRef = wp.element.useRef ? wp.element.useRef(null) : { current: null };
        // Inbox picker (2026-11-20): inboxes this user may read + answer as (own, the connected Web App's agents,
        // shared inboxes). null = still loading; the picker only shows when there is more than one.
        var idsState = useState(null); var identities = idsState[0], setIdentities = idsState[1];
        var hdSlotState = useState(null); var hdSlot = hdSlotState[0], setHdSlot = hdSlotState[1];
        useEffect(function () { setHdSlot(document.querySelector('.em-chat-panel .em-chat-panel-hdslot')); }, []);
        var asState = useState(''); var asUser = asState[0], setAsUser = asState[1];
        function loadIdentities(first) {
            return restGet('identities')
                .then(function (d) {
                    var items = (d && d.items) || [];
                    setIdentities(items);
                    if (first && items.length > 1) { setAsUser('all'); }
                })
                .catch(function () { if (first) { setIdentities([]); } });
        }
        useEffect(function () { loadIdentities(true); }, []);
        var idRefreshRef = useRef(null);
        function refreshIdentitiesSoon() {
            clearTimeout(idRefreshRef.current);
            idRefreshRef.current = setTimeout(function () { loadIdentities(false); }, 1500); // after the read is saved
        }
        useEffect(function () { return function () { clearTimeout(idRefreshRef.current); }; }, []);
        var asSuffix = asUser ? '&as_user=' + encodeURIComponent(asUser) : '';
        function asQ(t) { return t && t.as_user ? '?as_user=' + t.as_user : ''; }
        function rowKey(t) { return t.id + ':' + (t.as_user || 0); }
        // Members / Projects / Agents (2026-11-12). Members and Agents filter the conversation list; Projects lists
        // every workspace the member is in (em/v1/chat/projects), each with its group chat.
        // Owner 2026-11-15: the widget's top tabs pick the kind (props.kind); the side row only shows when no kind is passed.
        var kindState = useState('members'); var kind = props.kind || kindState[0], setKind = kindState[1];
        useEffect(function () { if (props.kind === 'projects') { loadProjects(); } }, [props.kind]);
        var kqState = useState({ projects: '', agents: '' }); var kq = kqState[0], setKq = kqState[1];
        var projState = useState({ loading: true, items: [] }); var projs = projState[0], setProjs = projState[1];
        var appsState = useState([]); var apps = appsState[0], setApps = appsState[1];
        var openAppsState = useState({}); var openApps = openAppsState[0], setOpenApps = openAppsState[1];
        var hubSelState = useState(function () { try { return sessionStorage.getItem('emHubSel.' + cfg.currentUserId) || ''; } catch (e) { return ''; } });
        var hubSel = hubSelState[0], setHubSelRaw = hubSelState[1];
        function setHubSel(v) { setHubSelRaw(v); setActive(null); try { sessionStorage.setItem('emHubSel.' + cfg.currentUserId, v || ''); } catch (e) {} }
        function loadProjects() {
            restGet('projects').then(function (d) { setProjs({ loading: false, items: (d && d.items) || [] }); })
                .catch(function () { setProjs({ loading: false, items: [] }); });
            // Apps tab (2026-11-14): each app (group) with its chat channels.
            apiFetch({ url: wpJsonRoot + 'gend-chat/v1/me/apps', method: 'GET' })
                .then(function (d) { setApps((d && d.items) || []); })
                .catch(function () {});
        }
        useEffect(function () {
            loadProjects();
            var h = setInterval(function () {
                if (document.visibilityState !== 'visible') return;
                loadProjects();
                if (identities !== null && identities.length > 1) { loadIdentities(false); }
                if (box !== 'notices' && identities !== null) {
                    restGet('threads?box=' + (box === 'sent' ? 'sentbox' : box) + asSuffix)
                        .then(function (d) { setTh(function (cur) { return { loading: false, items: d.items || [], err: '' }; }); })
                        .catch(function () {});
                }
            }, 30000);
            return function () { clearInterval(h); };
        }, [box, asUser, identities === null]);

        function loadThreads(b) {
            setTh(function (cur) { return { loading: true, items: cur.items, err: '' }; });
            restGet('threads?box=' + (b === 'sent' ? 'sentbox' : b) + asSuffix)
                .then(function (d) { setTh({ loading: false, items: d.items || [], err: '' }); setSel({}); })
                .catch(function (e) { setTh({ loading: false, items: [], err: cleanError(e) }); });
        }
        useEffect(function () {
            if (box === 'notices') {
                if (notices === null) {
                    apiFetch({ url: emRoot + '/chat/notices', method: 'GET' })
                        .then(function (d) { setNotices((d && d.items) || []); })
                        .catch(function () { setNotices([]); });
                }
                return;
            }
            if (identities === null) { return; } // wait for the picker's default (All inboxes) before the first load
            loadThreads(box);
        }, [box, asUser, identities === null]);

        // Member type-ahead ("Search members to start a new conversation…").
        useEffect(function () {
            var clean = mq.trim();
            if (!clean) { setMRes({ loading: false, items: [] }); return; }
            var h = setTimeout(function () {
                setMRes({ loading: true, items: mRes.items });
                restGet('users/search?q=' + encodeURIComponent(clean))
                    .then(function (d) { setMRes({ loading: false, items: d.items || [] }); })
                    .catch(function () { setMRes({ loading: false, items: [] }); });
            }, 250);
            return function () { clearTimeout(h); };
        }, [mq]);
        var activeState = useState(null); var active = activeState[0], setActive = activeState[1];
        function openHere(t) {
            if (t && t.id && t.unread > 0) {
                patchThread(rowKey(t), { unread: 0 });
                // The picker counts unread messages per inbox: take this conversation's off right away.
                var n = Number(t.unread) || 0;
                setIdentities(function (cur) {
                    if (!cur) return cur;
                    var self = cur.filter(function (x) { return x.kind === 'self'; })[0];
                    var owner = t.as_user ? Number(t.as_user) : (self ? Number(self.user_id) : 0);
                    return cur.map(function (x) {
                        return Number(x.user_id) === owner ? Object.assign({}, x, { unread: Math.max(0, (Number(x.unread) || 0) - n) }) : x;
                    });
                });
                refreshIdentitiesSoon();
            }
            setActive(t);
        }
        function startWith(u) {
            // Writing as the inbox picked above (an agent / a shared inbox), or as yourself in "All inboxes".
            var acting = (asUser && asUser !== 'all') ? Number(asUser) : 0;
            var who = acting ? (identities || []).filter(function (x) { return Number(x.user_id) === acting; })[0] : null;
            if (who && who.kind === 'self') { acting = 0; who = null; }
            // Reuse an existing conversation with this member (in that same inbox) when there is one.
            var existing = th.items.filter(function (t) {
                return Number(t.as_user || 0) === acting
                    && (t.others || []).some(function (o) { return String(o.user_id) === String(u.user_id); });
            })[0];
            setActive(existing || {
                id: 0,
                as_user: acting,
                as_name: who ? who.display_name : null,
                as_avatar: who ? who.avatar_url : null,
                as_can_send: who ? !!who.can_send : true,
                others: [{ user_id: u.user_id, display_name: u.display_name, avatar_url: u.avatar_url }],
            });
            setMq('');
        }

        function patchThread(key, patch) {
            setTh(function (cur) {
                return { loading: cur.loading, err: cur.err, items: cur.items.map(function (t) {
                    return rowKey(t) === key ? Object.assign({}, t, patch) : t;
                }) };
            });
        }
        function dropThread(key) {
            setTh(function (cur) {
                return { loading: cur.loading, err: cur.err, items: cur.items.filter(function (t) { return rowKey(t) !== key; }) };
            });
        }
        function actStar(t) {
            var next = !t.starred;
            patchThread(rowKey(t), { starred: next });
            if (box === 'starred' && !next) { dropThread(rowKey(t)); }
            apiFetch({ url: emRoot + '/chat/threads/' + t.id + '/star' + asQ(t), method: 'POST', data: { starred: next ? '1' : '0' } }).catch(function () {});
        }
        function actToggleRead(t) {
            if (t.unread > 0) {
                patchThread(rowKey(t), { unread: 0 });
                restPost('threads/' + t.id + '/read' + asQ(t)).catch(function () {});
            } else {
                patchThread(rowKey(t), { unread: 1 });
                apiFetch({ url: emRoot + '/chat/threads/' + t.id + '/unread' + asQ(t), method: 'POST' }).catch(function () {});
            }
        }
        function actDelete(t) {
            window.gendConfirm('Delete this conversation? (It stays for the other participants.)', { danger: true, ok: 'Delete' }).then(function (ok) {
                if (!ok) return;
                dropThread(rowKey(t));
                apiFetch({ url: emRoot + '/chat/threads/' + t.id + '/delete' + asQ(t), method: 'POST' }).catch(function () {});
            });
        }
        function applyBulk() {
            var keys = Object.keys(sel).filter(function (k) { return sel[k]; });
            if (!keys.length || !bulk) { return; }
            if (bulk === 'delete') {
                window.gendConfirm('Delete ' + keys.length + ' conversation' + (keys.length === 1 ? '' : 's') + '? They stay for the other participants.', { danger: true, ok: 'Delete' })
                    .then(function (ok) { if (ok) { runBulk(keys, bulk); } });
                return;
            }
            runBulk(keys, bulk);
        }
        function runBulk(keys, bulk) {
            keys.forEach(function (key) {
                var t = th.items.filter(function (x) { return rowKey(x) === key; })[0];
                if (!t) return;
                var id = t.id, q = asQ(t);
                if (bulk === 'read')   { patchThread(key, { unread: 0 }); restPost('threads/' + id + '/read' + q).catch(function () {}); }
                if (bulk === 'unread') { patchThread(key, { unread: 1 }); apiFetch({ url: emRoot + '/chat/threads/' + id + '/unread' + q, method: 'POST' }).catch(function () {}); }
                if (bulk === 'star')   { patchThread(key, { starred: true });  apiFetch({ url: emRoot + '/chat/threads/' + id + '/star' + q, method: 'POST', data: { starred: '1' } }).catch(function () {}); }
                if (bulk === 'unstar') { patchThread(key, { starred: false }); apiFetch({ url: emRoot + '/chat/threads/' + id + '/star' + q, method: 'POST', data: { starred: '0' } }).catch(function () {}); }
                if (bulk === 'delete') { dropThread(key); apiFetch({ url: emRoot + '/chat/threads/' + id + '/delete' + q, method: 'POST' }).catch(function () {}); }
            });
            setSel({});
            setBulk('');
        }

        var needle = filter.trim().toLowerCase();
        function kindOf(t) { return t.is_group ? 'projects' : (t.is_agent ? 'agents' : 'members'); }
        var kindUnread = { members: 0, agents: 0, projects: 0 };
        th.items.forEach(function (t) { if (t.unread > 0 && !t.is_group) kindUnread[kindOf(t)] += 1; });
        projs.items.forEach(function (p) { if (p.thread && p.thread.unread > 0) kindUnread.projects += 1; });
        apps.forEach(function (a) { if (a.unread > 0) kindUnread.projects += 1; });
        var kindUnreadKey = kindUnread.members + ',' + kindUnread.projects + ',' + kindUnread.agents;
        useEffect(function () { if (props.onKindUnread) { props.onKindUnread(kindUnread); } }, [kindUnreadKey]);
        var shown = th.items.filter(function (t) {
            if (kindOf(t) !== kind) return false;
            var nd = kind === 'agents' ? kq.agents.trim().toLowerCase() : needle;
            if (!nd) return true;
            if (kind === 'agents') {
                var ag = (t.others && t.others[0]) || {};
                return ((ag.display_name || '') + ' ' + (t.last_message_excerpt || '')).toLowerCase().indexOf(nd) !== -1;
            }
            var other = (t.others && t.others[0]) || {};
            var hay = ((other.display_name || '') + ' ' + (t.subject || '') + ' ' + (t.last_message_excerpt || '')).toLowerCase();
            return hay.indexOf(needle) !== -1;
        });
        var allSelected = shown.length > 0 && shown.every(function (t) { return sel[rowKey(t)]; });
        var anySelected = shown.some(function (t) { return sel[rowKey(t)]; });
        function toggleAll() {
            var next = {};
            if (!allSelected) { shown.forEach(function (t) { next[rowKey(t)] = true; }); }
            setSel(next);
        }
        function fmtDate(iso) {
            if (!iso) return '';
            var d = new Date(iso);
            if (isNaN(d.getTime())) return '';
            return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase()
                + ' AT ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
        }

        var TABS = [
            ['inbox',   '✉️', 'Inbox'],
            ['starred', '⭐', 'Starred'],
            ['sent',    '📤', 'Sent'],
            ['compose', '📝', 'Compose'],
            ['notices', '🔔', 'Notices'],
            ['search',  '🔍', 'Search'],
        ];
        function onTab(k) {
            if (k === 'compose') {
                if (searchRef.current) { searchRef.current.focus(); }
                return;
            }
            if (k === 'search') { setShowFilter(!showFilter); return; }
            setBox(k);
        }

        var MBOX = [
            ['inbox',   'All'],
            ['starred', 'Starred'],
            ['sent',    'Sent'],
            ['notices', 'Notices'],
        ];
        var unreadTotal = kindUnread.members + kindUnread.agents + kindUnread.projects;
        var KINDS = [['members', 'Members'], ['projects', 'Apps'], ['agents', 'Agents']];
        function openProject(p) {
            if (p.thread && p.thread.unread > 0) {
                setProjs(function (cur) { return { loading: cur.loading, items: cur.items.map(function (x) {
                    return x.project_id === p.project_id && x.thread ? Object.assign({}, x, { thread: Object.assign({}, x.thread, { unread: 0 }) }) : x;
                }) }; });
            }
            setActive(p.thread ? Object.assign({}, p.thread, { is_group: true, project_id: p.project_id, project_title: p.title, project_avatar: p.avatar })
                : { id: 0, is_group: true, project_id: p.project_id, project_title: p.title, project_avatar: p.avatar, others: [] });
        }
        // Hub list for the Apps filter: every app (group) plus the groups of the member's project workspaces.
        var hubMap = {}, hubs = [];
        apps.forEach(function (a) {
            hubMap[a.group_id] = { group_id: a.group_id, name: a.name, avatar: a.avatar, unread: Number(a.unread) || 0, channels: (a.channels || []).length, projects: 0 };
            hubs.push(hubMap[a.group_id]);
        });
        projs.items.forEach(function (p) {
            if (!p.group_id) return;
            if (!hubMap[p.group_id]) { hubMap[p.group_id] = { group_id: p.group_id, name: p.group_name || ('Hub ' + p.group_id), avatar: '', unread: 0, channels: 0, projects: 0 }; hubs.push(hubMap[p.group_id]); }
            hubMap[p.group_id].projects += 1;
            if (p.thread && p.thread.unread > 0) hubMap[p.group_id].unread += p.thread.unread;
        });
        hubs.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
        var hubOn = hubSel && hubMap[hubSel] ? String(hubSel) : '';
        var pneedle = kq.projects.trim().toLowerCase();
        var projShown = projs.items.filter(function (p) {
            if (hubOn && String(p.group_id) !== hubOn) return false;
            return !pneedle || ((p.title || '') + ' ' + (p.group_name || '')).toLowerCase().indexOf(pneedle) !== -1;
        });
        var appIds = {};
        apps.forEach(function (a) { appIds[a.group_id] = true; });
        var appsShown = apps.filter(function (a) {
            if (hubOn && String(a.group_id) !== hubOn) return false;
            if (!pneedle) return true;
            var hay = (a.name + ' ' + a.channels.map(function (c) { return c.name; }).join(' ')).toLowerCase();
            return hay.indexOf(pneedle) !== -1 || projShown.some(function (p) { return p.group_id === a.group_id; });
        });
        var otherWs = projShown.filter(function (p) { return !appIds[p.group_id]; });
        function renderProject(p, i) {
            var t = p.thread;
            var isActive = !!(active && active.is_group && active.project_id === p.project_id);
            var unread = t && t.unread > 0 ? t.unread : 0;
            var prev = t ? emDecode(t.last_message_excerpt) : '';
            return html`
              <div key=${'p' + p.project_id} style=${{ '--em-i': Math.min(i, 12) }}
                class=${'em-msgr-conv em-msgr-conv--project' + (unread ? ' is-unread' : '') + (isActive ? ' is-active' : '')}>
                <button type="button" class="em-msgr-conv-main" onClick=${function () { openProject(p); }}>
                  <span class="em-msgr-ava-wrap">
                    ${p.avatar ? html`<img class="em-msgr-ava em-msgr-ava--sq" src=${p.avatar} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--sq em-msgr-ava--blank">${(p.title || '?').charAt(0)}</span>`}
                    ${unread > 0 && html`<span class="em-msgr-dot"></span>`}
                  </span>
                  <span class="em-msgr-conv-txt">
                    <span class="em-msgr-conv-top">
                      <span class="em-msgr-conv-name">${p.title}</span>
                      <span class="em-msgr-conv-time">${t ? emShortDate(t.last_at) : ''}</span>
                    </span>
                    <span class="em-msgr-conv-bot">
                      <span class="em-msgr-conv-prev">${prev || ((p.group_name ? p.group_name + ' · ' : '') + p.members + ' member' + (p.members === 1 ? '' : 's') + (t ? '' : ' · start the chat'))}</span>
                      ${unread > 0 && html`<span class="em-msgr-badge">${unread}</span>`}
                    </span>
                  </span>
                </button>
              </div>`;
        }

        function openChannel(a, c) {
            setApps(function (cur) { return cur.map(function (x) {
                if (x.group_id !== a.group_id) return x;
                var chs = x.channels.map(function (y) { return y.id === c.id ? Object.assign({}, y, { unread: 0 }) : y; });
                return Object.assign({}, x, { channels: chs, unread: chs.reduce(function (n, y) { return n + (y.unread || 0); }, 0) });
            }); });
            setActive({ gchat: true, group_id: a.group_id, channel_id: c.id, title: a.name, avatar: a.avatar, url: a.url });
        }
        function renderApp(a, i) {
            var shut = openApps[a.group_id] === false;
            var ws = projShown.filter(function (p) { return p.group_id === a.group_id; });
            return html`
              <div key=${'a' + a.group_id} class="em-msgr-app" style=${{ '--em-i': Math.min(i, 12) }}>
                <button type="button" class=${'em-msgr-app-head' + (a.unread ? ' is-unread' : '')}
                  aria-expanded=${shut ? 'false' : 'true'}
                  onClick=${function () { setOpenApps(function (cur) { var n = Object.assign({}, cur); n[a.group_id] = shut; return n; }); }}>
                  ${a.avatar ? html`<img class="em-msgr-ava em-msgr-ava--sq" src=${a.avatar} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--sq em-msgr-ava--blank">${(a.name || '?').charAt(0)}</span>`}
                  <span class="em-msgr-conv-name">${a.name}</span>
                  ${a.unread > 0 && html`<span class="em-msgr-badge">${a.unread}</span>`}
                  <span class="em-msgr-app-caret" aria-hidden="true">${shut ? '▸' : '▾'}</span>
                </button>
                ${!shut && html`
                  <div class="em-msgr-app-body">
                    ${a.channels.map(function (c) {
                      var on = !!(active && active.gchat && active.channel_id === c.id);
                      return html`<button type="button" key=${'c' + c.id}
                        class=${'em-msgr-chan' + (c.unread ? ' is-unread' : '') + (on ? ' is-active' : '')}
                        onClick=${function () { openChannel(a, c); }}>
                        <span class="em-msgr-chan-hash">#</span><span class="em-msgr-chan-name">${c.name}</span>
                        ${c.unread > 0 && !on ? html`<span class="em-msgr-badge">${c.unread}</span>` : null}
                      </button>`;
                    })}
                    ${ws.map(renderProject)}
                  </div>`}
              </div>`;
        }

        function renderConv(t, i) {
            var other = (t.others && t.others[0]) || {};
            var isActive = !!(active && active.id && active.id === t.id && Number(active.as_user || 0) === Number(t.as_user || 0));
            var excerpt = emDecode(t.last_message_excerpt);
            var subj = emDecode(t.subject);
            return html`
              <div key=${rowKey(t)} style=${{ '--em-i': Math.min(i, 12) }}
                class=${'em-msgr-conv' + (t.unread > 0 ? ' is-unread' : '') + (isActive ? ' is-active' : '')}>
                <button type="button" class="em-msgr-conv-main"
                  onMouseDown=${function () { if (!t.as_user && window.emChatPrefetchThread) { window.emChatPrefetchThread(t.id); } }}
                  onClick=${function () { openHere(t); }}>
                  <span class="em-msgr-ava-wrap">
                    <img class="em-msgr-ava" src=${other.avatar_url || ''} alt="" />
                    ${t.unread > 0 && html`<span class="em-msgr-dot"></span>`}
                  </span>
                  <span class="em-msgr-conv-txt">
                    <span class="em-msgr-conv-top">
                      <span class="em-msgr-conv-name">${other.display_name || '(unknown)'}</span>
                      <span class="em-msgr-conv-time">${emShortDate(t.last_at)}</span>
                    </span>
                    <span class="em-msgr-conv-bot">
                      <span class="em-msgr-conv-prev">${excerpt || subj || 'No messages yet'}</span>
                      ${t.unread > 0 && html`<span class="em-msgr-badge">${t.unread}</span>`}
                    </span>
                    ${asUser === 'all' && t.as_user ? html`
                      <span class="em-chat-dm-via" title=${'In ' + (t.as_name || 'this') + '’s inbox'}>
                        ${t.as_avatar ? html`<img src=${t.as_avatar} alt="" />` : null}
                        <span>${t.as_name || ''}</span>
                      </span>` : null}
                  </span>
                </button>
                <span class="em-msgr-conv-acts">
                  <button type="button" class=${'em-msgr-act' + (t.starred ? ' is-on' : '')} title=${t.starred ? 'Unstar' : 'Star'}
                    onClick=${function () { actStar(t); }}>${t.starred ? '★' : '☆'}</button>
                  <button type="button" class="em-msgr-act" title=${t.unread > 0 ? 'Mark read' : 'Mark unread'}
                    onClick=${function () { actToggleRead(t); }}>${t.unread > 0 ? '✓' : '●'}</button>
                  <button type="button" class="em-msgr-act em-msgr-act--del" title="Delete"
                    onClick=${function () { if (isActive) { setActive(null); } actDelete(t); }}>🗑</button>
                </span>
              </div>`;
        }

        // 2026-11-23 restyle: on desktop the inbox picker sits in the panel header ("All inboxes" pill).
        var idPicker = kind !== 'projects' && identities && identities.length > 1
            ? html`<${ChatIdentityPicker} items=${identities} value=${asUser} onChange=${function (v) { setActive(null); setAsUser(v); }} />`
            : (kind === 'projects' && hubs.length > 0
                ? html`<${HubPicker} items=${hubs} value=${hubOn} onChange=${setHubSel} />`
                : null);
        var idInHeader = !!(idPicker && hdSlot && createPortal && window.innerWidth >= 720);
        return html`
          <div class=${'em-msgr' + (active ? ' has-active' : '')}>
            ${idInHeader && createPortal(idPicker, hdSlot)}
            <aside class="em-msgr-side">
              ${!idInHeader && idPicker}
              ${!props.kind && html`<div class="em-msgr-kinds" role="tablist" aria-label="Conversation type">
                ${KINDS.map(function (k) {
                  var n = kindUnread[k[0]];
                  return html`<button type="button" key=${k[0]} role="tab" aria-selected=${kind === k[0] ? 'true' : 'false'}
                    class=${'em-msgr-kind' + (kind === k[0] ? ' is-active' : '')}
                    onClick=${function () { setKind(k[0]); if (k[0] === 'projects') { loadProjects(); } }}>${k[1]}${n > 0 ? html`<span class="em-msgr-badge">${n}</span>` : null}</button>`;
                })}
              </div>`}
              <div class="em-msgr-scroll">
              <div class="em-msgr-side-head em-msgr-side-head--search">
              ${kind === 'members' && html`              <div class="em-msgr-search">
                <span class="em-msgr-search-ico">${emIco('search')}</span>
                <input ref=${searchRef} type="search" placeholder="Search or start a new chat…"
                  value=${mq} onInput=${function (e) { setMq(e.target.value); }} />
                ${mq && html`
                  <div class="em-msgr-results" role="listbox">
                    ${mRes.loading && html`<div class="em-msgr-empty-sm">Searching…</div>`}
                    ${!mRes.loading && mRes.items.length === 0 && html`<div class="em-msgr-empty-sm">No members match "${mq}".</div>`}
                    ${mRes.items.map(function (u) {
                      return html`
                        <button type="button" key=${u.user_id} class="em-msgr-result" onClick=${function () { startWith(u); }}>
                          <img class="em-msgr-ava" src=${u.avatar_url} alt="" />
                          <span class="em-msgr-conv-txt">
                            <span class="em-msgr-conv-name">${u.display_name}</span>
                            <span class="em-msgr-conv-prev">@${u.username || ''}</span>
                          </span>
                          <span class="em-msgr-go" aria-hidden="true">→</span>
                        </button>`;
                    })}
                  </div>
                `}
              </div>`}
              ${kind !== 'members' && html`
                <div class="em-msgr-search">
                  <span class="em-msgr-search-ico">${emIco('search')}</span>
                  <input type="search" placeholder=${kind === 'projects' ? 'Search apps, channels and workspaces…' : 'Search agent conversations…'}
                    value=${kq[kind] || ''} onInput=${function (e) { var v = e.target.value; setKq(function (cur) { var n2 = Object.assign({}, cur); n2[kind] = v; return n2; }); }} />
                </div>
              `}
                ${kind === 'members' && html`<button type="button" class="em-msgr-invite" onClick=${function () { props.onInvite && props.onInvite(); }}>＋ Invite</button>`}
              </div>
              ${kind !== 'projects' && html`<div class="em-msgr-pills" role="tablist" aria-label="Conversation filter">
                ${MBOX.map(function (v) {
                  return html`<button type="button" key=${v[0]} role="tab" aria-selected=${box === v[0] ? 'true' : 'false'}
                    class=${'em-msgr-pill' + (box === v[0] ? ' is-active' : '')}
                    onClick=${function () { setBox(v[0]); }}>${v[1]}${v[0] === 'inbox' && (kindUnread[kind] || 0) > 0 ? html`<span class="em-msgr-badge">${kindUnread[kind]}</span>` : null}</button>`;
                })}
              </div>`}
              <div class="em-msgr-list">
                ${kind === 'projects' ? html`
                  ${projs.loading && projs.items.length === 0 && apps.length === 0 && html`<div class="em-msgr-empty-sm">Loading your apps…</div>`}
                  ${!projs.loading && appsShown.length === 0 && otherWs.length === 0 && html`<div class="em-msgr-empty-sm">${(projs.items.length || apps.length) ? (hubOn && !pneedle ? 'No group chats or projects in this hub yet.' : 'Nothing matches.') : 'You are not in any apps yet. Their chat channels and workspace chats appear here.'}</div>`}
                  ${appsShown.map(renderApp)}
                  ${otherWs.length > 0 && html`<div class="em-msgr-app-sep">Other workspaces</div>`}
                  ${otherWs.map(renderProject)}
                ` : box === 'notices' ? html`
                  ${notices === null && html`<div class="em-msgr-empty-sm">Loading notices…</div>`}
                  ${notices !== null && notices.length === 0 && html`<div class="em-msgr-empty-sm">No site notices.</div>`}
                  ${(notices || []).map(function (n) {
                    return html`
                      <div class="em-msgr-notice" key=${n.id}>
                        <span class="em-msgr-conv-name">${emDecode(n.subject)}${n.is_active ? ' · ACTIVE' : ''}</span>
                        <span class="em-msgr-notice-body">${emDecode(n.message)}</span>
                        <span class="em-msgr-conv-time">${String(n.date || '').slice(0, 10)}</span>
                      </div>`;
                  })}
                ` : html`
                  ${th.loading && th.items.length === 0 && html`<div class="em-msgr-empty-sm">Loading conversations…</div>`}
                  ${th.err && html`<div class="em-msgr-empty-sm em-chat-err">${th.err}</div>`}
                  ${!th.loading && !th.err && shown.length === 0 && html`
                    <div class="em-msgr-empty-sm">${box === 'starred' ? 'No starred conversations.' : (box === 'sent' ? 'Nothing sent yet.' : (kind === 'agents' ? 'No agent conversations yet.' : 'No conversations yet. Search above to start one.'))}</div>
                  `}
                  ${shown.map(renderConv)}
                `}
              </div>
              </div>
            </aside>
            <section class="em-msgr-main">
              ${active && active.gchat ? html`
                <${ChannelPane} key=${'gc-' + active.channel_id} group=${active.group_id} channel=${active.channel_id}
                  title=${active.title} avatar=${active.avatar} url=${active.url}
                  onBack=${function () { setActive(null); loadProjects(); }} />
              ` : active ? html`
                <${ChatBox}
                  key=${(active.as_user ? 'as' + active.as_user + '-' : '') + (active.id || (active.is_group ? ('proj-' + active.project_id) : ('new-' + ((active.others && active.others[0] && active.others[0].user_id) || ''))))}
                  thread=${active}
                  embedded=${true}
                  onBack=${function () { setActive(null); }}
                  onUpdate=${function (updated) { setActive(updated); loadThreads(box); loadProjects(); refreshIdentitiesSoon(); }} />
              ` : html`
                <div class="em-msgr-empty">
                  <div class="em-msgr-empty-orb">${emBubbleIco()}</div>
                  <h3>Your conversations</h3>
                  <p>Pick a conversation on the left, or search for a member to start a new one.</p>
                </div>
              `}
            </section>
          </div>`;
    }


    // Socials UI as a factory (2026-12-01): the chat widget uses the owner routes; group Marketing → Socials mounts the
    // same screens on bm/v1/groups/<id>/social/ (window.GendSocials.mount).
    function emMakeSocials(SOC_ROOT, SOC_OPTS) {
        SOC_OPTS = SOC_OPTS || {};
    // ── Socials tab (2026-12-01): Instagram + Facebook Page DMs and comments (blog-manager BM_Inbox) ──
    // Owners only for now (cfg.hasSocials). REST bm/v1/social-inbox/*; tokens never reach the browser.
    function socGet(path) { return apiFetch({ url: SOC_ROOT + path, method: 'GET' }); }
    function socPost(path, data) { return apiFetch({ url: SOC_ROOT + path, method: 'POST', data: data || {} }); }
    function socWho(c) { c = c || {}; return c.name || (c.handle ? '@' + c.handle : 'Someone'); }
    function socPlat(p) { return p === 'instagram' ? 'Instagram' : (p === 'facebook' ? 'Facebook' : p); }
    function SocPlatBadge(props) {
        return html`<span class=${'em-soc-plat is-' + (props.platform || 'x')} title=${socPlat(props.platform)} aria-label=${socPlat(props.platform)}>${emIco(props.platform === 'instagram' ? 'ig' : 'fb')}</span>`;
    }
    function socLeft(iso) {
        if (!iso) return '';
        var ms = new Date(iso).getTime() - Date.now();
        if (isNaN(ms) || ms <= 0) return '';
        var h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
        return h > 0 ? h + 'h ' + m + 'm' : m + 'm';
    }

    function SocialAccountPicker(props) {
        var openState = useState(false); var open = openState[0], setOpen = openState[1];
        var items = (props.items || []).filter(function (a) { return a.inbox_on; });
        var sel = props.value ? items.filter(function (a) { return String(a.id) === String(props.value); })[0] : null;
        var total = items.reduce(function (n, a) { return n + (Number(a.unread) || 0); }, 0);
        function pick(v) { props.onChange(v); setOpen(false); }
        useEffect(function () {
            if (!open) return;
            function onDoc(e) { if (!e.target.closest || !e.target.closest('.em-soc-pick')) setOpen(false); }
            function onKey(e) { if (e.key === 'Escape') setOpen(false); }
            document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey);
            return function () { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
        }, [open]);
        function face(a) {
            return html`<span class="em-soc-pick-face">${a.picture ? html`<img class="em-chat-idpick-face is-hub" src=${a.picture} alt="" loading="lazy" />` : html`<span class="em-chat-idpick-face is-hub is-letter">${String(a.name || '?').charAt(0)}</span>`}<${SocPlatBadge} platform=${a.platform} /></span>`;
        }
        return html`
          <div class=${'em-chat-idpick em-chat-hubpick em-soc-pick' + (open ? ' is-open' : '')}>
            <button type="button" class="em-chat-idpick-card" aria-haspopup="listbox" aria-expanded=${open ? 'true' : 'false'} onClick=${function () { setOpen(!open); }}>
              ${sel ? face(sel) : html`<span class="em-chat-idpick-face is-all" aria-hidden="true">${emIco('socials')}</span>`}
              <span class="em-chat-idpick-id">
                <span class="em-chat-idpick-name">${sel ? sel.name : 'All accounts'}</span>
                <span class="em-chat-idpick-sub">${sel ? socPlat(sel.platform) + ' messages and comments' : items.length + ' connected account' + (items.length === 1 ? '' : 's')}</span>
              </span>
              <span class="em-chat-idpick-caret" aria-hidden="true">${open ? '▴' : '▾'}</span>
            </button>
            ${open && html`
              <div class="em-chat-idpick-menu">
                <div class="em-chat-idpick-list" role="listbox" aria-label="Social accounts">
                  <button type="button" role="option" aria-selected=${!sel ? 'true' : 'false'} class=${'em-chat-idpick-item' + (!sel ? ' is-active' : '')} onClick=${function () { pick(''); }}>
                    <span class="em-chat-idpick-face is-all" aria-hidden="true">${emIco('socials')}</span>
                    <span class="em-chat-idpick-id"><span class="em-chat-idpick-name">All accounts</span><span class="em-chat-idpick-sub">Every inbox in one list</span></span>
                    ${total > 0 && html`<span class="em-chat-idpick-unread">${total}</span>`}
                  </button>
                  ${items.map(function (a) {
                    var on = sel && sel.id === a.id;
                    return html`
                      <button type="button" role="option" key=${a.id} aria-selected=${on ? 'true' : 'false'} class=${'em-chat-idpick-item' + (on ? ' is-active' : '')} onClick=${function () { pick(String(a.id)); }}>
                        ${face(a)}
                        <span class="em-chat-idpick-id"><span class="em-chat-idpick-name">${a.name}</span><span class="em-chat-idpick-sub">${socPlat(a.platform)}</span></span>
                        ${a.unread > 0 && html`<span class="em-chat-idpick-unread">${a.unread}</span>`}
                      </button>`;
                  })}
                  <button type="button" class="em-chat-idpick-item em-soc-pick-manage" onClick=${function () { setOpen(false); props.onManage(); }}>
                    <span class="em-chat-idpick-face is-all" aria-hidden="true">⚙</span>
                    <span class="em-chat-idpick-id"><span class="em-chat-idpick-name">Manage inboxes</span><span class="em-chat-idpick-sub">Turn accounts on or off, re-sync</span></span>
                  </button>
                </div>
              </div>`}
          </div>`;
    }

    function SocialsSetup(props) {
        var busyState = useState({}); var busy = busyState[0], setBusy = busyState[1];
        var msgState = useState({}); var msgs = msgState[0], setMsgs = msgState[1];
        function act(a, what) {
            setBusy(function (c) { var n = Object.assign({}, c); n[a.id] = what; return n; });
            setMsgs(function (c) { var n = Object.assign({}, c); delete n[a.id]; return n; });
            socPost('accounts/' + a.id + '/' + what).then(function (d) {
                var note = what === 'disable' ? 'Inbox turned off.' : ((d && typeof d.synced === 'number') ? 'Loaded ' + d.synced + ' message' + (d.synced === 1 ? '' : 's') + '.' : 'Done.');
                if (d && d.sync_error) note = 'Inbox on, but loading history failed: ' + d.sync_error;
                setMsgs(function (c) { var n = Object.assign({}, c); n[a.id] = { ok: !(d && d.sync_error), text: note }; return n; });
                props.onChanged();
            }).catch(function (e) {
                setMsgs(function (c) { var n = Object.assign({}, c); n[a.id] = { ok: false, text: cleanError(e) }; return n; });
            }).then(function () { setBusy(function (c) { var n = Object.assign({}, c); delete n[a.id]; return n; }); });
        }
        var list = props.accounts || [];
        return html`
          <div class="em-soc-setup">
            <div class="em-soc-setup-hero">
              <div class="em-msgr-empty-orb">${emIco('socials')}</div>
              <h3>Social inboxes</h3>
              <p>Turn on an account to see its direct messages and post comments here, reply to them, and get notified when new ones arrive.</p>
            </div>
            ${list.length === 0 && html`<div class="em-msgr-empty-sm">${SOC_OPTS.connectHint || 'No Facebook Page or Instagram account is connected yet. Connect one in Content Campaigns → Social.'}</div>`}
            <div class="em-soc-setup-list">
              ${list.map(function (a) {
                var b = busy[a.id], m = msgs[a.id];
                return html`
                  <div class="em-soc-setup-row" key=${a.id}>
                    <span class="em-soc-pick-face">${a.picture ? html`<img class="em-msgr-ava" src=${a.picture} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${String(a.name || '?').charAt(0)}</span>`}<${SocPlatBadge} platform=${a.platform} /></span>
                    <span class="em-soc-setup-id">
                      <b>${a.name}</b>
                      <small>${socPlat(a.platform)} · ${a.inbox_on ? 'Inbox on' : 'Inbox off'}</small>
                      ${m && html`<small class=${m.ok ? 'is-ok' : 'is-err'}>${m.text}</small>`}
                    </span>
                    <span class="em-soc-setup-acts">
                      ${a.inbox_on && html`<button type="button" class="em-soc-btn" disabled=${!!b} onClick=${function () { act(a, 'sync'); }}>${b === 'sync' ? 'Loading…' : 'Re-sync'}</button>`}
                      <button type="button" class=${'em-soc-btn' + (a.inbox_on ? '' : ' is-primary')} disabled=${!!b}
                        onClick=${function () { act(a, a.inbox_on ? 'disable' : 'enable'); }}>
                        ${b === 'enable' ? 'Turning on…' : (b === 'disable' ? 'Turning off…' : (a.inbox_on ? 'Turn off' : 'Turn on inbox'))}
                      </button>
                    </span>
                  </div>`;
              })}
            </div>
            ${props.canClose && html`<button type="button" class="em-soc-btn em-soc-setup-done" onClick=${props.onClose}>Back to messages</button>`}
          </div>`;
    }

    function SocialThreadPane(props) {
        var dState = useState({ loading: true, data: null, err: '' }); var d = dState[0], setD = dState[1];
        var textState = useState(''); var text = textState[0], setText = textState[1];
        var modeState = useState('reply'); var mode = modeState[0], setMode = modeState[1];
        var sendState = useState({ busy: false, err: '', note: '' }); var snd = sendState[0], setSnd = sendState[1];
        var listRef = useRef(null);
        function load(quiet) {
            if (!quiet) setD(function (c) { return { loading: true, data: c.data, err: '' }; });
            socGet('threads/' + props.id).then(function (t) { setD({ loading: false, data: t, err: '' }); if (props.onRead) props.onRead(t); })
                .catch(function (e) { setD({ loading: false, data: null, err: cleanError(e) }); });
        }
        useEffect(function () { setText(''); setMode('reply'); setSnd({ busy: false, err: '', note: '' }); load(false); }, [props.id]);
        useEffect(function () {
            var h = setInterval(function () { if (document.visibilityState === 'visible') load(true); }, 20000);
            return function () { clearInterval(h); };
        }, [props.id]);
        var nMsgs = d.data && d.data.messages ? d.data.messages.length : 0;
        useEffect(function () { var el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [nMsgs, props.id]);
        if (d.loading && !d.data) return html`<div class="em-msgr-empty-sm">Loading conversation…</div>`;
        if (d.err && !d.data) return html`<div class="em-msgr-empty-sm em-chat-err">${d.err}</div>`;
        var t = d.data, c = t.contact || {}, isDm = t.kind === 'dm';
        var left = isDm ? socLeft(t.window_ends) : '';
        var canSend = !isDm || !!left;
        function send() {
            var body = text.trim();
            if (!body || snd.busy || !canSend) return;
            setSnd({ busy: true, err: '', note: '' });
            socPost('threads/' + t.id + '/send', { text: body, mode: isDm ? 'reply' : mode }).then(function (r) {
                setText('');
                setSnd({ busy: false, err: '', note: (!isDm && mode === 'private') ? 'Private reply sent. It now shows as a DM conversation.' : '' });
                if (r && r.id) setD(function (cur) { var ms = cur.data.messages || []; if (ms.some(function (x) { return x.id === r.id; })) return cur; return { loading: false, err: '', data: Object.assign({}, cur.data, { messages: ms.concat([r]) }) }; });
                if (props.onChanged) props.onChanged();
            }).catch(function (e) { setSnd({ busy: false, err: cleanError(e), note: '' }); });
        }
        function setStatus(s) {
            socPost('threads/' + t.id + '/status', { status: s }).then(function () {
                setD(function (cur) { return { loading: false, err: '', data: Object.assign({}, cur.data, { status: s }) }; });
                if (props.onChanged) props.onChanged();
                if (s === 'done' && props.onBack) props.onBack();
            }).catch(function () {});
        }
        return html`
          <div class="em-soc-thread">
            <div class="em-soc-thread-head">
              <button type="button" class="em-gchat-back" aria-label="Back" onClick=${props.onBack}>‹</button>
              <span class="em-soc-pick-face">${c.avatar ? html`<img class="em-msgr-ava" src=${c.avatar} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${socWho(c).replace('@', '').charAt(0).toUpperCase()}</span>`}<${SocPlatBadge} platform=${t.account.platform} /></span>
              <span class="em-soc-thread-id">
                <b>${socWho(c)}</b>
                <small>${[c.handle && c.name ? '@' + c.handle : '', (isDm ? 'Direct message' : 'Comment') + ' · ' + t.account.name].filter(Boolean).join(' · ')}</small>
              </span>
              <span class="em-soc-thread-acts">
                <button type="button" class="em-soc-btn" onClick=${function () { socPost('threads/' + t.id + '/unread').then(function () { if (props.onChanged) props.onChanged(); if (props.onBack) props.onBack(); }).catch(function () {}); }}>Mark unread</button>
                <button type="button" class="em-soc-btn is-primary" onClick=${function () { setStatus(t.status === 'done' ? 'open' : 'done'); }}>${t.status === 'done' ? 'Reopen' : 'Done'}</button>
              </span>
            </div>
            <div class="em-soc-facts">
              ${c.follows_you === true && html`<span class="em-soc-chip is-good">Follows you</span>`}
              ${c.follows_you === false && html`<span class="em-soc-chip">Doesn't follow you</span>`}
              ${c.you_follow === true && html`<span class="em-soc-chip">You follow them</span>`}
              ${typeof c.follower_count === 'number' && html`<span class="em-soc-chip">${c.follower_count.toLocaleString()} followers</span>`}
              ${c.email && html`<span class="em-soc-chip is-good">${c.email}</span>`}
              ${isDm && html`<span class=${'em-soc-chip' + (left ? '' : ' is-warn')}>${left ? 'Reply window: ' + left + ' left' : 'Reply window closed'}</span>`}
            </div>
            ${t.post && html`
              <div class="em-soc-post">
                <span class="em-soc-post-lbl">On your post</span>
                <span class="em-soc-post-txt">${emDecode(t.post.excerpt || '(post)')}</span>
                ${t.post.url && html`<a class="em-soc-post-open" href=${t.post.url} target="_blank" rel="noopener noreferrer">View post ↗</a>`}
              </div>`}
            <div class="em-soc-msgs" ref=${listRef}>
              ${(t.messages || []).length === 0 && html`<div class="em-msgr-empty-sm">No messages stored yet.</div>`}
              ${(t.messages || []).map(function (m) {
                return html`
                  <div key=${m.id} class=${'em-soc-msg is-' + m.direction}>
                    ${!isDm && m.author && html`<span class="em-soc-msg-who">${m.direction === 'in' ? '@' + m.author : m.author}</span>`}
                    ${m.body && html`<span class="em-soc-msg-body">${m.body}</span>`}
                    ${(m.attachments || []).map(function (a, i) {
                      return a.url ? (a.type === 'image' ? html`<a key=${i} href=${a.url} target="_blank" rel="noopener noreferrer"><img class="em-soc-msg-img" src=${a.url} alt="Attachment" loading="lazy" /></a>`
                        : html`<a key=${i} class="em-soc-msg-file" href=${a.url} target="_blank" rel="noopener noreferrer">Attachment ↗</a>`) : null;
                    })}
                    <span class="em-soc-msg-time">${emShortDate(m.at)}${m.sent_by ? ' · ' + m.sent_by : ''}</span>
                  </div>`;
              })}
            </div>
            <div class="em-soc-compose">
              ${!isDm && html`
                <div class="em-msgr-pills em-soc-modes" role="tablist" aria-label="Reply type">
                  <button type="button" role="tab" aria-selected=${mode === 'reply' ? 'true' : 'false'} class=${'em-msgr-pill' + (mode === 'reply' ? ' is-active' : '')} onClick=${function () { setMode('reply'); }}>Public reply</button>
                  <button type="button" role="tab" aria-selected=${mode === 'private' ? 'true' : 'false'} class=${'em-msgr-pill' + (mode === 'private' ? ' is-active' : '')} onClick=${function () { setMode('private'); }}>Private DM</button>
                </div>`}
              ${!canSend && html`<p class="em-soc-note">Instagram and Facebook only allow replies within 24 hours of their last message. You can answer as soon as they write again.</p>`}
              ${snd.err && html`<p class="em-soc-note is-err">${snd.err}</p>`}
              ${snd.note && html`<p class="em-soc-note is-ok">${snd.note}</p>`}
              <div class="em-soc-compose-row">
                <textarea rows="2" maxLength="1000" disabled=${!canSend}
                  placeholder=${!canSend ? 'Reply window closed' : (isDm ? 'Write a reply…' : (mode === 'private' ? 'Send them a private message…' : 'Reply publicly under their comment…'))}
                  value=${text} onInput=${function (e) { setText(e.target.value); }}
                  onKeyDown=${function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}></textarea>
                <button type="button" class="em-soc-send" aria-label="Send" disabled=${!canSend || snd.busy || !text.trim()} onClick=${send}>${emIco('send')}</button>
              </div>
            </div>
          </div>`;
    }

    // ── Socials → Automations (2026-12-01, phase 2): "comment a word, get a DM" ──
    function socAutoBlank(defaults, accounts, preferred) {
        var d = JSON.parse(JSON.stringify(defaults || {}));
        var on = (accounts || []).filter(function (a) { return a.inbox_on; });
        // The account picked in the header, else Instagram (comment-to-DM is mostly an Instagram thing), else the first.
        var first = on.filter(function (a) { return preferred && String(a.id) === String(preferred); })[0]
            || on.filter(function (a) { return a.platform === 'instagram'; })[0] || on[0];
        return { id: 0, name: '', status: 'draft', account_id: first ? first.id : 0, keywords: [], scope: 'all', post_ids: [], flow: d, stats: null };
    }
    function SocAutoStat(props) {
        return html`<div class="em-soc-stat"><b>${props.n}</b><span>${props.label}</span></div>`;
    }
    function SocAutoPreview(props) {
        var a = props.a, f = a.flow || {};
        var kw = (a.keywords && a.keywords[0]) || 'GUIDE';
        var link = (f.deliver && f.deliver.link) || 'https://…';
        function fill(t) { return String(t || '').replace(/\{name\}/g, 'Maya').replace(/\{link\}/g, link); }
        var rows = [];
        rows.push(['them', 'Comment', kw.toUpperCase()]);
        if (f.public_replies && f.public_replies[0]) rows.push(['you', 'Public reply', fill(f.public_replies[0])]);
        // Email first (2026-12-09): the first DM asks for the email (consent added); the address waits for the follow check.
        var first = !!(f.email && f.email.on && f.email.first);
        rows.push(['you', 'DM', fill(f.opening) + (first && f.email.consent ? '\n\n' + fill(f.email.consent) : '')]);
        rows.push(['them', 'DM', first ? 'maya@example.com' : 'YES']);
        if (f.follow && f.follow.on) { rows.push(['you', 'DM · if not following', fill(f.follow.ask)]); rows.push(['them', 'DM', 'DONE']); }
        if (first) {
            if (f.email.thanks) rows.push(['you', 'DM', fill(f.email.thanks)]);
        } else if (f.email && f.email.on) {
            rows.push(['you', 'DM', fill(f.email.ask) + '\n\n' + fill(f.email.consent)]);
            rows.push(['them', 'DM', 'maya@example.com']);
            if (f.email.thanks) rows.push(['you', 'DM', fill(f.email.thanks)]);
        }
        rows.push(['you', 'DM', fill(f.deliver && f.deliver.text)]);
        return html`
          <div class="em-soc-prev" aria-label="Preview of the conversation">
            <div class="em-soc-prev-head">Preview</div>
            ${rows.map(function (r, i) {
              return html`<div key=${i} class=${'em-soc-prev-row is-' + r[0]}><span class="em-soc-prev-lbl">${r[1]}</span><span class="em-soc-prev-bub">${r[2]}</span></div>`;
            })}
          </div>`;
    }
    function SocAutoEditor(props) {
        var aState = useState(props.item); var a = aState[0], setA = aState[1];
        var kwState = useState((props.item.keywords || []).join(', ')); var kw = kwState[0], setKw = kwState[1];
        var prState = useState(((props.item.flow && props.item.flow.public_replies) || []).join('\n')); var pr = prState[0], setPr = prState[1];
        var busyState = useState(''); var busy = busyState[0], setBusy = busyState[1];
        var msgState = useState(null); var msg = msgState[0], setMsg = msgState[1];
        var postsState = useState({ loading: false, items: null, err: '' }); var posts = postsState[0], setPosts = postsState[1];
        var accs = (props.accounts || []).filter(function (x) { return x.inbox_on; });
        var acc = accs.filter(function (x) { return x.id === a.account_id; })[0];
        var isIg = acc && acc.platform === 'instagram';
        function setF(path, v) {
            setMsg(null);
            setA(function (cur) {
                var n = JSON.parse(JSON.stringify(cur)); var o = n.flow; var ks = path.split('.');
                for (var i = 0; i < ks.length - 1; i++) { o[ks[i]] = o[ks[i]] || {}; o = o[ks[i]]; }
                o[ks[ks.length - 1]] = v; return n;
            });
        }
        function set(k, v) { setMsg(null); setA(function (cur) { var n = Object.assign({}, cur); n[k] = v; return n; }); }
        function loadPosts() {
            if (!a.account_id) return;
            setPosts({ loading: true, items: null, err: '' });
            socGet('accounts/' + a.account_id + '/posts').then(function (d) { setPosts({ loading: false, items: (d && d.items) || [], err: '' }); })
                .catch(function (e) { setPosts({ loading: false, items: [], err: cleanError(e) }); });
        }
        useEffect(function () { if (a.scope === 'posts') loadPosts(); }, [a.scope, a.account_id]);
        function payload() {
            var p = JSON.parse(JSON.stringify(a));
            p.keywords = kw; p.flow.public_replies = pr.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
            return p;
        }
        var live = Object.assign({}, a, { keywords: kw.split(',').map(function (s) { return s.trim(); }).filter(Boolean),
            flow: Object.assign({}, a.flow, { public_replies: pr.split('\n').map(function (s) { return s.trim(); }).filter(Boolean) }) });
        function save(then) {
            setBusy('save'); setMsg(null);
            return socPost('automations' + (a.id ? '/' + a.id : ''), payload()).then(function (r) {
                setA(function (cur) { return Object.assign({}, cur, { id: r.id, status: r.status, stats: r.stats }); });
                setBusy(''); if (!then) setMsg({ ok: true, text: 'Saved.' }); props.onSaved(r); return r;
            }).catch(function (e) { setBusy(''); setMsg({ ok: false, text: cleanError(e) }); throw e; });
        }
        function toggle() {
            var on = a.status !== 'active';
            var go = on ? window.gendConfirm('When someone comments ' + (live.keywords.join(', ') || 'a trigger word') + (a.scope === 'posts' ? ' on the chosen posts' : ' on any post') + ', this will reply publicly and send them DMs automatically from ' + (acc ? acc.name : 'this account') + '. Turn it on?', { title: 'Turn on automation', ok: 'Turn on' }) : Promise.resolve(true);
            go.then(function (yes) {
                if (!yes) return;
                save(true).then(function (r) {
                    setBusy('status');
                    return socPost('automations/' + r.id + '/status', { status: on ? 'active' : 'paused' }).then(function (r2) {
                        setA(function (cur) { return Object.assign({}, cur, { status: r2.status }); });
                        setBusy(''); setMsg({ ok: true, text: on ? 'Automation is on.' : 'Automation paused.' }); props.onSaved(r2);
                    });
                }).catch(function (e) { setBusy(''); if (e) setMsg({ ok: false, text: cleanError(e) }); });
            });
        }
        function del() {
            window.gendConfirm('Delete this automation and its history?', { danger: true, ok: 'Delete' }).then(function (yes) {
                if (!yes) return;
                apiFetch({ url: SOC_ROOT + 'automations/' + a.id, method: 'DELETE' }).then(function () { props.onDeleted(a.id); }).catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
            });
        }
        var f = a.flow || {}, s = a.stats;
        var picked = {}; (a.post_ids || []).forEach(function (id) { picked[id] = 1; });
        return html`
          <div class="em-soc-auto-ed">
            <div class="em-soc-auto-head">
              <button type="button" class="em-gchat-back" aria-label="Back" onClick=${props.onBack}>‹</button>
              <input class="em-soc-auto-name" type="text" placeholder="Automation name (e.g. Free checklist)" value=${a.name} onInput=${function (e) { set('name', e.target.value); }} />
              <span class=${'em-soc-chip' + (a.status === 'active' ? ' is-good' : '')}>${a.status === 'active' ? 'On' : (a.status === 'paused' ? 'Paused' : 'Draft')}</span>
            </div>
            ${s && html`<div class="em-soc-stats">
              <${SocAutoStat} n=${s.matched} label="Comments matched" /><${SocAutoStat} n=${s.dms} label="DMs sent" /><${SocAutoStat} n=${s.replied} label="Replied" />
              ${f.follow && f.follow.on && html`<${SocAutoStat} n=${s.follow} label="Following" />`}
              ${f.email && f.email.on && html`<${SocAutoStat} n=${s.emails} label="Emails" />`}
              <${SocAutoStat} n=${s.delivered} label="Link sent" />
            </div>`}
            <div class="em-soc-auto-body">
              <div class="em-soc-auto-form">
                <section class="em-soc-sec">
                  <h4>1. Account</h4>
                  <div class="em-soc-choices">
                    ${accs.map(function (x) {
                      return html`<button type="button" key=${x.id} class=${'em-soc-choice' + (a.account_id === x.id ? ' is-on' : '')} onClick=${function () { set('account_id', x.id); set('post_ids', []); }}>
                        <span class="em-soc-pick-face">${x.picture ? html`<img class="em-msgr-ava" src=${x.picture} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${String(x.name).charAt(0)}</span>`}<${SocPlatBadge} platform=${x.platform} /></span>
                        <span class="em-soc-choice-id"><span>${x.name}</span><small>${x.platform === 'facebook' ? 'Facebook Page' : socPlat(x.platform)}</small></span></button>`;
                    })}
                  </div>
                </section>
                <section class="em-soc-sec">
                  <h4>2. Trigger words</h4>
                  <p class="em-soc-hint">When a comment contains one of these words. Separate with commas. Capitals, accents and punctuation don't matter.</p>
                  <input type="text" class="em-soc-in" placeholder="guide, checklist" value=${kw} onInput=${function (e) { setMsg(null); setKw(e.target.value); }} />
                </section>
                <section class="em-soc-sec">
                  <h4>3. Which posts</h4>
                  <div class="em-msgr-pills">
                    <button type="button" class=${'em-msgr-pill' + (a.scope !== 'posts' ? ' is-active' : '')} onClick=${function () { set('scope', 'all'); }}>All posts</button>
                    <button type="button" class=${'em-msgr-pill' + (a.scope === 'posts' ? ' is-active' : '')} onClick=${function () { set('scope', 'posts'); }}>Specific posts</button>
                  </div>
                  ${a.scope === 'posts' && html`<div class="em-soc-posts">
                    ${posts.loading && html`<div class="em-msgr-empty-sm">Loading posts…</div>`}
                    ${posts.err && html`<div class="em-msgr-empty-sm em-chat-err">${posts.err}</div>`}
                    ${posts.items && posts.items.length === 0 && !posts.err && html`<div class="em-msgr-empty-sm">No posts found on this account.</div>`}
                    ${(posts.items || []).map(function (p) {
                      var on = !!picked[p.id];
                      return html`<button type="button" key=${p.id} class=${'em-soc-post-pick' + (on ? ' is-on' : '')} aria-pressed=${on ? 'true' : 'false'}
                        onClick=${function () { set('post_ids', on ? a.post_ids.filter(function (x) { return x !== p.id; }) : (a.post_ids || []).concat([p.id])); }}>
                        ${p.image ? html`<img src=${p.image} alt="" loading="lazy" />` : html`<span class="em-soc-post-noimg">Text post</span>`}
                        <span class="em-soc-post-cap">${p.caption || '(no caption)'}</span>
                        ${on && html`<span class="em-soc-post-tick">✓</span>`}
                      </button>`;
                    })}
                  </div>`}
                </section>
                <section class="em-soc-sec">
                  <h4>4. Public reply under the comment</h4>
                  <p class="em-soc-hint">One per line. A different one is picked each time so replies don't look copied.</p>
                  <textarea class="em-soc-in" rows="3" value=${pr} onInput=${function (e) { setMsg(null); setPr(e.target.value); }}></textarea>
                </section>
                <section class="em-soc-sec">
                  <h4>5. First DM</h4>
                  <p class="em-soc-hint">Sent privately to the commenter. Ask them to reply, since Instagram only lets you keep messaging once they answer. ${'{name}'} = their first name.</p>
                  <textarea class="em-soc-in" rows="3" value=${f.opening} onInput=${function (e) { setF('opening', e.target.value); }}></textarea>
                </section>
                ${isIg && html`<section class="em-soc-sec">
                  <label class="em-soc-switch"><input type="checkbox" checked=${!!(f.follow && f.follow.on)} onChange=${function (e) { setF('follow.on', e.target.checked); }} /><span></span><b>Only send to followers</b></label>
                  <p class="em-soc-hint">If they don't follow you yet, ask them to follow and reply DONE. We check again when they reply.</p>
                  ${f.follow && f.follow.on && html`<textarea class="em-soc-in" rows="2" value=${f.follow.ask} onInput=${function (e) { setF('follow.ask', e.target.value); }}></textarea>`}
                </section>`}
                <section class="em-soc-sec">
                  <label class="em-soc-switch"><input type="checkbox" checked=${!!(f.email && f.email.on)} onChange=${function (e) { setF('email.on', e.target.checked); }} /><span></span><b>Ask for their email</b></label>
                  <p class="em-soc-hint">Valid addresses join the list you pick, which starts that list's email sequence. The consent sentence is saved with each address.</p>
                  ${f.email && f.email.on && html`
                    <label class="em-soc-switch"><input type="checkbox" checked=${!!f.email.first} onChange=${function (e) { setF('email.first', e.target.checked); }} /><span></span><b>Ask in the first DM</b></label>
                    <p class="em-soc-hint">Your first DM asks for their email, and the consent sentence is added to it. ${isIg && f.follow && f.follow.on ? "If they don't follow you yet, we keep the address until they do, then add it to the list. " : ''}Write the first DM above as the question.</p>
                    <label class="em-soc-lbl">Email list</label>
                    <select class="em-soc-in" value=${String(f.email.list_id || '')} onChange=${function (e) { setF('email.list_id', Number(e.target.value) || 0); }}>
                      <option value="">Choose a list…</option>
                      ${(props.lists || []).map(function (l) { return html`<option key=${l.id} value=${String(l.id)}>${l.name}${typeof l.count === 'number' ? ' (' + l.count + ')' : ''}</option>`; })}
                    </select>
                    <label class="em-soc-lbl">${f.email.first ? 'Question, if their first reply has no email' : 'Question'}</label>
                    <textarea class="em-soc-in" rows="2" value=${f.email.ask} onInput=${function (e) { setF('email.ask', e.target.value); }}></textarea>
                    <label class="em-soc-lbl">Consent sentence (sent with the question)</label>
                    <textarea class="em-soc-in" rows="2" value=${f.email.consent} onInput=${function (e) { setF('email.consent', e.target.value); }}></textarea>
                    <label class="em-soc-lbl">If it isn't an email</label>
                    <input type="text" class="em-soc-in" value=${f.email.invalid} onInput=${function (e) { setF('email.invalid', e.target.value); }} />
                    <label class="em-soc-lbl">Thank-you</label>
                    <input type="text" class="em-soc-in" value=${f.email.thanks} onInput=${function (e) { setF('email.thanks', e.target.value); }} />`}
                </section>
                <section class="em-soc-sec">
                  <h4>${(isIg ? 7 : 6) + '. What you send them'}</h4>
                  <p class="em-soc-hint">${'{link}'} is replaced by the link below. Links to gend.me get tracking and your referral code added.</p>
                  <textarea class="em-soc-in" rows="2" value=${f.deliver && f.deliver.text} onInput=${function (e) { setF('deliver.text', e.target.value); }}></textarea>
                  <input type="url" class="em-soc-in" placeholder="https://gend.me/…" value=${(f.deliver && f.deliver.link) || ''} onInput=${function (e) { setF('deliver.link', e.target.value); }} />
                </section>
              </div>
              <${SocAutoPreview} a=${live} />
            </div>
            <div class="em-soc-auto-foot">
              ${msg && html`<span class=${'em-soc-note ' + (msg.ok ? 'is-ok' : 'is-err')}>${msg.text}</span>`}
              ${a.id ? html`<button type="button" class="em-soc-btn em-soc-btn--ghost" onClick=${del}>Delete</button>` : null}
              <button type="button" class="em-soc-btn" disabled=${!!busy} onClick=${function () { save(false).catch(function () {}); }}>${busy === 'save' ? 'Saving…' : 'Save'}</button>
              <button type="button" class="em-soc-btn is-primary" disabled=${!!busy} onClick=${toggle}>${a.status === 'active' ? 'Pause' : 'Save and turn on'}</button>
            </div>
          </div>`;
    }
    function SocAutomationsView(props) {
        var dState = useState({ loading: true, items: [], defaults: null, lists: [], err: '' }); var d = dState[0], setD = dState[1];
        var editState = useState(null); var edit = editState[0], setEditRaw = editState[1];
        var ekState = useState(0); var editKey = ekState[0], setEditKey = ekState[1];
        function openEdit(x) { setEditKey(Date.now()); setEditRaw(x); }
        function setEdit(x) { setEditRaw(x); }
        function load() {
            socGet('automations').then(function (r) { setD({ loading: false, items: r.items || [], defaults: r.defaults, lists: r.lists || [], err: '' }); })
                .catch(function (e) { setD({ loading: false, items: [], defaults: null, lists: [], err: cleanError(e) }); });
        }
        useEffect(function () { load(); }, []);
        var acct = props.account;
        var shown = d.items.filter(function (x) { return !acct || String(x.account_id) === String(acct); });
        return html`
          <div class=${'em-msgr em-msgr--socials' + (edit ? ' has-active' : '')}>
            <aside class="em-msgr-side">
              ${props.switcher}
              <div class="em-msgr-scroll">
                <div class="em-msgr-side-head"><button type="button" class="em-soc-btn is-primary em-soc-new" disabled=${!d.defaults}
                  onClick=${function () { openEdit(socAutoBlank(d.defaults, props.accounts, props.account)); }}>＋ New automation</button></div>
                <div class="em-msgr-list">
                  ${d.loading && html`<div class="em-msgr-empty-sm">Loading automations…</div>`}
                  ${d.err && html`<div class="em-msgr-empty-sm em-chat-err">${d.err}</div>`}
                  ${!d.loading && !d.err && shown.length === 0 && html`<div class="em-msgr-empty-sm">No automations yet. Create one to DM everyone who comments a word like GUIDE.</div>`}
                  ${shown.map(function (x) {
                    var on = edit && edit.id === x.id;
                    return html`
                      <button type="button" key=${x.id} class=${'em-soc-auto-card' + (on ? ' is-active' : '')} onClick=${function () { openEdit(x); }}>
                        <span class="em-soc-auto-card-top">
                          ${x.account && html`<${SocPlatBadge} platform=${x.account.platform} />`}
                          <b>${x.name}</b>
                          <span class=${'em-soc-chip' + (x.status === 'active' ? ' is-good' : '')}>${x.status === 'active' ? 'On' : (x.status === 'paused' ? 'Paused' : 'Draft')}</span>
                        </span>
                        <span class="em-soc-auto-kw">${x.keywords.map(function (k) { return html`<span key=${k} class="em-soc-kind">${k}</span>`; })}</span>
                        <span class="em-soc-auto-sum">${x.account ? (x.account.name + ' · ' + (x.account.platform === 'facebook' ? 'Facebook Page' : socPlat(x.account.platform)) + ' · ') : ''}${x.stats.matched} matched · ${x.stats.dms} DMs · ${x.stats.emails} emails · ${x.stats.delivered} links sent</span>
                      </button>`;
                  })}
                </div>
              </div>
            </aside>
            <section class="em-msgr-main">
              ${edit ? html`<${SocAutoEditor} key=${'auto-' + editKey} item=${edit} accounts=${props.accounts} lists=${d.lists}
                  onBack=${function () { setEdit(null); }}
                  onSaved=${function (r) { load(); if (r && r.id) setEdit(r); }}
                  onDeleted=${function () { setEdit(null); load(); }} />`
                : html`<div class="em-msgr-empty">
                  <div class="em-msgr-empty-orb">${emIco('socials')}</div>
                  <h3>Comment-to-DM automations</h3>
                  <p>Someone comments a word like GUIDE, you reply under their comment and send them a DM. You can check they follow you, ask for their email, then send the link.</p>
                </div>`}
            </section>
          </div>`;
    }

    // ── Socials → Audiences (2026-12-01, phase 3): lists of people per account + broadcasts ──
    function socAudBlank(accounts, preferred) {
        var on = (accounts || []).filter(function (a) { return a.inbox_on; });
        var first = on.filter(function (a) { return preferred && String(a.id) === String(preferred); })[0]
            || on.filter(function (a) { return a.platform === 'instagram'; })[0] || on[0];
        return { id: 0, name: '', auto: true, account_id: first ? first.id : 0, count: 0, reachable: 0,
            rules: { activity: 'any', post_ids: [], automation_ids: [], keyword: '', has_email: false, follows: false, tag: '', since_days: 0 } };
    }
    function socLocalInput(d) {
        var p = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
    }
    function socDownloadCsv(name, rows) {
        var csv = rows.map(function (r) { return r.map(function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\r\n');
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
        a.download = (name || 'audience').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '.csv';
        document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    var SOC_ACT_LABEL = { dm: 'DM', email_list: 'Email list', tag: 'Tag' };

    function SocListEditor(props) {
        var lState = useState(props.item); var l = lState[0], setL = lState[1];
        var busyState = useState(''); var busy = busyState[0], setBusy = busyState[1];
        var msgState = useState(null); var msg = msgState[0], setMsg = msgState[1];
        var memState = useState({ loading: !!props.item.id, items: [], actions: [] }); var mem = memState[0], setMem = memState[1];
        var qState = useState(''); var q = qState[0], setQ = qState[1];
        var addState = useState({ open: false, q: '', items: [] }); var add = addState[0], setAdd = addState[1];
        var tabState = useState('dm'); var tab = tabState[0], setTab = tabState[1];
        var dmState = useState({ text: 'Hi {name}! ', link: '', when: '' }); var dm = dmState[0], setDm = dmState[1];
        var elState = useState(''); var el = elState[0], setEl = elState[1];
        var tagState = useState(''); var tag = tagState[0], setTag = tagState[1];
        var postsState = useState(null); var posts = postsState[0], setPosts = postsState[1];
        var accs = (props.accounts || []).filter(function (x) { return x.inbox_on; });
        var r = l.rules || {};
        function set(k, v) { setMsg(null); setL(function (c) { var n = Object.assign({}, c); n[k] = v; return n; }); }
        function setR(k, v) { setMsg(null); setL(function (c) { var n = Object.assign({}, c); n.rules = Object.assign({}, c.rules); n.rules[k] = v; return n; }); }
        function loadMembers(id, search) {
            id = id || l.id; if (!id) return;
            socGet('audiences/' + id + '/members' + (search ? '?search=' + encodeURIComponent(search) : '')).then(function (d) {
                setMem({ loading: false, items: d.items || [], actions: d.actions || [] });
                if (d.list) setL(function (c) { return Object.assign({}, c, { count: d.list.count, reachable: d.list.reachable }); });
            }).catch(function (e) { setMem({ loading: false, items: [], actions: [] }); setMsg({ ok: false, text: cleanError(e) }); });
        }
        useEffect(function () { if (l.id) loadMembers(l.id, ''); }, []);
        useEffect(function () { if (!l.id) return; var h = setTimeout(function () { loadMembers(l.id, q.trim()); }, 300); return function () { clearTimeout(h); }; }, [q]);
        useEffect(function () {
            if (!(r.post_ids && r.post_ids.length) && r.activity !== 'commented') return;
            if (posts && posts.account === l.account_id) return;
            socGet('accounts/' + l.account_id + '/posts').then(function (d) { setPosts({ account: l.account_id, items: d.items || [] }); }).catch(function () { setPosts({ account: l.account_id, items: [] }); });
        }, [r.activity, l.account_id]);
        useEffect(function () {
            if (!add.open) return;
            var h = setTimeout(function () {
                socGet('people?account=' + l.account_id + '&search=' + encodeURIComponent(add.q)).then(function (d) { setAdd(function (c) { return Object.assign({}, c, { items: d.items || [] }); }); }).catch(function () {});
            }, 250);
            return function () { clearTimeout(h); };
        }, [add.open, add.q]);
        function save() {
            setBusy('save'); setMsg(null);
            socPost('audiences' + (l.id ? '/' + l.id : ''), l).then(function (res) {
                setBusy(''); setL(res); setMsg({ ok: true, text: 'Saved. ' + res.count + (res.count === 1 ? ' person is' : ' people are') + ' in this list.' });
                props.onSaved(res); loadMembers(res.id, q.trim());
            }).catch(function (e) { setBusy(''); setMsg({ ok: false, text: cleanError(e) }); });
        }
        function del() {
            window.gendConfirm('Delete the list "' + l.name + '"? Scheduled actions on it are cancelled. The people themselves stay in your inbox.', { danger: true, ok: 'Delete' }).then(function (yes) {
                if (!yes) return;
                apiFetch({ url: SOC_ROOT + 'audiences/' + l.id, method: 'DELETE' }).then(function () { props.onDeleted(l.id); }).catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
            });
        }
        function editMembers(addIds, removeIds) {
            socPost('audiences/' + l.id + '/members', { add: addIds, remove: removeIds }).then(function (res) { setL(function (c) { return Object.assign({}, c, { count: res.count, reachable: res.reachable }); }); loadMembers(l.id, q.trim()); props.onSaved(res); })
                .catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
        }
        function runAction(body, confirmText) {
            var go = confirmText ? window.gendConfirm(confirmText, { title: 'Please confirm', ok: body.run_at ? 'Schedule' : 'Send' }) : Promise.resolve(true);
            go.then(function (yes) {
                if (!yes) return;
                setBusy('act'); setMsg(null);
                socPost('audiences/' + l.id + '/actions', body).then(function (a) {
                    setBusy('');
                    setMsg({ ok: true, text: a.status === 'scheduled' ? 'Scheduled for ' + new Date(a.run_at).toLocaleString() + '.'
                        : 'Done: ' + a.done + ' of ' + a.total + (a.skipped ? ', ' + a.skipped + ' skipped' : '') + (a.failed ? ', ' + a.failed + ' failed' : '') + (a.status === 'running' ? '. The rest go out over the next few minutes.' : '.') });
                    loadMembers(l.id, q.trim()); props.onSaved();
                }).catch(function (e) { setBusy(''); setMsg({ ok: false, text: cleanError(e) }); });
            });
        }
        function sendDm() {
            var when = dm.when ? new Date(dm.when) : null;
            if (when && isNaN(when.getTime())) { setMsg({ ok: false, text: 'Pick a valid date and time.' }); return; }
            var body = { kind: 'dm', text: dm.text, link: dm.link, run_at: when ? when.toISOString() : '' };
            runAction(body, (when ? 'Schedule this DM for ' + when.toLocaleString() + '? ' : 'Send this DM now? ')
                + 'It goes to people in "' + l.name + '" whose 24-hour reply window is open at that moment'
                + (when ? '.' : ' (' + (l.reachable || 0) + ' right now).') + ' Everyone else is skipped.');
        }
        function exportCsv() {
            socGet('audiences/' + l.id + '/export').then(function (d) { socDownloadCsv(l.name, d.rows || []); }).catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
        }
        var picked = {}; (r.post_ids || []).forEach(function (id) { picked[id] = 1; });
        var autos = (props.automations || []).filter(function (a) { return a.account_id === l.account_id; });
        var autoOn = {}; (r.automation_ids || []).forEach(function (id) { autoOn[id] = 1; });
        return html`
          <div class="em-soc-auto-ed em-soc-aud">
            <div class="em-soc-auto-head">
              <button type="button" class="em-gchat-back" aria-label="Back" onClick=${props.onBack}>‹</button>
              <input class="em-soc-auto-name" type="text" placeholder="List name (e.g. Asked about pricing)" value=${l.name} onInput=${function (e) { set('name', e.target.value); }} />
              ${l.id ? html`<span class="em-soc-chip is-good">${l.count} people</span>` : null}
            </div>
            <div class="em-soc-auto-body em-soc-aud-body">
              <div class="em-soc-auto-form">
                <section class="em-soc-sec">
                  <h4>Account</h4>
                  <div class="em-soc-choices">
                    ${accs.map(function (x) {
                      return html`<button type="button" key=${x.id} class=${'em-soc-choice' + (l.account_id === x.id ? ' is-on' : '')} onClick=${function () { set('account_id', x.id); setR('post_ids', []); setR('automation_ids', []); }}>
                        <span class="em-soc-pick-face">${x.picture ? html`<img class="em-msgr-ava" src=${x.picture} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${String(x.name).charAt(0)}</span>`}<${SocPlatBadge} platform=${x.platform} /></span>
                        <span class="em-soc-choice-id"><span>${x.name}</span><small>${x.platform === 'facebook' ? 'Facebook Page' : socPlat(x.platform)}</small></span></button>`;
                    })}
                  </div>
                </section>
                <section class="em-soc-sec">
                  <h4>Who's in</h4>
                  <p class="em-soc-hint">People who match all of these. Leave everything open to include everyone who has messaged or commented.</p>
                  <div class="em-msgr-pills">
                    ${[['any', 'Anyone'], ['commented', 'Commented'], ['messaged', 'Sent a DM']].map(function (v) {
                      return html`<button type="button" key=${v[0]} class=${'em-msgr-pill' + (r.activity === v[0] ? ' is-active' : '')} onClick=${function () { setR('activity', v[0]); }}>${v[1]}</button>`;
                    })}
                  </div>
                  ${r.activity === 'commented' && html`
                    <label class="em-soc-lbl">On these posts (none picked = any post)</label>
                    <div class="em-soc-posts">
                      ${!posts && html`<div class="em-msgr-empty-sm">Loading posts…</div>`}
                      ${posts && posts.items.map(function (p) {
                        var on = !!picked[p.id];
                        return html`<button type="button" key=${p.id} class=${'em-soc-post-pick' + (on ? ' is-on' : '')} aria-pressed=${on ? 'true' : 'false'}
                          onClick=${function () { setR('post_ids', on ? r.post_ids.filter(function (x) { return x !== p.id; }) : (r.post_ids || []).concat([p.id])); }}>
                          ${p.image ? html`<img src=${p.image} alt="" loading="lazy" />` : html`<span class="em-soc-post-noimg">Text post</span>`}
                          <span class="em-soc-post-cap">${p.caption || '(no caption)'}</span>${on && html`<span class="em-soc-post-tick">✓</span>`}</button>`;
                      })}
                    </div>`}
                  ${autos.length > 0 && html`
                    <label class="em-soc-lbl">Went through these automations</label>
                    <div class="em-soc-choices">${autos.map(function (a) {
                      var on = !!autoOn[a.id];
                      return html`<button type="button" key=${a.id} class=${'em-msgr-pill' + (on ? ' is-active' : '')} onClick=${function () { setR('automation_ids', on ? r.automation_ids.filter(function (x) { return x !== a.id; }) : (r.automation_ids || []).concat([a.id])); }}>${a.name}</button>`;
                    })}</div>`}
                  <div class="em-soc-aud-grid">
                    <label><span class="em-soc-lbl">Wrote this word</span><input type="text" class="em-soc-in" placeholder="e.g. price" value=${r.keyword} onInput=${function (e) { setR('keyword', e.target.value); }} /></label>
                    <label><span class="em-soc-lbl">Has this tag</span><input type="text" class="em-soc-in" placeholder="e.g. hot lead" value=${r.tag} onInput=${function (e) { setR('tag', e.target.value); }} /></label>
                    <label><span class="em-soc-lbl">Active</span>
                      <select class="em-soc-in" value=${String(r.since_days || 0)} onChange=${function (e) { setR('since_days', Number(e.target.value)); }}>
                        <option value="0">Any time</option><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
                      </select></label>
                  </div>
                  <label class="em-soc-switch"><input type="checkbox" checked=${!!r.has_email} onChange=${function (e) { setR('has_email', e.target.checked); }} /><span></span><b>Gave their email</b></label>
                  <label class="em-soc-switch"><input type="checkbox" checked=${!!r.follows} onChange=${function (e) { setR('follows', e.target.checked); }} /><span></span><b>Follows you</b></label>
                  <label class="em-soc-switch"><input type="checkbox" checked=${!!l.auto} onChange=${function (e) { set('auto', e.target.checked); }} /><span></span><b>Keep adding people who match</b></label>
                </section>

                ${l.id ? html`
                <section class="em-soc-sec">
                  <h4>Do something with this list</h4>
                  <div class="em-msgr-pills">
                    ${[['dm', 'Send a DM'], ['email', 'Add to email list'], ['tag', 'Tag them'], ['export', 'Export']].map(function (v) {
                      return html`<button type="button" key=${v[0]} class=${'em-msgr-pill' + (tab === v[0] ? ' is-active' : '')} onClick=${function () { setTab(v[0]); }}>${v[1]}</button>`;
                    })}
                  </div>
                  ${tab === 'dm' && html`
                    <p class="em-soc-hint"><b>${l.reachable || 0} of ${l.count}</b> can get a DM right now. Instagram and Facebook only allow messages within 24 hours of someone's last message, so people outside that window are skipped. ${'{name}'} = first name, ${'{link}'} = the link below.</p>
                    <textarea class="em-soc-in" rows="3" maxLength="1000" value=${dm.text} onInput=${function (e) { var v = e.target.value; setDm(function (c) { return Object.assign({}, c, { text: v }); }); }}></textarea>
                    <input type="url" class="em-soc-in" placeholder="Link (optional) — gend.me links get tracking + your referral code" value=${dm.link} onInput=${function (e) { var v = e.target.value; setDm(function (c) { return Object.assign({}, c, { link: v }); }); }} />
                    <div class="em-soc-aud-row">
                      <label><span class="em-soc-lbl">When</span><input type="datetime-local" class="em-soc-in" min=${socLocalInput(new Date())} value=${dm.when} onInput=${function (e) { var v = e.target.value; setDm(function (c) { return Object.assign({}, c, { when: v }); }); }} /></label>
                      <button type="button" class="em-soc-btn is-primary" disabled=${!!busy || !dm.text.trim()} onClick=${sendDm}>${dm.when ? 'Schedule' : 'Send now'}</button>
                    </div>`}
                  ${tab === 'email' && html`
                    <p class="em-soc-hint">Adds people who gave their email with consent to a Talk Flows list, which starts that list's emails. Others are skipped.</p>
                    <div class="em-soc-aud-row">
                      <select class="em-soc-in" value=${el} onChange=${function (e) { setEl(e.target.value); }}>
                        <option value="">Choose a list…</option>
                        ${(props.emailLists || []).map(function (x) { return html`<option key=${x.id} value=${String(x.id)}>${x.name}</option>`; })}
                      </select>
                      <button type="button" class="em-soc-btn is-primary" disabled=${!!busy || !el} onClick=${function () { runAction({ kind: 'email_list', email_list_id: Number(el) }, 'Add the people in "' + l.name + '" who gave their email to this email list?'); }}>Add</button>
                    </div>`}
                  ${tab === 'tag' && html`
                    <div class="em-soc-aud-row">
                      <input type="text" class="em-soc-in" placeholder="e.g. hot lead" value=${tag} onInput=${function (e) { setTag(e.target.value); }} />
                      <button type="button" class="em-soc-btn is-primary" disabled=${!!busy || !tag.trim()} onClick=${function () { runAction({ kind: 'tag', tag: tag }); }}>Tag ${l.count}</button>
                    </div>`}
                  ${tab === 'export' && html`
                    <p class="em-soc-hint">A spreadsheet of names, usernames, emails (only those given with consent), tags and last activity.</p>
                    <div class="em-soc-aud-row"><button type="button" class="em-soc-btn is-primary" onClick=${exportCsv}>Download CSV</button></div>`}
                </section>
                ${mem.actions.length > 0 && html`
                <section class="em-soc-sec">
                  <h4>History</h4>
                  <div class="em-soc-aud-hist">
                    ${mem.actions.map(function (a) {
                      return html`<div key=${a.id} class="em-soc-aud-hrow">
                        <span class="em-soc-kind">${SOC_ACT_LABEL[a.kind] || a.kind}</span>
                        <span class="em-soc-aud-htxt">${a.kind === 'dm' ? (a.payload.text || '') : (a.kind === 'tag' ? '“' + a.payload.tag + '”' : 'Email list')}</span>
                        <span class="em-soc-aud-hmeta">${a.status === 'scheduled' ? 'Scheduled ' + new Date(a.run_at).toLocaleString() : (a.status === 'cancelled' ? 'Cancelled' : a.done + ' sent · ' + a.skipped + ' skipped' + (a.failed ? ' · ' + a.failed + ' failed' : '') + (a.status === 'running' ? ' · sending…' : ''))}</span>
                        ${a.status === 'scheduled' && html`<button type="button" class="em-soc-btn em-soc-btn--ghost" onClick=${function () { socPost('audience-actions/' + a.id + '/cancel').then(function () { loadMembers(l.id, q.trim()); }); }}>Cancel</button>`}
                      </div>`;
                    })}
                  </div>
                </section>`}` : null}
              </div>

              <div class="em-soc-aud-people">
                ${l.id ? html`
                  <div class="em-soc-aud-phead">
                    <div class="em-msgr-search"><span class="em-msgr-search-ico">${emIco('search')}</span>
                      <input type="search" placeholder="Search this list…" value=${q} onInput=${function (e) { setQ(e.target.value); }} /></div>
                    <button type="button" class="em-soc-btn" onClick=${function () { setAdd({ open: !add.open, q: '', items: [] }); }}>${add.open ? 'Done' : '＋ Add people'}</button>
                  </div>
                  ${add.open && html`<div class="em-soc-aud-add">
                    <input type="search" class="em-soc-in" placeholder="Search people on this account…" value=${add.q} onInput=${function (e) { var v = e.target.value; setAdd(function (c) { return Object.assign({}, c, { q: v }); }); }} />
                    ${add.items.map(function (p) {
                      return html`<button type="button" key=${p.id} class="em-soc-aud-person" onClick=${function () { editMembers([p.id], []); }}>
                        ${p.avatar ? html`<img class="em-msgr-ava" src=${p.avatar} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${socWho(p).replace('@', '').charAt(0).toUpperCase()}</span>`}
                        <span>${socWho(p)}</span><span class="em-soc-aud-plus">＋</span></button>`;
                    })}
                  </div>`}
                  ${mem.loading && html`<div class="em-msgr-empty-sm">Loading people…</div>`}
                  ${!mem.loading && mem.items.length === 0 && html`<div class="em-msgr-empty-sm">${q ? 'Nobody matches.' : 'Nobody in this list yet. Adjust "Who\'s in" or add people by hand.'}</div>`}
                  ${mem.items.map(function (p) {
                    var left = socLeft(p.window_ends);
                    return html`<div key=${p.id} class="em-soc-aud-member">
                      ${p.avatar ? html`<img class="em-msgr-ava" src=${p.avatar} alt="" loading="lazy" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${socWho(p).replace('@', '').charAt(0).toUpperCase()}</span>`}
                      <span class="em-soc-aud-mid">
                        <b>${socWho(p)}${p.follows_you ? html`<span class="em-soc-follow" title="Follows you"></span>` : null}</b>
                        <small>${[p.email, p.tags.join(', '), p.source === 'manual' ? 'added by hand' : ''].filter(Boolean).join(' · ') || 'Active ' + emShortDate(p.last_seen)}</small>
                      </span>
                      <span class=${'em-soc-chip' + (left ? ' is-good' : '')}>${left ? 'Can DM · ' + left : 'Window closed'}</span>
                      <button type="button" class="em-msgr-act em-msgr-act--del" title="Remove from list" aria-label="Remove from list" onClick=${function () { editMembers([], [p.id]); }}>×</button>
                    </div>`;
                  })}` : html`<div class="em-msgr-empty-sm">Save the list to see who's in it.</div>`}
              </div>
            </div>
            <div class="em-soc-auto-foot">
              ${msg && html`<span class=${'em-soc-note ' + (msg.ok ? 'is-ok' : 'is-err')}>${msg.text}</span>`}
              ${l.id ? html`<button type="button" class="em-soc-btn em-soc-btn--ghost" onClick=${del}>Delete list</button>` : null}
              <button type="button" class="em-soc-btn is-primary" disabled=${!!busy} onClick=${save}>${busy === 'save' ? 'Saving…' : (l.id ? 'Save list' : 'Create list')}</button>
            </div>
          </div>`;
    }

    function SocAudiencesView(props) {
        var dState = useState({ loading: true, items: [], automations: [], emailLists: [], err: '' }); var d = dState[0], setD = dState[1];
        var editState = useState(null); var edit = editState[0], setEdit = editState[1];
        var ekState = useState(0); var editKey = ekState[0], setEditKey = ekState[1];
        function load() {
            socGet('audiences').then(function (r) { setD({ loading: false, items: r.items || [], automations: r.automations || [], emailLists: r.email_lists || [], err: '' }); })
                .catch(function (e) { setD({ loading: false, items: [], automations: [], emailLists: [], err: cleanError(e) }); });
        }
        useEffect(function () { load(); }, []);
        function open(x) { setEditKey(Date.now()); setEdit(x); }
        var shown = d.items.filter(function (x) { return !props.account || String(x.account_id) === String(props.account); });
        return html`
          <div class=${'em-msgr em-msgr--socials' + (edit ? ' has-active' : '')}>
            <aside class="em-msgr-side">
              ${props.switcher}
              <div class="em-msgr-scroll">
                <div class="em-msgr-side-head"><button type="button" class="em-soc-btn is-primary em-soc-new" onClick=${function () { open(socAudBlank(props.accounts, props.account)); }}>＋ New list</button></div>
                <div class="em-msgr-list">
                  ${d.loading && html`<div class="em-msgr-empty-sm">Loading lists…</div>`}
                  ${d.err && html`<div class="em-msgr-empty-sm em-chat-err">${d.err}</div>`}
                  ${!d.loading && !d.err && shown.length === 0 && html`<div class="em-msgr-empty-sm">No lists yet. Group people who commented, asked about pricing or gave their email, then message them together.</div>`}
                  ${shown.map(function (x) {
                    return html`<button type="button" key=${x.id} class=${'em-soc-auto-card' + (edit && edit.id === x.id ? ' is-active' : '')} onClick=${function () { open(x); }}>
                      <span class="em-soc-auto-card-top">${x.account && html`<${SocPlatBadge} platform=${x.account.platform} />`}<b>${x.name}</b>${x.auto && html`<span class="em-soc-chip">Auto</span>`}</span>
                      <span class="em-soc-auto-sum">${x.account ? x.account.name + ' · ' : ''}${x.count} ${x.count === 1 ? 'person' : 'people'} · ${x.reachable} can get a DM now</span>
                    </button>`;
                  })}
                </div>
              </div>
            </aside>
            <section class="em-msgr-main">
              ${edit ? html`<${SocListEditor} key=${'aud-' + editKey} item=${edit} accounts=${props.accounts} automations=${d.automations} emailLists=${d.emailLists}
                  onBack=${function () { setEdit(null); }}
                  onSaved=${function (r) { load(); if (r && r.id && r.rules) setEdit(r); }}
                  onDeleted=${function () { setEdit(null); load(); }} />`
                : html`<div class="em-msgr-empty">
                  <div class="em-msgr-empty-orb">${emIco('users')}</div>
                  <h3>Audiences</h3>
                  <p>Lists of people from your comments and DMs. Message a list while their reply window is open, add them to an email list, tag them, or export them.</p>
                </div>`}
            </section>
          </div>`;
    }

    // ── Socials → Influencers (2026-12-01, phase 4): campaigns, personal store codes, tracked links, results ──
    var SOC_STAGES = [['prospect', 'Prospect'], ['contacted', 'Contacted'], ['accepted', 'Accepted'], ['content', 'Content in'], ['approved', 'Approved'], ['posted', 'Posted'], ['paid', 'Paid'], ['declined', 'Declined']];
    function socMoney(cur, n) { n = Number(n) || 0; var whole = Math.round(n * 100) % 100 === 0; return (cur || '$') + n.toLocaleString(undefined, { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }); }
    function socCopy(text, done) {
        function ok() { if (done) done(); }
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(ok, ok); return; }
        var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (e) {} ta.remove(); ok();
    }
    function socCampBlank(accounts, preferred) {
        var on = (accounts || []).filter(function (a) { return a.inbox_on; });
        var first = on.filter(function (a) { return preferred && String(a.id) === String(preferred); })[0] || on.filter(function (a) { return a.platform === 'instagram'; })[0] || on[0];
        return { id: 0, name: '', status: 'active', account_id: first ? first.id : 0, brief: '', offer: '', landing_url: '', program_id: '',
            discount_type: 'percent', discount_amount: 10, deliverables: '', starts: '', ends: '', members: [], totals: null, stages: {},
            target: { type: 'all', ids: [], items: [] }, sub_payments: 1 };
    }

    function SocInfMember(props) {
        var m = props.m, cur = props.currency;
        var openState = useState(false); var open = openState[0], setOpen = openState[1];
        var codeState = useState(''); var code = codeState[0], setCode = codeState[1];
        var notesState = useState(m.notes || ''); var notes = notesState[0], setNotes = notesState[1];
        var feeState = useState(String(m.flat_fee || '')); var fee = feeState[0], setFee = feeState[1];
        var copiedState = useState(''); var copied = copiedState[0], setCopied = copiedState[1];
        var uqState = useState({ q: '', items: [] }); var uq = uqState[0], setUq = uqState[1];
        useEffect(function () {
            if (!open || m.user || uq.q.trim().length < 2) return;
            var h = setTimeout(function () { socGet('influencers/users?search=' + encodeURIComponent(uq.q.trim())).then(function (d) { setUq(function (c) { return Object.assign({}, c, { items: d.items || [] }); }); }).catch(function () {}); }, 250);
            return function () { clearTimeout(h); };
        }, [uq.q, open]);
        function copy(what, text) { socCopy(text, function () { setCopied(what); setTimeout(function () { setCopied(''); }, 1500); }); }
        var who = m.user ? m.user.name : (m.name || (m.handle ? '@' + m.handle : 'Influencer'));
        var av = m.user && m.user.avatar;
        return html`
          <div class=${'em-soc-inf-row' + (open ? ' is-open' : '') + (m.stage === 'declined' ? ' is-declined' : '')}>
            <div class="em-soc-inf-main">
              ${av ? html`<img class="em-msgr-ava" src=${av} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${who.replace('@', '').charAt(0).toUpperCase()}</span>`}
              <span class="em-soc-inf-id">
                <b>${who}</b>
                <small>${[m.handle ? '@' + m.handle : '', m.platform ? socPlat(m.platform) : '', m.user ? 'gend.me member' : 'Not linked to a gend.me member'].filter(Boolean).join(' · ')}</small>
              </span>
              <select class="em-soc-in em-soc-inf-stage" aria-label="Stage" value=${m.stage} onChange=${function (e) { props.onUpdate(m.id, { stage: e.target.value }); }}>
                ${SOC_STAGES.map(function (s) { return html`<option key=${s[0]} value=${s[0]}>${s[1]}</option>`; })}
              </select>
              <span class="em-soc-inf-code">
                ${m.code ? html`<button type="button" class=${'em-soc-codechip' + (m.code.active ? '' : ' is-off')} title="Copy code" onClick=${function () { copy('code', m.code.code); }}>${copied === 'code' ? 'Copied' : m.code.code}</button>`
                  : html`<span class="em-soc-note">No code yet</span>`}
                ${m.flags.indexOf('auto_paused') >= 0 && html`<span class="em-soc-chip is-warn" title="Used unusually often in one hour">Auto-paused</span>`}
              </span>
              <span class="em-soc-inf-nums"><b>${m.stats.orders}</b> orders · <b>${socMoney(cur, m.stats.revenue)}</b> · <b>${socMoney(cur, m.stats.commission)}</b> commission${m.onboarding ? html` · <span class="em-soc-inf-onb" title="Onboarding steps done">${m.onboarding.done}/${m.onboarding.total}</span>` : null}${m.payments && m.payments.fee_outstanding > 0 ? html` · <b class="is-warn">${socMoney(cur, m.payments.fee_outstanding)} fee owed</b>` : null}</span>
              <button type="button" class="em-msgr-act" aria-expanded=${open ? 'true' : 'false'} title=${open ? 'Close' : 'Details'} onClick=${function () { setOpen(!open); }}>${open ? '▴' : '▾'}</button>
            </div>
            ${open && html`
              <div class="em-soc-inf-more">
                ${m.onboarding && html`<${SocInfOnboarding} m=${m} onTerms=${function (v) { props.onTerms(m.id, v); }} onKit=${function () {
                  window.gendConfirm('Email the welcome kit (code, tracked link, offer, brief and deliverables) to ' + who + '?', { ok: 'Send' }).then(function (yes) { if (yes) props.onKit(m.id); });
                }} />`}
                ${!m.user && html`
                  <div class="em-soc-inf-blk">
                    <span class="em-soc-lbl">Link a gend.me member (needed for a code: commission goes to their account)</span>
                    <input type="search" class="em-soc-in" placeholder="Search members by name or username…" value=${uq.q} onInput=${function (e) { var v = e.target.value; setUq(function (c) { return Object.assign({}, c, { q: v }); }); }} />
                    ${uq.items.map(function (u) {
                      return html`<button type="button" key=${u.id} class="em-soc-aud-person" onClick=${function () { props.onUpdate(m.id, { user_id: u.id }); }}>
                        <img class="em-msgr-ava" src=${u.avatar} alt="" /><span>${u.name} <small>@${u.username}</small></span><span class="em-soc-aud-plus">Link</span></button>`;
                    })}
                  </div>`}
                ${m.user && !m.code && html`
                  <div class="em-soc-inf-blk">
                    <span class="em-soc-lbl">Their store code (leave blank for one made from their handle)</span>
                    <div class="em-soc-aud-row">
                      <input type="text" class="em-soc-in" placeholder="e.g. MAYA15" maxLength="20" value=${code} onInput=${function (e) { setCode(e.target.value.toUpperCase()); }} />
                      <button type="button" class="em-soc-btn is-primary" onClick=${function () { props.onCode(m.id, code); }}>Create code</button>
                    </div>
                  </div>`}
                ${m.code && html`
                  <div class="em-soc-inf-blk">
                    <span class="em-soc-lbl">Code ${m.code.code} · used ${m.code.usage_count}${m.code.usage_limit ? ' of ' + m.code.usage_limit : ''} times${m.code.expires ? ' · ends ' + m.code.expires : ''}</span>
                    <div class="em-soc-aud-row">
                      <button type="button" class="em-soc-btn" onClick=${function () { props.onCodeStatus(m.id, !m.code.active); }}>${m.code.active ? 'Pause code' : 'Turn code back on'}</button>
                      ${m.link && html`<button type="button" class="em-soc-btn" onClick=${function () { copy('link', m.link); }}>${copied === 'link' ? 'Link copied' : 'Copy tracked link'}</button>`}
                    </div>
                    ${m.link && html`<code class="em-soc-inf-link">${m.link}</code>`}
                  </div>`}
                <div class="em-soc-inf-stats">
                  <div class="em-soc-stat"><b>${m.stats.orders}</b><span>Orders</span></div>
                  <div class="em-soc-stat"><b>${socMoney(cur, m.stats.revenue)}</b><span>Revenue</span></div>
                  <div class="em-soc-stat"><b>${socMoney(cur, m.stats.discount)}</b><span>Discount given</span></div>
                  <div class="em-soc-stat"><b>${socMoney(cur, m.stats.commission)}</b><span>Commission</span></div>
                  <div class="em-soc-stat"><b>${socMoney(cur, m.stats.commission_paid)}</b><span>Commission paid</span></div>
                </div>
                <${SocInfContent} m=${m} onAdd=${function (body) { return props.onContentAdd(m.id, body); }} onUpdate=${function (cid, body) {
                  if (!body.remove) return props.onContentUpdate(m.id, cid, body);
                  return window.gendConfirm('Remove this content link?', { danger: true, ok: 'Remove' }).then(function (yes) { if (yes) return props.onContentUpdate(m.id, cid, body); });
                }} />
                ${m.payments && html`<${SocInfPay} m=${m} currency=${cur} onPay=${function (body) { return props.onPay(m.id, body); }} onPayUpdate=${props.onPayUpdate} />`}
                <div class="em-soc-aud-grid">
                  <label><span class="em-soc-lbl">Flat fee (${cur})</span><input type="number" min="0" step="0.01" class="em-soc-in" value=${fee} onInput=${function (e) { setFee(e.target.value); }} /></label>
                </div>
                <label class="em-soc-inf-blk"><span class="em-soc-lbl">Notes</span><textarea class="em-soc-in" rows="3" value=${notes} onInput=${function (e) { setNotes(e.target.value); }}></textarea></label>
                <div class="em-soc-aud-row">
                  <button type="button" class="em-soc-btn" onClick=${function () { props.onUpdate(m.id, { notes: notes, flat_fee: Number(fee) || 0 }); }}>Save notes and fee</button>
                  <button type="button" class="em-soc-btn em-soc-btn--ghost" onClick=${function () { props.onRemove(m); }}>Remove from campaign</button>
                </div>
              </div>`}
          </div>`;
    }

    function SocCampaignEditor(props) {
        var cState = useState(props.item); var c = cState[0], setC = cState[1];
        var tabState = useState(props.item.id ? 'roster' : 'settings'); var tab = tabState[0], setTab = tabState[1];
        var busyState = useState(''); var busy = busyState[0], setBusy = busyState[1];
        var msgState = useState(null); var msg = msgState[0], setMsg = msgState[1];
        var stageState = useState(''); var stageF = stageState[0], setStageF = stageState[1];
        var addState = useState({ open: false, mode: 'member', q: '', items: [], handle: '', platform: 'instagram', email: '' }); var add = addState[0], setAdd = addState[1];
        var pqState = useState({ q: '', items: null }); var pq = pqState[0], setPq = pqState[1];
        var catsState = useState(null); var cats = catsState[0], setCats = catsState[1];
        var tgt = c.target || { type: 'all', ids: [], items: [] };
        function setTarget(t) { set('target', Object.assign({ type: 'all', ids: [], items: [] }, t)); }
        useEffect(function () {
            if (tgt.type !== 'products') return;
            var h = setTimeout(function () { socGet('influencers/products?search=' + encodeURIComponent(pq.q.trim())).then(function (d) { setPq(function (o) { return Object.assign({}, o, { items: d.items || [] }); }); }).catch(function () { setPq(function (o) { return Object.assign({}, o, { items: [] }); }); }); }, 250);
            return function () { clearTimeout(h); };
        }, [pq.q, tgt.type]);
        useEffect(function () {
            if (tgt.type !== 'categories' || cats) return;
            socGet('influencers/categories').then(function (d) { setCats(d.items || []); }).catch(function () { setCats([]); });
        }, [tgt.type]);
        var subMode = Number(c.sub_payments) === 0 ? 'all' : (Number(c.sub_payments) > 1 ? 'n' : 'first');
        var cur = props.currency;
        var accs = (props.accounts || []).filter(function (x) { return x.inbox_on; });
        function set(k, v) { setMsg(null); setC(function (o) { var n = Object.assign({}, o); n[k] = v; return n; }); }
        function reload(id) {
            socGet('influencers/campaigns/' + (id || c.id)).then(function (d) { setC(d); }).catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
        }
        useEffect(function () { if (c.id) reload(c.id); }, []);
        useEffect(function () {
            if (!add.open || add.mode !== 'member' || add.q.trim().length < 2) return;
            var h = setTimeout(function () { socGet('influencers/users?search=' + encodeURIComponent(add.q.trim())).then(function (d) { setAdd(function (o) { return Object.assign({}, o, { items: d.items || [] }); }); }).catch(function () {}); }, 250);
            return function () { clearTimeout(h); };
        }, [add.q, add.open, add.mode]);
        function save() {
            setBusy('save'); setMsg(null);
            var body = { name: c.name, status: c.status, account_id: c.account_id, brief: c.brief, offer: c.offer, landing_url: c.landing_url, program_id: c.program_id,
                discount_type: c.discount_type, discount_amount: Number(c.discount_amount) || 0, deliverables: c.deliverables, starts: c.starts, ends: c.ends,
                target: { type: (c.target && c.target.type) || 'all', ids: (c.target && c.target.ids) || [] }, sub_payments: Number(c.sub_payments) };
            socPost('influencers/campaigns' + (c.id ? '/' + c.id : ''), body).then(function (r) {
                setBusy(''); setMsg({ ok: true, text: c.id ? 'Saved. Codes follow the new discount and dates.' : 'Campaign created. Add influencers next.' });
                var first = !c.id; props.onSaved(r); reload(r.id); if (first) setTab('roster');
            }).catch(function (e) { setBusy(''); setMsg({ ok: false, text: cleanError(e) }); });
        }
        function call(p, body, ok, strict) {
            setMsg(null);
            return socPost(p, body).then(function () { if (ok) setMsg({ ok: true, text: ok }); reload(); props.onSaved(); })
                .catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); if (strict) throw e; });
        }
        function addMember(body) { call('influencers/campaigns/' + c.id + '/members', body, 'Influencer added.').then(function () { setAdd(function (o) { return Object.assign({}, o, { q: '', items: [], handle: '', email: '' }); }); }); }
        function removeMember(m) {
            window.gendConfirm('Remove ' + (m.user ? m.user.name : (m.name || '@' + m.handle)) + ' from this campaign? Their code is paused; past orders keep their credit.', { danger: true, ok: 'Remove' }).then(function (yes) {
                if (!yes) return;
                apiFetch({ url: SOC_ROOT + 'influencers/members/' + m.id, method: 'DELETE' }).then(function () { reload(); props.onSaved(); }).catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
            });
        }
        function del() {
            window.gendConfirm('Delete the campaign "' + c.name + '"? All its codes are paused. Orders already credited keep their commission.', { danger: true, ok: 'Delete' }).then(function (yes) {
                if (!yes) return;
                apiFetch({ url: SOC_ROOT + 'influencers/campaigns/' + c.id, method: 'DELETE' }).then(function () { props.onDeleted(c.id); }).catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
            });
        }
        var t = c.totals || { influencers: 0, orders: 0, revenue: 0, discount: 0, commission: 0, flat_fees: 0 };
        var members = (c.members || []).filter(function (m) { return !stageF || m.stage === stageF; });
        var prog = c.program_id ? (props.programs || []).filter(function (p) { return p.id === c.program_id; })[0] : null;
        return html`
          <div class="em-soc-auto-ed em-soc-inf">
            <div class="em-soc-auto-head">
              <button type="button" class="em-gchat-back" aria-label="Back" onClick=${props.onBack}>‹</button>
              <input class="em-soc-auto-name" type="text" placeholder="Campaign name (e.g. Web Builder launch)" value=${c.name} onInput=${function (e) { set('name', e.target.value); }} />
              <span class=${'em-soc-chip' + (c.status === 'active' ? ' is-good' : '')}>${c.status === 'active' ? 'Active' : (c.status === 'ended' ? 'Ended' : 'Draft')}</span>
            </div>
            ${c.id ? html`<div class="em-soc-stats">
              <${SocAutoStat} n=${t.influencers} label="Influencers" /><${SocAutoStat} n=${t.orders} label="Orders" />
              <${SocAutoStat} n=${socMoney(cur, t.revenue)} label="Revenue" /><${SocAutoStat} n=${socMoney(cur, t.discount)} label="Discount given" />
              <${SocAutoStat} n=${socMoney(cur, t.commission)} label="Commission" /><${SocAutoStat} n=${socMoney(cur, t.flat_fees)} label="Flat fees" />
            </div>` : null}
            ${c.id ? html`<div class="em-msgr-pills em-soc-inf-tabs">
              <button type="button" class=${'em-msgr-pill' + (tab === 'roster' ? ' is-active' : '')} onClick=${function () { setTab('roster'); }}>Influencers</button>
              <button type="button" class=${'em-msgr-pill' + (tab === 'settings' ? ' is-active' : '')} onClick=${function () { setTab('settings'); }}>Settings</button>
            </div>` : null}
            <div class="em-soc-inf-body">
              ${tab === 'settings' ? html`
                <div class="em-soc-auto-form">
                  <section class="em-soc-sec">
                    <h4>Account</h4>
                    <div class="em-soc-choices">${accs.map(function (x) {
                      return html`<button type="button" key=${x.id} class=${'em-soc-choice' + (c.account_id === x.id ? ' is-on' : '')} onClick=${function () { set('account_id', x.id); }}>
                        <span class="em-soc-pick-face">${x.picture ? html`<img class="em-msgr-ava" src=${x.picture} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${String(x.name).charAt(0)}</span>`}<${SocPlatBadge} platform=${x.platform} /></span>
                        <span class="em-soc-choice-id"><span>${x.name}</span><small>${x.platform === 'facebook' ? 'Facebook Page' : socPlat(x.platform)}</small></span></button>`;
                    })}</div>
                  </section>
                  <section class="em-soc-sec">
                    <h4>Offer and brief</h4>
                    <label><span class="em-soc-lbl">Offer (what followers get)</span><input type="text" class="em-soc-in" placeholder="e.g. 15% off the Web Builder plan" value=${c.offer} onInput=${function (e) { set('offer', e.target.value); }} /></label>
                    <label><span class="em-soc-lbl">Brief for influencers</span><textarea class="em-soc-in" rows="4" value=${c.brief} onInput=${function (e) { set('brief', e.target.value); }}></textarea></label>
                    <label><span class="em-soc-lbl">Deliverables</span><textarea class="em-soc-in" rows="2" placeholder="e.g. 1 Reel + 3 Stories, #ad, tag @gend_me, by Dec 15" value=${c.deliverables} onInput=${function (e) { set('deliverables', e.target.value); }}></textarea></label>
                  </section>
                  <section class="em-soc-sec">
                    <h4>What the code discounts</h4>
                    <div class="em-msgr-pills" role="radiogroup" aria-label="What the code discounts">
                      ${[['all', 'All store products'], ['products', 'Chosen products'], ['categories', 'Chosen categories']].map(function (v) {
                        return html`<button type="button" key=${v[0]} role="radio" aria-checked=${tgt.type === v[0] ? 'true' : 'false'} class=${'em-msgr-pill' + (tgt.type === v[0] ? ' is-active' : '')}
                          onClick=${function () { setTarget({ type: v[0], ids: v[0] === tgt.type ? tgt.ids : [], items: v[0] === tgt.type ? tgt.items : [] }); }}>${v[1]}</button>`;
                      })}
                    </div>
                    <p class="em-soc-hint">Service Credits, retainers and task products never take influencer codes.</p>
                    ${tgt.type === 'products' && html`
                      ${tgt.items && tgt.items.length > 0 && html`<div class="em-soc-choices em-soc-picked">${tgt.items.map(function (it) {
                        return html`<span key=${it.id} class="em-soc-chip is-good">${it.name}<button type="button" class="em-soc-chip-x" aria-label=${'Remove ' + it.name}
                          onClick=${function () { setTarget({ type: 'products', ids: tgt.ids.filter(function (x) { return x !== it.id; }), items: tgt.items.filter(function (x) { return x.id !== it.id; }) }); }}>×</button></span>`;
                      })}</div>`}
                      <input type="search" class="em-soc-in" placeholder="Search store products…" value=${pq.q} onInput=${function (e) { var v = e.target.value; setPq(function (o) { return Object.assign({}, o, { q: v }); }); }} />
                      <div class="em-soc-prodlist">
                        ${pq.items === null && html`<div class="em-msgr-empty-sm">Loading products…</div>`}
                        ${pq.items && pq.items.length === 0 && html`<div class="em-msgr-empty-sm">No store products match.</div>`}
                        ${(pq.items || []).map(function (pr) {
                          var on = tgt.ids.indexOf(pr.id) >= 0;
                          return html`<button type="button" key=${pr.id} class=${'em-soc-prod' + (on ? ' is-on' : '')} aria-pressed=${on ? 'true' : 'false'}
                            onClick=${function () { setTarget(on ? { type: 'products', ids: tgt.ids.filter(function (x) { return x !== pr.id; }), items: tgt.items.filter(function (x) { return x.id !== pr.id; }) }
                              : { type: 'products', ids: tgt.ids.concat([pr.id]), items: (tgt.items || []).concat([{ id: pr.id, name: pr.name }]) }); }}>
                            ${pr.image ? html`<img src=${pr.image} alt="" loading="lazy" />` : html`<span class="em-soc-prod-noimg"></span>`}
                            <span class="em-soc-prod-name">${pr.name}${pr.subscription ? html` <small class="em-soc-kind">Subscription</small>` : null}</span>
                            <span class="em-soc-prod-price">${pr.price}</span><span class="em-soc-prod-tick">${on ? '✓' : '+'}</span></button>`;
                        })}
                      </div>`}
                    ${tgt.type === 'categories' && html`<div class="em-soc-choices">
                      ${cats === null && html`<div class="em-msgr-empty-sm">Loading categories…</div>`}
                      ${(cats || []).map(function (ct) {
                        var on = tgt.ids.indexOf(ct.id) >= 0;
                        return html`<button type="button" key=${ct.id} class=${'em-msgr-pill' + (on ? ' is-active' : '')} aria-pressed=${on ? 'true' : 'false'}
                          onClick=${function () { setTarget(on ? { type: 'categories', ids: tgt.ids.filter(function (x) { return x !== ct.id; }), items: [] } : { type: 'categories', ids: tgt.ids.concat([ct.id]), items: [] }); }}>${ct.name} <small>${ct.count}</small></button>`;
                      })}
                    </div>`}
                    <label class="em-soc-lbl">Subscriptions</label>
                    <div class="em-soc-aud-row">
                      <select class="em-soc-in" aria-label="How long the discount lasts on subscriptions" value=${subMode}
                        onChange=${function (e) { var v = e.target.value; set('sub_payments', v === 'all' ? 0 : (v === 'n' ? (Number(c.sub_payments) > 1 ? Number(c.sub_payments) : 3) : 1)); }}>
                        <option value="first">First payment only</option><option value="n">First few payments</option><option value="all">Every payment</option>
                      </select>
                      ${subMode === 'n' && html`<label class="em-soc-subn"><input type="number" min="2" max="36" class="em-soc-in" value=${String(c.sub_payments)} onInput=${function (e) { set('sub_payments', Math.max(2, Math.min(36, Number(e.target.value) || 2))); }} /><span>payments</span></label>`}
                    </div>
                    <p class="em-soc-hint">${subMode === 'all' ? 'Every renewal of a subscription bought with the code is discounted, and the influencer keeps earning commission on it.'
                      : (subMode === 'n' ? 'The first payment and the next renewals are discounted, ' + c.sub_payments + ' payments in total. The influencer earns commission on those payments.'
                      : 'Only the first payment is discounted; renewals are full price.')} Customers keep what they were promised even if the campaign ends.</p>
                  </section>
                  <section class="em-soc-sec">
                    <h4>Codes and commission</h4>
                    <p class="em-soc-hint">Every influencer gets their own code. Codes work on store products only (not Service Credits or retainers), can't be combined with other codes, and can't be used by the influencer themselves. A tracked link always wins over a code.</p>
                    <div class="em-soc-aud-grid">
                      <label><span class="em-soc-lbl">Discount</span>
                        <select class="em-soc-in" value=${c.discount_type} onChange=${function (e) { set('discount_type', e.target.value); }}>
                          <option value="percent">Percent off</option><option value="fixed_cart">Amount off the order</option>
                        </select></label>
                      <label><span class="em-soc-lbl">${c.discount_type === 'percent' ? 'Percent' : 'Amount (' + cur + ')'}</span><input type="number" min="0" step="0.5" class="em-soc-in" value=${String(c.discount_amount)} onInput=${function (e) { set('discount_amount', e.target.value); }} /></label>
                      <label><span class="em-soc-lbl">Commission program</span>
                        <select class="em-soc-in" value=${c.program_id} onChange=${function (e) { set('program_id', e.target.value); }}>
                          <option value="">Their own Sales Team program</option>
                          ${(props.programs || []).map(function (p) { return html`<option key=${p.id} value=${p.id}>${p.name}${p.rate ? ' · from ' + p.rate + '%' : ''}</option>`; })}
                        </select></label>
                    </div>
                    <p class="em-soc-hint">${prog ? 'Commission from ' + prog.rate + '% of the sale, paid ' + prog.wait_days + ' days after the order completes (Sales Team rules).'
                      : 'Each influencer earns under their own Sales Team program, the same as their invite link: same commission, same tracking, one programme.'}</p>
                    <label><span class="em-soc-lbl">Where the tracked link goes</span><input type="url" class="em-soc-in" placeholder="https://gend.me/… (blank = home page)" value=${c.landing_url} onInput=${function (e) { set('landing_url', e.target.value); }} /></label>
                    <div class="em-soc-aud-grid">
                      <label><span class="em-soc-lbl">Starts</span><input type="date" class="em-soc-in" value=${c.starts || ''} onInput=${function (e) { set('starts', e.target.value); }} /></label>
                      <label><span class="em-soc-lbl">Ends (codes expire)</span><input type="date" class="em-soc-in" value=${c.ends || ''} onInput=${function (e) { set('ends', e.target.value); }} /></label>
                      <label><span class="em-soc-lbl">Status</span>
                        <select class="em-soc-in" value=${c.status} onChange=${function (e) { set('status', e.target.value); }}>
                          <option value="active">Active</option><option value="draft">Draft</option><option value="ended">Ended (pauses all codes)</option>
                        </select></label>
                    </div>
                  </section>
                </div>` : html`
                <div class="em-soc-inf-roster">
                  <div class="em-soc-inf-pipe" role="tablist" aria-label="Pipeline">
                    <button type="button" class=${'em-soc-pipe' + (!stageF ? ' is-on' : '')} onClick=${function () { setStageF(''); }}><b>${(c.members || []).length}</b><span>All</span></button>
                    ${SOC_STAGES.map(function (s) {
                      return html`<button type="button" key=${s[0]} class=${'em-soc-pipe' + (stageF === s[0] ? ' is-on' : '')} onClick=${function () { setStageF(stageF === s[0] ? '' : s[0]); }}><b>${(c.stages || {})[s[0]] || 0}</b><span>${s[1]}</span></button>`;
                    })}
                  </div>
                  <div class="em-soc-aud-row">
                    <button type="button" class="em-soc-btn is-primary" onClick=${function () { setAdd(function (o) { return Object.assign({}, o, { open: !o.open }); }); }}>${add.open ? 'Done adding' : '＋ Add influencer'}</button>
                  </div>
                  ${add.open && html`<div class="em-soc-aud-add">
                    <div class="em-msgr-pills">
                      <button type="button" class=${'em-msgr-pill' + (add.mode === 'member' ? ' is-active' : '')} onClick=${function () { setAdd(function (o) { return Object.assign({}, o, { mode: 'member' }); }); }}>gend.me member</button>
                      <button type="button" class=${'em-msgr-pill' + (add.mode === 'handle' ? ' is-active' : '')} onClick=${function () { setAdd(function (o) { return Object.assign({}, o, { mode: 'handle' }); }); }}>Prospect by handle</button>
                    </div>
                    ${add.mode === 'member' ? html`
                      <input type="search" class="em-soc-in" placeholder="Search members by name or username…" value=${add.q} onInput=${function (e) { var v = e.target.value; setAdd(function (o) { return Object.assign({}, o, { q: v }); }); }} />
                      ${add.items.map(function (u) {
                        return html`<button type="button" key=${u.id} class="em-soc-aud-person" onClick=${function () { addMember({ user_id: u.id }); }}>
                          <img class="em-msgr-ava" src=${u.avatar} alt="" /><span>${u.name} <small>@${u.username}</small></span><span class="em-soc-aud-plus">＋</span></button>`;
                      })}` : html`
                      <div class="em-soc-aud-grid">
                        <label><span class="em-soc-lbl">Handle</span><input type="text" class="em-soc-in" placeholder="@creator" value=${add.handle} onInput=${function (e) { var v = e.target.value; setAdd(function (o) { return Object.assign({}, o, { handle: v }); }); }} /></label>
                        <label><span class="em-soc-lbl">Platform</span><select class="em-soc-in" value=${add.platform} onChange=${function (e) { var v = e.target.value; setAdd(function (o) { return Object.assign({}, o, { platform: v }); }); }}>
                          <option value="instagram">Instagram</option><option value="facebook">Facebook</option><option value="tiktok">TikTok</option><option value="youtube">YouTube</option><option value="other">Other</option></select></label>
                        <label><span class="em-soc-lbl">Email (optional)</span><input type="email" class="em-soc-in" value=${add.email} onInput=${function (e) { var v = e.target.value; setAdd(function (o) { return Object.assign({}, o, { email: v }); }); }} /></label>
                      </div>
                      <div class="em-soc-aud-row"><button type="button" class="em-soc-btn is-primary" disabled=${!add.handle.trim()} onClick=${function () { addMember({ handle: add.handle, platform: add.platform, email: add.email }); }}>Add prospect</button></div>`}
                  </div>`}
                  ${(c.members || []).length === 0 && html`<div class="em-msgr-empty-sm">No influencers yet. Add gend.me members to give them a code, or note prospects by handle while you reach out.</div>`}
                  ${members.map(function (m) {
                    return html`<${SocInfMember} key=${m.id} m=${m} currency=${cur}
                      onUpdate=${function (id, body) { call('influencers/members/' + id, body, body.stage ? '' : (body.user_id ? 'Member linked. You can create their code now.' : 'Saved.')); }}
                      onCode=${function (id, code) { call('influencers/members/' + id + '/code', { code: code }, 'Code created.'); }}
                      onCodeStatus=${function (id, active) { call('influencers/members/' + id + '/code-status', { active: active }, active ? 'Code is on.' : 'Code paused.'); }}
                      onTerms=${function (id, agreed) { call('influencers/members/' + id + '/terms', { agreed: agreed }, agreed ? 'Marked as agreed.' : ''); }}
                      onKit=${function (id) { call('influencers/members/' + id + '/kit', {}, 'Welcome kit sent.'); }}
                      onContentAdd=${function (id, body) { return call('influencers/members/' + id + '/content', body, 'Content link added.', true); }}
                      onContentUpdate=${function (id, cid, body) { return call('influencers/members/' + id + '/content/' + cid, body, body.remove ? 'Link removed.' : ''); }}
                      onPay=${function (id, body) { return call('influencers/members/' + id + '/payments', body, 'Payment recorded.', true); }}
                      onPayUpdate=${function (pid, body) { return call('influencers/payments/' + pid, body, body.status === 'void' ? 'Payment voided.' : 'Payment updated.'); }}
                      onRemove=${removeMember} />`;
                  })}
                </div>`}
            </div>
            <div class="em-soc-auto-foot">
              ${msg && html`<span class=${'em-soc-note ' + (msg.ok ? 'is-ok' : 'is-err')}>${msg.text}</span>`}
              ${c.id ? html`<button type="button" class="em-soc-btn em-soc-btn--ghost" onClick=${del}>Delete campaign</button>` : null}
              ${(tab === 'settings' || !c.id) && html`<button type="button" class="em-soc-btn is-primary" disabled=${!!busy} onClick=${save}>${busy ? 'Saving…' : (c.id ? 'Save settings' : 'Create campaign')}</button>`}
            </div>
          </div>`;
    }

    // ── Influencers: onboarding, content, payments, recruiting, performance (2026-12-06; also the Sales Team page's
    //    Influencers tab) ──
    var SOC_PAY_METHODS = [['bank', 'Bank transfer'], ['etransfer', 'Interac e-Transfer'], ['paypal', 'PayPal'], ['wallet', 'gend.me wallet'], ['store_credit', 'Store credit'], ['cheque', 'Cheque'], ['other', 'Other']];
    var SOC_PAY_KINDS = [['fee', 'Flat fee'], ['bonus', 'Bonus'], ['other', 'Other']];
    var SOC_CONTENT = [['submitted', 'Submitted'], ['approved', 'Approved'], ['posted', 'Posted'], ['rejected', 'Needs changes']];
    function socLabel(list, v) { var f = list.filter(function (x) { return x[0] === v; })[0]; return f ? f[1] : (v || ''); }
    function socToday() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function socDay(s) { if (!s) return ''; var d = new Date(String(s).replace(' ', 'T') + (String(s).length > 10 ? 'Z' : 'T12:00:00')); return isNaN(d) ? String(s) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
    // CSV download; cells that start like a formula are quoted so a spreadsheet never runs them.
    function socCsv(name, head, rows) {
        function cell(v) { v = v === null || v === undefined ? '' : String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }
        var text = [head].concat(rows).map(function (r) { return r.map(cell).join(','); }).join('\r\n');
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
        a.download = name; document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }

    function SocPayForm(props) {
        var cur = props.currency;
        var fState = useState({ kind: props.kind || 'fee', amount: props.amount ? String(props.amount) : '', status: 'paid', method: 'bank', paid_at: socToday(), due_date: '', reference: '', note: '' });
        var f = fState[0], setF = fState[1];
        var busyState = useState(false); var busy = busyState[0], setBusy = busyState[1];
        function set(k, v) { setF(function (o) { var n = Object.assign({}, o); n[k] = v; return n; }); }
        function submit() {
            var body = { kind: f.kind, amount: Number(f.amount) || 0, status: f.status, method: f.method, reference: f.reference, note: f.note };
            if (f.status === 'paid') body.paid_at = f.paid_at; else body.due_date = f.due_date;
            setBusy(true);
            Promise.resolve(props.onSubmit(body)).then(function () { setBusy(false); }, function () { setBusy(false); });
        }
        return html`
          <div class="em-soc-payform">
            <div class="em-soc-aud-grid">
              <label><span class="em-soc-lbl">Type</span><select class="em-soc-in" value=${f.kind} onChange=${function (e) { set('kind', e.target.value); }}>
                ${SOC_PAY_KINDS.map(function (k) { return html`<option key=${k[0]} value=${k[0]}>${k[1]}</option>`; })}</select></label>
              <label><span class="em-soc-lbl">Amount (${cur})</span><input type="number" min="0.01" step="0.01" class="em-soc-in" value=${f.amount} onInput=${function (e) { set('amount', e.target.value); }} /></label>
              <label><span class="em-soc-lbl">Status</span><select class="em-soc-in" value=${f.status} onChange=${function (e) { set('status', e.target.value); }}>
                <option value="paid">Paid</option><option value="due">Owed (not paid yet)</option></select></label>
              ${f.status === 'paid'
                ? html`<label><span class="em-soc-lbl">Paid on</span><input type="date" class="em-soc-in" value=${f.paid_at} onInput=${function (e) { set('paid_at', e.target.value); }} /></label>`
                : html`<label><span class="em-soc-lbl">Due by</span><input type="date" class="em-soc-in" value=${f.due_date} onInput=${function (e) { set('due_date', e.target.value); }} /></label>`}
              <label><span class="em-soc-lbl">Method</span><select class="em-soc-in" value=${f.method} onChange=${function (e) { set('method', e.target.value); }}>
                ${SOC_PAY_METHODS.map(function (k) { return html`<option key=${k[0]} value=${k[0]}>${k[1]}</option>`; })}</select></label>
              <label><span class="em-soc-lbl">Reference (optional)</span><input type="text" maxLength="120" class="em-soc-in" placeholder="e.g. transfer #1042" value=${f.reference} onInput=${function (e) { set('reference', e.target.value); }} /></label>
            </div>
            <label class="em-soc-inf-blk"><span class="em-soc-lbl">Note (optional)</span><input type="text" maxLength="300" class="em-soc-in" value=${f.note} onInput=${function (e) { set('note', e.target.value); }} /></label>
            <p class="em-soc-hint">A record for your books: this doesn't send money. Never type bank or card numbers here.</p>
            <div class="em-soc-aud-row">
              <button type="button" class="em-soc-btn is-primary" disabled=${busy || !(Number(f.amount) > 0)} onClick=${submit}>${busy ? 'Saving…' : 'Save payment'}</button>
              ${props.onCancel && html`<button type="button" class="em-soc-btn em-soc-btn--ghost" onClick=${props.onCancel}>Cancel</button>`}
            </div>
          </div>`;
    }

    function SocPayItem(props) {
        var p = props.p, cur = props.currency;
        return html`
          <div class=${'em-soc-payitem is-' + p.status}>
            <span class="em-soc-payitem-main">
              <b>${socMoney(cur, p.amount)}</b> <span>${socLabel(SOC_PAY_KINDS, p.kind)}${props.showPayee && p.payee ? ' · ' + p.payee : ''}</span>
              <small>${p.status === 'paid' ? 'Paid ' + socDay(p.paid_at) : (p.status === 'due' ? 'Owed' + (p.due_date ? ' by ' + socDay(p.due_date) : '') : 'Voided')}${p.method ? ' · ' + socLabel(SOC_PAY_METHODS, p.method) : ''}${p.reference ? ' · ' + p.reference : ''}${p.note ? ' · ' + p.note : ''}</small>
            </span>
            <span class=${'em-soc-chip' + (p.status === 'paid' ? ' is-good' : (p.status === 'due' ? ' is-warn' : ''))}>${p.status === 'paid' ? 'Paid' : (p.status === 'due' ? 'Owed' : 'Void')}</span>
            ${p.status === 'due' && html`<button type="button" class="em-soc-btn" onClick=${function () { props.onUpdate(p.id, { status: 'paid', paid_at: socToday() }); }}>Mark paid</button>`}
            ${p.status !== 'void' && html`<button type="button" class="em-soc-btn em-soc-btn--ghost" onClick=${function () {
                window.gendConfirm('Void this ' + socMoney(cur, p.amount) + ' payment record? It stays in the history, crossed out.', { danger: true, ok: 'Void' }).then(function (yes) { if (yes) props.onUpdate(p.id, { status: 'void' }); });
            }}>Void</button>`}
          </div>`;
    }

    function SocInfOnboarding(props) {
        var m = props.m, ob = m.onboarding || { steps: [], done: 0, total: 0 };
        var pct = ob.total ? Math.round(ob.done * 100 / ob.total) : 0;
        return html`
          <div class="em-soc-inf-blk em-soc-onb">
            <span class="em-soc-lbl">Onboarding · ${ob.done} of ${ob.total} done</span>
            <div class="em-soc-onb-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${pct}><i style=${{ width: pct + '%' }}></i></div>
            <ul class="em-soc-onb-steps">
              ${(ob.steps || []).map(function (s) { return html`<li key=${s.key} class=${s.done ? 'is-done' : ''}><span aria-hidden="true">${s.done ? '✓' : ''}</span>${s.label}</li>`; })}
            </ul>
            <div class="em-soc-aud-row">
              <label class="em-soc-onb-terms"><input type="checkbox" checked=${!!ob.terms_at} onChange=${function (e) { props.onTerms(e.target.checked); }} />
                <span>${ob.terms_at ? 'Agreed to the brief and terms on ' + socDay(ob.terms_at) : 'Mark as agreed to the brief and terms'}</span></label>
              ${m.user && html`<button type="button" class="em-soc-btn" onClick=${props.onKit}>${ob.kit_sent_at ? 'Resend welcome kit' : 'Send welcome kit'}</button>`}
            </div>
            ${ob.kit_sent_at ? html`<p class="em-soc-hint">Welcome kit sent ${socDay(ob.kit_sent_at)}.</p>`
              : html`<p class="em-soc-hint">${m.user ? 'The kit emails their code, tracked link, the offer, the brief and the deliverables to their gend.me account.' : 'Link a gend.me member to send the welcome kit.'}</p>`}
          </div>`;
    }

    function SocInfContent(props) {
        var m = props.m;
        var aState = useState({ url: '', note: '' }); var a = aState[0], setA = aState[1];
        var list = m.content || [];
        return html`
          <div class="em-soc-inf-blk">
            <span class="em-soc-lbl">Content · ${list.length} link${list.length === 1 ? '' : 's'}</span>
            ${list.length === 0 && html`<div class="em-msgr-empty-sm">No content yet. Paste the link to each draft, post, reel or video as it comes in, then approve it and mark it posted.</div>`}
            ${list.map(function (c) {
              return html`<div key=${c.id} class=${'em-soc-content is-' + c.status}>
                <a class="em-soc-content-url" href=${c.url} target="_blank" rel="noopener noreferrer">${c.url.replace(/^https?:\/\//, '')}</a>
                ${c.note && html`<small>${c.note}</small>`}
                <select class="em-soc-in" aria-label="Content status" value=${c.status} onChange=${function (e) { props.onUpdate(c.id, { status: e.target.value }); }}>
                  ${SOC_CONTENT.map(function (s) { return html`<option key=${s[0]} value=${s[0]}>${s[1]}</option>`; })}
                </select>
                <button type="button" class="em-msgr-act" title="Remove link" aria-label="Remove link" onClick=${function () { props.onUpdate(c.id, { remove: true }); }}>×</button>
              </div>`;
            })}
            <div class="em-soc-aud-row">
              <input type="url" class="em-soc-in" placeholder="https://instagram.com/p/…" value=${a.url} onInput=${function (e) { var v = e.target.value; setA(function (o) { return Object.assign({}, o, { url: v }); }); }} />
              <input type="text" class="em-soc-in em-soc-content-note" maxLength="300" placeholder="Note (optional)" value=${a.note} onInput=${function (e) { var v = e.target.value; setA(function (o) { return Object.assign({}, o, { note: v }); }); }} />
              <button type="button" class="em-soc-btn" disabled=${!/^https?:\/\/\S+\.\S+/.test(a.url.trim())} onClick=${function () { Promise.resolve(props.onAdd({ url: a.url.trim(), note: a.note })).then(function () { setA({ url: '', note: '' }); }, function () {}); }}>Add link</button>
            </div>
          </div>`;
    }

    function SocInfPay(props) {
        var m = props.m, cur = props.currency, pay = m.payments || { fee: 0, fees_paid: 0, fee_outstanding: 0, bonus_paid: 0, due: 0, items: [] };
        var formState = useState(false); var form = formState[0], setForm = formState[1];
        return html`
          <div class="em-soc-inf-blk">
            <span class="em-soc-lbl">Payments</span>
            <div class="em-soc-inf-stats">
              <div class="em-soc-stat"><b>${socMoney(cur, pay.fee)}</b><span>Fee agreed</span></div>
              <div class="em-soc-stat"><b>${socMoney(cur, pay.fees_paid)}</b><span>Fee paid</span></div>
              <div class=${'em-soc-stat' + (pay.fee_outstanding > 0 ? ' is-warn' : '')}><b>${socMoney(cur, pay.fee_outstanding)}</b><span>Fee still owed</span></div>
              <div class="em-soc-stat"><b>${socMoney(cur, pay.bonus_paid)}</b><span>Bonuses paid</span></div>
              <div class="em-soc-stat"><b>${socMoney(cur, (m.stats.commission || 0) - (m.stats.commission_paid || 0))}</b><span>Commission pending</span></div>
            </div>
            <p class="em-soc-hint">Commission is paid by the Sales Team after each order's waiting period. Record fees and bonuses you pay yourself here.</p>
            ${(pay.items || []).map(function (p) { return html`<${SocPayItem} key=${p.id} p=${p} currency=${cur} onUpdate=${props.onPayUpdate} />`; })}
            ${form ? html`<${SocPayForm} currency=${cur} amount=${pay.fee_outstanding > 0 ? pay.fee_outstanding : ''}
                onCancel=${function () { setForm(false); }}
                onSubmit=${function (body) { return Promise.resolve(props.onPay(body)).then(function () { setForm(false); }); }} />`
              : html`<div class="em-soc-aud-row"><button type="button" class="em-soc-btn" onClick=${function () { setForm(true); }}>＋ Record a payment</button></div>`}
          </div>`;
    }

    function SocInfRecruiting(props) {
        var cur = props.currency;
        var dState = useState({ loading: true, data: null, err: '' }); var d = dState[0], setD = dState[1];
        var selState = useState(null); var sel = selState[0], setSel = selState[1];
        var qState = useState(''); var q = qState[0], setQ = qState[1];
        var pickState = useState({}); var pick = pickState[0], setPick = pickState[1];
        var msgState = useState(null); var msg = msgState[0], setMsg = msgState[1];
        var outState = useState(''); var outCamp = outState[0], setOutCamp = outState[1];
        var copiedState = useState(''); var copied = copiedState[0], setCopied = copiedState[1];
        function load() {
            socGet('influencers/recruiting').then(function (r) { setD({ loading: false, data: r, err: '' }); setSel(r.chosen || []); })
                .catch(function (e) { setD({ loading: false, data: null, err: cleanError(e) }); });
        }
        useEffect(function () { load(); }, []);
        var camps = (props.campaigns || []).filter(function (c) { return c.status !== 'ended'; });
        var r = d.data;
        function savePostings() {
            setMsg(null);
            socPost('influencers/recruiting', { postings: sel || [] }).then(function (x) { setD({ loading: false, data: x, err: '' }); setSel(x.chosen || []); setMsg({ ok: true, text: 'Recruiting postings saved.' }); })
                .catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
        }
        function addTo(a) {
            var cid = pick[a.id] || (camps[0] && camps[0].id);
            if (!cid) { setMsg({ ok: false, text: 'Create a campaign first.' }); return; }
            setMsg(null);
            socPost('influencers/campaigns/' + cid + '/members', { application_id: a.id }).then(function () {
                setMsg({ ok: true, text: a.name + ' added. Open the campaign to onboard them.' }); load(); if (props.onChanged) props.onChanged();
            }).catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
        }
        var chosenPost = r ? (r.postings || []).filter(function (p) { return p.chosen; })[0] : null;
        var oc = camps.filter(function (c) { return String(c.id) === String(outCamp); })[0] || camps[0];
        var outreach = 'Hi! I love your content and think your audience would like ' + (oc && oc.offer ? oc.offer : 'what we make') + '. '
            + 'We run a creator programme: you get your own store code for your followers, a tracked link, and commission on every sale'
            + (oc && oc.name ? ' (campaign: ' + oc.name + ')' : '') + '. '
            + (chosenPost && chosenPost.url ? 'You can apply here: ' + chosenPost.url : 'Reply here if you’d like the details.');
        var apps = r ? (r.applicants || []).filter(function (a) { var s = q.trim().toLowerCase(); return !s || (a.name + ' ' + a.username + ' ' + a.posting).toLowerCase().indexOf(s) >= 0; }) : [];
        return html`
          <div class="em-soc-infpage">
            <div class="em-soc-infpage-head">
              <div><h3>Recruiting</h3><p>Find creators, invite them to apply, and add applicants to a campaign in one click.</p></div>
            </div>
            ${msg && html`<p class=${'em-soc-note ' + (msg.ok ? 'is-ok' : 'is-err')}>${msg.text}</p>`}
            ${d.loading && html`<div class="em-msgr-empty-sm">Loading…</div>`}
            ${d.err && html`<div class="em-msgr-empty-sm em-chat-err">${d.err}</div>`}
            ${r && !r.available && html`<div class="em-msgr-empty-sm">Talk Flows applications aren't available on this site. You can still add prospects by handle inside a campaign.</div>`}
            ${r && r.available && html`
              <section class="em-soc-sec">
                <h4>1 · Invite creators</h4>
                <p class="em-soc-hint">Send this in a DM or email to a creator you'd like to work with. When they reply, add them to a campaign as a prospect by handle; when they apply, they show up below.</p>
                ${camps.length > 1 && html`<label class="em-soc-inf-blk"><span class="em-soc-lbl">Campaign</span><select class="em-soc-in" value=${oc ? String(oc.id) : ''} onChange=${function (e) { setOutCamp(e.target.value); }}>
                  ${camps.map(function (c) { return html`<option key=${c.id} value=${String(c.id)}>${c.name}</option>`; })}</select></label>`}
                <textarea class="em-soc-in" rows="4" readOnly value=${outreach}></textarea>
                <div class="em-soc-aud-row">
                  <button type="button" class="em-soc-btn" onClick=${function () { socCopy(outreach, function () { setCopied('out'); setTimeout(function () { setCopied(''); }, 1500); }); }}>${copied === 'out' ? 'Copied' : 'Copy message'}</button>
                  ${chosenPost && chosenPost.url && html`<button type="button" class="em-soc-btn" onClick=${function () { socCopy(chosenPost.url, function () { setCopied('url'); setTimeout(function () { setCopied(''); }, 1500); }); }}>${copied === 'url' ? 'Link copied' : 'Copy application link'}</button>`}
                </div>
              </section>
              <section class="em-soc-sec">
                <h4>2 · Applications that count as influencer recruiting</h4>
                ${(r.postings || []).length === 0 && html`<div class="em-msgr-empty-sm">No postings yet. Create an "Influencer" posting in <a href=${r.talk_flows_url}>Talk Flows › Applications</a>: applying creates the person's gend.me account, so they can get a code right away.</div>`}
                <div class="em-soc-choices">
                  ${(r.postings || []).map(function (p) {
                    var on = (sel || []).indexOf(p.id) >= 0;
                    return html`<button type="button" key=${p.id} class=${'em-msgr-pill' + (on ? ' is-active' : '')} aria-pressed=${on ? 'true' : 'false'}
                      onClick=${function () { setSel(on ? sel.filter(function (x) { return x !== p.id; }) : (sel || []).concat([p.id])); }}>${p.title}${p.status !== 'open' ? ' (' + p.status + ')' : ''}${p.applicants !== null ? html` <small>${p.applicants}</small>` : null}</button>`;
                  })}
                </div>
                ${(r.postings || []).length > 0 && r.can_view && html`<div class="em-soc-aud-row"><button type="button" class="em-soc-btn" onClick=${savePostings}>Save choice</button><a class="em-soc-results-link" href=${r.talk_flows_url}>Open Talk Flows › Applications ↗</a></div>`}
              </section>
              <section class="em-soc-sec">
                <h4>3 · Applicants</h4>
                ${!r.can_view && html`<div class="em-msgr-empty-sm">Only people who manage Talk Flows applications can see applicants.</div>`}
                ${r.can_view && (r.chosen || []).length === 0 && html`<div class="em-msgr-empty-sm">Choose at least one posting above to see its applicants here.</div>`}
                ${r.can_view && (r.applicants || []).length > 0 && html`<input type="search" class="em-soc-in" placeholder="Search applicants…" value=${q} onInput=${function (e) { setQ(e.target.value); }} />`}
                ${r.can_view && (r.chosen || []).length > 0 && apps.length === 0 && html`<div class="em-msgr-empty-sm">${q ? 'Nobody matches.' : 'No applicants yet.'}</div>`}
                <div class="em-soc-applist">
                  ${apps.map(function (a) {
                    return html`<div key=${a.id} class=${'em-soc-app' + (a.rejected ? ' is-rejected' : '')}>
                      ${a.avatar ? html`<img class="em-msgr-ava" src=${a.avatar} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${a.name.charAt(0).toUpperCase()}</span>`}
                      <span class="em-soc-inf-id"><b>${a.name}</b><small>${[a.username ? '@' + a.username : 'No account yet', a.posting, a.step, a.applied ? 'applied ' + socDay(a.applied) : '', a.rejected ? 'rejected' : ''].filter(Boolean).join(' · ')}</small></span>
                      ${a.campaigns.map(function (c) { return html`<span key=${c.campaign_id} class="em-soc-chip is-good" title=${'Stage: ' + socLabel(SOC_STAGES, c.stage)}>${c.campaign}</span>`; })}
                      ${a.user_id && camps.length > 0 ? html`<span class="em-soc-app-add">
                          ${camps.length > 1 && html`<select class="em-soc-in" aria-label="Campaign" value=${String(pick[a.id] || camps[0].id)} onChange=${function (e) { var v = e.target.value; setPick(function (o) { var n = Object.assign({}, o); n[a.id] = v; return n; }); }}>
                            ${camps.map(function (c) { return html`<option key=${c.id} value=${String(c.id)}>${c.name}</option>`; })}</select>`}
                          <button type="button" class="em-soc-btn is-primary" onClick=${function () { addTo(a); }}>Add to ${camps.length > 1 ? 'campaign' : camps[0].name}</button></span>`
                        : html`<span class="em-soc-note">${a.user_id ? 'Create a campaign first' : 'Waiting for their account'}</span>`}
                    </div>`;
                  })}
                </div>
              </section>`}
          </div>`;
    }

    function SocInfPerformance(props) {
        var cur = props.currency;
        var dState = useState({ loading: true, items: [], err: '' }); var d = dState[0], setD = dState[1];
        var sortState = useState('revenue'); var sort = sortState[0], setSort = sortState[1];
        var campState = useState(''); var camp = campState[0], setCamp = campState[1];
        useEffect(function () {
            socGet('influencers/performance').then(function (r) { setD({ loading: false, items: r.items || [], err: '' }); })
                .catch(function (e) { setD({ loading: false, items: [], err: cleanError(e) }); });
        }, []);
        var items = d.items.filter(function (x) { return !camp || String(x.campaign_id) === String(camp); }).slice().sort(function (a, b) {
            if (sort === 'name') return a.name.localeCompare(b.name);
            return (Number(b[sort]) || 0) - (Number(a[sort]) || 0);
        });
        var t = items.reduce(function (s, x) { ['orders', 'revenue', 'commission', 'fees', 'cost', 'code_uses', 'posts'].forEach(function (k) { s[k] += Number(x[k]) || 0; }); return s; },
            { orders: 0, revenue: 0, commission: 0, fees: 0, cost: 0, code_uses: 0, posts: 0 });
        var cols = [['name', 'Influencer'], ['orders', 'Orders'], ['revenue', 'Revenue'], ['commission', 'Commission'], ['fees', 'Fees'], ['cost', 'Total cost'], ['roi', 'Return'], ['code_uses', 'Code uses'], ['posts', 'Posts']];
        function exportCsv() {
            socCsv('influencer-performance.csv', ['Influencer', 'Campaign', 'Stage', 'Orders', 'Revenue', 'Discount given', 'Commission', 'Fees and bonuses', 'Total cost', 'Return (revenue per 1 spent)', 'Code uses', 'Posts'],
                items.map(function (x) { return [x.name, x.campaign, socLabel(SOC_STAGES, x.stage), x.orders, x.revenue, x.discount, x.commission, x.fees, x.cost, x.roi === null ? '' : x.roi, x.code_uses, x.posts]; }));
        }
        return html`
          <div class="em-soc-infpage">
            <div class="em-soc-infpage-head">
              <div><h3>Performance</h3><p>Every influencer across your campaigns: what they sold and what they cost. Return = revenue for each ${cur}1 spent on commission, fees and discounts.</p></div>
              <div class="em-soc-aud-row">
                <select class="em-soc-in" aria-label="Campaign" value=${camp} onChange=${function (e) { setCamp(e.target.value); }}>
                  <option value="">All campaigns</option>
                  ${(props.campaigns || []).map(function (c) { return html`<option key=${c.id} value=${String(c.id)}>${c.name}</option>`; })}
                </select>
                <button type="button" class="em-soc-btn" disabled=${!items.length} onClick=${exportCsv}>Export CSV</button>
              </div>
            </div>
            <div class="em-soc-stats">
              <${SocAutoStat} n=${items.length} label="Influencers" /><${SocAutoStat} n=${t.orders} label="Orders" />
              <${SocAutoStat} n=${socMoney(cur, t.revenue)} label="Revenue" /><${SocAutoStat} n=${socMoney(cur, t.cost)} label="Total cost" />
              <${SocAutoStat} n=${t.cost > 0 ? (t.revenue / t.cost).toFixed(1) + '×' : '—'} label="Return" /><${SocAutoStat} n=${t.posts} label="Posts live" />
            </div>
            ${d.loading && html`<div class="em-msgr-empty-sm">Loading…</div>`}
            ${d.err && html`<div class="em-msgr-empty-sm em-chat-err">${d.err}</div>`}
            ${!d.loading && !d.err && items.length === 0 && html`<div class="em-msgr-empty-sm">No influencers yet. Add some to a campaign to see their results here.</div>`}
            ${items.length > 0 && html`
              <div class="em-soc-tblwrap"><table class="em-soc-tbl">
                <thead><tr>${cols.map(function (c) {
                  return html`<th key=${c[0]} scope="col" aria-sort=${sort === c[0] ? (c[0] === 'name' ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" class=${sort === c[0] ? 'is-on' : ''} onClick=${function () { setSort(c[0]); }}>${c[1]}</button></th>`;
                })}</tr></thead>
                <tbody>${items.map(function (x) {
                  return html`<tr key=${x.member_id}>
                    <th scope="row"><span class="em-soc-tbl-who">${x.avatar ? html`<img class="em-msgr-ava" src=${x.avatar} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${x.name.replace('@', '').charAt(0).toUpperCase()}</span>`}
                      <span><b>${x.name}</b><small>${x.campaign} · ${socLabel(SOC_STAGES, x.stage)}</small></span></span></th>
                    <td>${x.orders}</td><td>${socMoney(cur, x.revenue)}</td><td>${socMoney(cur, x.commission)}</td><td>${socMoney(cur, x.fees)}</td>
                    <td>${socMoney(cur, x.cost)}</td><td>${x.roi === null ? '—' : x.roi + '×'}</td><td>${x.code_uses}</td><td>${x.posts}</td>
                  </tr>`;
                })}</tbody>
              </table></div>`}
          </div>`;
    }

    function SocInfPayments(props) {
        var cur = props.currency;
        var dState = useState({ loading: true, data: null, err: '' }); var d = dState[0], setD = dState[1];
        var campState = useState(''); var camp = campState[0], setCamp = campState[1];
        var openState = useState(0); var openRow = openState[0], setOpenRow = openState[1];
        var msgState = useState(null); var msg = msgState[0], setMsg = msgState[1];
        var showState = useState('owed'); var show = showState[0], setShow = showState[1];
        function load() {
            socGet('influencers/payments' + (camp ? '?campaign=' + encodeURIComponent(camp) : '')).then(function (r) { setD({ loading: false, data: r, err: '' }); })
                .catch(function (e) { setD({ loading: false, data: null, err: cleanError(e) }); });
        }
        useEffect(function () { load(); }, [camp]);
        function pay(memberId, body) {
            setMsg(null);
            return socPost('influencers/members/' + memberId + '/payments', body).then(function () { setOpenRow(0); setMsg({ ok: true, text: 'Payment recorded.' }); load(); if (props.onChanged) props.onChanged(); })
                .catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); throw e; });
        }
        function upd(pid, body) {
            setMsg(null);
            return socPost('influencers/payments/' + pid, body).then(function () { load(); if (props.onChanged) props.onChanged(); })
                .catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
        }
        var r = d.data, t = r ? r.totals : null;
        var rows = r ? r.rows.filter(function (x) {
            if (show === 'owed') return x.fee_outstanding > 0 || x.due > 0 || x.commission_pending > 0;
            return true;
        }) : [];
        function exportCsv() {
            socCsv('influencer-payments.csv', ['Date', 'Payee', 'Campaign ID', 'Type', 'Amount', 'Status', 'Method', 'Reference', 'Note'],
                (r.ledger || []).map(function (p) { return [p.status === 'paid' ? p.paid_at : (p.due_date || p.created_at.slice(0, 10)), p.payee, p.campaign_id, socLabel(SOC_PAY_KINDS, p.kind), p.amount, p.status, socLabel(SOC_PAY_METHODS, p.method), p.reference, p.note]; }));
        }
        return html`
          <div class="em-soc-infpage">
            <div class="em-soc-infpage-head">
              <div><h3>Payments</h3><p>What each influencer was promised and what they've been paid. Commission is paid by the Sales Team after each order's waiting period; flat fees and bonuses you pay yourself are recorded here.</p></div>
              <div class="em-soc-aud-row">
                <select class="em-soc-in" aria-label="Campaign" value=${camp} onChange=${function (e) { setCamp(e.target.value); }}>
                  <option value="">All campaigns</option>
                  ${(props.campaigns || []).map(function (c) { return html`<option key=${c.id} value=${String(c.id)}>${c.name}</option>`; })}
                </select>
                <button type="button" class="em-soc-btn" disabled=${!r || !(r.ledger || []).length} onClick=${exportCsv}>Export ledger</button>
              </div>
            </div>
            ${msg && html`<p class=${'em-soc-note ' + (msg.ok ? 'is-ok' : 'is-err')}>${msg.text}</p>`}
            ${t && html`<div class="em-soc-stats">
              <${SocAutoStat} n=${socMoney(cur, t.fees)} label="Fees agreed" /><${SocAutoStat} n=${socMoney(cur, t.fees_paid)} label="Fees paid" />
              <${SocAutoStat} n=${socMoney(cur, t.fee_outstanding)} label="Fees owed" /><${SocAutoStat} n=${socMoney(cur, t.bonus_paid)} label="Bonuses paid" />
              <${SocAutoStat} n=${socMoney(cur, t.commission_paid)} label="Commission paid" /><${SocAutoStat} n=${socMoney(cur, t.commission_pending)} label="Commission pending" />
            </div>`}
            ${d.loading && html`<div class="em-msgr-empty-sm">Loading…</div>`}
            ${d.err && html`<div class="em-msgr-empty-sm em-chat-err">${d.err}</div>`}
            ${r && html`
              <div class="em-msgr-pills" role="tablist" aria-label="Show">
                <button type="button" role="tab" aria-selected=${show === 'owed' ? 'true' : 'false'} class=${'em-msgr-pill' + (show === 'owed' ? ' is-active' : '')} onClick=${function () { setShow('owed'); }}>Owed or pending</button>
                <button type="button" role="tab" aria-selected=${show === 'all' ? 'true' : 'false'} class=${'em-msgr-pill' + (show === 'all' ? ' is-active' : '')} onClick=${function () { setShow('all'); }}>Everyone</button>
              </div>
              ${rows.length === 0 && html`<div class="em-msgr-empty-sm">${show === 'owed' ? 'Nothing owed right now.' : 'No influencers yet.'}</div>`}
              <div class="em-soc-payrows">${rows.map(function (x) {
                var open = openRow === x.member_id;
                return html`<div key=${x.member_id} class=${'em-soc-inf-row' + (open ? ' is-open' : '')}>
                  <div class="em-soc-inf-main">
                    ${x.avatar ? html`<img class="em-msgr-ava" src=${x.avatar} alt="" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${x.name.replace('@', '').charAt(0).toUpperCase()}</span>`}
                    <span class="em-soc-inf-id"><b>${x.name}</b><small>${x.campaign} · ${socLabel(SOC_STAGES, x.stage)}</small></span>
                    <span class="em-soc-inf-nums">Fee <b>${socMoney(cur, x.fees_paid)}</b> of <b>${socMoney(cur, x.fee)}</b>${x.fee_outstanding > 0 ? html` · <b class="is-warn">${socMoney(cur, x.fee_outstanding)} owed</b>` : null}${x.due > 0 ? html` · <span title="Recorded as owed, not paid yet">${socMoney(cur, x.due)} scheduled</span>` : null} · commission <b>${socMoney(cur, x.commission_paid)}</b> paid, <b>${socMoney(cur, x.commission_pending)}</b> pending</span>
                    <button type="button" class="em-soc-btn" aria-expanded=${open ? 'true' : 'false'} onClick=${function () { setOpenRow(open ? 0 : x.member_id); }}>${open ? 'Close' : 'Record payment'}</button>
                  </div>
                  ${open && html`<div class="em-soc-inf-more"><${SocPayForm} currency=${cur} amount=${x.fee_outstanding > 0 ? x.fee_outstanding : ''}
                    onCancel=${function () { setOpenRow(0); }} onSubmit=${function (body) { return pay(x.member_id, body); }} /></div>`}
                </div>`;
              })}</div>
              <section class="em-soc-sec">
                <h4>Ledger</h4>
                ${(r.ledger || []).length === 0 && html`<div class="em-msgr-empty-sm">No payments recorded yet.</div>`}
                ${(r.ledger || []).map(function (p) { return html`<${SocPayItem} key=${p.id} p=${p} currency=${cur} showPayee=${true} onUpdate=${upd} />`; })}
              </section>`}
          </div>`;
    }

    // Find creators (owner 2026-12-22: "build the outreach assistant into the groups social influencers tab"). Creators
    // come from the "Save to gend.me" bookmark on an Instagram profile the person has open, from the desktop app, or by
    // hand. Nothing here visits Instagram or messages anyone: the site owner says yes or no, a yes can go straight into a
    // campaign, and the message is copied for the person to send themselves.
    var SOC_FIND_STATUS = [['new', 'Waiting'], ['approved', 'Approved'], ['emailed', 'Emailed'], ['joined', 'Joined'], ['rejected', 'Turned down']];
    function socFindBookmark(root) {
        var save = String(root).replace(/wp-json\/.*$/, 'wp-admin/admin-post.php') + '?action=bm_inf_find_save&root=' + encodeURIComponent(String(root).replace(/^https?:\/\/[^/]+/, ''));
        // Runs on instagram.com when clicked: reads only the profile on screen and opens gend.me's save page with it.
        var js = "(function(){var S=" + JSON.stringify(save) + ";var h=(location.pathname.split('/')[1]||'').toLowerCase();"
            + "if(location.hostname.indexOf('instagram.com')<0||!/^[a-z0-9._]{1,30}$/.test(h)||['p','reel','reels','explore','stories','direct','accounts'].indexOf(h)>=0){alert('Open a creator\\u2019s Instagram profile first, then click this bookmark.');return;}"
            + "var hd=document.querySelector('header')||document.body;var t=(hd.innerText||'');var fl='';"
            + "var a=document.querySelector('a[href$=\"/followers/\"] span[title]');if(a)fl=a.getAttribute('title')||'';"
            + "if(!fl){var mm=t.match(/([\\d.,]+\\s*[KkMm]?)\\s+followers/);if(mm)fl=mm[1];}"
            + "var em=(t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/i)||[''])[0];var lk='';"
            + "var l=hd.querySelector('a[href*=\"l.instagram.com\"]');if(l){try{lk=new URL(l.href).searchParams.get('u')||'';}catch(e){}}"
            + "var nm='';var og=document.querySelector('meta[property=\"og:title\"]');if(og&&(og.content||'').toLowerCase().indexOf('@'+h)>=0)nm=og.content.replace(/\\s*\\(@.*$/,'').trim();"
            + "var bio=t.split('\\n').filter(function(x){x=x.trim();return x&&x.toLowerCase()!==h&&!/^(follow|following|message|followed by|[\\d.,]+[KkMm]?\\s+(posts|followers|following))/i.test(x);}).join('\\n').slice(0,1200);"
            + "window.open(S+'#'+encodeURIComponent(JSON.stringify({handle:h,followers:fl,email:em,link:lk,name:nm,bio:bio,url:location.href.split('?')[0]})),'gendsave','width=520,height=780');})();";
        return 'javascript:' + encodeURIComponent(js);   // browsers %-decode a javascript: link before running it
    }
    function socFindDraft(f) {
        var who = f.name ? f.name.split(' ')[0] : '@' + f.handle;
        return 'Hi ' + who + ', I’m Jordan from gend.me. I like how you talk about ' + (f.niche && f.niche !== 'other' ? (f.niche === 'ai' ? 'AI' : f.niche) : 'building a business')
            + ', and I’d like to build you a personal website for free. It stays free while you’re in our creator programme: you get your own code that gives your followers a 14-day free trial of gend.me, '
            + 'and you earn commission on every plan they buy. '
            + (f.site_link ? 'If you’re in, start here (it takes a few minutes): ' + f.site_link + ' ' : 'Want me to send the details? ')
            + 'If it’s not for you, just say so and I won’t message again.';
    }
    function SocInfFind(props) {
        var dState = useState({ loading: true, data: null, err: '' }); var d = dState[0], setD = dState[1];
        var stState = useState('new'); var st = stState[0], setSt = stState[1];
        var qState = useState(''); var q = qState[0], setQ = qState[1];
        var msgState = useState(null); var msg = msgState[0], setMsg = msgState[1];
        var addState = useState({ handle: '', followers: '', email: '', niche: '' }); var add = addState[0], setAdd = addState[1];
        var pickState = useState({}); var pick = pickState[0], setPick = pickState[1];
        var copiedState = useState(''); var copied = copiedState[0], setCopied = copiedState[1];
        var bmRef = useRef(null);
        var camps = (props.campaigns || []).filter(function (c) { return c.status !== 'ended'; });
        function load(status, search) {
            var s = status === undefined ? st : status, qq = search === undefined ? q : search;
            socGet('influencers/finds?status=' + encodeURIComponent(s) + (qq ? '&q=' + encodeURIComponent(qq) : '')).then(function (r) { setD({ loading: false, data: r, err: '' }); })
                .catch(function (e) { setD({ loading: false, data: null, err: cleanError(e) }); });
        }
        useEffect(function () { load(); }, []);
        // Set the bookmark's href after render: a javascript: link written in the template is easy to break.
        useEffect(function () { if (bmRef.current) bmRef.current.setAttribute('href', socFindBookmark(SOC_ROOT)); });
        function act(f, action) {
            setMsg(null);
            var body = { action: action };
            if (action === 'approve') { var cid = pick[f.id] === undefined ? (camps[0] ? String(camps[0].id) : '') : pick[f.id]; if (cid) body.campaign_id = cid; }
            socPost('influencers/finds/' + f.id, body).then(function (r) {
                setMsg({ ok: true, text: '@' + f.handle + (action === 'approve' ? ' approved. ' : (action === 'reject' ? ' turned down.' : (action === 'messaged' ? ' marked messaged.' : (action === 'email' ? ' emailed. ' : ' is waiting again.')))) + (r && r.note ? r.note : '') });
                load(); if (action === 'approve' && props.onChanged) props.onChanged();
            }).catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
        }
        function saveEmail(f, v) {
            if (v === f.email) return;
            socPost('influencers/finds/' + f.id, { action: 'edit', email: v }).then(function () { load(); }).catch(function (e) { setMsg({ ok: false, text: cleanError(e) }); });
        }
        function addOne(e) {
            e.preventDefault(); setMsg(null);
            socPost('influencers/finds', Object.assign({ source: 'manual' }, add)).then(function (r) {
                setMsg({ ok: true, text: r.note || 'Added.' }); setAdd({ handle: '', followers: '', email: '', niche: '' }); setSt('new'); load('new');
            }).catch(function (x) { setMsg({ ok: false, text: cleanError(x) }); });
        }
        function copy(key, text) { socCopy(text, function () { setCopied(key); setTimeout(function () { setCopied(''); }, 1500); }); }
        var r = d.data, counts = (r && r.counts) || {};
        var fmt = function (n) { return n >= 1000000 ? (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M' : (n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n)); };
        return html`
          <div class="em-soc-infpage em-soc-find">
            <div class="em-soc-infpage-head">
              <div><h3>Find creators</h3><p>Creators you or the gend.me desktop app found. Say yes or no to each one; a yes goes into a campaign as a prospect, and you send the message yourself.</p></div>
            </div>
            ${msg && html`<p class=${'em-soc-note ' + (msg.ok ? 'is-ok' : 'is-err')} role="status">${msg.text}</p>`}
            <section class="em-soc-sec em-soc-find-tools">
              <div>
                <h4>Save from Instagram</h4>
                <p class="em-soc-hint">Drag this button to your bookmarks bar. Open a creator’s profile on instagram.com, click the bookmark, check the details and save. It only reads the profile you have open.</p>
                <a ref=${bmRef} class="em-soc-btn is-primary em-soc-find-bm" href="#" onClick=${function (e) { e.preventDefault(); setMsg({ ok: true, text: 'Drag the button to your bookmarks bar instead of clicking it here.' }); }}>Save to gend.me</a>
              </div>
              <form class="em-soc-find-add" onSubmit=${addOne}>
                <h4>Add by hand</h4>
                <div class="em-soc-aud-row">
                  <input class="em-soc-in" required placeholder="@handle" aria-label="Instagram handle" value=${add.handle} onInput=${function (e) { setAdd(Object.assign({}, add, { handle: e.target.value })); }} />
                  <input class="em-soc-in" placeholder="Followers (12.4k)" aria-label="Followers" value=${add.followers} onInput=${function (e) { setAdd(Object.assign({}, add, { followers: e.target.value })); }} />
                </div>
                <div class="em-soc-aud-row">
                  <input class="em-soc-in" type="email" placeholder="Collab email" aria-label="Collab email" value=${add.email} onInput=${function (e) { setAdd(Object.assign({}, add, { email: e.target.value })); }} />
                  <select class="em-soc-in" aria-label="Niche" value=${add.niche} onChange=${function (e) { setAdd(Object.assign({}, add, { niche: e.target.value })); }}>
                    <option value="">Niche</option>${((r && r.niches) || []).map(function (n) { return html`<option key=${n} value=${n}>${n === 'ai' ? 'AI' : n}</option>`; })}
                  </select>
                  <button type="submit" class="em-soc-btn">Add</button>
                </div>
              </form>
            </section>
            <div class="em-soc-choices" role="tablist" aria-label="Show">
              ${SOC_FIND_STATUS.map(function (x) {
                return html`<button type="button" key=${x[0]} role="tab" aria-selected=${st === x[0] ? 'true' : 'false'} class=${'em-msgr-pill' + (st === x[0] ? ' is-active' : '')}
                  onClick=${function () { setSt(x[0]); load(x[0]); }}>${x[1]} <small>${counts[x[0]] || 0}</small></button>`;
              })}
            </div>
            <input type="search" class="em-soc-in" placeholder="Search handle, name, email or bio…" value=${q} onInput=${function (e) { setQ(e.target.value); }} onKeyDown=${function (e) { if (e.key === 'Enter') load(st, e.target.value); }} />
            ${d.loading && html`<div class="em-msgr-empty-sm">Loading…</div>`}
            ${d.err && html`<div class="em-msgr-empty-sm em-chat-err">${d.err}</div>`}
            ${r && r.items.length === 0 && html`<div class="em-msgr-empty-sm">${st === 'new' ? 'Nobody waiting. Save a creator from Instagram with the bookmark, or add one by hand.' : 'Nobody here yet.'}</div>`}
            ${r && !r.can_review && r.items.length > 0 && html`<p class="em-soc-hint">Only the site owner can say yes or no. You can still add creators and fill in their email.</p>`}
            <div class="em-soc-applist">
              ${(r ? r.items : []).map(function (f) {
                var draft = socFindDraft(f);
                return html`<div key=${f.id} class=${'em-soc-app em-soc-find-row is-' + f.status}>
                  <span class="em-soc-inf-id">
                    <b>${f.profile_url ? html`<a href=${f.profile_url} target="_blank" rel="noopener noreferrer">@${f.handle}</a>` : '@' + f.handle}${f.name ? html` <span class="em-soc-find-name">${f.name}</span>` : null}</b>
                    <small>${[f.followers ? fmt(f.followers) + ' followers' : 'followers unknown', f.niche === 'ai' ? 'AI' : f.niche, f.country === 'CA' ? 'Canada' : (f.country === 'US' ? 'United States' : ''),
                      { bookmark: 'saved from Instagram', desktop: 'from the desktop app', search: 'found by web search', manual: 'added by hand' }[f.source] || '', 'found ' + socDay(f.found)].filter(Boolean).join(' · ')}</small>
                    ${f.bio && html`<span class="em-soc-find-bio">${f.bio.length > 220 ? f.bio.slice(0, 220) + '…' : f.bio}</span>`}
                    ${f.link && html`<a class="em-soc-find-link" href=${f.link} target="_blank" rel="noopener noreferrer nofollow">${f.link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}</a>`}
                    <input class="em-soc-in em-soc-find-email" type="email" placeholder="Collab email (from their bio, link or media kit)" aria-label=${'Collab email for @' + f.handle}
                      defaultValue=${f.email} onBlur=${function (e) { saveEmail(f, e.target.value.trim()); }} />
                  </span>
                  <span class="em-soc-app-add em-soc-find-acts">
                    ${(f.status === 'new' || f.status === 'rejected') && r.can_review && html`
                      ${f.status === 'new' && camps.length > 0 && html`<select class="em-soc-in" aria-label="Campaign" value=${pick[f.id] === undefined ? String(camps[0].id) : pick[f.id]}
                        onChange=${function (e) { var v = e.target.value; setPick(function (o) { var n = Object.assign({}, o); n[f.id] = v; return n; }); }}>
                        ${camps.map(function (c) { return html`<option key=${c.id} value=${String(c.id)}>Yes → ${c.name}</option>`; })}<option value="">Yes, no campaign yet</option></select>`}
                      <button type="button" class="em-soc-btn is-primary" onClick=${function () { act(f, 'approve'); }}>Approve</button>
                      ${f.status === 'new' && html`<button type="button" class="em-soc-btn" onClick=${function () { act(f, 'reject'); }}>Turn down</button>`}`}
                    ${f.status !== 'new' && f.status !== 'rejected' && r.can_review && html`<button type="button" class="em-soc-btn" onClick=${function () { act(f, 'reopen'); }}>Back to waiting</button>`}
                    ${f.status !== 'rejected' && html`<button type="button" class="em-soc-btn" onClick=${function () { copy('dm' + f.id, draft); }}>${copied === 'dm' + f.id ? 'Copied' : 'Copy message'}</button>`}
                    ${f.profile_url && f.status !== 'rejected' && html`<a class="em-soc-btn" href=${'https://ig.me/m/' + encodeURIComponent(f.handle)} target="_blank" rel="noopener noreferrer">Open DM</a>`}
                    ${f.site_link && html`<button type="button" class="em-soc-btn" title="Their own link to the free site form, filled in for them (works for 60 days)" onClick=${function () { copy('ln' + f.id, f.site_link); }}>${copied === 'ln' + f.id ? 'Copied' : 'Copy site link'}</button>`}
                    ${f.can_email && html`<button type="button" class="em-soc-btn is-primary" title="One email from Jordan with their link, and one follow-up 5 days later unless they reply or start" onClick=${function () { if (window.confirm('Email @' + f.handle + ' at ' + f.email + ' now?')) act(f, 'email'); }}>Email them</button>`}
                    ${f.status === 'approved' && r.can_review && html`<button type="button" class="em-soc-btn" onClick=${function () { act(f, 'messaged'); }}>Mark messaged</button>`}
                  </span>
                </div>`;
              })}
            </div>
          </div>`;
    }

    // Follow-ups (2026-12-24): Talk Flows campaigns with a social follow-up list the people who have not replied to
    // their first email, with a message drafted for the platform they use most. The person sends it by hand (no app
    // may start a DM on Facebook, Instagram, Threads or LinkedIn); this copies it, opens the conversation and records it.
    function SocInfFollowups() {
        var EM_ROOT = String(SOC_ROOT).replace(/bm\/v1\/.*$/, 'em/v1/');
        var dState = useState({ loading: true, data: null, err: '' }); var d = dState[0], setD = dState[1];
        var showState = useState('due'); var show = showState[0], setShow = showState[1];
        var campState = useState(''); var camp = campState[0], setCamp = campState[1];
        var msgState = useState(null); var msg = msgState[0], setMsg = msgState[1];
        var editState = useState({}); var edits = editState[0], setEdits = editState[1];
        var openedState = useState({}); var opened = openedState[0], setOpened = openedState[1];
        var busyState = useState(0); var busy = busyState[0], setBusy = busyState[1];
        function load(s, c) {
            s = s === undefined ? show : s; c = c === undefined ? camp : c;
            apiFetch({ url: EM_ROOT + 'campaign-followups?show=' + s + (c ? '&campaign=' + encodeURIComponent(c) : ''), method: 'GET' })
                .then(function (r) { setD({ loading: false, data: r, err: '' }); })
                .catch(function (e) { setD({ loading: false, data: null, err: cleanError(e) }); });
        }
        useEffect(function () { load(); }, []);
        function textOf(x) { return edits[x.campaign_id + x.id] !== undefined ? edits[x.campaign_id + x.id] : x.text; }
        function open(x) {
            var t = textOf(x);
            socCopy(t, function () {});
            if (x.open) window.open(x.open, '_blank', 'noopener');
            setOpened(function (o) { var n = Object.assign({}, o); n[x.campaign_id + x.id] = 1; return n; });
            setMsg({ ok: true, text: 'Message copied. Paste it in ' + x.label + (x.is_note ? ' (Connect → Add a note)' : '') + ', send it, then mark it sent.' });
        }
        function mark(x, action) {
            if (action === 'yes' && !window.confirm('Did ' + (x.name || x.email) + ' say yes? Their emails stop and they get what they said yes to.')) return;
            setBusy(x.id); setMsg(null);
            apiFetch({ url: EM_ROOT + 'campaigns/' + encodeURIComponent(x.campaign_id) + '/followups/' + x.id, method: 'POST', data: { action: action, platform: x.platform } })
                .then(function (r) {
                    setBusy(0);
                    var who = x.name || x.business || x.email;
                    setMsg({ ok: true, text: (action === 'messaged' ? who + ' marked sent on ' + x.label + '.' : action === 'skip' ? who + ' skipped.' : action === 'undo' ? who + ' is due again.' : who + ' said yes.') + (r && r.note ? ' ' + r.note : '') });
                    load();
                })
                .catch(function (e) { setBusy(0); setMsg({ ok: false, text: cleanError(e) }); });
        }
        var r = d.data, camps = (r && r.campaigns) || [];
        var due = camps.reduce(function (n, c) { return n + (!camp || c.id === camp ? c.due : 0); }, 0);
        var done = camps.reduce(function (n, c) { return n + (!camp || c.id === camp ? c.done : 0); }, 0);
        var WHAT = { messaged: 'Sent', skip: 'Skipped', yes: 'Said yes' };
        return html`
          <div class="em-soc-infpage em-soc-find em-soc-fu">
            <div class="em-soc-infpage-head">
              <div><h3>Follow-ups</h3><p>People from your email campaigns who haven’t replied a few days after the first email. Each has one message, drafted for the platform they use most. Copy and open it, send it yourself, then mark it sent. Turn this on per campaign in Talk Flows › Campaigns › Automation › Social follow-up.</p></div>
              ${camps.length > 1 && html`<div class="em-soc-aud-row"><select class="em-soc-in" aria-label="Campaign" value=${camp} onChange=${function (e) { var v = e.target.value; setCamp(v); load(show, v); }}>
                <option value="">All campaigns</option>${camps.map(function (c) { return html`<option key=${c.id} value=${c.id}>${c.name}</option>`; })}</select></div>`}
            </div>
            ${msg && html`<p class=${'em-soc-note ' + (msg.ok ? 'is-ok' : 'is-err')} role="status">${msg.text}</p>`}
            <div class="em-soc-choices" role="tablist" aria-label="Show">
              ${[['due', 'Due', due], ['done', 'Sent and skipped', done]].map(function (x) {
                return html`<button type="button" key=${x[0]} role="tab" aria-selected=${show === x[0] ? 'true' : 'false'} class=${'em-msgr-pill' + (show === x[0] ? ' is-active' : '')}
                  onClick=${function () { setShow(x[0]); load(x[0]); }}>${x[1]} <small>${x[2]}</small></button>`;
              })}
            </div>
            ${d.loading && html`<div class="em-msgr-empty-sm">Loading…</div>`}
            ${d.err && html`<div class="em-msgr-empty-sm em-chat-err">${d.err}</div>`}
            ${r && camps.length === 0 && html`<div class="em-msgr-empty-sm">No campaign has a social follow-up yet. Switch it on in Talk Flows › Campaigns › Automation.</div>`}
            ${r && camps.length > 0 && r.items.length === 0 && html`<div class="em-msgr-empty-sm">${show === 'due' ? 'Nobody is due right now. People show up here once their first email is a few days old with no reply.' : 'Nothing sent or skipped yet.'}</div>`}
            <div class="em-soc-applist">
              ${(r ? r.items : []).map(function (x) {
                var k = x.campaign_id + x.id, t = textOf(x), over = x.is_note && t.length > 300;
                return html`<div key=${k} class="em-soc-app em-soc-find-row em-soc-fu-row">
                  <span class="em-soc-inf-id">
                    <b>${x.website ? html`<a href=${x.website} target="_blank" rel="noopener noreferrer nofollow">${x.business || x.name || x.email}</a>` : (x.business || x.name || x.email)}${x.name && x.business && html` <span class="em-soc-find-name">${x.name}</span>`}</b>
                    <small>${[x.city, 'emailed ' + socDay(x.emailed), camps.length > 1 ? x.campaign : '', x.status === 'stopped' ? 'emails stopped' : ''].filter(Boolean).join(' · ')}</small>
                    ${show === 'due' ? html`
                      <span class="em-soc-fu-plat">${x.is_note ? 'LinkedIn connection note' : 'Message on ' + x.label}${x.is_note && html` <small class=${over ? 'is-over' : ''}>${t.length}/300</small>`}</span>
                      <textarea class="em-soc-in em-soc-fu-text" rows=${x.is_note ? 3 : 5} aria-label=${'Message for ' + (x.name || x.email)} value=${t}
                        onInput=${function (e) { var v = e.target.value; setEdits(function (o) { var n = Object.assign({}, o); n[k] = v; return n; }); }}></textarea>`
                    : html`<span class="em-soc-fu-plat">${(WHAT[(x.dm || {}).what] || 'Done') + (x.dm && x.dm.platform ? ' · ' + ({ linkedin: 'LinkedIn', instagram: 'Instagram', facebook: 'Facebook', threads: 'Threads' }[x.dm.platform] || x.dm.platform) : '') + (x.dm && x.dm.at ? ' · ' + socDay(x.dm.at) : '')}</span>`}
                    ${x.links.length > 1 && html`<span class="em-soc-fu-links">${x.links.map(function (l) { return html`<a key=${l.platform} class="em-soc-find-link" href=${l.url} target="_blank" rel="noopener noreferrer nofollow">${l.label}</a>`; })}</span>`}
                  </span>
                  <span class="em-soc-app-add em-soc-find-acts">
                    ${show === 'due' ? html`
                      <button type="button" class="em-soc-btn is-primary" disabled=${!x.open || over} onClick=${function () { open(x); }}>${'Copy and open ' + x.label}</button>
                      <button type="button" class="em-soc-btn" disabled=${busy === x.id} title=${opened[k] ? '' : 'Open it and send it first'} onClick=${function () { mark(x, 'messaged'); }}>Mark sent</button>
                      <button type="button" class="em-soc-btn" disabled=${busy === x.id} onClick=${function () { mark(x, 'yes'); }}>They said yes</button>
                      <button type="button" class="em-soc-btn" disabled=${busy === x.id} onClick=${function () { mark(x, 'skip'); }}>Skip</button>`
                    : html`
                      ${x.dm && x.dm.what !== 'yes' && x.status === 'added' && html`<button type="button" class="em-soc-btn" disabled=${busy === x.id} onClick=${function () { mark(x, 'yes'); }}>They said yes</button>`}
                      ${x.dm && x.dm.what !== 'yes' && html`<button type="button" class="em-soc-btn" disabled=${busy === x.id} onClick=${function () { mark(x, 'undo'); }}>Undo</button>`}`}
                  </span>
                </div>`;
              })}
            </div>
          </div>`;
    }

    function SocInfluencersView(props) {
        var dState = useState({ loading: true, items: [], programs: [], currency: '$', err: '' }); var d = dState[0], setD = dState[1];
        var editState = useState(null); var edit = editState[0], setEdit = editState[1];
        var ekState = useState(0); var editKey = ekState[0], setEditKey = ekState[1];
        var MODES = [['campaigns', 'Campaigns'], ['find', 'Find creators'], ['followups', 'Follow-ups'], ['recruiting', 'Recruiting'], ['performance', 'Performance'], ['payments', 'Payments']];
        var modeState = useState(function () { var v = ''; try { v = sessionStorage.getItem('emSocInfMode.' + (SOC_OPTS.key || '') + cfg.currentUserId) || ''; } catch (e) {} return MODES.some(function (x) { return x[0] === v; }) ? v : 'campaigns'; });
        var mode = modeState[0], setModeRaw = modeState[1];
        function setMode(v) { setModeRaw(v); try { sessionStorage.setItem('emSocInfMode.' + (SOC_OPTS.key || '') + cfg.currentUserId, v); } catch (e) {} }
        function load() {
            socGet('influencers').then(function (r) { setD({ loading: false, items: r.items || [], programs: r.programs || [], currency: r.currency || '$', err: '' }); })
                .catch(function (e) { setD({ loading: false, items: [], programs: [], currency: '$', err: cleanError(e) }); });
        }
        useEffect(function () { load(); }, []);
        function open(x) { setEditKey(Date.now()); setEdit(x); }
        var shown = d.items.filter(function (x) { return !props.account || !x.account_id || String(x.account_id) === String(props.account); });
        var nav = html`<div class="em-soc-infnav" role="tablist" aria-label="Influencer tools">
          ${MODES.map(function (x) {
            return html`<button type="button" key=${x[0]} role="tab" aria-selected=${mode === x[0] ? 'true' : 'false'} class=${'em-soc-view' + (mode === x[0] ? ' is-active' : '')} onClick=${function () { setMode(x[0]); }}>${x[1]}</button>`;
          })}
        </div>`;
        if (mode !== 'campaigns') {
            var page = mode === 'find' ? html`<${SocInfFind} campaigns=${d.items} onChanged=${load} />` : mode === 'followups' ? html`<${SocInfFollowups} />` : mode === 'recruiting' ? html`<${SocInfRecruiting} campaigns=${d.items} currency=${d.currency} onChanged=${load} />`
                : (mode === 'performance' ? html`<${SocInfPerformance} campaigns=${d.items} currency=${d.currency} />`
                : html`<${SocInfPayments} campaigns=${d.items} currency=${d.currency} onChanged=${load} />`);
            return html`<div class="em-soc-infwrap">${props.views && html`<div class="em-soc-infwrap-top">${props.views}</div>`}${nav}<div class="em-soc-infpage-scroll">${page}</div></div>`;
        }
        return html`
          <div class="em-soc-infwrap">${nav}
          <div class=${'em-msgr em-msgr--socials' + (edit ? ' has-active' : '')}>
            <aside class="em-msgr-side">
              ${props.switcher}
              <div class="em-msgr-scroll">
                <div class="em-msgr-side-head"><button type="button" class="em-soc-btn is-primary em-soc-new" onClick=${function () { open(socCampBlank(props.accounts, props.account)); }}>＋ New campaign</button></div>
                <div class="em-msgr-list">
                  ${d.loading && html`<div class="em-msgr-empty-sm">Loading campaigns…</div>`}
                  ${d.err && html`<div class="em-msgr-empty-sm em-chat-err">${d.err}</div>`}
                  ${!d.loading && !d.err && shown.length === 0 && html`<div class="em-msgr-empty-sm">No campaigns yet. Create one, add influencers, and give each their own store code and tracked link.</div>`}
                  ${shown.map(function (x) {
                    return html`<button type="button" key=${x.id} class=${'em-soc-auto-card' + (edit && edit.id === x.id ? ' is-active' : '')} onClick=${function () { open(x); }}>
                      <span class="em-soc-auto-card-top">${x.account && html`<${SocPlatBadge} platform=${x.account.platform} />`}<b>${x.name}</b>
                        <span class=${'em-soc-chip' + (x.status === 'active' ? ' is-good' : '')}>${x.status === 'active' ? 'Active' : (x.status === 'ended' ? 'Ended' : 'Draft')}</span></span>
                      <span class="em-soc-auto-sum">${x.totals.influencers} influencer${x.totals.influencers === 1 ? '' : 's'} · ${x.totals.orders} orders · ${socMoney(d.currency, x.totals.revenue)}</span>
                    </button>`;
                  })}
                </div>
              </div>
            </aside>
            <section class="em-msgr-main">
              ${edit ? html`<${SocCampaignEditor} key=${'inf-' + editKey} item=${edit} accounts=${props.accounts} programs=${d.programs} currency=${d.currency}
                  onBack=${function () { setEdit(null); }}
                  onSaved=${function (r) { load(); if (r && r.id && !edit.id) setEdit(r); }}
                  onDeleted=${function () { setEdit(null); load(); }} />`
                : html`<div class="em-msgr-empty">
                  <div class="em-msgr-empty-orb">${emIco('users')}</div>
                  <h3>Influencer campaigns</h3>
                  <p>Recruit creators, give each their own store code and tracked link, onboard them, approve their content, and see the orders, revenue, commission and payments each one brings in.</p>
                </div>`}
            </section>
          </div></div>`;
    }

    function SocialsPane(props) {
        var accState = useState(null); var accounts = accState[0], setAccounts = accState[1];
        var accErrState = useState(''); var accErr = accErrState[0], setAccErr = accErrState[1];
        var selState = useState(function () {
            if (props.account) return String(props.account);
            try { return sessionStorage.getItem('emSocSel.' + (SOC_OPTS.key || '') + cfg.currentUserId) || ''; } catch (e) { return ''; }
        });
        var acct = selState[0], setAcctRaw = selState[1];
        var filterState = useState('all'); var filter = filterState[0], setFilter = filterState[1];
        var qState = useState(''); var q = qState[0], setQ = qState[1];
        var listState = useState({ loading: true, items: [], err: '' }); var list = listState[0], setList = listState[1];
        var activeState = useState(function () { var id = Number(window.EM_SOCIAL_OPEN_THREAD || 0); window.EM_SOCIAL_OPEN_THREAD = 0; return id || null; });
        var active = activeState[0], setActive = activeState[1];
        var setupState = useState(false); var setup = setupState[0], setSetup = setupState[1];
        var VIEWS = props.views || [['messages', 'Messages'], ['automations', 'Automations'], ['audiences', 'Audiences'], ['influencers', 'Influencers']];
        var viewIds = VIEWS.map(function (v) { return v[0]; });
        var viewState = useState(function () { var v = ''; try { v = sessionStorage.getItem('emSocView.' + (SOC_OPTS.key || '') + cfg.currentUserId) || ''; } catch (e) {} return viewIds.indexOf(v) >= 0 ? v : viewIds[0]; });
        var socView = viewState[0], setSocViewRaw = viewState[1];
        function setSocView(v) { setSocViewRaw(v); try { sessionStorage.setItem('emSocView.' + (SOC_OPTS.key || '') + cfg.currentUserId, v); } catch (e) {} }
        useEffect(function () { if ((window.EM_SOCIAL_OPEN_THREAD || active) && viewIds.indexOf('messages') >= 0) setSocViewRaw('messages'); }, []);
        useEffect(function () {
            if (props.account && String(props.account) !== String(acct)) {
                setAcctRaw(String(props.account));
                setActive(null);
            }
        }, [props.account]);
        var hdSlotState = useState(null); var hdSlot = hdSlotState[0], setHdSlot = hdSlotState[1];
        useEffect(function () { if (!props.lockAccount) setHdSlot(document.querySelector('.em-chat-panel .em-chat-panel-hdslot')); }, [props.lockAccount]);
        function setAcct(v) {
            setAcctRaw(v); setActive(null);
            if (!props.lockAccount) {
                try { sessionStorage.setItem('emSocSel.' + (SOC_OPTS.key || '') + cfg.currentUserId, v || ''); } catch (e) {}
            }
        }
        function loadAccounts() {
            return socGet('accounts').then(function (d) { setAccounts((d && d.items) || []); setAccErr(''); })
                .catch(function (e) { setAccounts([]); setAccErr(cleanError(e)); });
        }
        function loadList(quiet) {
            if (!quiet) setList(function (c) { return { loading: true, items: c.items, err: '' }; });
            var qs = '?filter=' + encodeURIComponent(filter) + (acct ? '&account=' + encodeURIComponent(acct) : '') + (q.trim() ? '&search=' + encodeURIComponent(q.trim()) : '');
            return socGet('threads' + qs).then(function (d) { setList({ loading: false, items: (d && d.items) || [], err: '' }); })
                .catch(function (e) { setList({ loading: false, items: [], err: cleanError(e) }); });
        }
        useEffect(function () { loadAccounts(); }, []);
        var lockedAcc = (props.lockAccount && accounts) ? (accounts.filter(function (a) { return String(a.id) === String(acct); })[0] || null) : null;
        var onCount = props.lockAccount ? (lockedAcc && lockedAcc.inbox_on ? 1 : 0) : (accounts ? accounts.filter(function (a) { return a.inbox_on; }).length : 0);
        useEffect(function () {
            if (!onCount) return;
            var h = setTimeout(function () { loadList(false); }, q ? 300 : 0);
            return function () { clearTimeout(h); };
        }, [filter, acct, q, onCount]);
        useEffect(function () {
            if (!onCount) return;
            var h = setInterval(function () { if (document.visibilityState === 'visible') { loadList(true); loadAccounts(); } }, 30000);
            return function () { clearInterval(h); };
        }, [filter, acct, q, onCount]);
        function refreshAll() { loadAccounts(); loadList(true); if (props.onChanged) props.onChanged(); }

        var switcher = VIEWS.length < 2 ? null : html`<div class=${'em-soc-views' + (props.topViews ? ' em-soc-views--top' : '')} role="tablist" aria-label="Socials view">
          ${VIEWS.map(function (v) {
            return html`<button type="button" key=${v[0]} role="tab" aria-selected=${socView === v[0] ? 'true' : 'false'}
              class=${'em-soc-view' + (socView === v[0] ? ' is-active' : '')} onClick=${function () { setSocView(v[0]); }}>${v[1]}</button>`;
          })}
        </div>`;
        var sideSwitcher = props.topViews ? null : switcher;
        var wrapTop = function (content) {
            return props.topViews
                ? html`<div class="em-soc-topviews">${switcher}<div class="em-soc-topviews-body">${content}</div></div>`
                : content;
        };
        var safeAccounts = accounts || [];
        var picker = props.lockAccount ? null : html`<${SocialAccountPicker} items=${safeAccounts} value=${acct} onChange=${setAcct} onManage=${function () { setSetup(true); }} />`;
        var inHeader = !props.lockAccount && !!(hdSlot && createPortal && window.innerWidth >= 720);
        var sideHead = (!inHeader && picker) || sideSwitcher ? html`<div>${!inHeader && picker}${sideSwitcher}</div>` : null;
        var FILTERS = [['all', 'All'], ['dm', 'DMs'], ['comment', 'Comments'], ['unread', 'Unread'], ['done', 'Done']];

        if (accounts === null) {
            return wrapTop(html`<div class="em-msgr em-msgr--socials">
              <aside class="em-msgr-side">${sideSwitcher}<div class="em-msgr-scroll"><div class="em-msgr-empty-sm">Loading social accounts…</div></div></aside>
              <section class="em-msgr-main"><div class="em-msgr-empty-sm">Loading social accounts…</div></section>
            </div>`);
        }
        if (accErr) {
            return wrapTop(html`<div class="em-msgr em-msgr--socials">
              <aside class="em-msgr-side">${sideSwitcher}<div class="em-msgr-scroll"><div class="em-msgr-empty-sm em-chat-err">${accErr}</div></div></aside>
              <section class="em-msgr-main"><div class="em-msgr-empty-sm em-chat-err">${accErr}</div></section>
            </div>`);
        }
        if (socView === 'influencers') {
            return wrapTop(html`<div class="em-soc-autowrap">${inHeader && createPortal(picker, hdSlot)}<${SocInfluencersView} accounts=${safeAccounts} account=${acct}
              switcher=${sideHead} views=${sideSwitcher} /></div>`);
        }
        if (socView === 'audiences') {
            return wrapTop(html`<div class="em-soc-autowrap">${inHeader && createPortal(picker, hdSlot)}<${SocAudiencesView} accounts=${safeAccounts} account=${acct}
              switcher=${sideHead} /></div>`);
        }
        if (socView === 'automations') {
            return wrapTop(html`<div class="em-soc-autowrap">${inHeader && createPortal(picker, hdSlot)}<${SocAutomationsView} accounts=${safeAccounts} account=${acct}
              switcher=${sideHead} /></div>`);
        }
        if (props.lockAccount && !lockedAcc) {
            return wrapTop(html`
              <div class="em-msgr em-msgr--socials">
                <aside class="em-msgr-side">
                  ${sideSwitcher}
                  <div class="em-msgr-scroll">
                    <div class="em-msgr-side-head em-msgr-side-head--search">
                      <div class="em-msgr-search">
                        <span class="em-msgr-search-ico">${emIco('search')}</span>
                        <input type="search" placeholder="Search names, messages and posts…" disabled value="" />
                      </div>
                    </div>
                    <div class="em-msgr-pills" role="tablist" aria-label="Filter">
                      ${FILTERS.map(function (f) {
                        return html`<button type="button" key=${f[0]} role="tab" aria-selected=${f[0] === 'all' ? 'true' : 'false'}
                          class=${'em-msgr-pill' + (f[0] === 'all' ? ' is-active' : '')} disabled>${f[1]}</button>`;
                      })}
                    </div>
                    <div class="em-msgr-list">
                      <div class="em-msgr-empty-sm">Direct messages and comment inboxes are currently supported for connected Facebook Pages and Instagram accounts.</div>
                    </div>
                  </div>
                </aside>
                <section class="em-msgr-main">
                  <div class="em-msgr-empty">
                    <div class="em-msgr-empty-orb">${emIco('socials')}</div>
                    <h3>Messages for this account</h3>
                    <p>Direct messages and comment inboxes are currently supported for connected Facebook Pages and Instagram accounts.</p>
                  </div>
                </section>
              </div>`);
        }
        if (setup || onCount === 0) {
            if (props.lockAccount) {
                return wrapTop(html`
                  <div class="em-msgr em-msgr--socials">
                    <aside class="em-msgr-side">
                      ${sideSwitcher}
                      <div class="em-msgr-scroll">
                        <div class="em-msgr-side-head em-msgr-side-head--search">
                          <div class="em-msgr-search">
                            <span class="em-msgr-search-ico">${emIco('search')}</span>
                            <input type="search" placeholder="Search names, messages and posts…" disabled value="" />
                          </div>
                        </div>
                        <div class="em-msgr-pills" role="tablist" aria-label="Filter">
                          ${FILTERS.map(function (f) {
                            return html`<button type="button" key=${f[0]} role="tab" aria-selected=${f[0] === 'all' ? 'true' : 'false'}
                              class=${'em-msgr-pill' + (f[0] === 'all' ? ' is-active' : '')} disabled>${f[1]}</button>`;
                          })}
                        </div>
                        <div class="em-msgr-list">
                          <div class="em-msgr-empty-sm">Turn on the inbox on the right to sync DMs and comments for this account.</div>
                        </div>
                      </div>
                    </aside>
                    <section class="em-msgr-main em-soc-setup-main">
                      <${SocialsSetup} accounts=${lockedAcc ? [lockedAcc] : safeAccounts} canClose=${onCount > 0} onClose=${function () { setSetup(false); loadList(false); }} onChanged=${refreshAll} />
                    </section>
                  </div>`);
            }
            return wrapTop(html`<div class="em-msgr em-msgr--socials em-soc-setup-wrap"><section class="em-msgr-main em-soc-setup-main">
              <${SocialsSetup} accounts=${safeAccounts} canClose=${onCount > 0} onClose=${function () { setSetup(false); loadList(false); }} onChanged=${refreshAll} />
            </section></div>`);
        }
        var unreadN = list.items.reduce(function (n, t) { return n + (t.unread > 0 ? 1 : 0); }, 0);
        return wrapTop(html`
          <div class=${'em-msgr em-msgr--socials' + (active ? ' has-active' : '')}>
            ${inHeader && createPortal(picker, hdSlot)}
            <aside class="em-msgr-side">
              ${!inHeader && picker}
              ${sideSwitcher}
              <div class="em-msgr-scroll">
                <div class="em-msgr-side-head em-msgr-side-head--search">
                  <div class="em-msgr-search">
                    <span class="em-msgr-search-ico">${emIco('search')}</span>
                    <input type="search" placeholder="Search names, messages and posts…" value=${q} onInput=${function (e) { setQ(e.target.value); }} />
                  </div>
                </div>
                <div class="em-msgr-pills" role="tablist" aria-label="Filter">
                  ${FILTERS.map(function (f) {
                    return html`<button type="button" key=${f[0]} role="tab" aria-selected=${filter === f[0] ? 'true' : 'false'}
                      class=${'em-msgr-pill' + (filter === f[0] ? ' is-active' : '')} onClick=${function () { setFilter(f[0]); setActive(null); }}>
                      ${f[1]}${f[0] === 'all' && unreadN > 0 ? html`<span class="em-msgr-badge">${unreadN}</span>` : null}</button>`;
                  })}
                </div>
                <div class="em-msgr-list">
                  ${list.loading && list.items.length === 0 && html`<div class="em-msgr-empty-sm">Loading messages…</div>`}
                  ${list.err && html`<div class="em-msgr-empty-sm em-chat-err">${list.err}</div>`}
                  ${!list.loading && !list.err && list.items.length === 0 && html`<div class="em-msgr-empty-sm">${q ? 'Nothing matches.' : (filter === 'done' ? 'Nothing marked done yet.' : 'No messages or comments yet. New ones appear here as they arrive.')}</div>`}
                  ${list.items.map(function (t, i) {
                    var c = t.contact || {};
                    var on = active === t.id;
                    return html`
                      <div key=${t.id} style=${{ '--em-i': Math.min(i, 12) }} class=${'em-msgr-conv em-soc-conv' + (t.unread > 0 ? ' is-unread' : '') + (on ? ' is-active' : '')}>
                        <button type="button" class="em-msgr-conv-main" onClick=${function () { setActive(t.id); }}>
                          <span class="em-msgr-ava-wrap em-soc-pick-face">
                            ${c.avatar ? html`<img class="em-msgr-ava" src=${c.avatar} alt="" loading="lazy" />` : html`<span class="em-msgr-ava em-msgr-ava--blank">${socWho(c).replace('@', '').charAt(0).toUpperCase()}</span>`}
                            <${SocPlatBadge} platform=${t.account.platform} />
                          </span>
                          <span class="em-msgr-conv-txt">
                            <span class="em-msgr-conv-top">
                              <span class="em-msgr-conv-name">${socWho(c)}${c.follows_you ? html`<span class="em-soc-follow" title="Follows you"></span>` : null}</span>
                              <span class="em-msgr-conv-time">${emShortDate(t.last_at)}</span>
                            </span>
                            <span class="em-msgr-conv-bot">
                              <span class="em-msgr-conv-prev">${t.kind === 'comment' ? html`<span class="em-soc-kind">Comment</span>` : null}${emDecode(t.excerpt) || 'No text'}</span>
                              ${t.unread > 0 && html`<span class="em-msgr-badge">${t.unread}</span>`}
                            </span>
                            ${!acct && html`<span class="em-soc-via">${t.account.name}</span>`}
                          </span>
                        </button>
                      </div>`;
                  })}
                </div>
              </div>
            </aside>
            <section class="em-msgr-main">
              ${active ? html`<${SocialThreadPane} key=${'soc-' + active} id=${active}
                  onBack=${function () { setActive(null); loadList(true); }}
                  onRead=${function () { loadList(true); loadAccounts(); if (props.onChanged) props.onChanged(); }}
                  onChanged=${function () { loadList(true); loadAccounts(); if (props.onChanged) props.onChanged(); }} />`
                : html`
                <div class="em-msgr-empty">
                  <div class="em-msgr-empty-orb">${emIco('socials')}</div>
                  <h3>Your social messages</h3>
                  <p>Direct messages and comments from your Instagram and Facebook accounts. Pick one on the left to reply.</p>
                </div>`}
            </section>
          </div>`);
    }


    // Results strip (2026-12-01): visits from the web app's own GA4 (utm tags on posts, DMs and influencer links) + store orders.
    function SocResults(props) {
        var daysState = useState(30); var days = daysState[0], setDays = daysState[1];
        var dState = useState({ loading: true, data: null, err: '' }); var d = dState[0], setD = dState[1];
        var openState = useState(false); var open = openState[0], setOpen = openState[1];
        var anState = useState(false); var an = anState[0], setAn = anState[1];
        useEffect(function () {
            setD(function (c) { return { loading: true, data: c.data, err: '' }; });
            socGet('results?tab=' + encodeURIComponent(props.tab) + '&days=' + days).then(function (r) { setD({ loading: false, data: r, err: '' }); })
                .catch(function (e) { setD({ loading: false, data: null, err: cleanError(e) }); });
        }, [props.tab, days]);
        var r = d.data, ga = r && r.ga, st = r && r.store, cur = (st && st.currency) || '$';
        function money(n) { n = Number(n) || 0; var w = Math.round(n * 100) % 100 === 0; return cur + n.toLocaleString(undefined, { minimumFractionDigits: w ? 0 : 2, maximumFractionDigits: 2 }); }
        var title = { posts: 'Visits from your social posts', messages: 'Visits from DMs and automations', influencers: 'Visits and sales from influencers' }[props.tab] || 'Results';
        return html`
          <section class="em-soc-results" aria-label=${title}>
            <div class="em-soc-results-head">
              <b>${title}</b>
              <span class="em-msgr-pills">${[7, 30, 90].map(function (n) {
                return html`<button type="button" key=${n} class=${'em-msgr-pill' + (days === n ? ' is-active' : '')} onClick=${function () { setDays(n); }}>${n} days</button>`;
              })}</span>
            </div>
            ${d.err && html`<p class="em-soc-note is-err">${d.err}</p>`}
            ${r && html`
              <div key="tiles" class="em-soc-stats em-soc-results-tiles">
                <div class="em-soc-stat"><b>${ga && ga.connected ? (ga.totals.sessions || 0).toLocaleString() : '—'}</b><span>Visits</span></div>
                <div class="em-soc-stat"><b>${ga && ga.connected ? (ga.totals.engaged || 0).toLocaleString() : '—'}</b><span>Engaged visits</span></div>
                <div class="em-soc-stat"><b>${ga && ga.connected ? (ga.totals.key_events || 0).toLocaleString() : '—'}</b><span>Key events</span></div>
                <div class="em-soc-stat"><b>${st ? st.orders : 0}</b><span>Orders</span></div>
                <div class="em-soc-stat"><b>${money(st ? st.revenue : 0)}</b><span>Store revenue</span></div>
              </div>
              ${ga && !ga.connected && html`<p key="nc" class="em-soc-hint">Connect Google Analytics in <a href=${r.analytics_url || '#'}>Marketing → Analytics</a> to see visits and key events here. Orders come from your store either way.</p>`}
              ${ga && ga.error && html`<p key="gerr" class="em-soc-note is-err">Google Analytics: ${ga.error}</p>`}
              ${ga && ga.connected && ga.rows && ga.rows.length > 0 && html`
                <button key="more" type="button" class="em-soc-btn em-soc-results-more" aria-expanded=${open ? 'true' : 'false'} onClick=${function () { setOpen(!open); }}>${open ? 'Hide breakdown' : 'Breakdown by ' + (props.tab === 'posts' ? 'account' : 'campaign')}</button>
                ${open && html`<div key="tbl" class="em-soc-results-table" role="table">
                  <div class="em-soc-results-row is-head" role="row"><span>${props.tab === 'posts' ? 'Account' : 'Campaign'}</span><span>Visits</span><span>Key events</span><span>Revenue</span></div>
                  ${ga.rows.map(function (x) {
                    return html`<div key=${x.key} class="em-soc-results-row" role="row"><span>${x.label}</span><span>${(x.sessions || 0).toLocaleString()}</span><span>${(x.key_events || 0).toLocaleString()}</span><span>${money(x.revenue)}</span></div>`;
                  })}
                </div>`}`}
              ${props.tab === 'posts' && html`<button key="an" type="button" class="em-soc-results-link em-san-open" aria-expanded=${an ? 'true' : 'false'} onClick=${function () { setAn(!an); }}>${an ? 'Hide social media analytics' : 'Open social media analytics'} ${an ? '↑' : '↓'}</button>`}`}
            ${d.loading && !r && html`<div class="em-msgr-empty-sm">Loading results…</div>`}
            ${an && html`<${SocAnalytics} days=${days} />`}
          </section>`;
    }

    // Social media analytics (2026-12-22): blog-manager BM_Social_Analytics through social-inbox/analytics —
    // reach, engagement and clicks from the networks, visits from GA4, sign-ups and store orders from tagged links.
    function SocAnalytics(props) {
        var sState = useState({ loading: true, data: null, err: '' }); var s = sState[0], setS = sState[1];
        useEffect(function () {
            setS(function (c) { return { loading: true, data: c.data, err: '' }; });
            socGet('analytics?days=' + props.days).then(function (r) { setS({ loading: false, data: r, err: '' }); })
                .catch(function (e) { setS({ loading: false, data: null, err: cleanError(e) }); });
        }, [props.days]);
        var a = s.data;
        if (s.err) return html`<div class="em-san"><p class="em-soc-note is-err">${s.err}</p></div>`;
        if (!a) return html`<div class="em-san"><div class="em-msgr-empty-sm">Loading social media analytics…</div></div>`;
        var cur = a.currency || '$';
        function num(n) { return (Number(n) || 0).toLocaleString(); }
        function money(n) { n = Number(n) || 0; var w = Math.round(n * 100) % 100 === 0; return cur + n.toLocaleString(undefined, { minimumFractionDigits: w ? 0 : 2, maximumFractionDigits: 2 }); }
        function delta(now, before) {
            now = Number(now) || 0; before = Number(before) || 0;
            if (!before) return now ? html`<small class="em-san-d is-up">new</small>` : null;
            var p = Math.round((now - before) / before * 100);
            return html`<small class=${'em-san-d ' + (p > 0 ? 'is-up' : (p < 0 ? 'is-down' : ''))}>${p > 0 ? '▲ ' : (p < 0 ? '▼ ' : '')}${Math.abs(p)}% vs previous period</small>`;
        }
        var DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        var PN = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', twitter: 'X', x: 'X', pinterest: 'Pinterest', bluesky: 'Bluesky', mastodon: 'Mastodon', threads: 'Threads' };
        function plat(k) { k = String(k || ''); return PN[k] || (k.charAt(0).toUpperCase() + k.slice(1)); }
        function hr(h) { return (h % 12 || 12) + (h < 12 ? ' AM' : ' PM'); }
        function day(iso) { var d = new Date(String(iso).replace(' ', 'T')); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
        var t = a.totals || {}, pv = a.prev || {}, series = a.series || [];
        var maxV = Math.max.apply(null, series.map(function (x) { return x.visits; }).concat([1]));
        var ga = a.ga || {};
        if (!a.has_accounts) return html`<div class="em-san"><p class="em-soc-hint">Connect a social account to see its analytics here.</p></div>`;
        var grid = { gridTemplateColumns: 'minmax(0, 2fr) repeat(6, minmax(64px, 1fr))' };
        return html`
          <div class="em-san" aria-label="Social media analytics">
            <div class="em-san-head"><b>Social media analytics</b><span>Last ${a.days} days, every connected account</span></div>
            <div class="em-soc-stats em-soc-results-tiles em-san-tiles">
              <div class="em-soc-stat"><b>${num(t.posts)}</b><span>Posts published</span>${delta(t.posts, pv.posts)}</div>
              <div class="em-soc-stat"><b>${num(t.reach)}</b><span>Reach</span>${delta(t.reach, pv.reach)}</div>
              <div class="em-soc-stat"><b>${num(t.engagement)}</b><span>Engagement</span>${delta(t.engagement, pv.engagement)}</div>
              <div class="em-soc-stat"><b>${num(t.clicks)}</b><span>Link clicks</span>${delta(t.clicks, pv.clicks)}</div>
              <div class="em-soc-stat"><b>${ga.ok ? num(t.visits) : '—'}</b><span>Social visits</span>${ga.ok ? delta(t.visits, pv.visits) : null}</div>
              <div class="em-soc-stat"><b>${num(t.signups)}</b><span>Sign-ups</span></div>
              <div class="em-soc-stat"><b>${num(t.orders)}</b><span>Orders</span></div>
              <div class="em-soc-stat"><b>${money(t.revenue)}</b><span>Revenue</span></div>
            </div>
            ${!ga.ok && ga.error && html`<p class="em-soc-hint">Visits need Google Analytics: ${ga.error}. Reach, engagement and orders still show.</p>`}
            ${ga.ok && series.length > 0 && html`
              <figure class="em-san-trend">
                <figcaption>Visits from social, per day</figcaption>
                <div class="em-san-bars" role="img" aria-label=${'Visits from social per day, ' + num(t.visits) + ' in total'}>
                  ${series.map(function (x) {
                    var tip = day(x.date) + ': ' + num(x.visits) + ' visit' + (x.visits === 1 ? '' : 's') + (x.posts ? ', ' + x.posts + ' post' + (x.posts === 1 ? '' : 's') + ' published' : '');
                    return html`<span key=${x.date} class="em-san-bar" title=${tip}><i style=${{ height: Math.max(x.visits ? 4 : 0, Math.round(x.visits / maxV * 100)) + '%' }}></i>${x.posts ? html`<em aria-hidden="true"></em>` : null}</span>`;
                  })}
                </div>
                <div class="em-san-axis"><span>${day(series[0].date)}</span><span>Dot = a post went out</span><span>${day(series[series.length - 1].date)}</span></div>
              </figure>`}
            ${(a.channels || []).length > 0 && html`
              <div class="em-san-sec"><h4>By account</h4>
                <div class="em-soc-results-table" role="table">
                  <div class="em-soc-results-row is-head" role="row" style=${grid}><span>Account</span><span>Posts</span><span>Reach</span><span>Engagement</span><span>Clicks</span><span>Visits</span><span>Revenue</span></div>
                  ${a.channels.map(function (c) {
                    return html`<div key=${c.id} class="em-soc-results-row" role="row" style=${grid}><span>${c.name} <small class="em-san-plat">${plat(c.platform)}</small></span><span>${num(c.posts)}</span><span>${num(c.reach)}</span><span>${num(c.engagement)}</span><span>${num(c.clicks)}</span><span>${ga.ok ? num(c.visits) : '—'}</span><span>${money(c.revenue)}</span></div>`;
                  })}
                </div></div>`}
            ${(a.posts || []).length > 0 && html`
              <div class="em-san-sec"><h4>Top posts</h4>
                <ol class="em-san-posts">
                  ${a.posts.slice(0, 8).map(function (p) {
                    return html`<li key=${p.id}><div class="em-san-post-top"><b>${p.account}</b><span>${plat(p.platform)} · ${day(p.sent_at)}</span>${p.url && html`<a class="em-soc-results-link" href=${p.url} target="_blank" rel="noopener">View post ↗</a>`}</div>
                      <p>${p.message}</p>
                      <div class="em-san-post-m"><span>${num(p.reach)} reach</span><span>${num(p.engagement)} engagement</span><span>${num(p.clicks)} clicks</span>${ga.ok && html`<span>${num(p.visits)} visits</span>`}${p.orders > 0 && html`<span>${p.orders} order${p.orders === 1 ? '' : 's'} · ${money(p.revenue)}</span>`}</div></li>`;
                  })}
                </ol></div>`}
            ${((a.best_cells || []).length > 0 || (a.post_times || []).length > 0) && html`
              <div class="em-san-sec em-san-times"><h4>Best times to post</h4>
                ${(a.best_cells || []).length > 0 && html`<p><span>When social visitors arrive</span>${a.best_cells.slice(0, 3).map(function (c) { return html`<b key=${c.dow + '-' + c.hour}>${DN[c.dow]} ${hr(c.hour)}</b>`; })}</p>`}
                ${(a.post_times || []).length > 0 && html`<p><span>When your posts get the most engagement</span>${a.post_times.slice(0, 3).map(function (c) { return html`<b key=${c.dow + '-' + c.hour}>${DN[c.dow]} ${hr(c.hour)}</b>`; })}</p>`}
              </div>`}
            ${!(a.posts || []).length && html`<p class="em-soc-hint">No posts were published in the last ${a.days} days.</p>`}
          </div>`;
    }
        return { SocialsPane: SocialsPane, SocResults: SocResults };
    }
    var EmSoc = cfg.hasSocials ? emMakeSocials(cfg.socialsRoot, { key: '' }) : null;
    window.GendSocials = {
        make: emMakeSocials,
        // mount(el, { root, key, views: [[id, label]...], results: 'messages'|'influencers'|'posts'|'', account, lockAccount, topViews })
        mount: function (el, opts) {
            if (!el || !opts || !opts.root) return;
            var S = emMakeSocials(opts.root, { key: opts.key || 'g', connectHint: opts.connectHint || '' });
            var mountKey = 'soc-' + (opts.account || 'all') + '-' + (opts.lockAccount ? '1' : '0') + '-' + (opts.topViews ? 't' : 's');
            var tree = html`<div key=${mountKey} class="gend-soc-portal-inner">${opts.results ? html`<${S.SocResults} tab=${opts.results} />` : null}
              <div class="gend-soc-portal-app"><${S.SocialsPane} views=${opts.views || null} account=${opts.account ? String(opts.account) : ''} lockAccount=${!!opts.lockAccount} topViews=${!!opts.topViews} /></div></div>`;
            if (!opts.views) tree = html`<${S.SocResults} key=${mountKey} tab=${opts.results || 'posts'} />`;
            if (wp.element.createRoot) {
                try {
                    if (!el._gSocRoot) el._gSocRoot = wp.element.createRoot(el);
                    el._gSocRoot.render(tree);
                    return;
                } catch (e) {}
            }
            if (typeof wp.element.render === 'function') wp.element.render(tree, el);
        },
    };
    try { window.dispatchEvent(new CustomEvent('gend-socials:ready')); } catch (e) {}

    // Apps tab (owner 2026-11-14): a group chat channel, shown with Social Profiles' chat screen
    // (window.GendGroupChat from social-network assets/group-chat/group-chat.js).
    function ChannelPane(props) {
        var ref = useRef(null);
        useEffect(function () {
            var node = ref.current;
            if (node && window.GendGroupChat) { window.GendGroupChat.mount(node, { group: props.group, channel: props.channel }); }
            return function () { if (node && window.GendGroupChat) { window.GendGroupChat.unmount(node); } };
        }, [props.group, props.channel]);
        return html`
          <div class="em-gchat-pane">
            <div class="em-gchat-head">
              <button type="button" class="em-gchat-back" aria-label="Back" onClick=${function () { props.onBack && props.onBack(); }}>‹</button>
              ${props.avatar ? html`<img class="em-msgr-ava em-msgr-ava--sq" src=${props.avatar} alt="" />` : null}
              <span class="em-gchat-title">${props.title}</span>
              ${props.url ? html`<a class="em-gchat-open" href=${props.url + 'members-hub/?gm_tab=chat'}>Open</a>` : null}
            </div>
            ${window.GendGroupChat
              ? html`<div ref=${ref} class="gend-gchat gend-gchat--embed"></div>`
              : html`<div class="em-msgr-empty-sm">Group chat is not available on this site.</div>`}
          </div>`;
    }

    // v8.5: Projects tab — view DROPDOWN above the project cards, mirroring
    // the sections of the group's own /projects/ page (e.g.
    // /groups/<slug>/projects/): Projects workspace (the cards), Proposals,
    // My Tasks, and the group projects Calendar. Each view reads the SAME
    // stores those page panels render from, via the psoo-pm/v1 REST wrappers
    // (the page panels themselves are admin-ajax + psoo_pm_nonce, which this
    // widget can't call). Group scope comes from the ONE selector at the top
    // of the widget (GroupContextBar / ctxGid).
    // "＋ New Project" popup — mirrors the group page's launcher wizard:
    // step 1 is the same three contract-type cards; Self Build creates the
    // project right here (psoo-pm/v1 POST /groups/{id}/projects — the same
    // route the desktop "Push to Hub" uses); the two CONTRACT types need the
    // full wizard (templates, task plans, checkout), so they deep-link to
    // the group's Projects page where it lives.
    var EM_PROJ_TYPES = [
        ['self_build', '🛠', 'Self Build', 'You architect and run the build yourself — start a blank project right here.'],
        ['task_execution_contracts', '📁', 'Task Execution Contract', 'Hire specialists to execute predefined tasks. Launches the full wizard (templates, task plans, checkout) on the group page.'],
        ['investment_contracts', '➕', 'Investment Contract', 'Raise capital against verifiable project deliverables. Launches the full wizard on the group page.'],
    ];
    function ProjNewModal(props) {
        var stepState = useState('type'); var step = stepState[0], setStep = stepState[1];
        var typeState = useState(''); var type = typeState[0], setType = typeState[1];
        var gState = useState(null); var groups = gState[0], setGroups = gState[1];
        var gidState = useState(Number(props.ctxGid) || 0); var gid = gidState[0], setGid = gidState[1];
        var tState = useState(''); var title = tState[0], setTitle = tState[1];
        var dState = useState(''); var desc = dState[0], setDesc = dState[1];
        var cState = useState(''); var category = cState[0], setCategory = cState[1];
        var busyState = useState(false); var busy = busyState[0], setBusy = busyState[1];
        var errState = useState(''); var err = errState[0], setErr = errState[1];

        useEffect(function () {
            apiFetch({ url: wpJsonRoot + 'buddypress/v1/groups?user_id=' + cfg.currentUserId + '&per_page=100', method: 'GET' })
                .then(function (list) {
                    setGroups((Array.isArray(list) ? list : []).map(function (g) {
                        return { id: Number(g.id), name: g.name || ('Group #' + g.id), link: g.link || '' };
                    }));
                })
                .catch(function () { setGroups([]); });
        }, []);

        function groupById(id) {
            return (groups || []).filter(function (g) { return g.id === Number(id); })[0] || null;
        }
        function pickType(t) {
            setType(t);
            setStep(t === 'self_build' ? 'form' : 'link');
        }
        function create() {
            if (!gid) { setErr('Pick a business group first.'); return; }
            if (!title.trim()) { setErr('Project title is required.'); return; }
            setBusy(true); setErr('');
            apiFetch({
                url: wpJsonRoot + 'psoo-pm/v1/groups/' + gid + '/projects',
                method: 'POST',
                data: { title: title.trim(), description: desc, category: category },
            })
                .then(function (d) {
                    if (!d || !d.ok || !d.project) { throw new Error((d && d.error) || 'create failed'); }
                    var g = groupById(gid);
                    props.onCreated({
                        id: Number(d.project.id),
                        title: title.trim(),
                        groupId: gid,
                        groupName: g ? g.name : '',
                        avatar: '',
                        link: (g && g.link ? String(g.link).replace(/\/+$/, '') : '') + '/business-plan/?pm_project=' + Number(d.project.id),
                        description: desc,
                        status: 0,
                        tasksDone: 0, tasksTotal: 0, members: 1,
                        category: (props.categories && props.categories[category]) || '',
                        color: '',
                    });
                })
                .catch(function (e) { setBusy(false); setErr(cleanError(e)); });
        }
        function openFullWizard() {
            var g = groupById(gid);
            if (!g || !g.link) { setErr('Pick a business group first.'); return; }
            window.location.href = String(g.link).replace(/\/+$/, '') + '/projects/?tab=projects';
        }

        var groupSelect = html`
          <label class="em-chat-agent-field">
            <span>Business group</span>
            <select value=${gid || ''} onChange=${function (e) { setGid(Number(e.target.value) || 0); }}>
              <option value="">${groups === null ? 'Loading groups…' : '— pick a group'}</option>
              ${(groups || []).map(function (g) {
                return html`<option key=${g.id} value=${g.id}>${g.name}</option>`;
              })}
            </select>
          </label>`;

        var modal = html`
          <div class="em-chat-agent-modal em-chat-projnew-modal" role="dialog" aria-modal="true" aria-label="New project">
            <div class="em-chat-agent-backdrop" onClick=${props.onClose}></div>
            <div class="em-chat-agent-dialog em-chat-projnew-dialog">
              <header class="em-chat-agent-head">
                <span class="em-chat-agent-title">${step === 'type' ? 'Start a new project' : (step === 'form' ? 'Self Build project' : 'Contract project')}</span>
                <button type="button" class="em-chat-agent-x" onClick=${props.onClose} aria-label="Close">×</button>
              </header>
              <div class="em-chat-agent-body">
                ${step === 'type' && html`
                  <div class="em-chat-projnew-prompt">What kind of project contract are you launching?</div>
                  <div class="em-chat-projnew-grid">
                    ${EM_PROJ_TYPES.map(function (t) {
                      return html`
                        <button type="button" key=${t[0]} class="em-chat-projnew-card" onClick=${function () { pickType(t[0]); }}>
                          <span class="em-chat-projnew-ico" aria-hidden="true">${t[1]}</span>
                          <span class="em-chat-projnew-name">${t[2]}</span>
                          <span class="em-chat-projnew-desc">${t[3]}</span>
                        </button>`;
                    })}
                  </div>
                `}
                ${step === 'form' && html`
                  <button type="button" class="em-chat-projnew-back" onClick=${function () { setStep('type'); setErr(''); }}>← Back</button>
                  ${groupSelect}
                  <label class="em-chat-agent-field">
                    <span>Project title *</span>
                    <input type="text" value=${title} placeholder="Enter project name…"
                      onInput=${function (e) { setTitle(e.target.value); }} />
                  </label>
                  <label class="em-chat-agent-field">
                    <span>Description</span>
                    <textarea rows="3" value=${desc} placeholder="What is this project about?"
                      onInput=${function (e) { setDesc(e.target.value); }}></textarea>
                  </label>
                  <label class="em-chat-agent-field">
                    <span>Category</span>
                    <select value=${category} onChange=${function (e) { setCategory(e.target.value); }}>
                      <option value="">— Uncategorized —</option>
                      ${Object.keys(props.categories || {}).map(function (slug) {
                        return html`<option key=${slug} value=${slug}>${props.categories[slug]}</option>`;
                      })}
                    </select>
                  </label>
                `}
                ${step === 'link' && html`
                  <button type="button" class="em-chat-projnew-back" onClick=${function () { setStep('type'); setErr(''); }}>← Back</button>
                  ${groupSelect}
                  <div class="em-chat-seq-ws-note-inline">
                    ${(EM_PROJ_TYPES.filter(function (t) { return t[0] === type; })[0] || [])[2] || 'Contract'} projects
                    go through the full launch wizard — proposal templates, task-plan design and checkout —
                    which lives on the group's Projects page. You'll land there with the wizard one click away.
                  </div>
                `}
                ${err && html`<div class="em-chat-seq-note is-err" style=${{ margin: '10px 0 0' }}>${err}</div>`}
              </div>
              ${step !== 'type' && html`
                <footer class="em-chat-agent-foot">
                  <button type="button" class="em-chat-agent-cancel" onClick=${props.onClose}>Cancel</button>
                  ${step === 'form'
                    ? html`<button type="button" class="em-chat-agent-submit" disabled=${busy} onClick=${create}>${busy ? 'Creating…' : 'Create Project'}</button>`
                    : html`<button type="button" class="em-chat-agent-submit" onClick=${openFullWizard}>Open the full wizard →</button>`}
                </footer>
              `}
            </div>
          </div>`;
        return createPortal ? createPortal(modal, document.body) : modal;
    }

    // "＋ Invite new" popup (Messages → Members) — grafts the SAME Invite
    // panel the profile's Connections → Invite sub-tab renders
    // (/members/{me}/friends/ → Invite), fetched bare via the
    // gs_invite_panel_fragment admin-ajax endpoint. The fragment is
    // self-contained: scoped .gs-invite-* styles + an inline IIFE that
    // bootstraps by the wrap's unique id — innerHTML leaves scripts inert,
    // so each one is re-created to execute.
    function InviteNewModal(props) {
        var st = useState({ loading: true });
        var state = st[0], setState = st[1];
        var fullState = useState(false); var full = fullState[0], setFull = fullState[1];
        // The frame asks for the whole screen while one of its own popups (email invites / social posts) is open.
        useEffect(function () {
            function onMsg(e) {
                if (e.origin !== window.location.origin || !e.data || typeof e.data.emInviteFull === 'undefined') return;
                setFull(!!e.data.emInviteFull);
            }
            window.addEventListener('message', onMsg);
            return function () { window.removeEventListener('message', onMsg); };
        }, []);
        var frameSrc = wpJsonRoot.replace(/wp-json\/?$/, '') + 'wp-admin/admin-ajax.php?action=em_invite_frame';
        var modal = html`
          <div class="em-chat-agent-modal em-chat-invite-modal" role="dialog" aria-modal="true" aria-label="Grow your network">
            <div class="em-chat-agent-backdrop" onClick=${props.onClose}></div>
            <div class=${'em-chat-agent-dialog em-chat-invite-dialog' + (full ? ' is-full' : '')}>
              <header class="em-chat-agent-head">
                <span class="em-chat-agent-title">Grow your network</span>
                <button type="button" class="em-chat-agent-x" onClick=${props.onClose} aria-label="Close">×</button>
              </header>
              <div class="em-chat-agent-body em-chat-invite-body">
                ${state.loading && html`<div class="em-chat-panel-empty">Loading the invite panel…</div>`}
                <iframe class="em-chat-invite-frame" title="Invite new members" src=${frameSrc}
                  onLoad=${function () { setState({ loading: false }); }}></iframe>
              </div>
            </div>
          </div>`;
        return createPortal ? createPortal(modal, document.body) : modal;
    }

    // Reusable themed one-field prompt modal (replaces native window.prompt,
    // which paints OS chrome that clashes with the widget). Reuses the
    // agent-modal classes, portaled to <body>.
    function EmPromptModal(props) {
        var vState = useState(props.initial || ''); var v = vState[0], setV = vState[1];
        var busyState = useState(false); var busy = busyState[0], setBusy = busyState[1];
        var errState = useState(''); var err = errState[0], setErr = errState[1];
        function submit() {
            var clean = v.trim();
            if (!clean) { setErr((props.label || 'Name') + ' is required.'); return; }
            setBusy(true); setErr('');
            Promise.resolve(props.onSubmit(clean))
                .catch(function (e) { setBusy(false); setErr(cleanError(e) || 'Could not save.'); });
        }
        var modal = html`
          <div class="em-chat-agent-modal" role="dialog" aria-modal="true" aria-label=${props.title || 'New'}>
            <div class="em-chat-agent-backdrop" onClick=${props.onCancel}></div>
            <div class="em-chat-agent-dialog em-chat-prompt-dialog">
              <header class="em-chat-agent-head">
                <span class="em-chat-agent-title">${props.title || 'New'}</span>
                <button type="button" class="em-chat-agent-x" onClick=${props.onCancel} aria-label="Close">×</button>
              </header>
              <div class="em-chat-agent-body">
                <label class="em-chat-agent-field">
                  <span>${props.label || 'Name'}</span>
                  <input type="text" value=${v} placeholder=${props.placeholder || ''} autoFocus
                    onInput=${function (e) { setV(e.target.value); }}
                    onKeyDown=${function (e) { if (e.key === 'Enter') { submit(); } if (e.key === 'Escape') { props.onCancel(); } }} />
                </label>
                ${props.hint && html`<small class="em-chat-agent-help">${props.hint}</small>`}
                ${err && html`<div class="em-chat-seq-note is-err" style=${{ margin: '10px 0 0' }}>${err}</div>`}
              </div>
              <footer class="em-chat-agent-foot">
                <button type="button" class="em-chat-agent-cancel" onClick=${props.onCancel}>Cancel</button>
                <button type="button" class="em-chat-agent-submit" disabled=${busy} onClick=${submit}>
                  ${busy ? '…' : (props.submitLabel || 'Create')}
                </button>
              </footer>
            </div>
          </div>`;
        return createPortal ? createPortal(modal, document.body) : modal;
    }

    // Reusable themed section dropdown (glass style, matches the group
    // picker) — options are [value, icon, label] triples. Used by the
    // Agents tab; the Projects tab renders the same markup inline.
    function EmViewSelect(props) {
        var openState = useState(false); var open = openState[0], setOpen = openState[1];
        var wrapRef = wp.element.useRef ? wp.element.useRef(null) : { current: null };
        useEffect(function () {
            if (!open) return;
            function onDocClick(e) {
                if (wrapRef.current && !wrapRef.current.contains(e.target)) { setOpen(false); }
            }
            document.addEventListener('mousedown', onDocClick, true);
            document.addEventListener('touchstart', onDocClick, true);
            return function () {
                document.removeEventListener('mousedown', onDocClick, true);
                document.removeEventListener('touchstart', onDocClick, true);
            };
        }, [open]);
        var opts = props.options || [];
        var current = opts.filter(function (v) { return v[0] === props.value; })[0] || opts[0] || ['', '', ''];
        return html`
          <div class="em-chat-proj-bar em-chat-viewsel-bar" ref=${wrapRef}>
            <button type="button" class="em-chat-viewsel-btn" aria-haspopup="listbox" aria-expanded=${open ? 'true' : 'false'}
              aria-label=${props.ariaLabel || 'Section'}
              onClick=${function () { setOpen(!open); }}>
              <span class="em-chat-viewsel-ico" aria-hidden="true">${current[1]}</span>
              <span class="em-chat-viewsel-name">${current[2]}</span>
              <span class="em-chat-viewsel-caret" aria-hidden="true">▾</span>
            </button>
            ${open && html`
              <div class="em-chat-viewsel-list" role="listbox">
                ${opts.map(function (v) {
                  return html`
                    <button type="button" key=${v[0]} role="option" aria-selected=${props.value === v[0] ? 'true' : 'false'}
                      class=${'em-chat-viewsel-item' + (props.value === v[0] ? ' is-current' : '')}
                      onClick=${function () { props.onChange && props.onChange(v[0]); setOpen(false); }}>
                      <span class="em-chat-viewsel-ico" aria-hidden="true">${v[1]}</span>
                      <span class="em-chat-viewsel-name">${v[2]}</span>
                    </button>`;
                })}
              </div>
            `}
          </div>`;
    }

    var EM_PROJ_VIEWS = [
        ['projects',  '📁', 'Projects workspace'],
        ['proposals', '📄', 'Proposals'],
        ['my-tasks',  '✅', 'My Tasks'],
        ['calendar',  '📅', 'Calendar'],
    ];
    function ProjectsPane(props) {
        var viewState = useState('projects'); var view = viewState[0], setView = viewState[1];
        var ctxGid = (props && Number(props.ctxGid)) || 0;
        // Custom themed dropdown — a native <select> paints its option list
        // with OS chrome (grey/system colors) that clashes with the widget's
        // glass theme; this mirrors the GroupContextBar picker instead.
        var openState = useState(false); var open = openState[0], setOpen = openState[1];
        var wrapRef = wp.element.useRef ? wp.element.useRef(null) : { current: null };
        useEffect(function () {
            if (!open) return;
            function onDocClick(e) {
                if (wrapRef.current && !wrapRef.current.contains(e.target)) { setOpen(false); }
            }
            document.addEventListener('mousedown', onDocClick, true);
            document.addEventListener('touchstart', onDocClick, true);
            return function () {
                document.removeEventListener('mousedown', onDocClick, true);
                document.removeEventListener('touchstart', onDocClick, true);
            };
        }, [open]);
        var current = EM_PROJ_VIEWS.filter(function (v) { return v[0] === view; })[0] || EM_PROJ_VIEWS[0];
        return html`
          <div class="em-chat-projects-pane">
            <div class="em-chat-proj-bar em-chat-viewsel-bar" ref=${wrapRef}>
              <button type="button" class="em-chat-viewsel-btn" aria-haspopup="listbox" aria-expanded=${open ? 'true' : 'false'}
                onClick=${function () { setOpen(!open); }}>
                <span class="em-chat-viewsel-ico" aria-hidden="true">${current[1]}</span>
                <span class="em-chat-viewsel-name">${current[2]}</span>
                <span class="em-chat-viewsel-caret" aria-hidden="true">▾</span>
              </button>
              ${open && html`
                <div class="em-chat-viewsel-list" role="listbox">
                  ${EM_PROJ_VIEWS.map(function (v) {
                    return html`
                      <button type="button" key=${v[0]} role="option" aria-selected=${view === v[0] ? 'true' : 'false'}
                        class=${'em-chat-viewsel-item' + (view === v[0] ? ' is-current' : '')}
                        onClick=${function () { setView(v[0]); setOpen(false); }}>
                        <span class="em-chat-viewsel-ico" aria-hidden="true">${v[1]}</span>
                        <span class="em-chat-viewsel-name">${v[2]}</span>
                      </button>`;
                  })}
                </div>
              `}
            </div>
            ${view === 'projects' && html`<${ProjectCardsPane} onClosePanel=${props.onClosePanel} ctxGid=${ctxGid} />`}
            ${view === 'proposals' && html`<${ProjectProposalsPane} ctxGid=${ctxGid} />`}
            ${view === 'my-tasks' && html`<${ProjectMyTasksPane} onClosePanel=${props.onClosePanel} ctxGid=${ctxGid} />`}
            ${view === 'calendar' && html`<${ProjectCalendarPane} ctxGid=${ctxGid} />`}
          </div>
        `;
    }

    // Projects → Proposals view: the group's proposal board (st_proposal
    // posts linked via _stp_group_id/_psoo_group_id), read through
    // psoo-pm/v1/groups/{id}/proposals. Server enforces the same audience
    // as the page's Proposals tab (site admin / group admin+mod / assigned
    // consultant) and answers can_view:false for everyone else.
    function ProjectProposalsPane(props) {
        var gid = Number(props.ctxGid) || 0;
        var st = useState({ loading: false, canView: true, rows: [], boardUrl: '', err: '' });
        var state = st[0], setState = st[1];

        useEffect(function () {
            if (!gid) { setState({ loading: false, canView: true, rows: [], boardUrl: '', err: '' }); return; }
            setState({ loading: true, canView: true, rows: [], boardUrl: '', err: '' });
            apiFetch({ url: wpJsonRoot + 'psoo-pm/v1/groups/' + gid + '/proposals', method: 'GET' })
                .then(function (d) {
                    setState({
                        loading: false,
                        canView: !(d && d.can_view === false),
                        rows: (d && d.proposals) || [],
                        boardUrl: (d && d.board_url) || '',
                        err: '',
                    });
                })
                .catch(function (e) { setState({ loading: false, canView: true, rows: [], boardUrl: '', err: cleanError(e) }); });
        }, [gid]);

        function openBoard() {
            if (state.boardUrl) window.location.href = state.boardUrl;
        }

        return html`
          <div class="em-chat-proj-body em-chat-proposals-pane">
            ${!gid && html`<div class="em-chat-panel-empty">Pick a business group from the selector at the top of the chat to see its proposals.</div>`}
            ${state.loading && html`<div class="em-chat-panel-empty">Loading proposals…</div>`}
            ${state.err && html`<div class="em-chat-panel-empty em-chat-err">${state.err}</div>`}
            ${!!gid && !state.loading && !state.err && !state.canView && html`
              <div class="em-chat-panel-empty">Proposals are visible to this group's admins and its project consultant.</div>
            `}
            ${!!gid && !state.loading && !state.err && state.canView && state.rows.length === 0 && html`
              <div class="em-chat-panel-empty">No proposals in this group yet.</div>
            `}
            ${state.rows.length > 0 && html`
              <ul class="em-chat-proj-list" role="list">
                ${state.rows.map(function (p) {
                  return html`
                    <li key=${p.id} class="em-chat-proj-row em-chat-prop-row" onClick=${openBoard}>
                      <span class="em-chat-proj-row-title">${p.title}${p.is_active ? html`<span class="em-chat-row-tag is-project">ACTIVE</span>` : null}</span>
                      ${p.date && html`<span class="em-chat-proj-row-due">${p.date}</span>`}
                      <span class=${'em-chat-prop-status is-' + (p.status || 'offer')}>${p.status_label || p.status}</span>
                    </li>
                  `;
                })}
              </ul>
            `}
            ${!!gid && state.canView && state.boardUrl && html`
              <button type="button" class="em-chat-proj-openfull" onClick=${openBoard}>Open full Proposals board →</button>
            `}
          </div>
        `;
    }

    // Projects → My Tasks view: tasks assigned to the member across their
    // projects (psoo-pm/v1/me/tasks — the same query behind the group
    // page's "Tasks assigned to me" panel), narrowed to the widget's group
    // context when one is picked. Rows open the task's project workspace.
    function ProjectMyTasksPane(props) {
        var pmRoot = wpJsonRoot + 'psoo-pm/v1';
        var gid = Number(props.ctxGid) || 0;
        var statusState = useState('0'); var status = statusState[0], setStatus = statusState[1];
        var st = useState({ loading: true, rows: [], err: '' });
        var state = st[0], setState = st[1];
        var openingState = useState(0); var opening = openingState[0], setOpening = openingState[1];

        useEffect(function () {
            setState({ loading: true, rows: [], err: '' });
            var q = '?status=' + status + (gid ? '&group_id=' + gid : '');
            apiFetch({ url: pmRoot + '/me/tasks' + q, method: 'GET' })
                .then(function (d) { setState({ loading: false, rows: (d && d.tasks) || [], err: '' }); })
                .catch(function (e) { setState({ loading: false, rows: [], err: cleanError(e) }); });
        }, [gid, status]);

        function open(t) {
            if (opening || !t.group_id || !t.project_id) return;
            apiFetch({ url: pmRoot + '/me/active-project', method: 'POST', data: { project_id: t.project_id } }).catch(function () {});
            setOpening(t.id);
            emLoadPmWorkspace(t.group_id).then(function (ok) {
                setOpening(0);
                if (ok && window.PM && window.PM.openProjectDrawer) {
                    // Drawer paints above the panel (see ProjectCardsPane note).
                    emOpenPmDrawer(t.project_id);
                }
            });
        }

        return html`
          <div class="em-chat-proj-body em-chat-mytasks-pane">
            <div class="em-chat-mytasks-head">
              <span class="em-chat-mytasks-title">Tasks assigned to me</span>
              <select class="em-chat-proj-select em-chat-mytasks-status" value=${status} aria-label="Task status"
                onChange=${function (e) { setStatus(e.target.value); }}>
                <option value="0">Open</option>
                <option value="1">Completed</option>
              </select>
            </div>
            ${state.loading && html`<div class="em-chat-panel-empty">Loading your tasks…</div>`}
            ${state.err && html`<div class="em-chat-panel-empty em-chat-err">${state.err}</div>`}
            ${!state.loading && !state.err && state.rows.length === 0 && html`
              <div class="em-chat-panel-empty">${status === '0' ? 'No open tasks assigned to you' : 'No completed tasks'}${gid ? ' in this group.' : '.'}</div>
            `}
            ${state.rows.length > 0 && html`
              <ul class="em-chat-proj-list" role="list">
                ${state.rows.map(function (t) {
                  return html`
                    <li key=${t.id} class="em-chat-proj-row em-chat-mytask-row" onClick=${function () { open(t); }}>
                      <span class="em-chat-proj-row-title">
                        ${t.title}
                        <span class="em-chat-mytask-sub">${t.project_title}${(!gid && t.group_name) ? ' · ' + t.group_name : ''}</span>
                      </span>
                      ${t.due_date && html`<span class="em-chat-proj-row-due">${String(t.due_date).slice(0, 10)}</span>`}
                      <span class=${'em-chat-proj-status' + (Number(t.status) === 1 ? ' is-s2' : '')}>${Number(t.status) === 1 ? 'Done' : (opening === t.id ? 'Opening…' : 'Open')}</span>
                    </li>
                  `;
                })}
              </ul>
            `}
          </div>
        `;
    }

    // Projects → Calendar view: the group's project due dates, task due
    // dates and milestone due dates on a compact month grid
    // (psoo-pm/v1/groups/{id}/calendar — same sources the page's Calendar
    // panel plots). All the group's dated events arrive in ONE fetch;
    // month navigation just refilters client-side.
    function ProjectCalendarPane(props) {
        var gid = Number(props.ctxGid) || 0;
        var st = useState({ loading: false, events: [], err: '' });
        var state = st[0], setState = st[1];
        var now = new Date();
        var ymState = useState({ y: now.getFullYear(), m: now.getMonth() });
        var ym = ymState[0], setYm = ymState[1];

        useEffect(function () {
            if (!gid) { setState({ loading: false, events: [], err: '' }); return; }
            setState({ loading: true, events: [], err: '' });
            apiFetch({ url: wpJsonRoot + 'psoo-pm/v1/groups/' + gid + '/calendar', method: 'GET' })
                .then(function (d) { setState({ loading: false, events: (d && d.events) || [], err: '' }); })
                .catch(function (e) { setState({ loading: false, events: [], err: cleanError(e) }); });
        }, [gid]);

        function nav(delta) {
            var m = ym.m + delta, y = ym.y;
            if (m < 0) { m = 11; y--; }
            if (m > 11) { m = 0; y++; }
            setYm({ y: y, m: m });
        }

        var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        var TYPE_ICON = { project: '📁', task: '✅', milestone: '🏁' };
        var prefix = ym.y + '-' + String(ym.m + 1).padStart(2, '0') + '-';
        var monthEvents = state.events.filter(function (e) { return String(e.date || '').indexOf(prefix) === 0; });
        var byDay = {};
        monthEvents.forEach(function (e) {
            var d = parseInt(String(e.date).slice(8, 10), 10);
            (byDay[d] = byDay[d] || []).push(e);
        });
        var firstDow = new Date(ym.y, ym.m, 1).getDay();
        var daysInMonth = new Date(ym.y, ym.m + 1, 0).getDate();
        var todayKey = now.getFullYear() === ym.y && now.getMonth() === ym.m ? now.getDate() : 0;
        var cells = [];
        for (var i = 0; i < firstDow; i++) cells.push(0);
        for (var d = 1; d <= daysInMonth; d++) cells.push(d);

        return html`
          <div class="em-chat-proj-body em-chat-cal-pane">
            ${!gid && html`<div class="em-chat-panel-empty">Pick a business group from the selector at the top of the chat to see its project calendar.</div>`}
            ${state.err && html`<div class="em-chat-panel-empty em-chat-err">${state.err}</div>`}
            ${!!gid && !state.err && html`
              <div class="em-chat-cal-head">
                <button type="button" class="em-chat-cal-nav" aria-label="Previous month" onClick=${function () { nav(-1); }}>←</button>
                <span class="em-chat-cal-label">${MONTHS[ym.m]} ${ym.y}</span>
                <button type="button" class="em-chat-cal-nav" aria-label="Next month" onClick=${function () { nav(1); }}>→</button>
              </div>
              <div class="em-chat-cal-grid" role="grid">
                ${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(function (w, i) {
                  return html`<span key=${'w' + i} class="em-chat-cal-dow">${w}</span>`;
                })}
                ${cells.map(function (d, i) {
                  if (!d) return html`<span key=${'e' + i} class="em-chat-cal-cell is-empty"></span>`;
                  var evs = byDay[d] || [];
                  return html`
                    <span key=${'d' + d} class=${'em-chat-cal-cell' + (d === todayKey ? ' is-today' : '') + (evs.length ? ' has-events' : '')}>
                      ${d}
                      ${evs.length > 0 && html`<span class="em-chat-cal-dots">${evs.slice(0, 3).map(function (e, j) {
                        return html`<i key=${j} class=${'em-chat-cal-dot is-' + (e.type || 'task')}></i>`;
                      })}</span>`}
                    </span>
                  `;
                })}
              </div>
              ${state.loading && html`<div class="em-chat-panel-empty">Loading calendar…</div>`}
              ${!state.loading && monthEvents.length === 0 && html`
                <div class="em-chat-panel-empty">Nothing due in ${MONTHS[ym.m]}.</div>
              `}
              ${monthEvents.length > 0 && html`
                <ul class="em-chat-proj-list" role="list">
                  ${monthEvents.map(function (e, i) {
                    return html`
                      <li key=${i} class="em-chat-proj-row">
                        <span class="em-chat-proj-row-title">
                          ${TYPE_ICON[e.type] || '•'} ${e.title}
                          ${e.type !== 'project' && e.project_title && html`<span class="em-chat-mytask-sub">${e.project_title}</span>`}
                        </span>
                        <span class="em-chat-proj-row-due">${String(e.date).slice(5)}</span>
                        ${e.done && html`<span class="em-chat-proj-status is-s2">Done</span>`}
                      </li>
                    `;
                  })}
                </ul>
              `}
            `}
          </div>
        `;
    }

    // v8.4: Projects tab — a compact projects WORKSPACE dashboard on the
    // same psoo-pm/v1 store the desktop ProjectsPanel drives. Two selection
    // menus (business group → project) and per-project views: Overview /
    // Tasks / Milestones / Activity. The picked project persists via
    // /me/active-project, so the desktop app and this widget stay on the
    // same project. Cookie-session auth — psoo-pm accepts the logged-in
    // user directly.
    var PM_TASK_STATUS = { 0: 'To do', 1: 'In progress', 2: 'Done' };
    function ProjectsWorkspacePane() {
        var pmRoot = wpJsonRoot + 'psoo-pm/v1';
        var groupsState = useState(null); var groups = groupsState[0], setGroups = groupsState[1];
        var gidState    = useState(0);    var gid = gidState[0], setGid = gidState[1];
        var projsState  = useState(null); var projs = projsState[0], setProjs = projsState[1];
        var pidState    = useState(0);    var pid = pidState[0], setPid = pidState[1];
        var viewState   = useState('overview'); var view = viewState[0], setView = viewState[1];
        var dataState   = useState({});   var data = dataState[0], setData = dataState[1];
        var errState    = useState('');   var err = errState[0], setErr = errState[1];

        function rows(x, key) {
            if (Array.isArray(x)) return x;
            if (x && Array.isArray(x[key])) return x[key];
            if (x && Array.isArray(x.items)) return x.items;
            return [];
        }

        // Boot: the user's groups + their persisted active project.
        useEffect(function () {
            apiFetch({ url: wpJsonRoot + 'buddypress/v1/groups?user_id=' + cfg.currentUserId + '&per_page=100', method: 'GET' })
                .then(function (list) { setGroups(Array.isArray(list) ? list : []); })
                .catch(function () { setGroups([]); });
            apiFetch({ url: pmRoot + '/me/active-project', method: 'GET' })
                .then(function (d) {
                    if (d && d.project && d.project.id) {
                        if (d.project.group_id) setGid(Number(d.project.group_id));
                        setPid(Number(d.project.id));
                    }
                })
                .catch(function () { /* fresh start */ });
        }, []);

        // Group picked → its projects menu.
        useEffect(function () {
            if (!gid) { setProjs(null); return; }
            setProjs(null);
            apiFetch({ url: pmRoot + '/groups/' + gid + '/projects', method: 'GET' })
                .then(function (d) { setProjs(rows(d, 'projects')); })
                .catch(function (e) { setProjs([]); setErr(cleanError(e)); });
        }, [gid]);

        // Project picked → dashboard data + persist as the active project.
        useEffect(function () {
            if (!pid) { setData({}); return; }
            setErr('');
            setData({});
            apiFetch({ url: pmRoot + '/projects/' + pid, method: 'GET' })
                .then(function (p) { setData(function (cur) { return Object.assign({}, cur, { project: p }); }); })
                .catch(function (e) { setErr(cleanError(e)); });
            apiFetch({ url: pmRoot + '/projects/' + pid + '/tasks', method: 'GET' })
                .then(function (d) { setData(function (cur) { return Object.assign({}, cur, { tasks: rows(d, 'tasks') }); }); })
                .catch(function () {});
            apiFetch({ url: pmRoot + '/projects/' + pid + '/milestones', method: 'GET' })
                .then(function (d) { setData(function (cur) { return Object.assign({}, cur, { milestones: rows(d, 'milestones') }); }); })
                .catch(function () {});
            apiFetch({ url: pmRoot + '/me/active-project', method: 'POST', data: { project_id: pid } }).catch(function () {});
        }, [pid]);

        // Activity is fetched lazily the first time its view opens.
        useEffect(function () {
            if (view !== 'activity' || !pid || data.activity) return;
            apiFetch({ url: pmRoot + '/projects/' + pid + '/activity', method: 'GET' })
                .then(function (d) { setData(function (cur) { return Object.assign({}, cur, { activity: rows(d, 'activity') }); }); })
                .catch(function () { setData(function (cur) { return Object.assign({}, cur, { activity: [] }); }); });
        }, [view, pid, data.activity]);

        function cycleTask(t) {
            var next = ((Number(t.status) || 0) + 1) % 3;
            apiFetch({ url: pmRoot + '/tasks/' + t.id, method: 'POST', data: { status: next } })
                .then(function () {
                    setData(function (cur) {
                        var ts = (cur.tasks || []).map(function (x) {
                            return x.id === t.id ? Object.assign({}, x, { status: next }) : x;
                        });
                        return Object.assign({}, cur, { tasks: ts });
                    });
                })
                .catch(function (e) { setErr(cleanError(e)); });
        }

        var tasks = data.tasks || [];
        var doneCount = tasks.filter(function (t) { return Number(t.status) === 2; }).length;

        return html`
          <div class="em-chat-projects-pane">
            <div class="em-chat-proj-bar">
              <select class="em-chat-proj-select" value=${gid || ''} aria-label="Business group"
                onChange=${function (e) { setGid(Number(e.target.value) || 0); setPid(0); }}>
                <option value="">${groups === null ? 'Loading groups…' : 'Pick a business group…'}</option>
                ${(groups || []).map(function (g) {
                  return html`<option key=${g.id} value=${g.id}>${g.name}</option>`;
                })}
              </select>
              <select class="em-chat-proj-select" value=${pid || ''} aria-label="Project" disabled=${!gid}
                onChange=${function (e) { setPid(Number(e.target.value) || 0); setView('overview'); }}>
                <option value="">${!gid ? 'Project…' : (projs === null ? 'Loading projects…' : (projs.length ? 'Pick a project…' : 'No projects in this group'))}</option>
                ${(projs || []).map(function (p) {
                  return html`<option key=${p.id} value=${p.id}>${p.title}</option>`;
                })}
              </select>
            </div>

            ${err && html`<div class="em-chat-panel-empty em-chat-err">${err}</div>`}

            ${!pid && !err && html`
              <div class="em-chat-panel-empty">
                Pick a business group and project above — the workspace dashboard
                (overview, tasks, milestones, activity) opens right here.
              </div>
            `}

            ${pid ? html`
              <div class="em-chat-agent-subfilter em-chat-proj-views" role="tablist" aria-label="Project view">
                ${[['overview', 'Overview'], ['tasks', 'Tasks'], ['milestones', 'Milestones'], ['activity', 'Activity']].map(function (v) {
                  return html`
                    <button type="button" role="tab" key=${v[0]} aria-selected=${view === v[0] ? 'true' : 'false'}
                      class=${'em-chat-subtab ' + (view === v[0] ? 'is-active' : '')}
                      onClick=${function () { setView(v[0]); }}>${v[1]}</button>
                  `;
                })}
              </div>

              <div class="em-chat-proj-body">
                ${view === 'overview' && html`
                  <div class="em-chat-proj-overview">
                    <div class="em-chat-proj-title">${data.project ? data.project.title : 'Loading…'}</div>
                    ${data.project && data.project.description && html`<div class="em-chat-proj-desc">${data.project.description}</div>`}
                    <div class="em-chat-proj-stats">
                      <div class="em-chat-proj-stat"><span>${tasks.length}</span> tasks</div>
                      <div class="em-chat-proj-stat"><span>${doneCount}</span> done</div>
                      <div class="em-chat-proj-stat"><span>${(data.milestones || []).length}</span> milestones</div>
                    </div>
                  </div>
                `}

                ${view === 'tasks' && html`
                  <ul class="em-chat-proj-list" role="list">
                    ${!data.tasks && html`<li class="em-chat-panel-empty">Loading tasks…</li>`}
                    ${data.tasks && tasks.length === 0 && html`<li class="em-chat-panel-empty">No tasks yet.</li>`}
                    ${tasks.map(function (t) {
                      return html`
                        <li key=${t.id} class="em-chat-proj-row">
                          <span class="em-chat-proj-row-title">${t.title}</span>
                          ${t.due_date && html`<span class="em-chat-proj-row-due">${String(t.due_date).slice(0, 10)}</span>`}
                          <button type="button" class=${'em-chat-proj-status is-s' + (Number(t.status) || 0)}
                            title="Tap to advance status"
                            onClick=${function () { cycleTask(t); }}>${PM_TASK_STATUS[Number(t.status) || 0] || t.status}</button>
                        </li>
                      `;
                    })}
                  </ul>
                `}

                ${view === 'milestones' && html`
                  <ul class="em-chat-proj-list" role="list">
                    ${!data.milestones && html`<li class="em-chat-panel-empty">Loading milestones…</li>`}
                    ${data.milestones && data.milestones.length === 0 && html`<li class="em-chat-panel-empty">No milestones yet.</li>`}
                    ${(data.milestones || []).map(function (m, i) {
                      return html`
                        <li key=${m.id || i} class="em-chat-proj-row">
                          <span class="em-chat-proj-row-title">${m.title || m.name || ('Milestone ' + (i + 1))}</span>
                          ${(m.due_date || m.due) && html`<span class="em-chat-proj-row-due">${String(m.due_date || m.due).slice(0, 10)}</span>`}
                        </li>
                      `;
                    })}
                  </ul>
                `}

                ${view === 'activity' && html`
                  <ul class="em-chat-proj-list" role="list">
                    ${!data.activity && html`<li class="em-chat-panel-empty">Loading activity…</li>`}
                    ${data.activity && data.activity.length === 0 && html`<li class="em-chat-panel-empty">No recent activity.</li>`}
                    ${(data.activity || []).map(function (a, i) {
                      return html`
                        <li key=${a.id || i} class="em-chat-proj-row em-chat-proj-row--activity">
                          <span class="em-chat-proj-row-title">${a.text || a.message || a.summary || a.action || 'Activity'}</span>
                          ${(a.created_at || a.date || a.ts) && html`<span class="em-chat-proj-row-due">${String(a.created_at || a.date || a.ts).slice(0, 10)}</span>`}
                        </li>
                      `;
                    })}
                  </ul>
                `}
              </div>
            ` : null}
          </div>
        `;
    }

    // v8.2 Phase 45+ (redesign 2): "Add new Agent" dashboard modal. A single
    // 80vw scrollable surface (createPortal'd to <body>) with futuristic section
    // cards. The OLD top "Run target" multiselect POOL is REMOVED. The agent now
    // belongs to a SINGLE Home org (one Web App), chosen via an AJAX search that
    // resolves to {homeGroup, homeName, homeAvatar}. That home group is REQUIRED
    // and drives billing, department, reports-to + the sequence binding.
    //
    //   Sections (top → bottom):
    //     1. Home org (single Web App, AJAX search)  |  Billing account  ─ 2-col
    //     2. Name *                                                      ─ full
    //     3. Personality (cached, optional)                             ─ full
    //     4. Role / title                                               ─ full
    //     5. Description                                                ─ full
    //     6. Department (select + "+ New")  |  Reports to               ─ 2-col
    //     7. Prompt sequences (list + nested builder popup)             ─ full
    //
    // Submit POSTs psoo/v1/agents/create with run_target:'webapp' bound to the
    // home group, persists each prompt sequence via
    // psoo/v1/business-plan/sequences/{seqId}, then best-effort gs/v1/agent-welcome.
    function AgentCreate(props) {
        // ── Home org (SINGLE Web App) ──────────────────────────────────────
        // homeGroup = group_id (number|null); homeName/homeAvatar = display.
        var hgState = useState(null); var homeGroup = hgState[0], setHomeGroup = hgState[1];
        var hnState = useState(''); var homeName = hnState[0], setHomeName = hnState[1];
        var haState = useState(''); var homeAvatar = haState[0], setHomeAvatar = haState[1];
        // Web-App AJAX search (only used while no home org is chosen).
        var qState = useState(''); var q = qState[0], setQ = qState[1];
        var waState = useState({ loading: false, items: [], err: null });
        var webApps = waState[0], setWebApps = waState[1];
        // ALL the member's connected devices (psoo/v1/devices), fetched once on
        // mount — they are no longer a top-level pool, but each prompt step can
        // still target one of them.
        var devState = useState({ loaded: false, loading: false, items: [], err: null });
        var allDevices = devState[0], setAllDevices = devState[1];

        // ── Form fields ────────────────────────────────────────────────────
        var fName = useState(''); var name = fName[0], setName = fName[1];
        var fRole = useState(''); var role = fRole[0], setRole = fRole[1];
        var fDept = useState(''); var dept = fDept[0], setDept = fDept[1];
        var fPersona = useState(''); var persona = fPersona[0], setPersona = fPersona[1];
        var fBilling = useState(''); var billing = fBilling[0], setBilling = fBilling[1];
        var fDesc = useState(''); var desc = fDesc[0], setDesc = fDesc[1];
        var fReportsTo = useState(''); var reportsTo = fReportsTo[0], setReportsTo = fReportsTo[1];
        // Options fetched once the HOME group resolves.
        var rtoState = useState([]); var reportsToOptions = rtoState[0], setReportsToOptions = rtoState[1];
        var billOptState = useState([]); var billingOptions = billOptState[0], setBillingOptions = billOptState[1];
        var deptState = useState([]); var departments = deptState[0], setDepartments = deptState[1];

        // ── Prompt sequences (LIST) ────────────────────────────────────────
        // An agent can have MANY sequences. Each sequence:
        //   { id, name, prompts:[{ id, text, deviceRef ('' = gend.me hub), aiIntegration }] }
        // The step builder lives in a NESTED popup (SequenceEditor) — the list
        // here only shows summaries + Edit/Remove + an "Add" button.
        var seqState = useState([]);
        var sequences = seqState[0], setSequences = seqState[1];
        var seqSeqRef = useRef(0); // monotonic counter for fresh sequence ids
        // Nested editor: null = closed; otherwise the sequence object being edited.
        var editState = useState(null); var editing = editState[0], setEditing = editState[1];

        var statusState = useState(null); var status = statusState[0], setStatus = statusState[1];
        var busyState = useState(false); var busy = busyState[0], setBusy = busyState[1];

        // GEND.me hub model list (per-prompt AI integration when no device chosen).
        var GENDME_MODELS = ['gemini-2.5-flash', 'gemini-1.5-flash', 'gemini-1.5-pro'];

        // Look up a device record (full object incl. ai_integrations) by id.
        function deviceById(id) {
            for (var i = 0; i < allDevices.items.length; i++) {
                var d = allDevices.items[i];
                if (d && String(d.device_id != null ? d.device_id : d.id) === String(id)) { return d; }
            }
            return null;
        }

        // Pick a Web App as the home org (clears the search dropdown).
        function pickHome(g) {
            setHomeGroup(parseInt(g.group_id, 10) || null);
            setHomeName(g.name || ('Group ' + g.group_id));
            setHomeAvatar(g.avatar || '');
            setQ('');
            setWebApps({ loading: false, items: [], err: null });
        }
        // Clear the chosen home org so the search input returns.
        function changeHome() {
            setHomeGroup(null); setHomeName(''); setHomeAvatar('');
            // Dependent options reset via the homeGroup effect below.
        }

        // ── Fetch the group's connected devices (group admins' + hub super
        // admins' servers/desktops/mobiles). Before a home group is chosen it
        // lists the caller's own devices; refetches once the group is known.
        useEffect(function () {
            setAllDevices({ loaded: false, loading: true, items: [], err: null });
            apiFetch({ url: psooRoot + '/devices' + (homeGroup ? '?group_id=' + encodeURIComponent(homeGroup) : ''), method: 'GET' })
                .then(function (d) {
                    var items = (d && Array.isArray(d.devices)) ? d.devices : (Array.isArray(d) ? d : []);
                    setAllDevices({ loaded: true, loading: false, items: items, err: null });
                })
                .catch(function (e) { setAllDevices({ loaded: true, loading: false, items: [], err: cleanError(e) }); });
        }, [homeGroup]);

        // ── Web-App AJAX search (debounced ~250ms). Empty term loads the
        // caller's own admin Web Apps. Skipped once a home org is chosen. ───
        useEffect(function () {
            if (homeGroup) { return; }
            var term = q.trim();
            var handle = setTimeout(function () {
                setWebApps({ loading: true, items: webApps.items, err: null });
                apiFetch({ url: gsRoot + '/agent-admin-groups?term=' + encodeURIComponent(term), method: 'GET' })
                    .then(function (d) {
                        var items = (d && d.groups) || [];
                        setWebApps({ loading: false, items: items, err: null });
                        // Convenience: if the caller administers exactly ONE Web App and
                        // hasn't typed a search, auto-select it as the home org so the
                        // home-gated fields (billing/department/reports-to) enable
                        // immediately instead of sitting disabled.
                        if (items.length === 1 && !homeGroup && !term) { pickHome(items[0]); }
                    })
                    .catch(function (e) { setWebApps({ loading: false, items: [], err: cleanError(e) }); });
            }, 250);
            return function () { clearTimeout(handle); };
        }, [q, homeGroup]);

        // ── When the HOME group changes, (re)load billing members, departments
        // + reports-to. Reset dependent selections so they can't dangle. ────
        useEffect(function () {
            setReportsTo(''); setBilling(''); setDept('');
            if (!homeGroup) {
                setReportsToOptions([]); setBillingOptions([]); setDepartments([]);
                return;
            }
            apiFetch({ url: gsRoot + '/agent-list?group_id=' + encodeURIComponent(homeGroup), method: 'GET' })
                .then(function (d) {
                    var agents = (d && d.agents) || [];
                    setReportsToOptions(agents.filter(function (a) { return a && a.slug; }));
                })
                .catch(function () { setReportsToOptions([]); });
            apiFetch({ url: gsRoot + '/group-members?group_id=' + encodeURIComponent(homeGroup), method: 'GET' })
                .then(function (d) {
                    var members = (d && d.members) || [];
                    setBillingOptions(members.filter(function (m) { return m && m.id != null; }));
                })
                .catch(function () { setBillingOptions([]); });
            apiFetch({ url: gsRoot + '/group-departments?group_id=' + encodeURIComponent(homeGroup), method: 'GET' })
                .then(function (d) {
                    var depts = (d && d.departments) || [];
                    setDepartments(depts.filter(function (x) { return x && x.name; }));
                })
                .catch(function () { setDepartments([]); });
        }, [homeGroup]);

        // ── Department: create-new control. Prompts for a name, POSTs it, then
        // adds it to the options + selects it. ─────────────────────────────
        function addDepartment() {
            if (!homeGroup) { return; }
            var nm = (typeof window !== 'undefined' && window.prompt)
                ? window.prompt('New department name') : '';
            nm = String(nm || '').trim();
            if (!nm) { return; }
            apiFetch({ url: gsRoot + '/group-departments', method: 'POST', data: { group_id: homeGroup, name: nm } })
                .then(function (d) {
                    var created = (d && d.department) ? d.department : { id: nm, name: nm };
                    var nextName = created.name || nm;
                    setDepartments(departments.concat([created]));
                    setDept(nextName);
                })
                .catch(function (e) { setStatus({ t: cleanError(e), k: 'err' }); });
        }

        // ── Sequence-list helpers ──────────────────────────────────────────
        function freshSeqId() {
            seqSeqRef.current = (seqSeqRef.current || 0) + 1;
            return 'seq_' + Date.now() + '_' + seqSeqRef.current;
        }
        // Open the nested editor for a brand-new sequence (one empty step).
        function openNewSequence() {
            setEditing({
                id: freshSeqId(),
                name: '',
                description: '',
                prompts: [{ id: 'p1', text: '', deviceRef: '', aiIntegration: '' }],
                _isNew: true,
                _n: sequences.length + 1, // default-name hint ("Sequence N")
            });
        }
        // Open the nested editor on an existing sequence (deep-ish copy so the
        // editor edits a draft; Cancel discards, Save writes back by id).
        function openEditSequence(seq) {
            var pos = 0;
            for (var i = 0; i < sequences.length; i++) { if (sequences[i].id === seq.id) { pos = i; break; } }
            setEditing({
                id: seq.id,
                name: seq.name || '',
                description: seq.description || '',
                prompts: (seq.prompts || []).map(function (p) { return Object.assign({}, p); }),
                _isNew: false,
                _n: pos + 1, // default-name hint ("Sequence N")
            });
        }
        function removeSequence(id) {
            setSequences(sequences.filter(function (s) { return s.id !== id; }));
        }
        // Upsert (by id) the saved sequence from the nested editor.
        function saveSequence(seq) {
            var found = false;
            var next = sequences.map(function (s) {
                if (s.id === seq.id) { found = true; return seq; }
                return s;
            });
            if (!found) { next = next.concat([seq]); }
            setSequences(next);
            setEditing(null);
        }
        // Count of non-empty steps, used for the list summary.
        function stepCount(seq) {
            return (seq.prompts || []).filter(function (p) { return p && String(p.text || '').trim() !== ''; }).length;
        }

        // ── Submit ─────────────────────────────────────────────────────────
        function slugify(s) {
            return String(s || '').toLowerCase().trim()
                .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        }
        function create() {
            if (!homeGroup) {
                setStatus({ t: 'Select a Home org (Web App).', k: 'warn' });
                return;
            }
            if (!name.trim()) { setStatus({ t: 'Give the agent a name first.', k: 'warn' }); return; }
            setBusy(true);
            setStatus({ t: 'Creating agent…', k: 'info' });

            // The agent's single home org IS its run target (a Web App).
            var homeRef = String(homeGroup);
            var runTargetsOut = [{ type: 'webapp', ref: homeRef, label: homeName }];

            apiFetch({ url: psooRoot + '/agents/create', method: 'POST', data: {
                group_id: homeGroup,
                name: name.trim(),
                system_prompt: persona,
                role: role,
                department: dept,
                description: desc,
                reports_to: reportsTo,
                billing_account: billing,
                run_target: 'webapp',
                target_ref: homeRef,
                run_targets: runTargetsOut,
            } })
                .then(function (data) {
                    var agentId = (data && data.hub_user_id) ? parseInt(data.hub_user_id, 10) : 0;
                    // Prefer the slug the create route returns; fall back to a
                    // name-derived slug for the sequence binding.
                    var createdSlug = (data && data.slug) ? String(data.slug) : slugify(name);

                    var finish = function () {
                        setBusy(false);
                        props.onCreated && props.onCreated();
                    };

                    // Best-effort welcome ping, then done.
                    var afterSeq = function () {
                        if (agentId > 0) {
                            apiFetch({ url: gsRoot + '/agent-welcome', method: 'POST', data: { agent_user_id: agentId } })
                                .then(finish, finish);
                        } else { finish(); }
                    };

                    // Persist EACH sequence that has ≥1 non-empty step. Each is its
                    // own upsert keyed by the sequence's own id. Errors are
                    // swallowed (best-effort) so one bad upsert never blocks create.
                    var toPersist = sequences.filter(function (seq) {
                        return (seq.prompts || []).some(function (p) { return p && String(p.text || '').trim() !== ''; });
                    });

                    if (toPersist.length === 0) { afterSeq(); return; }

                    var jobs = toPersist.map(function (seq, si) {
                        var seqId = seq.id || ('seq_' + Date.now() + '_' + si);
                        var nonEmpty = (seq.prompts || []).filter(function (p) { return p && String(p.text || '').trim() !== ''; });
                        var promptsOut = nonEmpty.map(function (p, i) {
                            return {
                                id: p.id || ('p' + (i + 1)),
                                text: String(p.text || ''),
                                runTarget: p.deviceRef ? 'device' : 'gendme',
                                targetRef: p.deviceRef || '',
                                aiIntegration: p.aiIntegration || '',
                                model: p.model || '',
                                contextFiles: Array.isArray(p.contextFiles) ? p.contextFiles : [],
                                outputs: Array.isArray(p.outputs) ? p.outputs : [],
                            };
                        });
                        return apiFetch({ url: psooRoot + '/business-plan/sequences/' + encodeURIComponent(seqId), method: 'POST', data: {
                            group_id: homeGroup,
                            id: seqId,
                            name: String(seq.name || ('Sequence ' + (si + 1))),
                            description: String(seq.description || ''),
                            agentSlug: createdSlug,
                            prompts: promptsOut,
                        } }).catch(function () { /* best-effort: ignore */ });
                    });

                    Promise.all(jobs).then(afterSeq, afterSeq);
                })
                .catch(function (e) { setBusy(false); setStatus({ t: cleanError(e), k: 'err' }); });
        }

        // ── Render ─────────────────────────────────────────────────────────
        var canCreate = !!homeGroup && !!name.trim();

        return html`
          <div class="em-chat-agent-modal" role="dialog" aria-modal="true" aria-label="Add new Agent">
            <div class="em-chat-agent-backdrop" onClick=${props.onClose}></div>
            <div class="em-chat-agent-dialog em-chat-agent-dialog--wide">
              <header class="em-chat-agent-head">
                <span class="em-chat-agent-title">Add new Agent</span>
                <button type="button" class="em-chat-agent-x" onClick=${props.onClose} aria-label="Close">×</button>
              </header>
              <div class="em-chat-agent-body em-chat-agent-body--grid">

                <!-- 1 ── HOME ORG + BILLING (two columns) ──────────────────── -->
                <section class="em-chat-agent-section em-chat-agent-section--span">
                  <div class="em-chat-agent-2col">

                    <!-- LEFT: Home org (single Web App, AJAX search) -->
                    <div class="em-chat-agent-2col-cell">
                      <h4 class="em-chat-agent-section-head">Home org <span class="em-chat-agent-req">*</span> <span class="em-chat-agent-section-sub">the Web App this agent belongs to</span></h4>
                      ${homeGroup ? html`
                        <div class="em-chat-agent-home-chosen">
                          ${homeAvatar
                            ? html`<img class="em-chat-agent-home-av" src=${homeAvatar} alt="" />`
                            : html`<span class="em-chat-agent-opt-ic" aria-hidden="true">🌐</span>`}
                          <span class="em-chat-agent-home-name">${homeName || ('Group ' + homeGroup)}</span>
                          <button type="button" class="em-chat-agent-home-change" onClick=${changeHome}>change</button>
                        </div>`
                      : html`
                        <div class="em-chat-agent-home-search">
                          <input class="em-chat-agent-search" type="search" value=${q}
                            placeholder="Search your Web Apps…"
                            onInput=${function (e) { setQ(e.target.value); }} />
                          ${webApps.loading && html`<div class="em-chat-agent-pick-note">Searching…</div>`}
                          ${!webApps.loading && webApps.err && html`<div class="em-chat-agent-pick-note">${webApps.err}</div>`}
                          ${!webApps.loading && !webApps.err && webApps.items.length === 0 && html`
                            <div class="em-chat-agent-pick-note">No Web Apps match${q.trim() ? ' "' + q.trim() + '"' : ' — you are not a group admin of any connected Web App'}.</div>`}
                          <div class="em-chat-agent-optlist">
                            ${webApps.items.map(function (g) {
                              return html`
                                <button type="button" key=${String(g.group_id)}
                                  class="em-chat-agent-opt em-chat-agent-opt--app"
                                  onClick=${function () { pickHome(g); }}>
                                  ${g.avatar ? html`<img class="em-chat-agent-opt-av" src=${g.avatar} alt="" />` : html`<span class="em-chat-agent-opt-ic" aria-hidden="true">🌐</span>`}
                                  <span class="em-chat-agent-opt-lbl">${g.name || ('Group ' + g.group_id)}</span>
                                </button>`;
                            })}
                          </div>
                          <small class="em-chat-agent-help">Select a Home org (Web App).</small>
                        </div>`}
                    </div>

                    <!-- RIGHT: Billing account -->
                    <div class="em-chat-agent-2col-cell">
                      <h4 class="em-chat-agent-section-head">Billing account</h4>
                      <label class="em-chat-agent-field">
                        <select value=${billing} onChange=${function (e) { setBilling(e.target.value); }} disabled=${!homeGroup}>
                          <option value="">(me) — default</option>
                          ${billingOptions.map(function (m) {
                            return html`<option key=${m.id} value=${String(m.id)}>${m.name || String(m.id)}</option>`;
                          })}
                        </select>
                        <small class="em-chat-agent-help">AI Builder Tokens + Gas Compute for gend.me runs are charged to this member.</small>
                      </label>
                    </div>

                  </div>
                </section>

                <!-- 2 ── NAME (full width) ─────────────────────────────────── -->
                <section class="em-chat-agent-section em-chat-agent-section--span">
                  <h4 class="em-chat-agent-section-head">Name <span class="em-chat-agent-req">*</span></h4>
                  <label class="em-chat-agent-field">
                    <input type="text" value=${name} placeholder="e.g. Marketing CEO" onInput=${function (e) { setName(e.target.value); }} />
                  </label>
                </section>

                <!-- 3 ── PERSONALITY (full width) ──────────────────────────── -->
                <section class="em-chat-agent-section em-chat-agent-section--span">
                  <h4 class="em-chat-agent-section-head">Personality <span class="em-chat-agent-section-sub">cached, optional</span></h4>
                  <label class="em-chat-agent-field">
                    <textarea rows="3" value=${persona} placeholder="System prompt / persona for offline desktop runs" onInput=${function (e) { setPersona(e.target.value); }}></textarea>
                    <small class="em-chat-agent-help">Read live from the hub agent; this cached copy lets desktop runs apply the right persona offline.</small>
                  </label>
                </section>

                <!-- 4 ── ROLE / TITLE (full width) ─────────────────────────── -->
                <section class="em-chat-agent-section em-chat-agent-section--span">
                  <h4 class="em-chat-agent-section-head">Role / title</h4>
                  <label class="em-chat-agent-field">
                    <input type="text" value=${role} placeholder="e.g. Chief Executive Officer" onInput=${function (e) { setRole(e.target.value); }} />
                  </label>
                </section>

                <!-- 5 ── DESCRIPTION (full width) ──────────────────────────── -->
                <section class="em-chat-agent-section em-chat-agent-section--span">
                  <h4 class="em-chat-agent-section-head">Description</h4>
                  <label class="em-chat-agent-field">
                    <textarea rows="2" value=${desc} placeholder="What this agent's job is" onInput=${function (e) { setDesc(e.target.value); }}></textarea>
                  </label>
                </section>

                <!-- 6 ── DEPARTMENT + REPORTS TO (two columns) ─────────────── -->
                <section class="em-chat-agent-section em-chat-agent-section--span">
                  <div class="em-chat-agent-2col">

                    <!-- LEFT: Department (select + "+ New") -->
                    <div class="em-chat-agent-2col-cell">
                      <h4 class="em-chat-agent-section-head">Department</h4>
                      <label class="em-chat-agent-field">
                        <div class="em-chat-agent-dept-row">
                          <select value=${dept} onChange=${function (e) { setDept(e.target.value); }} disabled=${!homeGroup}>
                            <option value="">— none</option>
                            ${departments.map(function (d) {
                              return html`<option key=${String(d.id != null ? d.id : d.name)} value=${String(d.name)}>${d.name}</option>`;
                            })}
                          </select>
                          <button type="button" class="em-chat-agent-dept-add" disabled=${!homeGroup}
                            onClick=${addDepartment} aria-label="Add a new department">＋ New</button>
                        </div>
                      </label>
                    </div>

                    <!-- RIGHT: Reports to -->
                    <div class="em-chat-agent-2col-cell">
                      <h4 class="em-chat-agent-section-head">Reports to</h4>
                      <label class="em-chat-agent-field">
                        <select value=${reportsTo} onChange=${function (e) { setReportsTo(e.target.value); }} disabled=${!homeGroup}>
                          <option value="">— root (no parent)</option>
                          ${reportsToOptions.map(function (a) {
                            return html`<option key=${a.slug} value=${a.slug}>${a.name || a.slug}</option>`;
                          })}
                        </select>
                      </label>
                    </div>

                  </div>
                </section>

                <!-- 7 ── PROMPT SEQUENCES (list + nested builder popup) ─────── -->
                <section class="em-chat-agent-section em-chat-agent-section--span em-chat-agent-section--seq">
                  <h4 class="em-chat-agent-section-head">Prompt sequence <span class="em-chat-agent-section-sub">each runs step-by-step on the chosen target</span></h4>
                  <div class="em-chat-agent-seqlist">
                    ${sequences.length === 0 && html`
                      <div class="em-chat-agent-seq-empty">No sequences yet — add one to define what this agent does.</div>`}
                    ${sequences.map(function (seq, idx) {
                      var n = stepCount(seq);
                      return html`
                        <div class="em-chat-agent-seqrow" key=${seq.id || idx}>
                          <span class="em-chat-agent-seqrow-name">${seq.name || ('Sequence ' + (idx + 1))}</span>
                          <span class="em-chat-agent-seqrow-count">${n + (n === 1 ? ' step' : ' steps')}</span>
                          <div class="em-chat-agent-seqrow-ctl">
                            <button type="button" class="em-chat-agent-seqrow-edit"
                              onClick=${function () { openEditSequence(seq); }}>Edit</button>
                            <button type="button" class="em-chat-agent-seqrow-x" aria-label="Remove sequence"
                              onClick=${function () { removeSequence(seq.id); }}>×</button>
                          </div>
                        </div>`;
                    })}
                  </div>
                  <button type="button" class="em-chat-agent-addseq" onClick=${openNewSequence}>＋ Add new sequence</button>
                </section>

              </div>
              <footer class="em-chat-agent-foot">
                ${status && html`<span class=${'em-chat-agent-status is-' + status.k}>${status.t}</span>`}
                <button type="button" class="em-chat-agent-submit" disabled=${busy || !canCreate} onClick=${create}>
                  ${busy ? '…' : 'Create Agent'}
                </button>
              </footer>
            </div>
            ${editing && (function () {
              // Nested popup (second modal). Rendered inline (NOT a 2nd body-portal —
              // that blanks the widget) + wrapped in an error boundary so a render
              // throw shows the error instead of taking down the whole widget.
              var inner = html`<${SequenceEditor}
                seq=${editing}
                allDevices=${allDevices.items}
                deviceById=${deviceById}
                gendmeModels=${GENDME_MODELS}
                homeGroup=${homeGroup}
                onSave=${saveSequence}
                onCancel=${function () { setEditing(null); }} />`;
              return Component
                ? html`<${SeqErrorBoundary} onClose=${function () { setEditing(null); }}>${inner}</${SeqErrorBoundary}>`
                : inner;
            })()}
          </div>
        `;
    }

    // ── Nested prompt-sequence builder popup ────────────────────────────────
    // Second modal (portaled to <body>) titled "Prompt sequence". Holds the
    // step builder that used to live inline in AgentCreate. Edits a local draft
    // of one sequence; Save upserts via props.onSave(seq); Cancel discards.

    // Draft text field that COMMITS on blur — used by the workspace panels
    // where every change becomes a web→desktop op (per-keystroke ops would
    // flood the queue). Re-seeds from props when the upstream value changes.
    function WsDraftText(props) {
        var vState = useState(props.value || '');
        var v = vState[0], setV = vState[1];
        useEffect(function () { setV(props.value || ''); }, [props.value]);
        return html`
          <textarea class="em-chat-seq-ws-draft" rows=${props.rows || 3} value=${v}
            placeholder=${props.placeholder || ''}
            onInput=${function (e) { setV(e.target.value); }}
            onBlur=${function () { if (v !== (props.value || '')) { props.onCommit && props.onCommit(v); } }}></textarea>`;
    }

    // Small segmented control (desktop PeopleAgentToggle analogue).
    function WsSegmented(props) {
        return html`
          <div class="em-chat-seq-ws-seg" role="tablist">
            ${(props.options || []).map(function (o) {
              return html`
                <button type="button" key=${o.value} role="tab"
                  aria-selected=${props.value === o.value ? 'true' : 'false'}
                  class=${'em-chat-seq-ws-seg-btn' + (props.value === o.value ? ' is-on' : '')}
                  onClick=${function () { props.onChange && props.onChange(o.value); }}>
                  ${o.label}
                </button>`;
            })}
          </div>`;
    }

    // ── Sub-task POPUP editor (desktop SubtaskEditor parity) ─────────────
    // Every field the desktop popup edits, saved as ONE subtask.update op.
    // Desktop-only surfaces are shown read-only with a note: the Update
    // target REGISTRY picker (needs desktop IPC), AI "Build prompt" runs,
    // and per-sub-task agent runs.
    var WS_EXEC_OPTS = [
        { value: 'people', label: '👤 People' },
        { value: 'agent',  label: '🤖 Agent' },
        { value: 'update', label: '🔄 Update' },
    ];
    var WS_KIND_OPTS = [
        { value: 'sequence', label: '📋 Sequence' },
        { value: 'chatflow', label: '💬 Launch chatflow' },
        { value: 'prompt',   label: '✨ Build Prompt' },
    ];
    var WS_ENV_OPTS = [
        { value: 'live',   label: '🌐 Live site' },
        { value: 'local',  label: '💻 Local mirror' },
        { value: 'gendme', label: '🏠 gend.me hub' },
    ];
    function WsSubtaskEditor(props) {
        var s = props.subtask || {};
        var f = useState({
            title: s.title || '',
            task_type: s.task_type === 'agent' || s.task_type === 'update' ? s.task_type : 'people',
            taskKind: s.taskKind === 'chatflow' || s.taskKind === 'prompt' ? s.taskKind : 'sequence',
            agentSequenceId: s.agentSequenceId || '',
            prompt: s.prompt || '',
            aiIntegration: s.aiIntegration || '',
            assignee: s.assignee || '',
            memberId: s.memberId || '',
            approvalMode: s.approvalMode === 'member' ? 'member' : 'auto',
            approverId: s.approverId || '',
            approverName: s.approverName || '',
            updateEnvironment: s.updateEnvironment || 'live',
            updateGroupId: s.updateGroupId || '',
            chatflowId: s.chatflowId || '',
            chatflowTitle: s.chatflowTitle || '',
            promptSourceSubtaskId: s.promptSourceSubtaskId || '',
            builtPrompt: s.builtPrompt || '',
        });
        var d = f[0], setD = f[1];
        function set(patch) { setD(Object.assign({}, d, patch)); }

        var members = props.members || [];
        var chatflows = props.chatflows || [];
        var groupSeqs = props.groupSeqs || [];
        var siblings = props.siblingChatflows || [];

        function save() {
            var t = d.task_type;
            // Mirrors the desktop SubtaskEditor save payload: irrelevant
            // plain-string fields blank on type switch; enum fields keep
            // their last value ('' is ignored by the desktop whitelist).
            props.onSave({
                title: d.title.trim() || s.title || '(untitled)',
                task_type: t,
                taskKind: d.taskKind,
                agentSequenceId: t === 'agent' ? d.agentSequenceId : '',
                prompt: d.prompt,
                aiIntegration: t === 'agent' ? d.aiIntegration : '',
                assignee: t === 'people' ? ((members.filter(function (m) { return String(m.id) === String(d.memberId); })[0] || {}).name || d.assignee) : '',
                memberId: t === 'people' ? d.memberId : '',
                approvalMode: t === 'agent' ? d.approvalMode : '',
                approverId: (t === 'agent' && d.approvalMode === 'member') ? d.approverId : '',
                approverName: (t === 'agent' && d.approvalMode === 'member')
                    ? ((members.filter(function (m) { return String(m.id) === String(d.approverId); })[0] || {}).name || d.approverName)
                    : '',
                updateEnvironment: t === 'update' ? d.updateEnvironment : '',
                updateGroupId: t === 'update' ? d.updateGroupId : '',
                chatflowId: d.taskKind === 'chatflow' ? d.chatflowId : '',
                chatflowTitle: d.taskKind === 'chatflow' ? d.chatflowTitle : '',
                promptSourceSubtaskId: d.taskKind === 'prompt' ? d.promptSourceSubtaskId : '',
                builtPrompt: d.taskKind === 'prompt' ? d.builtPrompt : '',
            });
        }

        return html`
          <div class="em-chat-seq-sub-modal" role="dialog" aria-modal="true" aria-label="Sub-task">
            <div class="em-chat-agent-backdrop" onClick=${props.onCancel}></div>
            <div class="em-chat-agent-dialog em-chat-seq-sub-dialog">
              <header class="em-chat-agent-head">
                <span class="em-chat-agent-title">Sub-task</span>
                <button type="button" class="em-chat-agent-x" onClick=${props.onCancel} aria-label="Close">×</button>
              </header>
              <div class="em-chat-agent-body">
                <label class="em-chat-agent-field">
                  <span>Title</span>
                  <input type="text" value=${d.title} onInput=${function (e) { set({ title: e.target.value }); }} />
                </label>

                <div class="em-chat-agent-field">
                  <span>Execute</span>
                  <${WsSegmented} options=${WS_EXEC_OPTS} value=${d.task_type} onChange=${function (v) { set({ task_type: v }); }} />
                  <small class="em-chat-agent-help">
                    ${d.task_type === 'people' ? 'A person owns this task.'
                      : d.task_type === 'agent' ? 'An agent auto-runs this task (runs execute on the desktop app or via triggers).'
                      : "Writes the previous sub-task's output to a site or group setting."}
                  </small>
                </div>

                <div class="em-chat-agent-field">
                  <span>Task type</span>
                  <${WsSegmented} options=${WS_KIND_OPTS} value=${d.taskKind} onChange=${function (v) { set({ taskKind: v }); }} />
                </div>

                ${d.taskKind === 'chatflow' && html`
                  <label class="em-chat-agent-field">
                    <span>Chatflow</span>
                    <select value=${String(d.chatflowId || '')}
                      onChange=${function (e) {
                        var id = e.target.value;
                        var cf = chatflows.filter(function (c) { return String(c.id) === String(id); })[0];
                        set({ chatflowId: id, chatflowTitle: cf ? (cf.title || '') : '' });
                      }}>
                      <option value="">— pick a chatflow</option>
                      ${chatflows.map(function (c) {
                        return html`<option key=${String(c.id)} value=${String(c.id)}>${c.title || ('Chatflow ' + c.id)}</option>`;
                      })}
                    </select>
                    ${s.launchStatus && html`<small class="em-chat-agent-help">Launch status: ${s.launchStatus}</small>`}
                  </label>
                `}

                ${d.taskKind === 'prompt' && html`
                  <label class="em-chat-agent-field">
                    <span>Source chatflow sub-task (optional)</span>
                    <select value=${String(d.promptSourceSubtaskId || '')}
                      onChange=${function (e) { set({ promptSourceSubtaskId: e.target.value }); }}>
                      <option value="">— none</option>
                      ${siblings.map(function (sb) {
                        return html`<option key=${sb.id} value=${sb.id}>${sb.title}</option>`;
                      })}
                    </select>
                  </label>
                  <label class="em-chat-agent-field">
                    <span>Built prompt</span>
                    <textarea rows="4" value=${d.builtPrompt}
                      placeholder="The composed prompt (the ✨ AI build runs in the desktop app; you can write or edit it here)"
                      onInput=${function (e) { set({ builtPrompt: e.target.value }); }}></textarea>
                  </label>
                `}

                ${d.task_type === 'agent' && html`
                  <label class="em-chat-agent-field">
                    <span>Agent (prompt sequence)</span>
                    <select value=${String(d.agentSequenceId || '')}
                      onChange=${function (e) { set({ agentSequenceId: e.target.value }); }}>
                      <option value="">— pick an agent</option>
                      ${groupSeqs.map(function (gs) {
                        return html`<option key=${String(gs.id)} value=${String(gs.id)}>${(gs.name || ('Sequence ' + gs.id)) + (gs.role ? ' — ' + gs.role : '')}</option>`;
                      })}
                    </select>
                  </label>
                  <label class="em-chat-agent-field">
                    <span>Prompt (optional — falls back to the task description)</span>
                    <textarea rows="3" value=${d.prompt}
                      onInput=${function (e) { set({ prompt: e.target.value }); }}></textarea>
                  </label>
                  <label class="em-chat-agent-field">
                    <span>AI integration / model</span>
                    <input type="text" list="em-ws-models" value=${d.aiIntegration}
                      placeholder="e.g. gemini-2.5-flash (or a desktop-local model)"
                      onInput=${function (e) { set({ aiIntegration: e.target.value }); }} />
                    <datalist id="em-ws-models">
                      ${(props.gendmeModels || []).map(function (m) { return html`<option key=${m} value=${m}></option>`; })}
                    </datalist>
                  </label>
                  <div class="em-chat-agent-field">
                    <span>Approval</span>
                    <${WsSegmented}
                      options=${[{ value: 'auto', label: '✓ Auto-approve' }, { value: 'member', label: '🙋 Member reviews & approves' }]}
                      value=${d.approvalMode} onChange=${function (v) { set({ approvalMode: v }); }} />
                  </div>
                  ${d.approvalMode === 'member' && html`
                    <label class="em-chat-agent-field">
                      <span>Approver</span>
                      ${members.length > 0 ? html`
                        <select value=${String(d.approverId || '')}
                          onChange=${function (e) { set({ approverId: e.target.value }); }}>
                          <option value="">— pick a member</option>
                          ${members.map(function (m) {
                            return html`<option key=${String(m.id)} value=${String(m.id)}>${m.name}</option>`;
                          })}
                        </select>`
                      : html`
                        <input type="text" value=${d.approverName} placeholder="Approver name"
                          onInput=${function (e) { set({ approverName: e.target.value }); }} />`}
                    </label>
                  `}
                `}

                ${d.task_type === 'people' && html`
                  <label class="em-chat-agent-field">
                    <span>${s.kind === 'approval' ? 'Assigned member (final approval)' : 'Assigned member'}</span>
                    ${members.length > 0 ? html`
                      <select value=${String(d.memberId || '')}
                        onChange=${function (e) { set({ memberId: e.target.value }); }}>
                        <option value="">— pick a member</option>
                        ${members.map(function (m) {
                          return html`<option key=${String(m.id)} value=${String(m.id)}>${m.name}</option>`;
                        })}
                      </select>`
                    : html`
                      <input type="text" value=${d.assignee} placeholder="Assignee name"
                        onInput=${function (e) { set({ assignee: e.target.value }); }} />`}
                  </label>
                `}

                ${d.task_type === 'update' && html`
                  <div class="em-chat-agent-field">
                    <span>Environment</span>
                    <${WsSegmented} options=${WS_ENV_OPTS} value=${d.updateEnvironment}
                      onChange=${function (v) { set({ updateEnvironment: v }); }} />
                  </div>
                  <div class="em-chat-agent-field">
                    <span>Target setting</span>
                    <div class="em-chat-seq-ws-note-inline">
                      ${s.updateTargetLabel
                        ? html`<strong>${s.updateTargetLabel}</strong>`
                        : 'No target picked yet.'}
                      ${' '}The exact page/tab/setting is picked in the desktop app (it browses the live settings registry).
                    </div>
                  </div>
                `}

                ${s.output && html`
                  <div class="em-chat-agent-field">
                    <span>Output</span>
                    <pre class="em-chat-seq-ws-output">${s.output}</pre>
                  </div>
                `}
              </div>
              <footer class="em-chat-agent-foot">
                <button type="button" class="em-chat-agent-cancel" onClick=${props.onCancel}>Cancel</button>
                <button type="button" class="em-chat-agent-submit" onClick=${save}>Save sub-task</button>
              </footer>
            </div>
          </div>`;
    }

    function SequenceEditor(props) {
        var src = props.seq || {};
        var homeGroup = props.homeGroup || null;

        var nState = useState(src.name || '');
        var sName = nState[0], setName = nState[1];
        // NEW: a human note describing what the whole sequence accomplishes.
        var dState = useState(src.description || '');
        var sDesc = dState[0], setDesc = dState[1];

        // Each step now carries the richer Phase-1 shape. Older drafts only had
        // {id,text,deviceRef,aiIntegration} — normalize them on open so the new
        // controls always have arrays/strings to bind to. Steps synced from the
        // DESKTOP app carry runTarget/targetRef instead of deviceRef (the
        // `_psoo_sequences` normalizer strips deviceRef) — map those back so
        // opening a desktop-built sequence shows its real run target.
        function normStep(p, i) {
            p = p || {};
            var devRef = p.deviceRef || '';
            if (!devRef && (p.runTarget === 'device' || p.runTarget === 'device_or_gendme') && p.targetRef) {
                devRef = String(p.targetRef);
            }
            return {
                id: p.id || ('p' + (i + 1)),
                text: p.text || '',
                deviceRef: devRef,
                aiIntegration: p.aiIntegration || '',
                model: p.model || '',
                contextFiles: Array.isArray(p.contextFiles) ? p.contextFiles.slice() : [],
                outputs: Array.isArray(p.outputs) ? p.outputs.map(function (o) { return Object.assign({}, o); }) : [],
            };
        }
        var pState = useState(
            (src.prompts && src.prompts.length)
                ? src.prompts.map(normStep)
                : [normStep(null, 0)]
        );
        var steps = pState[0], setSteps = pState[1];
        var stepSeqRef = useRef(steps.length);
        // Workspace-mode accordion: which TASK row is expanded to show its
        // step editor + sub-tasks (desktop-popup parity). Hook lives here
        // unconditionally (hooks can't be conditional on props.workspace).
        var expState = useState(null); var expandedTask = expState[0], setExpandedTask = expState[1];
        // Workspace-mode extras: the hub chatflow list (em/v1/chatflows —
        // the same REST bridge the desktop proxies through) for chatflow-
        // kind tasks/sub-tasks, and which sub-task's popup editor is open.
        var cfListState = useState(null); var cfList = cfListState[0], setCfList = cfListState[1];
        // ── Manual "Launch now" (workspace mode) ─────────────────────────
        // A bound chatflow trigger launches that chatflow for the member;
        // with no chatflow bound we ask for a kick-off prompt and queue a
        // sequence.launch op the desktop runs on its next sync.
        var wsLaunchNoteState = useState(''); var wsLaunchNote = wsLaunchNoteState[0], setWsLaunchNote = wsLaunchNoteState[1];
        var wsLaunchBusyState = useState(false); var wsLaunchBusy = wsLaunchBusyState[0], setWsLaunchBusy = wsLaunchBusyState[1];
        var wsLaunchAskState = useState(false); var wsLaunchAsk = wsLaunchAskState[0], setWsLaunchAsk = wsLaunchAskState[1];
        var newTrigCfState = useState(''); var newTrigCf = newTrigCfState[0], setNewTrigCf = newTrigCfState[1];
        var newTrigKindState = useState('chatflow'); var newTrigKind = newTrigKindState[0], setNewTrigKind = newTrigKindState[1];
        var cfTargetsState = useState({ chatflows: [], forms: [], lists: [] });
        var cfTargets = cfTargetsState[0], setCfTargets = cfTargetsState[1];
        // Monthly scheduled runs — hub-side registry, executed by the hub
        // cron as sequence.launch ops on the 1st of every month.
        var schedState = useState([]); var schedules = schedState[0], setSchedules = schedState[1];
        useEffect(function () {
            if (!props.workspace || !homeGroup) { return; }
            apiFetch({ url: wpJsonRoot + 'psoo-pm/v1/groups/' + encodeURIComponent(homeGroup) + '/sequence-workspaces/schedule', method: 'GET' })
                .then(function (d) { setSchedules((d && d.schedules) || []); })
                .catch(function () {});
        }, [!!props.workspace, homeGroup]);
        function saveSchedule() {
            if (!homeGroup || !props.workspace) { return; }
            apiFetch({ url: wpJsonRoot + 'psoo-pm/v1/groups/' + encodeURIComponent(homeGroup) + '/sequence-workspaces/schedule', method: 'POST',
                data: { op: 'save', workspaceId: String(props.workspace.id || ''), name: props.workspace.name || '' } })
                .then(function (d) { setSchedules((d && d.schedules) || []); })
                .catch(function () { window.alert('Could not save the monthly schedule.'); });
        }
        function deleteSchedule(s) {
            apiFetch({ url: wpJsonRoot + 'psoo-pm/v1/groups/' + encodeURIComponent(homeGroup) + '/sequence-workspaces/schedule', method: 'POST',
                data: { op: 'delete', schedule_id: s.id } })
                .then(function (d) { setSchedules((d && d.schedules) || []); })
                .catch(function () {});
        }
        function wsChatflowTrigger() {
            var ts = (props.workspace && props.workspace.triggers) || [];
            var isCf = function (t) { return t.chatflowId && (t.type === 'chatflow' || !t.type); };
            return ts.filter(function (t) { return t.enabled && isCf(t); })[0]
                || ts.filter(isCf)[0] || null;
        }
        function wsLaunchNow() {
            if (!props.workspace || wsLaunchBusy) { return; }
            var trg = wsChatflowTrigger();
            if (trg) {
                setWsLaunchBusy(true); setWsLaunchNote('');
                apiFetch({ url: emRoot + '/chatflows/launch' + (homeGroup ? ('?group_id=' + encodeURIComponent(homeGroup)) : ''), method: 'POST', data: { chatflow_id: trg.chatflowId, task_id: 'seq-' + String(props.workspace.id || '') } })
                    .then(function () {
                        setWsLaunchBusy(false);
                        setWsLaunchNote('💬 "' + (trg.chatflowTitle || trg.name || 'Chatflow') + '" launched — open the chat to run it; the sequence fires when it completes.');
                    })
                    .catch(function (e) { setWsLaunchBusy(false); setWsLaunchNote('Could not launch the chatflow: ' + cleanError(e)); });
            } else {
                setWsLaunchAsk(true);
            }
        }
        useEffect(function () {
            if (!props.workspace || cfList !== null) { return; }
            // Everything a start trigger can bind to on the LINKED APP:
            // chatflows, standalone forms, email lists (em/v1/launch-targets).
            apiFetch({ url: emRoot + '/launch-targets' + (homeGroup ? ('?group_id=' + encodeURIComponent(homeGroup)) : ''), method: 'GET' })
                .then(function (dd) {
                    setCfTargets({
                        chatflows: (dd && dd.chatflows) || [],
                        forms: (dd && dd.forms) || [],
                        lists: (dd && dd.lists) || [],
                    });
                    setCfList((dd && dd.chatflows) || []);
                })
                .catch(function () {
                    setCfTargets({ chatflows: [], forms: [], lists: [] });
                    setCfList([]);
                });
        }, [!!props.workspace]);
        var subEditState = useState(null); var subEdit = subEditState[0], setSubEdit = subEditState[1];

        // ALL the member's connected devices. Each step's "Prompt Runs At"
        // <select> lists every type — server, desktop, mobile — plus the
        // gend.me Compute Network (value "", the blockchain-metered hub) first.
        var allDevices = props.allDevices || [];
        var deviceById = props.deviceById || function () { return null; };
        var GENDME_MODELS = props.gendmeModels || ['gemini-2.5-flash', 'gemini-1.5-flash', 'gemini-1.5-pro'];

        // ── Group prompt-sequences (for context-file attach + launch_sequence
        // output). Fetched once the home group is known. ────────────────────
        var grpSeqState = useState([]); var groupSeqs = grpSeqState[0], setGroupSeqs = grpSeqState[1];
        // Brain "files" (foundations: branding slots, plan chapters, growth,
        // extras) — each individually attachable as step context.
        var brainFilesState = useState([]); var brainFiles = brainFilesState[0], setBrainFiles = brainFilesState[1];
        useEffect(function () {
            if (!homeGroup) { setBrainFiles([]); return; }
            apiFetch({ url: wpJsonRoot + 'psoo/v1/business-plan/brain-files?group_id=' + encodeURIComponent(homeGroup), method: 'GET' })
                .then(function (d) { setBrainFiles((d && d.files) || []); })
                .catch(function () { setBrainFiles([]); });
        }, [homeGroup]);
        useEffect(function () {
            if (!homeGroup) { setGroupSeqs([]); return; }
            apiFetch({ url: gsRoot + '/group-sequences?group_id=' + encodeURIComponent(homeGroup), method: 'GET' })
                .then(function (d) {
                    var list = (d && Array.isArray(d.sequences)) ? d.sequences : [];
                    setGroupSeqs(list.filter(function (x) { return x && x.id != null; }));
                })
                .catch(function () { setGroupSeqs([]); });
        }, [homeGroup]);

        // ── Agents in the home group (for the "Launch another sequence" output's
        // Agent→Sequence cascade). Fetched once when the editor mounts. ───────
        var agentListState = useState([]); var agentList = agentListState[0], setAgentList = agentListState[1];
        useEffect(function () {
            if (!homeGroup) { setAgentList([]); return; }
            apiFetch({ url: gsRoot + '/agent-list?group_id=' + encodeURIComponent(homeGroup), method: 'GET' })
                .then(function (d) {
                    var list = (d && Array.isArray(d.agents)) ? d.agents : [];
                    setAgentList(list.filter(function (a) { return a && a.slug; }));
                })
                .catch(function () { setAgentList([]); });
        }, [homeGroup]);

        // ── Project workspaces in the home group (for the "Update Project"
        // output's workspace <select>). Fetched once on mount; "+ New" pushes. ─
        var projListState = useState([]); var projList = projListState[0], setProjList = projListState[1];
        useEffect(function () {
            if (!homeGroup) { setProjList([]); return; }
            apiFetch({ url: gsRoot + '/group-projects?group_id=' + encodeURIComponent(homeGroup), method: 'GET' })
                .then(function (d) {
                    var list = (d && Array.isArray(d.projects)) ? d.projects : [];
                    setProjList(list.filter(function (p) { return p && p.id != null; }));
                })
                .catch(function () { setProjList([]); });
        }, [homeGroup]);
        function createWorkspace() {
            var name = (window.prompt('New workspace name') || '').trim();
            if (!name) { return; }
            return apiFetch({ url: gsRoot + '/group-projects', method: 'POST', data: { group_id: homeGroup, title: name } })
                .then(function (d) {
                    var p = d && d.project;
                    if (p && p.id != null) {
                        setProjList(projList.concat([{ id: p.id, name: p.name || name }]));
                        return p;
                    }
                    return null;
                })
                .catch(function () { return null; });
        }

        // ── Member lookup cache (id → {id,name,avatar}) for the chat output's
        // recipient multi-select. Seeded by a term-less fetch on first open and
        // augmented by every search result so selected chips can show name+avatar
        // even after the search box is cleared. ──────────────────────────────
        var memCacheState = useState({}); var memCache = memCacheState[0], setMemCache = memCacheState[1];
        var memCacheRef = useRef({});
        function cacheMembers(members) {
            if (!members || !members.length) { return; }
            var next = Object.assign({}, memCacheRef.current);
            for (var i = 0; i < members.length; i++) {
                var m = members[i];
                if (m && m.id != null) { next[String(m.id)] = { id: m.id, name: m.name || ('Member ' + m.id), avatar: m.avatar || '' }; }
            }
            memCacheRef.current = next;
            setMemCache(next);
        }
        // Term-less seed fetch (once the group is known) so already-selected
        // recipient ids can resolve to a name/avatar on first render.
        useEffect(function () {
            if (!homeGroup) { return; }
            apiFetch({ url: gsRoot + '/group-members?group_id=' + encodeURIComponent(homeGroup) + '&term=', method: 'GET' })
                .then(function (d) { cacheMembers((d && Array.isArray(d.members)) ? d.members : []); })
                .catch(function () {});
        }, [homeGroup]);

        // Per-step chat recipient search box state + debounced results. Keyed by
        // step index so each chat output owns its own search field.
        var memSearchState = useState({}); var memSearch = memSearchState[0], setMemSearch = memSearchState[1];
        var memResultsState = useState({}); var memResults = memResultsState[0], setMemResults = memResultsState[1];
        var memDebounceRef = useRef({});
        function setMemTerm(idx, term) {
            var nextSearch = Object.assign({}, memSearch); nextSearch[idx] = term; setMemSearch(nextSearch);
            if (memDebounceRef.current[idx]) { clearTimeout(memDebounceRef.current[idx]); }
            var clean = String(term || '').trim();
            if (!clean) {
                var clr = Object.assign({}, memResults); clr[idx] = []; setMemResults(clr);
                return;
            }
            memDebounceRef.current[idx] = setTimeout(function () {
                apiFetch({ url: gsRoot + '/group-members?group_id=' + encodeURIComponent(homeGroup) + '&term=' + encodeURIComponent(clean), method: 'GET' })
                    .then(function (d) {
                        var members = (d && Array.isArray(d.members)) ? d.members : [];
                        cacheMembers(members);
                        setMemResults(function (prev) { var n = Object.assign({}, prev); n[idx] = members; return n; });
                    })
                    .catch(function () {
                        setMemResults(function (prev) { var n = Object.assign({}, prev); n[idx] = []; return n; });
                    });
            }, 300);
        }
        function clearMemSearch(idx) {
            var nextSearch = Object.assign({}, memSearch); nextSearch[idx] = ''; setMemSearch(nextSearch);
            var clr = Object.assign({}, memResults); clr[idx] = []; setMemResults(clr);
        }

        // Hidden file inputs (one per step, lazily reffed by index).
        var fileInputs = useRef({});

        // ── Client-side cost estimate ───────────────────────────────────────
        // USD per 1K *combined* tokens (rough blended rates). Local/device
        // models carry no metered cost.
        var RATE_PER_1K = {
            'gemini-2.5-flash': 0.003,   // ~0.0006 in + 0.0024 out blended
            'gemini-1.5-flash': 0.0005,
            'gemini-1.5-pro':   0.005,
        };
        function estimateCost(step) {
            // Hub Gemini models are the only metered ones; everything else
            // (device-local integrations) runs on the member's own hardware.
            if (step.deviceRef) { return 'Runs on your device — no metered compute cost'; }
            var model = step.model || '';
            var rate = RATE_PER_1K[model];
            if (rate == null) { return null; } // no model chosen yet
            var inTokens = Math.ceil(String(step.text || '').length / 4);
            var outTokens = 600; // assumed typical completion length
            var totalK = (inTokens + outTokens) / 1000;
            var usd = totalK * rate;
            // Show 3 sig-ish figures; tiny numbers shouldn't collapse to $0.00.
            var shown = usd < 0.001 ? usd.toFixed(4) : usd.toFixed(3);
            return 'Est. ~$' + shown + ' / run (estimate)';
        }

        // Model list for the chosen target/integration.
        function modelsFor(step) {
            if (!step.deviceRef) { return GENDME_MODELS; } // hub → Gemini models
            var dev = deviceById(step.deviceRef);
            var integ = (dev && Array.isArray(dev.ai_integrations)) ? dev.ai_integrations.slice() : [];
            // Desktop devices always offer the Claude terminal (the app's
            // local `claude` CLI on the member's personal subscription) —
            // even when the record predates the integration registering.
            if (dev && dev.type === 'desktop' && !integ.some(function (it) { return it && String(it.id) === 'claude-terminal'; })) {
                integ.push({ id: 'claude-terminal', displayName: 'Claude Terminal (personal account)', available: true, models: [] });
            }
            for (var k = 0; k < integ.length; k++) {
                if (integ[k] && String(integ[k].id) === String(step.aiIntegration)) {
                    return Array.isArray(integ[k].models) ? integ[k].models : [];
                }
            }
            return [];
        }

        // ── Step helpers ────────────────────────────────────────────────────
        function patchStep(idx, patch) {
            setSteps(steps.map(function (s, i) { return i === idx ? Object.assign({}, s, patch) : s; }));
        }
        function addStep() {
            stepSeqRef.current = (stepSeqRef.current || steps.length) + 1;
            setSteps(steps.concat([normStep({ id: 'p' + stepSeqRef.current }, 0)]));
        }
        function removeStep(idx) {
            if (steps.length <= 1) { setSteps([normStep(null, 0)]); return; }
            setSteps(steps.filter(function (s, i) { return i !== idx; }));
        }
        function moveStep(idx, dir) {
            var j = idx + dir;
            if (j < 0 || j >= steps.length) { return; }
            var next = steps.slice();
            var tmp = next[idx]; next[idx] = next[j]; next[j] = tmp;
            setSteps(next);
        }
        // "Prompt Runs At" change → reset the integration + model cascade. For a
        // device, default to its first available integration; for the hub,
        // default the integration to "gemini".
        function onStepTarget(idx, deviceRef) {
            var aiDefault = '';
            if (deviceRef) {
                var dev = deviceById(deviceRef);
                var integ = (dev && Array.isArray(dev.ai_integrations)) ? dev.ai_integrations.slice() : [];
            // Desktop devices always offer the Claude terminal (the app's
            // local `claude` CLI on the member's personal subscription) —
            // even when the record predates the integration registering.
            if (dev && dev.type === 'desktop' && !integ.some(function (it) { return it && String(it.id) === 'claude-terminal'; })) {
                integ.push({ id: 'claude-terminal', displayName: 'Claude Terminal (personal account)', available: true, models: [] });
            }
                for (var k = 0; k < integ.length; k++) {
                    if (integ[k] && integ[k].available !== false) { aiDefault = String(integ[k].id); break; }
                }
            } else {
                aiDefault = 'gemini'; // hub Vertex Gemini
            }
            // Reset model whenever the upstream target/integration changes.
            patchStep(idx, { deviceRef: deviceRef, aiIntegration: aiDefault, model: '' });
        }
        function onStepIntegration(idx, integrationId) {
            patchStep(idx, { aiIntegration: integrationId, model: '' });
        }

        // ── Context-file helpers ────────────────────────────────────────────
        function ctxList(step) { return Array.isArray(step.contextFiles) ? step.contextFiles : []; }
        function addContext(idx, item) {
            var cur = ctxList(steps[idx]);
            patchStep(idx, { contextFiles: cur.concat([item]) });
        }
        function removeContext(idx, ci) {
            var cur = ctxList(steps[idx]);
            patchStep(idx, { contextFiles: cur.filter(function (_, k) { return k !== ci; }) });
        }
        function hasBrain(step) {
            return ctxList(step).some(function (c) { return c && c.type === 'brain'; });
        }
        function toggleBrain(idx) {
            var step = steps[idx];
            if (hasBrain(step)) {
                patchStep(idx, { contextFiles: ctxList(step).filter(function (c) { return !(c && c.type === 'brain'); }) });
            } else {
                addContext(idx, { type: 'brain', ref: String(homeGroup || ''), label: 'Business brain' });
            }
        }
        function addBrainFileContext(idx, cat) {
            if (!cat) { return; }
            var f = brainFiles.filter(function (x) { return String(x.category) === String(cat); })[0];
            var cur = ctxList(steps[idx]);
            if (cur.some(function (c) { return c && c.type === 'brain_file' && String(c.ref) === String(cat); })) { return; }
            addContext(idx, { type: 'brain_file', ref: String(cat), label: '🧠 ' + ((f && f.title) || cat) });
        }
        function addSequenceContext(idx, seqId) {
            if (!seqId) { return; }
            var hit = null;
            for (var i = 0; i < groupSeqs.length; i++) {
                if (String(groupSeqs[i].id) === String(seqId)) { hit = groupSeqs[i]; break; }
            }
            addContext(idx, { type: 'sequence', ref: String(seqId), label: (hit && hit.name) ? hit.name : ('Sequence ' + seqId) });
        }
        function onUploadFile(idx, file) {
            if (!file || !homeGroup) { return; }
            var fd = new FormData();
            fd.append('file', file);
            // FormData → cannot go through apiFetch's JSON path; use fetch with
            // the same nonce header the IIFE apiFetch fallback uses.
            fetch(psooRoot + '/groups/' + encodeURIComponent(homeGroup) + '/media/upload', {
                method: 'POST',
                headers: { 'X-WP-Nonce': cfg.nonce },
                credentials: 'same-origin',
                body: fd,
            })
                .then(function (r) { if (!r.ok) { throw new Error('HTTP ' + r.status); } return r.json(); })
                .then(function (d) {
                    var attId = (d && (d.id != null ? d.id : (d.attachment_id != null ? d.attachment_id : (d.attachment && d.attachment.id))));
                    var url = (d && (d.source_url || (d.attachment && d.attachment.source_url))) || '';
                    addContext(idx, { type: 'upload', ref: String(attId != null ? attId : ''), label: file.name || 'Uploaded file', url: url });
                })
                .catch(function () { /* best-effort: ignore upload errors */ });
        }
        // Inline Google-Drive paste box (one transient value per step).
        var gdriveState = useState({}); var gdrive = gdriveState[0], setGdrive = gdriveState[1];
        function setGdriveFor(idx, val) {
            var next = Object.assign({}, gdrive); next[idx] = val; setGdrive(next);
        }
        function addGdrive(idx) {
            var link = String(gdrive[idx] || '').trim();
            if (!link) { return; }
            setGdriveFor(idx, '');
            // 2026-11-13 (drive.file): when connected, a pasted link opens Google's picker on that
            // file so the member confirms it — that grants gend.me access to just that file.
            if (gdStatus.connected && gdStatus.picker) { openGdPicker(idx, link); return; }
            addContext(idx, { type: 'gdrive', url: link, label: 'Google Drive doc' });
        }

        // ── Google-Drive picker ─────────────────────────────────────────────
        // status: { loaded, configured, connected }. Fetched once on mount.
        // When the backend isn't reachable we degrade to the paste-link box.
        var gdStatusState = useState({ loaded: false, configured: false, connected: false });
        var gdStatus = gdStatusState[0], setGdStatus = gdStatusState[1];
        useEffect(function () {
            if (typeof apiFetch !== 'function') {
                setGdStatus({ loaded: true, configured: false, connected: false });
                return;
            }
            apiFetch({ url: gsRoot + '/gdrive/status', method: 'GET' })
                .then(function (d) {
                    setGdStatus({
                        loaded: true,
                        configured: !!(d && d.configured),
                        connected: !!(d && d.connected),
                        picker: (d && d.picker) || null,
                    });
                })
                .catch(function () { setGdStatus({ loaded: true, configured: false, connected: false }); });
        }, []);

        // 2026-11-13: Google's Drive picker (gend-society assets/gs-drive-picker.js, loaded on first
        // use; drive.file — gend.me sees only the files picked). `link` = pasted link to confirm.
        var gdPickErrState = useState({}); var gdPickErr = gdPickErrState[0], setGdPickErr = gdPickErrState[1];
        function openGdPicker(idx, link) {
            var pk = gdStatus.picker;
            function fail(msg) { setGdPickErr(function (p) { var n = Object.assign({}, p); n[idx] = msg; return n; }); }
            fail('');
            if (!pk || !pk.js) { if (link) { addContext(idx, { type: 'gdrive', url: link, label: 'Google Drive doc' }); } return; }
            function go() {
                var fid = link ? window.gsDrivePicker.idFromUrl(link) : '';
                if (link && !fid) { fail('That doesn’t look like a Google Drive link.'); return; }
                window.gsDrivePicker.pick({ config: pk, fileId: fid })
                    .then(function (docs) {
                        docs.forEach(function (f) {
                            addContext(idx, { type: 'gdrive', ref: String(f.id || ''), label: f.name || 'Google Drive file', url: f.url || '' });
                        });
                    })
                    .catch(function (e) { fail((e && e.message) || 'Could not open Google Drive.'); });
            }
            if (window.gsDrivePicker) { go(); return; }
            var s = document.createElement('script');
            s.src = pk.js;
            s.onload = go;
            s.onerror = function () { fail('Could not load Google Drive.'); };
            document.head.appendChild(s);
        }

        // Optional per-step "paste link" fallback toggle (shown via a small link
        // even when the picker is available).
        var gdPasteOpenState = useState({}); var gdPasteOpen = gdPasteOpenState[0], setGdPasteOpen = gdPasteOpenState[1];
        function toggleGdPaste(idx) {
            var next = Object.assign({}, gdPasteOpen); next[idx] = !next[idx]; setGdPasteOpen(next);
        }

        // Per-step Drive search state: term, results, in-flight flag.
        var gdSearchState = useState({}); var gdSearch = gdSearchState[0], setGdSearch = gdSearchState[1];
        var gdResultsState = useState({}); var gdResults = gdResultsState[0], setGdResults = gdResultsState[1];
        var gdBusyState = useState({}); var gdBusy = gdBusyState[0], setGdBusy = gdBusyState[1];
        var gdDebounce = useRef({});

        function setGdSearchFor(idx, val) {
            var next = Object.assign({}, gdSearch); next[idx] = val; setGdSearch(next);
        }
        function setGdResultsFor(idx, list) {
            var next = Object.assign({}, gdResults); next[idx] = list; setGdResults(next);
        }
        function setGdBusyFor(idx, on) {
            var next = Object.assign({}, gdBusy); next[idx] = !!on; setGdBusy(next);
        }

        function runGdriveSearch(idx, term) {
            if (typeof apiFetch !== 'function') { return; }
            setGdBusyFor(idx, true);
            apiFetch({ url: gsRoot + '/gdrive/files?q=' + encodeURIComponent(term || ''), method: 'GET' })
                .then(function (d) {
                    setGdBusyFor(idx, false);
                    // Backend may report a dropped connection — reflect it so the UI
                    // falls back to the Connect button.
                    if (d && d.connected === false) {
                        setGdStatus(function (prev) { return Object.assign({}, prev, { connected: false }); });
                        setGdResultsFor(idx, []);
                        return;
                    }
                    var files = (d && Array.isArray(d.files)) ? d.files : [];
                    setGdResultsFor(idx, files);
                })
                .catch(function () { setGdBusyFor(idx, false); setGdResultsFor(idx, []); });
        }

        function onGdSearchInput(idx, val) {
            setGdSearchFor(idx, val);
            if (gdDebounce.current[idx]) { clearTimeout(gdDebounce.current[idx]); }
            gdDebounce.current[idx] = setTimeout(function () { runGdriveSearch(idx, val); }, 300);
        }

        function pickGdriveFile(idx, file) {
            if (!file) { return; }
            addContext(idx, {
                type: 'gdrive',
                ref: String(file.id || ''),
                label: file.name || 'Google Drive file',
                url: '',
            });
            setGdSearchFor(idx, '');
            setGdResultsFor(idx, []);
        }

        function connectGdrive() {
            try {
                window.open(gsRoot + '/gdrive/connect', 'gsgdrive', 'width=520,height=640');
            } catch (e) { return; }
            function onMsg(ev) {
                var data = ev && ev.data;
                if (!data || data.gsGDrive !== 'connected') { return; }
                window.removeEventListener('message', onMsg);
                // Re-fetch status so the UI flips to the search picker.
                if (typeof apiFetch === 'function') {
                    apiFetch({ url: gsRoot + '/gdrive/status', method: 'GET' })
                        .then(function (d) {
                            setGdStatus({
                                loaded: true,
                                configured: !!(d && d.configured),
                                connected: !!(d && d.connected),
                                picker: (d && d.picker) || null,
                            });
                        })
                        .catch(function () { setGdStatus(function (prev) { return Object.assign({}, prev, { connected: true }); }); });
                } else {
                    setGdStatus(function (prev) { return Object.assign({}, prev, { connected: true }); });
                }
            }
            window.addEventListener('message', onMsg);
        }

        // ── Response-action ("Do this with the response") helpers ───────────
        // Visible label → persisted type. Order = display order.
        var OUTPUT_TYPES = [
            { type: 'email',          label: 'Email' },
            { type: 'chat',           label: 'Send chat message' },
            { type: 'project',        label: 'Update Project' },
            { type: 'chain',          label: 'Use in next step' },
            { type: 'context_launch', label: 'Launch another sequence' },
        ];
        function outList(step) { return Array.isArray(step.outputs) ? step.outputs : []; }
        function outputFor(step, type) {
            var list = outList(step);
            for (var i = 0; i < list.length; i++) { if (list[i] && list[i].type === type) { return list[i]; } }
            return null;
        }
        function hasOutput(step, type) { return !!outputFor(step, type); }
        function defaultSettings(type) {
            if (type === 'email')          { return { to: '', subject: '', body: '' }; }
            if (type === 'chat')           { return { recipients: [] }; }
            if (type === 'project')        { return { project: '', task_title: '' }; }
            if (type === 'context_launch') { return { agent_slug: '', sequence_id: '' }; }
            return {}; // chain
        }
        function toggleOutput(idx, type) {
            var step = steps[idx];
            var list = outList(step);
            if (hasOutput(step, type)) {
                patchStep(idx, { outputs: list.filter(function (o) { return o.type !== type; }) });
                return;
            }
            // Add the output entry. Computed as a fresh steps array so a chained
            // auto-add (below) operates on the same up-to-date snapshot.
            var next = steps.map(function (s, i) {
                return i === idx ? Object.assign({}, s, { outputs: list.concat([{ type: type, settings: defaultSettings(type) }]) }) : s;
            });
            // "Use in next step" (chain): if this is the LAST step, auto-create a
            // follow-up step seeded with "{{previous}}" so the member immediately
            // continues writing the prompt that consumes this output.
            if (type === 'chain' && idx === steps.length - 1) {
                stepSeqRef.current = (stepSeqRef.current || steps.length) + 1;
                var fresh = normStep({ id: 'p' + stepSeqRef.current }, 0);
                fresh.text = '{{previous}}\n\n';
                next = next.concat([fresh]);
            }
            setSteps(next);
        }
        function patchOutputSettings(idx, type, patch) {
            var step = steps[idx];
            patchStep(idx, {
                outputs: outList(step).map(function (o) {
                    return o.type === type ? Object.assign({}, o, { settings: Object.assign({}, o.settings, patch) }) : o;
                }),
            });
        }

        function save() {
            // Default a blank name to "Sequence N" (parent re-derives N from list
            // position on persist; here we fall back to the draft's own index).
            var nm = String(sName || '').trim() || ('Sequence ' + (src._n || 1));
            props.onSave && props.onSave({
                id: src.id,
                name: nm,
                description: String(sDesc || ''),
                prompts: steps.map(function (s) {
                    return {
                        id: s.id,
                        text: s.text,
                        deviceRef: s.deviceRef || '',
                        runTarget: s.deviceRef ? 'device' : 'gendme',
                        targetRef: s.deviceRef || '',
                        aiIntegration: s.aiIntegration || '',
                        model: s.model || '',
                        contextFiles: ctxList(s).slice(),
                        outputs: outList(s).map(function (o) { return Object.assign({}, o); }),
                    };
                }),
            });
        }

        // Per-output settings sub-form renderer.
        function renderOutputSettings(idx, step, type) {
            var o = outputFor(step, type);
            var st = (o && o.settings) || {};
            if (type === 'email') {
                return html`
                  <div class="em-chat-seq-out-settings">
                    <label class="em-chat-agent-field">
                      <span>To</span>
                      <input type="text" value=${st.to || ''} placeholder="recipient@example.com"
                        onInput=${function (e) { patchOutputSettings(idx, type, { to: e.target.value }); }} />
                    </label>
                    <label class="em-chat-agent-field">
                      <span>Subject</span>
                      <input type="text" value=${st.subject || ''} placeholder="Email subject"
                        onInput=${function (e) { patchOutputSettings(idx, type, { subject: e.target.value }); }} />
                    </label>
                    <label class="em-chat-agent-field em-chat-seq-email-body">
                      <span>Body</span>
                      <textarea rows="4" value=${st.body || ''}
                        placeholder="Email body — use {{response}} to insert the agent's output (leave blank to send the output as the body)"
                        onInput=${function (e) { patchOutputSettings(idx, type, { body: e.target.value }); }}></textarea>
                    </label>
                  </div>`;
            }
            if (type === 'chat') {
                // Migrate legacy single-recipient drafts → recipients[].
                var recips = Array.isArray(st.recipients)
                    ? st.recipients
                    : (st.recipient ? [st.recipient] : []);
                var term = memSearch[idx] || '';
                var results = memResults[idx] || [];
                function addRecip(id) {
                    var key = String(id);
                    if (recips.some(function (r) { return String(r) === key; })) { clearMemSearch(idx); return; }
                    patchOutputSettings(idx, type, { recipients: recips.concat([id]) });
                    clearMemSearch(idx);
                }
                function removeRecip(id) {
                    var key = String(id);
                    patchOutputSettings(idx, type, { recipients: recips.filter(function (r) { return String(r) !== key; }) });
                }
                return html`
                  <div class="em-chat-seq-out-settings">
                    <div class="em-chat-agent-field">
                      <span>Recipients</span>
                      ${recips.length > 0 && html`
                        <div class="em-chat-seq-recip-chips">
                          ${recips.map(function (rid) {
                            var m = memCache[String(rid)] || { id: rid, name: ('Member ' + rid), avatar: '' };
                            return html`
                              <span class="em-chat-seq-recip-chip" key=${String(rid)}>
                                ${m.avatar ? html`<img class="em-chat-seq-recip-av" src=${m.avatar} alt="" />` : ''}
                                <span class="em-chat-seq-recip-name">${m.name}</span>
                                <button type="button" class="em-chat-seq-recip-x" aria-label="Remove"
                                  onClick=${function () { removeRecip(rid); }}>×</button>
                              </span>`;
                          })}
                        </div>`}
                      <input type="text" class="em-chat-seq-recip-search" value=${term}
                        placeholder="Search members…"
                        onInput=${function (e) { setMemTerm(idx, e.target.value); }} />
                      ${results.length > 0 && html`
                        <div class="em-chat-seq-recip-results">
                          ${results.map(function (m) {
                            return html`
                              <button type="button" class="em-chat-seq-recip-result" key=${String(m.id)}
                                onClick=${function () { addRecip(m.id); }}>
                                ${m.avatar ? html`<img class="em-chat-seq-recip-av" src=${m.avatar} alt="" />` : ''}
                                <span class="em-chat-seq-recip-name">${m.name || ('Member ' + m.id)}</span>
                              </button>`;
                          })}
                        </div>`}
                    </div>
                  </div>`;
            }
            if (type === 'project') {
                function onNewWorkspace() {
                    var p = createWorkspace();
                    if (p && p.then) {
                        p.then(function (np) {
                            if (np && np.id != null) { patchOutputSettings(idx, type, { project: String(np.id) }); }
                        });
                    }
                }
                return html`
                  <div class="em-chat-seq-out-settings">
                    <div class="em-chat-agent-field">
                      <span>Workspace</span>
                      <div class="em-chat-seq-proj-row">
                        <select class="em-chat-seq-proj-select" value=${String(st.project || '')}
                          onChange=${function (e) { patchOutputSettings(idx, type, { project: e.target.value }); }}>
                          <option value="">— select workspace</option>
                          ${projList.map(function (p) {
                            return html`<option key=${String(p.id)} value=${String(p.id)}>${p.name || ('Workspace ' + p.id)}</option>`;
                          })}
                        </select>
                        <button type="button" class="em-chat-seq-proj-new" onClick=${onNewWorkspace}>＋ New workspace</button>
                      </div>
                    </div>
                    <label class="em-chat-agent-field">
                      <span>What to create/update</span>
                      <input type="text" value=${st.task_title || ''} placeholder="Task title"
                        onInput=${function (e) { patchOutputSettings(idx, type, { task_title: e.target.value }); }} />
                      <small class="em-chat-agent-help">The agent's response is saved as the task description.</small>
                    </label>
                  </div>`;
            }
            if (type === 'chain') {
                return html`
                  <div class="em-chat-seq-out-settings">
                    <small class="em-chat-agent-help">Feeds this output into the next step as <code>{{previous}}</code>.</small>
                  </div>`;
            }
            if (type === 'context_launch') {
                var pickedAgent = st.agent_slug || '';
                var agentSeqs = groupSeqs.filter(function (gs) { return gs && String(gs.agentSlug) === String(pickedAgent); });
                return html`
                  <div class="em-chat-seq-out-settings">
                    <label class="em-chat-agent-field">
                      <span>Agent</span>
                      <select class="em-chat-seq-launch-agent" value=${pickedAgent}
                        onChange=${function (e) { patchOutputSettings(idx, type, { agent_slug: e.target.value, sequence_id: '' }); }}>
                        <option value="">— choose an agent</option>
                        ${agentList.map(function (a) {
                          return html`<option key=${String(a.slug)} value=${String(a.slug)}>${a.name || a.slug}</option>`;
                        })}
                      </select>
                    </label>
                    <label class="em-chat-agent-field">
                      <span>Sequence to launch</span>
                      <select class="em-chat-seq-launch-seq" value=${st.sequence_id || ''} disabled=${!pickedAgent}
                        onChange=${function (e) { patchOutputSettings(idx, type, { sequence_id: e.target.value }); }}>
                        <option value="">${pickedAgent ? '— choose a sequence' : '— pick an agent first'}</option>
                        ${agentSeqs.map(function (gs) {
                          return html`<option key=${String(gs.id)} value=${String(gs.id)}>${gs.name || ('Sequence ' + gs.id)}</option>`;
                        })}
                      </select>
                    </label>
                  </div>`;
            }
            return null;
        }

        var workspaceMode = !!props.workspace;

        // One step's full editor card. Used by BOTH layouts: the flat
        // steps list (agent-create flow, no workspace) and — in workspace
        // mode — embedded under the TASK row it belongs to, matching the
        // desktop popup where each task carries its step's details.
        function renderStepCard(s, idx) {
                    var dev = s.deviceRef ? deviceById(s.deviceRef) : null;
                    var integ = (dev && Array.isArray(dev.ai_integrations)) ? dev.ai_integrations.slice() : [];
            // Desktop devices always offer the Claude terminal (the app's
            // local `claude` CLI on the member's personal subscription) —
            // even when the record predates the integration registering.
            if (dev && dev.type === 'desktop' && !integ.some(function (it) { return it && String(it.id) === 'claude-terminal'; })) {
                integ.push({ id: 'claude-terminal', displayName: 'Claude Terminal (personal account)', available: true, models: [] });
            }
                    var stepModels = modelsFor(s);
                    var costLine = estimateCost(s);
                    var ctx = ctxList(s);
                    return html`
                      <div class="em-chat-agent-step" key=${s.id || idx}>
                        <div class="em-chat-agent-step-bar">
                          <span class="em-chat-agent-step-n">Step ${idx + 1}</span>
                          <div class="em-chat-agent-step-ctl">
                            <button type="button" class="em-chat-agent-step-btn" aria-label="Move up"
                              disabled=${idx === 0} onClick=${function () { moveStep(idx, -1); }}>↑</button>
                            <button type="button" class="em-chat-agent-step-btn" aria-label="Move down"
                              disabled=${idx === steps.length - 1} onClick=${function () { moveStep(idx, 1); }}>↓</button>
                            <button type="button" class="em-chat-agent-step-btn em-chat-agent-step-btn--del" aria-label="Remove step"
                              onClick=${function () { removeStep(idx); }}>×</button>
                          </div>
                        </div>
                        <textarea class="em-chat-agent-step-text" rows="2" value=${s.text}
                          placeholder="What should the agent do…"
                          onInput=${function (e) { patchStep(idx, { text: e.target.value }); }}></textarea>

                        <!-- ── Context Files ─────────────────────────────── -->
                        <div class="em-chat-seq-ctx">
                          <div class="em-chat-seq-sub-head">Context Files</div>
                          ${ctx.length > 0 && html`
                            <div class="em-chat-seq-chips">
                              ${ctx.map(function (c, ci) {
                                return html`
                                  <span class="em-chat-seq-chip" key=${ci}>
                                    <span class="em-chat-seq-chip-lbl">${c.label || c.type}</span>
                                    <button type="button" class="em-chat-seq-chip-x" aria-label="Remove"
                                      onClick=${function () { removeContext(idx, ci); }}>×</button>
                                  </span>`;
                              })}
                            </div>`}
                          <div class="em-chat-seq-ctx-ctl">
                            <button type="button"
                              class=${'em-chat-seq-ctx-btn' + (hasBrain(s) ? ' is-on' : '')}
                              onClick=${function () { toggleBrain(idx); }}>
                              ${hasBrain(s) ? '✓ Business brain' : '＋ Business brain'}
                            </button>
                            <select class="em-chat-seq-ctx-select" value=""
                              onChange=${function (e) { addSequenceContext(idx, e.target.value); e.target.value = ''; }}>
                              <option value="">＋ Other prompt sequence…</option>
                              ${groupSeqs.map(function (gs) {
                                return html`<option key=${String(gs.id)} value=${String(gs.id)}>${gs.name || ('Sequence ' + gs.id)}</option>`;
                              })}
                            </select>
                            <select class="em-chat-seq-ctx-select" value=""
                              onChange=${function (e) { addBrainFileContext(idx, e.target.value); e.target.value = ''; }}>
                              <option value="">＋ Brain file…</option>
                              ${['branding', 'growth', 'plan', 'other'].map(function (grp) {
                                var items = brainFiles.filter(function (f) { return f.group === grp; });
                                if (!items.length) { return null; }
                                return html`<optgroup key=${grp} label=${grp.charAt(0).toUpperCase() + grp.slice(1)}>
                                  ${items.map(function (f) {
                                    return html`<option key=${f.category} value=${String(f.category)}>${(f.filled ? '' : '(empty) ') + f.title}</option>`;
                                  })}
                                </optgroup>`;
                              })}
                            </select>
                            <button type="button" class="em-chat-seq-ctx-btn"
                              onClick=${function () { var el = fileInputs.current[idx]; if (el) { el.click(); } }}>
                              ＋ Upload file
                            </button>
                            <input type="file" style=${{ display: 'none' }}
                              ref=${function (el) { fileInputs.current[idx] = el; }}
                              onChange=${function (e) { var f = e.target.files && e.target.files[0]; onUploadFile(idx, f); e.target.value = ''; }} />
                          </div>
                          <!-- ── Google Drive ────────────────────────────── -->
                          ${(function () {
                            // 1) Not configured (or backend unreachable) → paste-link only.
                            if (!gdStatus.configured) {
                              return html`
                                <div class="em-chat-seq-gdrive">
                                  <div class="em-chat-seq-gdrive-row">
                                    <span class="em-chat-seq-gdrive-lbl">Google Drive (paste link)</span>
                                    <input type="text" class="em-chat-seq-gdrive-in" value=${gdrive[idx] || ''}
                                      placeholder="Paste a Google Drive share link…"
                                      onInput=${function (e) { setGdriveFor(idx, e.target.value); }} />
                                    <button type="button" class="em-chat-seq-ctx-btn" onClick=${function () { addGdrive(idx); }}>＋ Add</button>
                                  </div>
                                  ${gdStatus.loaded && html`<div class="em-chat-seq-gdrive-note">Drive sign-in not set up</div>`}
                                </div>`;
                            }
                            // 2) Configured but not connected → Connect button (+ paste fallback link).
                            if (!gdStatus.connected) {
                              return html`
                                <div class="em-chat-seq-gdrive">
                                  <button type="button" class="em-chat-seq-gdrive-connect" onClick=${function () { connectGdrive(); }}>
                                    <span class="em-chat-seq-gdrive-g">▷</span> Connect Google Drive
                                  </button>
                                  <a class="em-chat-seq-gdrive-paste-link" href="#"
                                    onClick=${function (e) { e.preventDefault(); toggleGdPaste(idx); }}>or paste a link</a>
                                  ${gdPasteOpen[idx] && html`
                                    <div class="em-chat-seq-gdrive-row">
                                      <input type="text" class="em-chat-seq-gdrive-in" value=${gdrive[idx] || ''}
                                        placeholder="Paste a Google Drive share link…"
                                        onInput=${function (e) { setGdriveFor(idx, e.target.value); }} />
                                      <button type="button" class="em-chat-seq-ctx-btn" onClick=${function () { addGdrive(idx); }}>＋ Add</button>
                                    </div>`}
                                </div>`;
                            }
                            // 3) Connected → "Choose from Google Drive" (Google's picker, drive.file) + search of
                            //    files already picked (+ paste fallback link). 2026-11-13.
                            var results = Array.isArray(gdResults[idx]) ? gdResults[idx] : [];
                            return html`
                              <div class="em-chat-seq-gdrive">
                                ${gdStatus.picker && html`
                                  <button type="button" class="em-chat-seq-gdrive-connect" onClick=${function () { openGdPicker(idx, ''); }}>
                                    <span class="em-chat-seq-gdrive-g">📁</span> Choose from Google Drive
                                  </button>`}
                                ${gdPickErr[idx] && html`<div class="em-chat-seq-gdrive-note">${gdPickErr[idx]}</div>`}
                                <div class="em-chat-seq-gdrive-row">
                                  <input type="text" class="em-chat-seq-gdrive-search" value=${gdSearch[idx] || ''}
                                    placeholder="Search files you’ve already picked…"
                                    onInput=${function (e) { onGdSearchInput(idx, e.target.value); }} />
                                  <a class="em-chat-seq-gdrive-paste-link" href="#"
                                    onClick=${function (e) { e.preventDefault(); toggleGdPaste(idx); }}>paste link</a>
                                </div>
                                ${gdBusy[idx] && html`<div class="em-chat-seq-gdrive-note">Searching…</div>`}
                                ${(!gdBusy[idx] && results.length === 0 && (gdSearch[idx] || '')) && html`<div class="em-chat-seq-gdrive-note">No files found</div>`}
                                ${results.length > 0 && html`
                                  <ul class="em-chat-seq-gdrive-results">
                                    ${results.map(function (f) {
                                      return html`
                                        <li class="em-chat-seq-gdrive-item" key=${String(f.id)}
                                          onClick=${function () { pickGdriveFile(idx, f); }}>
                                          ${f.iconLink && html`<img class="em-chat-seq-gdrive-icon" src=${f.iconLink} alt="" />`}
                                          <span class="em-chat-seq-gdrive-name">${f.name || f.id}</span>
                                        </li>`;
                                    })}
                                  </ul>`}
                                ${gdPasteOpen[idx] && html`
                                  <div class="em-chat-seq-gdrive-row">
                                    <input type="text" class="em-chat-seq-gdrive-in" value=${gdrive[idx] || ''}
                                      placeholder="Paste a Google Drive share link…"
                                      onInput=${function (e) { setGdriveFor(idx, e.target.value); }} />
                                    <button type="button" class="em-chat-seq-ctx-btn" onClick=${function () { addGdrive(idx); }}>＋ Add</button>
                                  </div>`}
                              </div>`;
                          })()}
                        </div>

                        <!-- ── Prompt Runs At cascade ────────────────────── -->
                        <!-- Every connected device type is selectable — server,
                             desktop, mobile — plus the gend.me Compute Network
                             (the blockchain-metered hub compute, settled in Leo
                             Tokens through the gas-station network). A device
                             that's currently offline stays selectable: the run
                             dispatch falls back to the network when the device
                             can't be reached (device_or_gendme semantics). -->
                        <div class="em-chat-agent-step-targets">
                          <label class="em-chat-agent-field">
                            <span>Prompt Runs At</span>
                            <select value=${s.deviceRef} onChange=${function (e) { onStepTarget(idx, e.target.value); }}>
                              <option value="">⛓️ gend.me Compute Network (blockchain)</option>
                              ${allDevices.map(function (dev) {
                                var did = dev && (dev.device_id != null ? dev.device_id : dev.id);
                                var type = (dev && dev.type) || '';
                                var icon = type === 'desktop' ? '🖥️' : (type === 'mobile' ? '📱' : (type === 'server' ? '🗄️' : '🔌'));
                                var typeLbl = type ? (type.charAt(0).toUpperCase() + type.slice(1)) : 'Device';
                                var off = dev && (dev.online === false || dev.available === false);
                                var lbl = (dev && dev.label) || String(did);
                                var who = (dev && dev.owner_name) ? ' · ' + dev.owner_name : '';
                                return html`<option key=${String(did)} value=${String(did)}>${icon + ' ' + lbl + ' — ' + typeLbl + who + (off ? ' (offline)' : '')}</option>`;
                              })}
                            </select>
                          </label>
                          <label class="em-chat-agent-field">
                            <span>AI integration</span>
                            ${s.deviceRef ? html`
                              <select value=${s.aiIntegration} onChange=${function (e) { onStepIntegration(idx, e.target.value); }}>
                                ${integ.length === 0 && html`<option value="">No integrations on this device</option>`}
                                ${integ.map(function (it) {
                                  var avail = !it || it.available !== false;
                                  var lbl = (it && it.displayName) ? it.displayName : String(it && it.id);
                                  return html`<option key=${it.id} value=${String(it.id)} disabled=${!avail}>${lbl + (avail ? '' : ' (offline)')}</option>`;
                                })}
                              </select>`
                            : html`
                              <select value=${s.aiIntegration} onChange=${function (e) { onStepIntegration(idx, e.target.value); }}>
                                <option value="gemini">gend.me AI</option>
                              </select>`}
                          </label>
                        </div>

                        <!-- Model cascade — only once an integration is chosen. -->
                        ${s.aiIntegration && html`
                          <div class="em-chat-seq-model">
                            <label class="em-chat-agent-field">
                              <span>Model</span>
                              <select value=${s.model} onChange=${function (e) { patchStep(idx, { model: e.target.value }); }}>
                                <option value="">— choose a model</option>
                                ${stepModels.map(function (m) { return html`<option key=${m} value=${m}>${m}</option>`; })}
                              </select>
                            </label>
                            ${costLine && html`<div class="em-chat-seq-cost">${costLine}</div>`}
                          </div>`}

                        <!-- ── Do this with the response ─────────────────── -->
                        <div class="em-chat-seq-out">
                          <div class="em-chat-seq-sub-head">Do this with the response</div>
                          <div class="em-chat-seq-out-row">
                            ${OUTPUT_TYPES.map(function (ot) {
                              return html`
                                <label class=${'em-chat-seq-out-chk' + (hasOutput(s, ot.type) ? ' is-on' : '')} key=${ot.type}>
                                  <input type="checkbox" checked=${hasOutput(s, ot.type)}
                                    onChange=${function () { toggleOutput(idx, ot.type); }} />
                                  <span>${ot.label}</span>
                                </label>`;
                            })}
                          </div>
                          ${OUTPUT_TYPES.filter(function (ot) { return hasOutput(s, ot.type); }).map(function (ot) {
                            return html`
                              <div class="em-chat-seq-out-block" key=${'set-' + ot.type}>
                                <div class="em-chat-seq-out-block-head">${ot.label}</div>
                                ${renderOutputSettings(idx, s, ot.type)}
                              </div>`;
                          })}
                        </div>
                      </div>`;
        }

        var dialog = html`
          <div class="em-chat-agent-modal em-chat-seq-modal" role="dialog" aria-modal="true" aria-label="Prompt sequence">
            <div class="em-chat-agent-backdrop" onClick=${props.onCancel}></div>
            <div class="em-chat-agent-dialog em-chat-seq-dialog">
              <header class="em-chat-agent-head">
                <span class="em-chat-agent-title">Prompt sequence</span>
                <button type="button" class="em-chat-agent-x" onClick=${props.onCancel} aria-label="Close">×</button>
              </header>
              <div class="em-chat-agent-body em-chat-seq-body">
                <label class="em-chat-agent-field">
                  <span>Sequence name</span>
                  <input type="text" value=${sName} placeholder="e.g. Daily briefing"
                    onInput=${function (e) { setName(e.target.value); }} />
                </label>
                <label class="em-chat-agent-field">
                  <span>Sequence description</span>
                  <textarea rows="2" value=${sDesc} placeholder="What this sequence accomplishes (optional)"
                    onInput=${function (e) { setDesc(e.target.value); }}></textarea>
                </label>

                <div class="em-chat-agent-steps">
                  ${workspaceMode ? null : steps.map(function (s, idx) { return renderStepCard(s, idx); })}
                </div>
                ${!workspaceMode && html`<button type="button" class="em-chat-agent-addstep" onClick=${addStep}>＋ Add step</button>`}

                ${props.workspace && (function () {
                  // ── Workspace layout (desktop-popup parity) ──────────────
                  // TASK LIST is the primary surface (accordion): each task
                  // expands to its linked STEP editor + full task fields
                  // (description, kind, status, chatflow launch, build-prompt,
                  // revisions/approve) + its SUB-TASK list; sub-tasks open the
                  // full popup editor (WsSubtaskEditor). All task/sub-task/
                  // trigger edits queue ops the desktop applies to its local
                  // store; step edits save with the sequence definition.
                  var ws = props.workspace;
                  var sendOp = props.onWorkspaceOp || function () {};
                  var wsTriggers = ws.triggers || [];
                  var wsLists = (ws.taskLists && ws.taskLists.length) ? ws.taskLists : [{ id: 'default', name: 'Tasks' }];
                  var wsTasks = ws.tasks || [];
                  var KIND_LABEL = { sequence: '⚡ Sequence', chatflow: '💬 Launch chatflow', prompt: '✨ Build Prompt' };
                  var membersList = Object.keys(memCache).map(function (k) { return memCache[k]; });
                  var chatflows = cfList || [];

                  function stepIdxForTask(t) {
                    var ref = String(t.linkedPromptId || t.id || '');
                    for (var i = 0; i < steps.length; i++) {
                      if (String(steps[i].id) === ref) { return i; }
                    }
                    return -1;
                  }
                  var claimed = {};
                  wsTasks.forEach(function (t) { var i = stepIdxForTask(t); if (i >= 0) claimed[i] = true; });
                  var extraSteps = steps.map(function (s, i) { return claimed[i] ? null : i; })
                    .filter(function (i) { return i !== null; });

                  function patchTask(w, taskId, patch) {
                    return Object.assign({}, w, { tasks: (w.tasks || []).map(function (x) {
                      return x.id === taskId ? Object.assign({}, x, typeof patch === 'function' ? patch(x) : patch) : x;
                    }) });
                  }
                  function opTaskUpdate(t, fields) {
                    sendOp('task.update', Object.assign({ taskId: t.id }, fields), function (w) {
                      return patchTask(w, t.id, fields);
                    });
                  }
                  function toggleTrigger(t) {
                    sendOp('trigger.toggle', { triggerId: t.id, enabled: t.enabled ? '0' : '1' }, function (w) {
                      return Object.assign({}, w, { triggers: (w.triggers || []).map(function (x) {
                        return x.id === t.id ? Object.assign({}, x, { enabled: !t.enabled }) : x;
                      }) });
                    });
                  }
                  function toggleTask(t) {
                    var next = t.status === 'done' ? 'todo' : 'done';
                    sendOp('task.status', { taskId: t.id, status: next }, function (w) { return patchTask(w, t.id, { status: next }); });
                  }
                  function renameTask(t) {
                    var title = (window.prompt('Task title', t.title) || '').trim();
                    if (!title || title === t.title) { return; }
                    opTaskUpdate(t, { title: title });
                  }
                  function deleteTask(t) {
                    window.gendConfirm('Delete task "' + t.title + '"?', { danger: true, ok: 'Delete' }).then(function (ok) {
                        if (!ok) return;
                        sendOp('task.delete', { taskId: t.id }, function (w) {
                          return Object.assign({}, w, { tasks: (w.tasks || []).filter(function (x) { return x.id !== t.id; }) });
                        });
                    });
                  }
                  function addTask(listId) {
                    var title = (window.prompt('New task title') || '').trim();
                    if (!title) { return; }
                    var tmp = { id: 'tmp_' + Date.now(), listId: listId, listKey: 'tasks', title: title, description: '', status: 'todo', taskKind: 'sequence', revisions: [], subtasks: [], subtasksTotal: 0, subtasksDone: 0 };
                    sendOp('task.add', { listId: listId, title: title }, function (w) {
                      return Object.assign({}, w, { tasks: (w.tasks || []).concat([tmp]) });
                    });
                  }
                  // ↑↓ within a list; persists the GLOBAL flat order the
                  // desktop reorderTasks expects (all lists, in list order).
                  function moveTask(t, dir) {
                    var byList = {};
                    wsLists.forEach(function (l) { byList[l.id] = wsTasks.filter(function (x) { return (x.listId || 'default') === l.id; }); });
                    var arr = byList[t.listId || 'default'] || [];
                    var i = arr.findIndex(function (x) { return x.id === t.id; });
                    var j = i + dir;
                    if (i < 0 || j < 0 || j >= arr.length) { return; }
                    var tmpA = arr[i]; arr[i] = arr[j]; arr[j] = tmpA;
                    var flat = [];
                    wsLists.forEach(function (l) { (byList[l.id] || []).forEach(function (x) { flat.push(x); }); });
                    sendOp('task.reorder', { orderedIds: flat.map(function (x) { return x.id; }).join(',') }, function (w) {
                      return Object.assign({}, w, { tasks: flat });
                    });
                  }
                  function toggleSubtask(t, st) {
                    var next = st.status === 'done' ? 'todo' : 'done';
                    sendOp('subtask.toggle', { taskId: t.id, subtaskId: st.id, status: next }, function (w) {
                      return patchTask(w, t.id, function (x) {
                        return { subtasks: (x.subtasks || []).map(function (sx) {
                          return sx.id === st.id ? Object.assign({}, sx, { status: next }) : sx;
                        }) };
                      });
                    });
                  }
                  function deleteSubtaskOf(t, st) {
                    window.gendConfirm('Delete sub-task "' + st.title + '"?', { danger: true, ok: 'Delete' }).then(function (ok) {
                        if (!ok) return;
                        sendOp('subtask.delete', { taskId: t.id, subtaskId: st.id }, function (w) {
                          return patchTask(w, t.id, function (x) {
                            return { subtasks: (x.subtasks || []).filter(function (sx) { return sx.id !== st.id; }) };
                          });
                        });
                    });
                  }
                  function moveSubtask(t, st, dir) {
                    var arr = (t.subtasks || []).slice();
                    var i = arr.findIndex(function (x) { return x.id === st.id; });
                    var j = i + dir;
                    if (i < 0 || j < 0 || j >= arr.length) { return; }
                    var tmpA = arr[i]; arr[i] = arr[j]; arr[j] = tmpA;
                    sendOp('subtask.reorder', { taskId: t.id, orderedIds: arr.map(function (x) { return x.id; }).join(',') }, function (w) {
                      return patchTask(w, t.id, { subtasks: arr });
                    });
                  }
                  function saveSubtaskPatch(t, st, patch) {
                    sendOp('subtask.update', Object.assign({ taskId: t.id, subtaskId: st.id }, patch), function (w) {
                      return patchTask(w, t.id, function (x) {
                        return { subtasks: (x.subtasks || []).map(function (sx) {
                          return sx.id === st.id ? Object.assign({}, sx, patch) : sx;
                        }) };
                      });
                    });
                    setSubEdit(null);
                  }
                  function launchChatflow(t, subtaskOrNull) {
                    var cfId = subtaskOrNull ? subtaskOrNull.chatflowId : t.chatflowId;
                    if (!cfId) { return; }
                    var refId = subtaskOrNull ? subtaskOrNull.id : t.id;
                    apiFetch({ url: emRoot + '/chatflows/launch' + (homeGroup ? ('?group_id=' + encodeURIComponent(homeGroup)) : ''), method: 'POST', data: { chatflow_id: cfId, task_id: refId } })
                      .then(function (dd) {
                        var instId = (dd && (dd.id || (dd.data && dd.data.id))) || '';
                        var fields = { launchedChatflowInstanceId: String(instId), launchStatus: 'pending', launchedAt: new Date().toISOString() };
                        if (subtaskOrNull) {
                          saveSubtaskPatch(t, subtaskOrNull, fields);
                        } else {
                          opTaskUpdate(t, fields);
                        }
                      })
                      .catch(function () { window.alert('Could not launch the chatflow.'); });
                  }
                  function subtaskMeta(st) {
                    if (st.task_type === 'agent') {
                      var seq = groupSeqs.filter(function (gs) { return String(gs.id) === String(st.agentSequenceId); })[0];
                      return '🤖 ' + ((seq && (seq.name || seq.role)) || 'Agent')
                        + (st.aiIntegration ? ' · ' + st.aiIntegration : '')
                        + (st.kind === 'review' ? ' · review' : '')
                        + (st.approvalMode === 'member' ? ' · 🙋 ' + (st.approverName || 'member approves') : '');
                    }
                    if (st.task_type === 'update') {
                      return '🔄 ' + (st.updateEnvironment || 'live') + ' · ' + (st.updateTargetLabel || 'no target picked yet');
                    }
                    return '🧑 ' + (st.assignee || (st.kind === 'approval' ? 'Final approval — unassigned' : 'Person'));
                  }

                  // Inline sub-task composer state kept in the DOM via prompt()
                  // is too clumsy for type choice — small closure over a draft
                  // is enough here since add is one-shot.
                  function addSubtaskTo(t, taskType) {
                    var title = (window.prompt('New ' + (taskType === 'agent' ? 'agent' : 'people') + ' sub-task title') || '').trim();
                    if (!title) { return; }
                    var tmp = { id: 'tmp_' + Date.now(), title: title, status: 'todo', task_type: taskType, kind: 'task', subtasks: [] };
                    sendOp('subtask.add', { taskId: t.id, title: title, task_type: taskType }, function (w) {
                      return patchTask(w, t.id, function (x) { return { subtasks: (x.subtasks || []).concat([tmp]) }; });
                    });
                  }

                  function renderTaskDetail(t) {
                    var sIdx = stepIdxForTask(t);
                    var subs = t.subtasks || [];
                    var revs = t.revisions || [];
                    var activeRev = revs.filter(function (r) { return r.id === t.activeRevisionId; })[0] || revs[revs.length - 1] || null;
                    var siblingsCf = subs.filter(function (sx) { return sx.taskKind === 'chatflow'; });
                    return html`
                      <div class="em-chat-seq-ws-task-detail">
                        ${sIdx >= 0
                          ? renderStepCard(steps[sIdx], sIdx)
                          : html`<div class="em-chat-seq-ws-empty">No sequence step linked to this task — it's a plain workspace to-do.</div>`}

                        <div class="em-chat-agent-field">
                          <span>Description</span>
                          <${WsDraftText} value=${t.description} rows=${3}
                            placeholder="What this task is about — also the default prompt for agent sub-tasks"
                            onCommit=${function (v) { opTaskUpdate(t, { description: v }); }} />
                        </div>

                        <div class="em-chat-seq-ws-fieldrow">
                          <div class="em-chat-agent-field">
                            <span>Task type</span>
                            <${WsSegmented} options=${WS_KIND_OPTS} value=${t.taskKind || 'sequence'}
                              onChange=${function (v) { opTaskUpdate(t, { taskKind: v }); }} />
                          </div>
                          <label class="em-chat-agent-field em-chat-seq-ws-statusfield">
                            <span>Status</span>
                            <select value=${t.status || 'todo'}
                              onChange=${function (e) { sendOp('task.status', { taskId: t.id, status: e.target.value }, function (w) { return patchTask(w, t.id, { status: e.target.value }); }); }}>
                              <option value="todo">To do</option>
                              <option value="in-progress">In progress</option>
                              <option value="done">Done</option>
                            </select>
                          </label>
                        </div>

                        ${t.taskKind === 'chatflow' && html`
                          <div class="em-chat-agent-field">
                            <span>Chatflow</span>
                            <div class="em-chat-seq-ws-cfrow">
                              <select value=${String(t.chatflowId || '')}
                                onChange=${function (e) {
                                  var cf = chatflows.filter(function (c) { return String(c.id) === String(e.target.value); })[0];
                                  opTaskUpdate(t, { chatflowId: e.target.value, chatflowTitle: cf ? (cf.title || '') : '' });
                                }}>
                                <option value="">— pick a chatflow</option>
                                ${chatflows.map(function (c) {
                                  return html`<option key=${String(c.id)} value=${String(c.id)}>${c.title || ('Chatflow ' + c.id)}</option>`;
                                })}
                              </select>
                              <button type="button" class="em-chat-seq-ctx-btn"
                                disabled=${!t.chatflowId || t.launchStatus === 'pending'}
                                onClick=${function () { launchChatflow(t, null); }}>
                                ${t.launchStatus === 'pending' ? '⏳ Launched' : '🚀 Launch'}
                              </button>
                            </div>
                            ${t.launchStatus && html`<small class="em-chat-agent-help">${t.launchStatus === 'complete' ? '✓ Completed' : '⏳ Waiting for completion'}${t.launchedAt ? ' · ' + String(t.launchedAt).slice(0, 16).replace('T', ' ') : ''}</small>`}
                          </div>
                        `}

                        ${t.taskKind === 'prompt' && html`
                          <div class="em-chat-agent-field">
                            <span>Source chatflow sub-task</span>
                            <select value=${String(t.promptSourceSubtaskId || '')}
                              onChange=${function (e) { opTaskUpdate(t, { promptSourceSubtaskId: e.target.value }); }}>
                              <option value="">— none</option>
                              ${siblingsCf.map(function (sb) {
                                return html`<option key=${sb.id} value=${sb.id}>${sb.title}</option>`;
                              })}
                            </select>
                          </div>
                          <div class="em-chat-agent-field">
                            <span>Built prompt</span>
                            <${WsDraftText} value=${t.builtPrompt} rows=${4}
                              placeholder="The composed prompt (the ✨ AI build runs in the desktop app; edit here freely)"
                              onCommit=${function (v) { opTaskUpdate(t, { builtPrompt: v }); }} />
                          </div>
                        `}

                        ${revs.length > 0 && html`
                          <div class="em-chat-agent-field">
                            <span>Revisions — review & approve</span>
                            <div class="em-chat-seq-ws-revchips">
                              ${revs.map(function (r, ri) {
                                var isActive = activeRev && r.id === activeRev.id;
                                return html`
                                  <button type="button" key=${r.id}
                                    class=${'em-chat-seq-ws-revchip' + (isActive ? ' is-on' : '')}
                                    title=${(r.title || '') + (r.createdAt ? ' · ' + r.createdAt : '')}
                                    onClick=${function () {
                                      sendOp('task.set-active-revision', { taskId: t.id, revisionId: r.id }, function (w) {
                                        return patchTask(w, t.id, { activeRevisionId: r.id });
                                      });
                                    }}>
                                    ${(ri + 1) + '. ' + (r.title || 'Revision')}${r.source === 'claude' ? ' ✨' : ''}${r.attachmentsCount > 0 ? ' 📎' + r.attachmentsCount : ''}
                                  </button>`;
                              })}
                            </div>
                            ${activeRev && html`<pre class="em-chat-seq-ws-output em-chat-seq-ws-rev">${activeRev.content || '(empty revision)'}</pre>`}
                            <div class="em-chat-seq-ws-approverow">
                              <button type="button" class="em-chat-seq-ws-approve"
                                disabled=${t.status === 'done'}
                                onClick=${function () { sendOp('task.status', { taskId: t.id, status: 'done' }, function (w) { return patchTask(w, t.id, { status: 'done' }); }); }}>
                                ${t.status === 'done' ? '✓ Approved' : '✓ Approve'}
                              </button>
                              ${t.onApproveType && t.onApproveType !== 'none' && html`
                                <span class="em-chat-seq-ws-note-inline">On approve: ${t.onApproveType} (configured in the desktop app)</span>
                              `}
                            </div>
                          </div>
                        `}

                        ${!!t.mirrorHubProjectId && html`
                          <div class="em-chat-seq-ws-note-inline">Output mirrors to gend.me project #${t.mirrorHubProjectId}.</div>
                        `}

                        <div class="em-chat-seq-sub-head" style=${{ marginTop: '10px' }}>Sub-tasks</div>
                        ${subs.length === 0 && html`<div class="em-chat-seq-ws-empty">No sub-tasks yet.</div>`}
                        ${subs.map(function (st, si) {
                          return html`
                            <div class="em-chat-seq-ws-task em-chat-seq-ws-subtask" key=${st.id}>
                              <input type="checkbox" checked=${st.status === 'done'} onChange=${function () { toggleSubtask(t, st); }} />
                              <button type="button" class="em-chat-seq-ws-task-main"
                                title="Open the sub-task editor"
                                onClick=${function () { setSubEdit({ task: t, subtask: st }); }}>
                                <span class=${'em-chat-seq-ws-task-title' + (st.status === 'done' ? ' is-done' : '')}>${st.title}</span>
                                <span class="em-chat-seq-ws-task-sub">${subtaskMeta(st)}</span>
                                ${st.taskKind === 'chatflow' && st.launchStatus && html`<span class="em-chat-proj-card-cat">${st.launchStatus === 'complete' ? '✓' : '⏳'}</span>`}
                              </button>
                              ${st.taskKind === 'chatflow' && st.chatflowId && st.launchStatus !== 'pending' && html`
                                <button type="button" class="em-chat-seq-ws-task-x" title="Launch chatflow"
                                  onClick=${function () { launchChatflow(t, st); }}>🚀</button>
                              `}
                              <button type="button" class="em-chat-seq-ws-task-x" aria-label="Move up" disabled=${si === 0}
                                onClick=${function () { moveSubtask(t, st, -1); }}>↑</button>
                              <button type="button" class="em-chat-seq-ws-task-x" aria-label="Move down" disabled=${si === subs.length - 1}
                                onClick=${function () { moveSubtask(t, st, 1); }}>↓</button>
                              <button type="button" class="em-chat-seq-ws-task-x" aria-label="Delete sub-task"
                                onClick=${function () { deleteSubtaskOf(t, st); }}>×</button>
                            </div>`;
                        })}
                        <div class="em-chat-seq-ws-subadd">
                          <button type="button" class="em-chat-seq-ctx-btn" onClick=${function () { addSubtaskTo(t, 'people'); }}>＋ People sub-task</button>
                          <button type="button" class="em-chat-seq-ctx-btn" onClick=${function () { addSubtaskTo(t, 'agent'); }}>＋ Agent sub-task</button>
                        </div>
                        <div class="em-chat-seq-ws-note-inline">Agent runs, the ✨ AI prompt build, file attachments and schedules execute in the desktop app (or fire via launch triggers) — everything configured here syncs to it.</div>
                      </div>`;
                  }

                  function renderTaskRow(t, ti, listTasks) {
                    var open = expandedTask === t.id;
                    var sIdx = stepIdxForTask(t);
                    var subs = t.subtasks || [];
                    return html`
                      <div class=${'em-chat-seq-ws-taskwrap' + (open ? ' is-open' : '')} key=${t.id}>
                        <div class="em-chat-seq-ws-task">
                          <input type="checkbox" checked=${t.status === 'done'} onChange=${function () { toggleTask(t); }} />
                          <button type="button" class="em-chat-seq-ws-task-main"
                            aria-expanded=${open ? 'true' : 'false'}
                            onClick=${function () { setExpandedTask(open ? null : t.id); }}>
                            <span class=${'em-chat-seq-ws-task-title' + (t.status === 'done' ? ' is-done' : '')}>
                              ${(ti + 1) + '. ' + t.title}
                            </span>
                            ${t.taskKind && t.taskKind !== 'sequence' && html`<span class="em-chat-proj-card-cat">${KIND_LABEL[t.taskKind] || t.taskKind}</span>`}
                            ${t.taskKind === 'chatflow' && t.launchStatus && html`<span class="em-chat-proj-card-cat">${t.launchStatus === 'complete' ? '✓ complete' : '⏳ pending'}</span>`}
                            ${subs.length > 0 && html`<span class="em-chat-seq-ws-task-sub">☑ ${subs.filter(function (sx) { return sx.status === 'done'; }).length}/${subs.length}</span>`}
                            ${(t.revisions || []).length > 0 && html`<span class="em-chat-seq-ws-task-sub">${t.revisions.length} rev${t.revisions.length === 1 ? '' : 's'}</span>`}
                            ${sIdx >= 0 && html`<span class="em-chat-seq-ws-task-steplink">Step ${sIdx + 1}</span>`}
                            <span class="em-chat-seq-ws-task-caret" aria-hidden="true">${open ? '▾' : '▸'}</span>
                          </button>
                          <button type="button" class="em-chat-seq-ws-task-x" aria-label="Move up" disabled=${ti === 0}
                            onClick=${function () { moveTask(t, -1); }}>↑</button>
                          <button type="button" class="em-chat-seq-ws-task-x" aria-label="Move down" disabled=${ti === listTasks.length - 1}
                            onClick=${function () { moveTask(t, 1); }}>↓</button>
                          <button type="button" class="em-chat-seq-ws-task-x" aria-label="Rename task" title="Rename"
                            onClick=${function () { renameTask(t); }}>✎</button>
                          <button type="button" class="em-chat-seq-ws-task-x" aria-label="Delete task" title="Delete"
                            onClick=${function () { deleteTask(t); }}>×</button>
                        </div>
                        ${open && renderTaskDetail(t)}
                      </div>`;
                  }

                  return html`
                    <div class="em-chat-seq-ws">
                      <div class="em-chat-seq-ws-banner">Workspace — two-way synced with the desktop app (changes apply there within a minute)</div>

                      <div class="em-chat-seq-sub-head em-chat-seq-sub-head--row">
                        <span>Launch triggers</span>
                        <button type="button" class="em-chat-seq-launch-btn" disabled=${wsLaunchBusy}
                          title=${wsChatflowTrigger() ? 'Launches the connected chatflow' : 'Asks for a kick-off prompt and runs the sequence'}
                          onClick=${wsLaunchNow}>
                          ${wsLaunchBusy ? '⏳ Launching…' : '🚀 Launch now'}
                        </button>
                      </div>
                      ${wsLaunchNote && html`<div class="em-chat-seq-launch-note">${wsLaunchNote}</div>`}
                      ${wsTriggers.length === 0 && html`
                        <div class="em-chat-seq-ws-empty">No launch triggers yet — connect a chatflow below, or hit 🚀 Launch now to kick the sequence off from a prompt.</div>
                      `}
                      ${wsTriggers.map(function (t) {
                        return html`
                          <div class="em-chat-seq-ws-trigger" key=${t.id || t.name}>
                            <span class="em-chat-seq-ws-trigger-id">
                              <span class="em-chat-seq-ws-trigger-name">${t.name || 'Trigger'}</span>
                              <span class="em-chat-seq-ws-trigger-meta">
                                ${t.type === 'chatflow' ? ('💬 Chatflow' + (t.chatflowTitle ? ': ' + t.chatflowTitle : ''))
                                  : (t.type === 'list' ? ('📧 List joined' + (t.chatflowTitle ? ': ' + t.chatflowTitle : ''))
                                  : (t.type === 'form' ? ('📝 Form filled' + (t.chatflowTitle ? ': ' + t.chatflowTitle : ''))
                                  : '🔗 Manual code'))}
                                ${t.firedCount > 0 ? (' · fired ' + t.firedCount + '×') : ''}
                              </span>
                              ${t.code && html`<code class="em-chat-seq-ws-trigger-code" title="Launch code">${t.code}</code>`}
                            </span>
                            ${t.type === 'chatflow' && html`
                              <select class="em-chat-seq-ws-trigger-cf" value=${String(t.chatflowId || '')}
                                title="Connected chatflow — completing it fires this sequence"
                                onChange=${function (e) {
                                  var id = e.target.value;
                                  var cf = chatflows.filter(function (c) { return String(c.id) === String(id); })[0];
                                  var title = cf ? (cf.title || '') : '';
                                  sendOp('trigger.update', { triggerId: t.id, chatflowId: id, chatflowTitle: title }, function (w) {
                                    return Object.assign({}, w, { triggers: (w.triggers || []).map(function (x) {
                                      return x.id === t.id ? Object.assign({}, x, { chatflowId: id, chatflowTitle: title }) : x;
                                    }) });
                                  });
                                }}>
                                <option value="">— unbind chatflow</option>
                                ${chatflows.map(function (c) {
                                  return html`<option key=${c.id} value=${String(c.id)}>${c.title || ('Chatflow #' + c.id)}</option>`;
                                })}
                              </select>`}
                            <button type="button" class=${'em-chat-seq-ws-toggle' + (t.enabled ? ' is-on' : '')}
                              onClick=${function () { toggleTrigger(t); }}>
                              ${t.enabled ? 'Enabled' : 'Disabled'}
                            </button>
                          </div>`;
                      })}
                      ${(function () {
                        // ── Start-trigger composer: chatflow completed /
                        // form filled / email list joined / monthly schedule.
                        // Non-schedule kinds mint the launch code HERE and
                        // bind it on the linked app immediately (em/v1/
                        // launch-bind) so the trigger fires even before the
                        // desktop applies the trigger record.
                        function addTrigger() {
                          if (newTrigKind === 'schedule') { saveSchedule(); return; }
                          var pool = newTrigKind === 'list' ? cfTargets.lists : (newTrigKind === 'form' ? cfTargets.forms : cfTargets.chatflows);
                          var t = pool.filter(function (c) { return String(c.id) === String(newTrigCf); })[0];
                          if (!t) { return; }
                          var code = 'LW-' + Math.random().toString(36).slice(2, 10).toUpperCase() + Date.now().toString(36).toUpperCase();
                          var label = t.title || ('#' + t.id);
                          var KINDN = { chatflow: 'completion', form: 'submission', list: 'join' };
                          var tmp = { id: 'tmp_' + Date.now(), name: label + ' ' + KINDN[newTrigKind], type: newTrigKind, enabled: true, code: code,
                            chatflowId: newTrigKind === 'chatflow' ? String(t.id) : '', chatflowTitle: label, firedCount: 0 };
                          apiFetch({ url: emRoot + '/launch-bind' + (homeGroup ? ('?group_id=' + encodeURIComponent(homeGroup)) : ''), method: 'POST',
                            data: { kind: newTrigKind, target_id: t.id, code: code } }).catch(function () {});
                          sendOp('trigger.add', { kind: newTrigKind, code: code, targetId: String(t.id),
                            chatflowId: newTrigKind === 'chatflow' ? String(t.id) : '', chatflowTitle: label, name: tmp.name }, function (w) {
                            return Object.assign({}, w, { triggers: (w.triggers || []).concat([tmp]) });
                          });
                          setNewTrigCf('');
                        }
                        var pool = newTrigKind === 'list' ? cfTargets.lists : (newTrigKind === 'form' ? cfTargets.forms : cfTargets.chatflows);
                        var wsScheds = schedules.filter(function (s) { return String(s.workspaceId) === String(ws.id); });
                        return html`
                          <div class="em-chat-seq-ws-trigger em-chat-seq-ws-trigger--new">
                            <select class="em-chat-seq-ws-trigger-cf" style=${{ flex: '0 0 auto', maxWidth: '200px' }} value=${newTrigKind}
                              onChange=${function (e) { setNewTrigKind(e.target.value); setNewTrigCf(''); }}>
                              <option value="chatflow">💬 Chatflow completed</option>
                              <option value="form">📝 Form filled</option>
                              <option value="list">📧 Joined email list</option>
                              <option value="schedule">📅 Monthly — 1st</option>
                            </select>
                            ${newTrigKind !== 'schedule' && html`
                              <select class="em-chat-seq-ws-trigger-cf" value=${newTrigCf}
                                onChange=${function (e) { setNewTrigCf(e.target.value); }}>
                                <option value="">${newTrigKind === 'list' ? '— pick an email list…' : (newTrigKind === 'form' ? '— pick a form…' : '— pick a chatflow…')}</option>
                                ${pool.map(function (c) {
                                  return html`<option key=${c.id} value=${String(c.id)}>${c.title || ('#' + c.id)}</option>`;
                                })}
                              </select>`}
                            <button type="button" class="em-chat-seq-ctx-btn" disabled=${newTrigKind !== 'schedule' && !newTrigCf}
                              onClick=${addTrigger}>＋ Add trigger</button>
                          </div>
                          ${wsScheds.length > 0 && html`<div class="em-chat-seq-sub-head" style=${{ marginTop: '10px' }}>Scheduled runs</div>`}
                          ${wsScheds.map(function (s) {
                            return html`
                              <div class="em-chat-seq-ws-trigger" key=${s.id}>
                                <span class="em-chat-seq-ws-trigger-id">
                                  <span class="em-chat-seq-ws-trigger-name">📅 Monthly run</span>
                                  <span class="em-chat-seq-ws-trigger-meta">1st of every month${s.lastRunYm ? ' · last ran ' + s.lastRunYm.slice(0, 4) + '-' + s.lastRunYm.slice(4) : ' · first run next 1st'}</span>
                                </span>
                                <button type="button" class="em-chat-seq-ws-toggle" onClick=${function () { deleteSchedule(s); }}>Remove</button>
                              </div>`;
                          })}`;
                      })()}
                      ${wsLaunchAsk && html`<${EmPromptModal}
                        title="Kick off sequence"
                        label="Kick-off prompt"
                        placeholder="What should this run start from?"
                        onCancel=${function () { setWsLaunchAsk(false); }}
                        onSubmit=${function (v) {
                          sendOp('sequence.launch', { prompt: v }, function (w) { return w; });
                          setWsLaunchAsk(false);
                          setWsLaunchNote('🚀 Kick-off queued — the desktop app runs the sequence on its next sync (within ~a minute while online).');
                        }}
                      />`}

                      <div class="em-chat-seq-sub-head" style=${{ marginTop: '14px' }}>Task lists</div>
                      ${wsLists.map(function (l) {
                        var listTasks = wsTasks.filter(function (t) { return (t.listId || 'default') === l.id; });
                        var doneN = listTasks.filter(function (t) { return t.status === 'done'; }).length;
                        return html`
                          <div class="em-chat-seq-ws-list" key=${l.id}>
                            <div class="em-chat-seq-ws-list-head">
                              <span class="em-chat-seq-ws-list-name">${l.name}</span>
                              <span class="em-chat-seq-ws-list-count">${doneN}/${listTasks.length}</span>
                              <button type="button" class="em-chat-seq-ctx-btn" onClick=${function () { addTask(l.id); }}>＋ Add task</button>
                            </div>
                            ${listTasks.length === 0 && html`<div class="em-chat-seq-ws-empty">No tasks in this list.</div>`}
                            ${listTasks.map(function (t, ti) { return renderTaskRow(t, ti, listTasks); })}
                          </div>`;
                      })}

                      ${extraSteps.length > 0 && html`
                        <div class="em-chat-seq-sub-head" style=${{ marginTop: '14px' }}>Additional steps (no task yet)</div>
                        <div class="em-chat-agent-steps">
                          ${extraSteps.map(function (i) { return renderStepCard(steps[i], i); })}
                        </div>
                      `}
                      <button type="button" class="em-chat-agent-addstep" onClick=${addStep}>＋ Add step</button>

                      ${subEdit && html`
                        <${WsSubtaskEditor}
                          subtask=${(function () {
                            // Re-derive the FRESH sub-task from the live rows so
                            // the popup shows optimistic patches too.
                            var t = wsTasks.filter(function (x) { return x.id === subEdit.task.id; })[0] || subEdit.task;
                            return (t.subtasks || []).filter(function (sx) { return sx.id === subEdit.subtask.id; })[0] || subEdit.subtask;
                          })()}
                          members=${membersList}
                          chatflows=${chatflows}
                          groupSeqs=${groupSeqs}
                          gendmeModels=${GENDME_MODELS}
                          siblingChatflows=${(function () {
                            var t = wsTasks.filter(function (x) { return x.id === subEdit.task.id; })[0] || subEdit.task;
                            return (t.subtasks || []).filter(function (sx) { return sx.taskKind === 'chatflow' && sx.id !== subEdit.subtask.id; });
                          })()}
                          onSave=${function (patch) { saveSubtaskPatch(subEdit.task, subEdit.subtask, patch); }}
                          onCancel=${function () { setSubEdit(null); }} />
                      `}
                    </div>`;
                })()}
              </div>
              <footer class="em-chat-agent-foot">
                <button type="button" class="em-chat-agent-cancel" onClick=${props.onCancel}>Cancel</button>
                <button type="button" class="em-chat-agent-submit" onClick=${save}>Save sequence</button>
              </footer>
            </div>
          </div>`;
        // Render INLINE (no createPortal). The agent modal is already portaled to
        // <body> and has NO transform/filter, and this dialog is a direct child of
        // that fixed, non-transformed .em-chat-agent-modal — so position:fixed +
        // z-index:100010 overlays correctly. A SECOND createPortal(→ document.body)
        // here (nested inside the agent modal's own body-portal) makes preact/compat
        // mis-reconcile and blank BOTH the popup and the widget. Inline avoids that.
        return dialog;
    }

    // PM "chatflow" task-type (intake / prompt-building / review chatflows,
    // all launched the same way) — the Agents tab's "Chatflows" sub-view.
    // Polls the current user's launch registry and renders it filtered by
    // complete/incomplete, mirroring the "open chat" thread list's shape so
    // it sits naturally alongside it under the same Agents tab.
    function ChatflowsList(props) {
        // The linked web app's Talk Flows catalog (em/v1/chatflows?group_id —
        // the same list as its wp-admin Chatflows → Flows tab), merged with
        // the member's launched-instance statuses so each flow shows its
        // latest run state and can be launched right here.
        var gid = (props && Number(props.ctxGid)) || 0;
        var st = useState({ loading: true, flows: [], launched: [], err: null });
        var state = st[0], setState = st[1];

        function reload() {
            var q = gid ? ('?group_id=' + encodeURIComponent(gid)) : '';
            Promise.all([
                apiFetch({ url: emRoot + '/chatflows' + q, method: 'GET' }).catch(function () { return []; }),
                apiFetch({ url: emRoot + '/chatflows/launched', method: 'GET' }).catch(function () { return { launched: [] }; })
            ]).then(function (rs) {
                var flows = Array.isArray(rs[0]) ? rs[0] : ((rs[0] && rs[0].items) || []);
                var launched = (rs[1] && rs[1].launched) || [];
                setState({ loading: false, flows: flows, launched: launched, err: null });
            }).catch(function () { setState({ loading: false, flows: [], launched: [], err: true }); });
        }
        useEffect(function () {
            setState({ loading: true, flows: [], launched: [], err: null });
            reload();
            var h = setInterval(reload, 20000);
            return function () { clearInterval(h); };
        }, [gid]);

        function latestFor(flowId) {
            var hits = (state.launched || []).filter(function (it) { return String(it.chatflow_id) === String(flowId); });
            return hits.length ? hits[hits.length - 1] : null;
        }
        function launchFlow(f) {
            apiFetch({ url: emRoot + '/chatflows/launch' + (gid ? ('?group_id=' + encodeURIComponent(gid)) : ''), method: 'POST', data: { chatflow_id: f.id, task_id: 'widget' } })
                .then(reload)
                .catch(function () { window.alert('Could not launch the chatflow — it may not have a Launch Trigger linked yet.'); });
        }

        var filter = props.filter || 'all';
        var rows = (state.flows || []).filter(function (f) {
            var inst = latestFor(f.id);
            if (filter === 'complete') return !!inst && inst.status === 'complete';
            if (filter === 'incomplete') return !!inst && inst.status !== 'complete';
            return true;
        });

        return html`
          <ul class="em-chat-panel-threads em-chat-chatflow-list" role="list">
            ${state.loading && html`<li class="em-chat-panel-empty">Loading chatflows…</li>`}
            ${state.err && html`<li class="em-chat-panel-empty em-chat-err">Could not load chatflows.</li>`}
            ${!state.loading && !state.err && rows.length === 0 && html`
              <li class="em-chat-panel-empty">${filter === 'all'
                ? 'No chatflows on the linked web app yet — build one under its wp-admin → Talk Flows → Chatflows.'
                : (filter === 'complete' ? 'No completed chatflow runs yet.' : 'No pending chatflow runs.')}</li>
            `}
            ${rows.map(function (f, i) {
              var inst = latestFor(f.id);
              return html`
                <li key=${f.id} style=${{ '--em-i': i }}>
                  <div class="em-chat-row em-chat-row--chatflow">
                    <span class=${'em-chat-launched-status ' + (inst ? (inst.status === 'complete' ? 'is-complete' : 'is-pending') : 'is-idle')}>
                      ${inst ? (inst.status === 'complete' ? '✓' : '⏳') : '💬'}
                    </span>
                    <span class="em-chat-row-id">
                      <span class="em-chat-row-name">${f.title || 'Chatflow'}</span>
                      <span class="em-chat-row-sub">${(Number(f.question_count) || 0) + ' question' + (Number(f.question_count) === 1 ? '' : 's')
                        + (f.has_ai_prompt ? ' · AI prompt' : '')
                        + (inst ? (' · ' + (inst.status === 'complete' ? 'last run complete' : 'run pending')) : '')}</span>
                    </span>
                    <span class="em-chat-row-meta">
                      <button type="button" class="em-chat-seq-ctx-btn" onClick=${function () { launchFlow(f); }}>▶ Launch</button>
                    </span>
                  </div>
                </li>
              `;
            })}
          </ul>
        `;
    }

    function SwitcherPanel(props) {
        var st = useState({ loading: true, items: [], err: null });
        var state = st[0], setState = st[1];
        var qState = useState(''); var q = qState[0], setQ = qState[1];
        var searchState = useState({ loading: false, items: [] });
        var search = searchState[0], setSearch = searchState[1];
        var tabState = useState('messages'); var tab = tabState[0], setTab = tabState[1];
        var agentAddState = useState(false); var agentAdd = agentAddState[0], setAgentAdd = agentAddState[1];
        var inviteOpenState = useState(false); var inviteOpen = inviteOpenState[0], setInviteOpen = inviteOpenState[1];
        // Agents tab sub-view: real DM "chat" vs launched "chatflows"
        // (intake / prompt-building / review — all tracked the same way),
        // the latter further filterable by complete/incomplete.
        // Default = 'chat' (rendered as "Organization" — the agent directory).
        var agentViewState = useState('chat'); var agentView = agentViewState[0], setAgentView = agentViewState[1];
        // Pending sequence-studio deep-link (window.__emSeqPending): route to
        // Agents → Sequences on mount, or when the nav event fires while the
        // panel is already open. Stale pendings (>30s) are ignored.
        useEffect(function () {
            function route() {
                var pnd = window.__emSeqPending;
                if (!pnd || (pnd.ts && Date.now() - pnd.ts > 30000)) { return; }
                // The caller knows which group it's on — force the widget's
                // group context to it, else the Sequences pane loads whatever
                // group the session last used (or none) and the editor deep-
                // link can never find its workspace.
                if (pnd.groupId) {
                    setCtxGid(Number(pnd.groupId) || 0);
                    try { sessionStorage.setItem('emGroupCtx.' + cfg.currentUserId, String(Number(pnd.groupId) || 0)); } catch (err) {}
                }
                // Popup is Messages-only now: no Agents tab to route to.
            }
            route();
            window.addEventListener('em-seq:nav', route);
            return function () { window.removeEventListener('em-seq:nav', route); };
        }, []);
        var chatflowFilterState = useState('incomplete'); var chatflowFilter = chatflowFilterState[0], setChatflowFilter = chatflowFilterState[1];
        // Messages tab sub-view: Email (inbox suite) / Members (real DM
        // threads — the old top-level tab). Defaults to Email when the
        // member has inbox access, else Members.
        var msgViewState = useState('members'); var msgView = msgViewState[0], setMsgView = msgViewState[1];
        // Calendar tab: the member's personal calendar loads on first visit, then stays mounted (hidden) so switching tabs doesn't reload it.
        // Top tabs collapse into a slide-down menu on phones.
        var topMenuState = useState(false); var topMenuOpen = topMenuState[0], setTopMenuOpen = topMenuState[1];
        useEffect(function () {
            if (!topMenuOpen) return;
            function onKey(e) { if (e.key === 'Escape') setTopMenuOpen(false); }
            function onDoc(e) { if (!e.target.closest || !e.target.closest('.em-chat-topmenu-wrap')) setTopMenuOpen(false); }
            document.addEventListener('keydown', onKey);
            document.addEventListener('mousedown', onDoc);
            document.addEventListener('touchstart', onDoc, { passive: true });
            return function () {
                document.removeEventListener('keydown', onKey);
                document.removeEventListener('mousedown', onDoc);
                document.removeEventListener('touchstart', onDoc);
            };
        }, [topMenuOpen]);
        var calVisitedState = useState(false); var calVisited = calVisitedState[0], setCalVisited = calVisitedState[1];
        var kindUnreadState = useState(null); var kindUnread = kindUnreadState[0], setKindUnread = kindUnreadState[1];
        // A "new email" popup / the launcher's email badge asks to land on Messages → Email.
        useEffect(function () {
            function go() {
                if (window.__emPendingView === 'email' && cfg.hasInbox) {
                    window.__emPendingView = '';
                    setTab('messages');
                    setMsgView('email');
                } else if (window.__emPendingView === 'socials' && cfg.hasSocials) {
                    window.__emPendingView = '';
                    setTab('messages');
                    setMsgView('socials');
                }
            }
            go();
            window.addEventListener('em-chat:open-email', go);
            return function () { window.removeEventListener('em-chat:open-email', go); };
        }, []);

        function reload() {
            setState({ loading: true, items: state.items, err: null });
            restGet('threads').then(function (d) {
                setState({ loading: false, items: d.items || [], err: null });
            }).catch(function (e) {
                setState({ loading: false, items: [], err: cleanError(e) });
            });
        }
        useEffect(reload, []);

        useEffect(function () {
            if (!q.trim()) { setSearch({ loading: false, items: [] }); return; }
            var clean = q.trim();
            var handle = setTimeout(function () {
                setSearch({ loading: true, items: search.items });
                restGet('users/search?q=' + encodeURIComponent(clean))
                    .then(function (d) { setSearch({ loading: false, items: d.items || [] }); })
                    .catch(function () { setSearch({ loading: false, items: [] }); });
            }, 250);
            return function () { clearTimeout(handle); };
        }, [q]);

        function startWith(user) {
            // Open a virtual box keyed to the user; the box will create
            // a real thread when the user sends the first message.
            props.onOpenThread({
                id: 0,
                others: [{
                    user_id: user.user_id,
                    display_name: user.display_name,
                    avatar_url: user.avatar_url,
                }],
            });
            setQ('');
        }

        // Global group context (top selector bar) — remembered per session.
        var ctxState = useState((function () {
            try { return Number(sessionStorage.getItem('emGroupCtx.' + cfg.currentUserId)) || 0; } catch (e) { return 0; }
        })());
        var ctxGid = ctxState[0], setCtxGid = ctxState[1];

        // The Members pane owns its own compose-search + invite bar now.
        var msgSearchActive = false;

        return html`
          <div class=${'em-chat-panel ' + (props.isMobile ? 'is-mobile' : 'is-desktop')
              /* One consistent panel size across EVERY tab — Messages →
                 Members used to fall back to the original 360px panel,
                 so switching sub-views visibly resized the widget. */
              + ' em-chat-panel--email'
              + ' is-tab-' + msgView
              + (props.seqGhost ? ' em-chat-panel--ghost' : '')}>
            <header class="em-chat-panel-header em-chat-panel-header--groupbar">
              <span class="em-chat-brand" dangerouslySetInnerHTML=${{ __html: EM_WORDMARK }}></span>
              <span class="em-chat-sr">Messages</span>
              ${(function () {
                // Owner 2026-11-15: Members / Apps / Agents moved up from the messages pane; the Chat tab is gone.
                // 2026-11-23 restyle: line icons instead of emoji.
                var tabs = [
                    ['members',  emIco('users'), 'Members', kindUnread ? kindUnread.members : (Number(props.chatUnread) || 0)],
                    ['projects', emIco('apps'),  'Apps',    kindUnread ? kindUnread.projects : 0],
                    ['agents',   emIco('bot'),   'Agents',  kindUnread ? kindUnread.agents : 0],
                ]
                    .concat(cfg.hasInbox ? [['email', emIco('mail'), 'Email', Number(props.emailUnread) || 0]] : [])
                    .concat(cfg.hasSocials ? [['socials', emIco('socials'), 'Socials', Number(props.socialUnread) || 0]] : [])
                    .concat(cfg.calendarUrl ? [['calendar', emIco('calendar'), 'Calendar', 0]] : []);
                function pick(id) { setTab('messages'); setMsgView(id); if (id === 'calendar') setCalVisited(true); setTopMenuOpen(false); }
                var current = tabs.filter(function (t) { return t[0] === msgView; })[0] || tabs[0];
                var otherBadge = tabs.reduce(function (n, t) { return n + (t[0] !== current[0] ? t[3] : 0); }, 0);
                return html`
                  <div class="em-chat-topswitch-wrap">
                    <div class="em-chat-topswitch" role="tablist" aria-label="Members, apps, agents, email, socials or calendar">
                      ${tabs.map(function (v) {
                        return html`
                          <button type="button" role="tab" key=${v[0]} aria-selected=${msgView === v[0] ? 'true' : 'false'}
                            class=${'em-chat-topswitch-btn' + (msgView === v[0] ? ' is-active' : '')}
                            onClick=${function () { pick(v[0]); }}>
                            <span class="em-chat-topswitch-ico" aria-hidden="true">${v[1]}</span>
                            <span class="em-chat-topswitch-name">${v[2]}</span>
                            ${v[3] > 0 && html`<span class="em-chat-topswitch-badge">${v[3] > 99 ? '99+' : v[3]}</span>`}
                          </button>
                        `;
                      })}
                    </div>
                  </div>
                  <div class=${'em-chat-topmenu-wrap' + (topMenuOpen ? ' is-open' : '')}>
                    <button type="button" class="em-chat-topmenu-btn" aria-haspopup="true" aria-expanded=${topMenuOpen ? 'true' : 'false'}
                      onClick=${function () { setTopMenuOpen(!topMenuOpen); }}>
                      <span class="em-chat-topswitch-ico" aria-hidden="true">${current[1]}</span>
                      <span class="em-chat-topswitch-name">${current[2]}</span>
                      ${current[3] > 0 && html`<span class="em-chat-topswitch-badge">${current[3] > 99 ? '99+' : current[3]}</span>`}
                      ${!topMenuOpen && otherBadge > 0 && html`<span class="em-chat-topmenu-dot" aria-hidden="true"></span>`}
                      <span class="em-chat-topmenu-caret" aria-hidden="true">▾</span>
                    </button>
                    <div class="em-chat-topmenu" role="menu" aria-hidden=${topMenuOpen ? 'false' : 'true'}>
                      <div class="em-chat-topmenu-inner">
                        ${tabs.map(function (v) {
                          return html`
                            <button type="button" role="menuitem" key=${v[0]} tabindex=${topMenuOpen ? 0 : -1}
                              class=${'em-chat-topmenu-item' + (msgView === v[0] ? ' is-active' : '')}
                              onClick=${function () { pick(v[0]); }}>
                              <span class="em-chat-topswitch-ico" aria-hidden="true">${v[1]}</span>
                              <span class="em-chat-topswitch-name">${v[2]}</span>
                              ${v[3] > 0 && html`<span class="em-chat-topswitch-badge">${v[3] > 99 ? '99+' : v[3]}</span>`}
                            </button>
                          `;
                        })}
                      </div>
                    </div>
                  </div>
                `;
              })()}
              <span class="em-chat-panel-hdslot"></span>
            </header>
            ${msgSearchActive && html`
              <div class="em-chat-invite-bar">
                <button type="button" class="em-chat-proj-newbtn" onClick=${function () { setInviteOpen(true); }}>＋ Invite new</button>
              </div>
              <div class="em-chat-panel-search">
                <input
                  type="search"
                  placeholder="Search members…"
                  value=${q}
                  onChange=${function (e) { setQ(e.target.value); }} />
              </div>
            `}
            ${msgSearchActive && q && html`
              <div class="em-chat-panel-search-results" role="listbox">
                ${search.loading && html`<div class="em-chat-panel-empty">Searching…</div>`}
                ${!search.loading && search.items.length === 0 && html`<div class="em-chat-panel-empty">No members match "${q}".</div>`}
                ${search.items.map(function (u, i) {
                  return html`
                    <button
                      type="button"
                      key=${u.user_id}
                      class="em-chat-row em-chat-row--user"
                      style=${{ '--em-i': i }}
                      onClick=${function () { startWith(u); }}>
                      <img class="em-chat-row-avatar" src=${u.avatar_url} alt="" />
                      <span class="em-chat-row-id">
                        <span class="em-chat-row-name">${u.display_name}</span>
                        <span class="em-chat-row-sub">@${u.username || ''}</span>
                      </span>
                      <span class="em-chat-row-action" aria-hidden="true">→</span>
                    </button>
                  `;
                })}
              </div>
            `}
            ${(!msgSearchActive || !q) && html`
              ${tab === 'agents' && html`
                <${EmViewSelect}
                  ariaLabel="Agents section"
                  options=${[['chat', '🏢', 'Organization'], ['sequences', '⚡', 'Sequences'], ['chatflows', '🌊', 'Chatflows']]}
                  value=${agentView}
                  onChange=${setAgentView} />
                ${agentView === 'chatflows' && html`
                  <div class="em-chat-agent-subfilter em-chat-agent-subfilter--pill" role="tablist" aria-label="Chatflow status">
                    ${[['incomplete', 'Incomplete'], ['complete', 'Complete'], ['all', 'All']].map(function (f) {
                      return html`
                        <button type="button" role="tab" key=${f[0]} aria-selected=${chatflowFilter === f[0] ? 'true' : 'false'}
                          class=${'em-chat-subtab em-chat-subtab--pill ' + (chatflowFilter === f[0] ? 'is-active' : '')}
                          onClick=${function () { setChatflowFilter(f[0]); }}>${f[1]}</button>
                      `;
                    })}
                  </div>
                `}
              `}
              ${tab === 'messages' && msgView === 'email' && html`<${EmailInboxPane} />`}
              ${tab === 'messages' && msgView === 'socials' && cfg.hasSocials && html`<${EmSoc.SocialsPane} views=${[['messages', 'Messages']]} onChanged=${function () { window.dispatchEvent(new CustomEvent('em-chat:social-refresh')); }} />`}
              ${cfg.calendarUrl && calVisited && html`
                <div class=${'em-chat-cal-pane' + (tab === 'messages' && msgView === 'calendar' ? '' : ' is-hidden')}>
                  <iframe class="em-chat-cal-frame" title="My calendar" src=${cfg.calendarUrl}
                    onLoad=${function (e) { var f = e.currentTarget; emStyleCalendarFrame(f); setTimeout(function () { emStyleCalendarFrame(f); }, 1500); }}></iframe>
                </div>
              `}
              ${tab === 'projects' && html`<${ProjectsPane} onClosePanel=${props.onClose} ctxGid=${ctxGid} />`}
              ${tab === 'agents' && agentView === 'sequences' && html`<${AgentSequencesPane} onClosePanel=${props.onClose} ctxGid=${ctxGid} />`}
              ${(function () {
                // Shared threads list (member DMs / agent conversations).
                if (tab === 'messages' && (msgView === 'members' || msgView === 'projects' || msgView === 'agents')) {
                  return html`<${MembersMessagesPane} kind=${msgView} onKindUnread=${setKindUnread} onOpenThread=${props.onOpenThread} onInvite=${function () { setInviteOpen(true); }} />`;
                }
                if (!(tab === 'agents' && agentView === 'chat')) { return null; }
                var threadsList = html`
                <ul class=${'em-chat-panel-threads' + (tab === 'agents' ? ' em-chat-panel-threads--capped' : '')} role="list">
                  ${state.loading && html`<li class="em-chat-panel-empty">Loading chats…</li>`}
                  ${state.err && html`<li class="em-chat-panel-empty em-chat-err">${state.err}</li>`}
                  ${(function () {
                    var listTab = tab === 'messages' ? 'members' : tab;
                    var shown = state.items.filter(function (t) { return emThreadMatchesTab(t, listTab); });
                    if (!state.loading && !state.err && shown.length === 0) {
                      var msg = listTab === 'agents'
                        ? 'No agent conversations yet.'
                        : 'No conversations yet. Search above to start one.';
                      return html`<li class="em-chat-panel-empty">${msg}</li>`;
                    }
                    return shown.map(function (t, i) {
                      var other = (t.others && t.others[0]) || {};
                      var typeClass = t.is_agent ? ' is-agent' : (t.project_id ? ' is-project' : '');
                      return html`
                        <li key=${t.id} style=${{ '--em-i': i }}>
                          <button type="button" class=${'em-chat-row' + (t.unread > 0 ? ' is-unread' : '') + typeClass} onClick=${function () { props.onOpenThread(t); }}>
                            <img class="em-chat-row-avatar" src=${other.avatar_url} alt="" />
                            <span class="em-chat-row-id">
                              <span class="em-chat-row-name">${other.display_name || '(unknown)'}${t.is_agent ? html`<span class="em-chat-row-tag">AGENT</span>` : (t.project_id ? html`<span class="em-chat-row-tag is-project">PROJECT</span>` : null)}</span>
                              <span class="em-chat-row-sub">${emDecode(t.last_message_excerpt)}</span>
                            </span>
                            <span class="em-chat-row-meta">
                              <span class="em-chat-row-time">${formatTime(t.last_at)}</span>
                              ${t.unread > 0 && html`<span class="em-chat-row-unread">${t.unread}</span>`}
                            </span>
                          </button>
                        </li>
                      `;
                    });
                  })()}
                </ul>
                `;
                // Agents → Organization: ONE scroll for the whole tab —
                // conversations + the org sections travel together instead
                // of stacking two independent scrollbars.
                if (tab === 'agents') {
                  return html`
                    <div class="em-chat-agents-scroll">
                      ${threadsList}
                      <${AgentRosterPane} onOpenThread=${props.onOpenThread} ctxGid=${ctxGid} onAddAgent=${function () { setAgentAdd(true); }} />
                    </div>`;
                }
                return threadsList;
              })()}
              ${tab === 'agents' && agentView === 'chatflows' && html`<${ChatflowsList} filter=${chatflowFilter} ctxGid=${ctxGid} />`}
            `}
            ${inviteOpen && html`<${InviteNewModal} onClose=${function () { setInviteOpen(false); }} />`}
            ${agentAdd && (function () {
              var modal = html`<${AgentCreate}
                onClose=${function () { setAgentAdd(false); }}
                onCreated=${function () { setAgentAdd(false); setTab('agents'); reload(); }} />`;
              // Portal to <body> so the modal overlays the whole page rather than
              // being clipped inside the chat panel. Falls back to inline render.
              return createPortal ? createPortal(modal, document.body) : modal;
            })()}
          </div>
        `;
    }

    function ChatBox(props) {
        var st = useState({ loading: true, thread: props.thread, messages: [], err: null });
        var state = st[0], setState = st[1];
        var draftState = useState(''); var draft = draftState[0], setDraft = draftState[1];
        var collapsedState = useState(false); var collapsed = collapsedState[0], setCollapsed = collapsedState[1];
        // 2026-12-15 (owner): a pop-up box opens cinematically (CSS) and plays its exit before it is removed.
        var closingState = useState(false); var closing = closingState[0], setClosing = closingState[1];
        var onCloseRef = useRef(null); onCloseRef.current = props.onClose;
        function closeAnimated() {
            if (closing) return;
            var still = false;
            try { still = !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { still = false; }
            if (still || props.embedded) { if (onCloseRef.current) onCloseRef.current(); return; }
            setClosing(true);
            setTimeout(function () { if (onCloseRef.current) onCloseRef.current(); }, 460);
        }
        var sendingState = useState(false); var sending = sendingState[0], setSending = sendingState[1];
        var scrollRef = useRef(null);
        // Smoothness: a typing indicator while the other side (an agent / a chatflow's next question) is replying,
        // the user's own message shown instantly (optimistic), and entrance animation only for the first load --
        // new messages never wait behind a per-index delay. initialIdsRef = ids present at first load.
        var typingState = useState(false); var typing = typingState[0], setTyping = typingState[1];
        var initialIdsRef = useRef(null);
        var replyPollRef = useRef(null);
        // 2026-11-12: relationship with the other member (connect / report / block), workspace members + mute.
        var relState = useState(null); var rel = relState[0], setRel = relState[1];
        var dlgState = useState(''); var dlg = dlgState[0], setDlg = dlgState[1];          // '', 'report', 'block', 'members'
        var dlgMsgState = useState(''); var dlgMsg = dlgMsgState[0], setDlgMsg = dlgMsgState[1];
        var busyState = useState(false); var busy = busyState[0], setBusy = busyState[1];
        var memState = useState(null); var mem = memState[0], setMem = memState[1];
        var mutedState = useState(!!props.thread.muted); var muted = mutedState[0], setMuted = mutedState[1];
        var repCatRef = useRef(null); var repTxtRef = useRef(null); var blkTxtRef = useRef(null);
        var repDoneState = useState(false); var reportDone = repDoneState[0], setReportDone = repDoneState[1];
        useEffect(function () { if (!reportDone) return; var h = setTimeout(function () { setReportDone(false); }, 4000); return function () { clearTimeout(h); }; }, [reportDone]);
        var oneOther = (!props.thread.is_group && props.thread.others && props.thread.others.length === 1) ? props.thread.others[0] : null;
        var otherUid = (state.thread && !state.thread.is_group && state.thread.others && state.thread.others.length === 1) ? state.thread.others[0].user_id : (oneOther ? oneOther.user_id : 0);
        useEffect(function () {
            setRel(null);
            if (!otherUid) return;
            restGet('relationship?user_id=' + encodeURIComponent(otherUid)).then(setRel).catch(function () {});
        }, [otherUid]);
        useEffect(function () { if (state.thread && typeof state.thread.muted === 'boolean') setMuted(state.thread.muted); }, [state.thread && state.thread.id]);
        function relDo(path, data) {
            setBusy(true); setDlgMsg('');
            return restPost(path, Object.assign({ user_id: otherUid }, data || {}))
                .then(function (d) { setBusy(false); if (d && d.user_id) setRel(d); return d; })
                .catch(function (e) { setBusy(false); setDlgMsg(cleanError(e)); throw e; });
        }
        function openMembers() {
            setDlg(dlg === 'members' ? '' : 'members');
            if (!mem && state.thread.project_id) {
                restGet('projects/' + state.thread.project_id + '/members').then(function (d) { setMem(d); if (typeof d.muted === 'boolean') setMuted(d.muted); }).catch(function (e) { setMem({ err: cleanError(e), members: [] }); });
            }
        }
        // 2026-12-15 (owner: "the project chat widgets that popup don't have any direct link to the project"): Open
        // project pops the project's workspace up right here, the way the chat's Projects tab does (emLoadPmWorkspace +
        // emOpenPmDrawer); when that cannot load, it goes to the project on the Apps page (?pm_open=).
        var openingProjState = useState(false); var openingProj = openingProjState[0], setOpeningProj = openingProjState[1];
        function openProject() {
            var pid = +(state.thread.project_id || props.thread.project_id || 0);
            if (!pid || openingProj) return;
            var gid = +(state.thread.project_group_id || props.thread.project_group_id || (mem && mem.group_id) || 0);
            var url = state.thread.project_url || props.thread.project_url || (mem && mem.open_url) || '';
            setOpeningProj(true);
            (gid ? Promise.resolve(null) : restGet('projects/' + pid + '/members').then(function (d) { setMem(d); return d; }))
                .then(function (d) {
                    if (d) { gid = +(d.group_id || 0); url = url || d.open_url || ''; }
                    apiFetch({ url: wpJsonRoot + 'psoo-pm/v1/me/active-project', method: 'POST', data: { project_id: pid } }).catch(function () {});
                    if (!gid) return false;
                    return emLoadPmWorkspace(gid).then(function (ok) {
                        if (ok && window.PM && window.PM.openProjectDrawer) { emOpenPmDrawer(pid); return true; }
                        return false;
                    });
                })
                .catch(function () { return false; })
                .then(function (done) {
                    setOpeningProj(false);
                    if (!done && url) window.location.href = url;
                });
        }
        function toggleMute() {
            var next = !muted; setMuted(next);
            if (state.thread.id) restPost('threads/' + state.thread.id + '/mute', { muted: next ? '1' : '0' }).catch(function () { setMuted(!next); });
        }
        function otherCount(list) { return (list || []).filter(function (m) { return !m.is_self; }).length; }
        // Acting as another inbox (an agent, or one shared with this user): every call says which one.
        var boxQ = props.thread.as_user ? '?as_user=' + props.thread.as_user : '';

        // Slice 3e.3: `silent` skips the loading-flash AND preserves the
        // already-resolved thread (with its recipient + avatar) instead
        // of reverting to props.thread (which was only the click-payload
        // — often {id, others: []}). Without this, every 15s tick
        // wiped the recipient back to "(no recipient)" + broken image
        // until the fetch resolved.
        function load(silent) {
            if (!props.thread.id) {
                // Virtual thread for a new conversation — nothing to fetch yet.
                setState(function (prev) {
                    return { loading: false, thread: prev.thread || props.thread, messages: [], err: null };
                });
                return;
            }
            if (!silent) {
                setState(function (prev) {
                    return { loading: true, thread: prev.thread || props.thread, messages: prev.messages, err: null };
                });
            }
            // Slice 3e.5: consume the row-mousedown prefetch if it's
            // still live — saves the round-trip in the common case.
            var p = (props.thread.as_user ? null : takeCachedThread(props.thread.id)) || restGet('threads/' + props.thread.id + boxQ);
            p.then(function (d) {
                if (initialIdsRef.current === null) {
                    initialIdsRef.current = {};
                    (d.messages || []).forEach(function (m) { initialIdsRef.current[m.id] = true; });
                }
                setState(function (prev) {
                    return {
                        loading: false,
                        // Prefer fresh server data, but fall back to whatever
                        // recipient info we already had so a sparse response
                        // never blanks the header.
                        thread: d.thread || prev.thread || props.thread,
                        messages: d.messages || [],
                        err: null,
                    };
                });
                restPost('threads/' + props.thread.id + '/read' + boxQ, {}).catch(function () {});
            }).catch(function (e) {
                setState(function (prev) {
                    return {
                        loading: false,
                        thread: prev.thread || props.thread,
                        messages: prev.messages,
                        err: cleanError(e),
                    };
                });
            });
        }
        useEffect(function () { load(false); }, [props.thread.id]);

        // Keep the newest message (or the typing dots) in view: instant on first load, smooth afterwards.
        // The thread keeps growing after that first paint -- avatars, emoji images and fonts arrive late, by a few
        // hundred pixels on a long thread -- which left the newest message cut off until the next refresh jolted
        // the box down. So the box stays pinned to the bottom for as long as the READER has not scrolled away:
        // `pinnedRef` only changes on the reader's own input (wheel / touch / scrollbar / keys), never because the
        // content grew, and every late arrival re-pins.
        var firstScrollRef = useRef(true);
        var pinnedRef = useRef(true);
        var pinTimersRef = useRef([]);
        // The box has `scroll-behavior: smooth` in CSS (for new messages), so a plain scrollTop assignment would
        // ANIMATE -- on opening a thread that showed it sliding down from the top, and every re-pin restarted the
        // slide. Pins that must not be seen are done instantly.
        function jumpToEnd(b) {
            if (typeof b.scrollTo === 'function') { try { b.scrollTo({ top: b.scrollHeight, behavior: 'instant' }); return; } catch (e) {} }
            b.scrollTop = b.scrollHeight;
        }
        function repin() {
            var b = scrollRef.current;
            if (b && pinnedRef.current && b.scrollHeight - b.scrollTop - b.clientHeight > 1) jumpToEnd(b);
        }
        function bindBody(n) {
            scrollRef.current = n;
            if (!n || n.__emPinBound) return;
            n.__emPinBound = true;
            var userMoved = function () {
                setTimeout(function () { pinnedRef.current = n.scrollHeight - n.scrollTop - n.clientHeight < 48; }, 90);
            };
            ['wheel', 'touchmove', 'pointerup', 'keyup'].forEach(function (ev) { n.addEventListener(ev, userMoved, { passive: true }); });
            n.addEventListener('load', repin, true); // images inside (load does not bubble, so capture it)
            if (document.fonts && document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(repin);
        }
        function settle(delays) {
            pinTimersRef.current.forEach(clearTimeout);
            pinTimersRef.current = delays.map(function (ms) { return setTimeout(repin, ms); });
        }
        useEffect(function () {
            var n = scrollRef.current;
            if (!n) return;
            pinnedRef.current = true; // a new message (or the typing dots) always brings the box to the bottom
            if (firstScrollRef.current) {
                jumpToEnd(n);
                if (state.messages.length) { firstScrollRef.current = false; settle([120, 400, 1000, 2500]); }
                return;
            }
            if (typeof n.scrollTo === 'function') n.scrollTo({ top: n.scrollHeight, behavior: 'smooth' });
            else n.scrollTop = n.scrollHeight;
            settle([900, 1600]); // once the smooth scroll has arrived (a re-pin is a no-op when already there)
        }, [state.messages.length, typing]);
        useEffect(function () { return function () { clearTimeout(replyPollRef.current); pinTimersRef.current.forEach(clearTimeout); }; }, []);
        // A project link in this conversation: warm its workspace in the background (network only) so the
        // "Open project" button opens quickly when tapped.
        useEffect(function () {
            var href = '';
            for (var i = state.messages.length - 1; i >= 0 && !href; i--) {
                var mm = String((state.messages[i] && state.messages[i].message) || '').match(/href=["']([^"']*pm_project=[^"']*)["']/);
                if (mm) href = mm[1].replace(/&amp;/g, '&');
            }
            if (!href) return;
            var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 1200); };
            var cancel = window.cancelIdleCallback || clearTimeout;
            var h = idle(function () { emWarmProjectLink(href); });
            return function () { cancel(h); };
        }, [state.messages.length]);

        // After sending: show the typing dots and check quickly for the reply (a chatflow's next question is usually
        // already there; an agent's answer can take a few seconds), up to ~45s -- then the normal 15s refresh resumes.
        function awaitReply(othersBefore) {
            clearTimeout(replyPollRef.current);
            setTyping(true);
            var started = Date.now();
            function tick() {
                restGet('threads/' + props.thread.id + boxQ).then(function (d) {
                    var msgs = d.messages || [];
                    var arrived = otherCount(msgs) > othersBefore;
                    var minShown = Date.now() - started > 700; // let the dots read as "typing", not a flicker
                    if (arrived && minShown) {
                        setState(function (prev) { return { loading: false, thread: d.thread || prev.thread, messages: msgs, err: null }; });
                        setTyping(false);
                        restPost('threads/' + props.thread.id + '/read' + boxQ, {}).catch(function () {});
                        return;
                    }
                    if (!arrived) {
                        // Keep our own (now saved) message in sync without dropping the optimistic one early.
                        setState(function (prev) { return msgs.length >= prev.messages.length ? { loading: false, thread: d.thread || prev.thread, messages: msgs, err: null } : prev; });
                    }
                    if (Date.now() - started > 45000) { setTyping(false); return; }
                    replyPollRef.current = setTimeout(tick, arrived ? 350 : 1200);
                }).catch(function () {
                    if (Date.now() - started > 45000) { setTyping(false); return; }
                    replyPollRef.current = setTimeout(tick, 2000);
                });
            }
            replyPollRef.current = setTimeout(tick, 600);
        }

        // Refresh every 15s while open so incoming replies appear. Silent
        // mode so the box doesn't flash the spinner + "(no recipient)"
        // header every tick.
        useEffect(function () {
            if (!props.thread.id) return;
            var h = setInterval(function () {
                if (document.visibilityState !== 'visible') return;
                if (collapsed) return;
                load(true);
            }, 15000);
            return function () { clearInterval(h); };
        }, [props.thread.id, collapsed]);

        function send() {
            var content = draft.trim();
            if (!content) return;
            setSending(true);
            if (state.thread.id) {
                // Optimistic: the message shows immediately (escaped), replaced by the saved copy on the next fetch.
                var safe = content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                var others = otherCount(state.messages);
                setState(function (prev) {
                    return { loading: false, thread: prev.thread, err: null, messages: prev.messages.concat([{ id: 'tmp-' + Date.now(), is_self: true, message: safe, date_sent: new Date().toISOString(), sender_avatar: '', _pending: true }]) };
                });
                setDraft('');
                restPost('threads/' + state.thread.id + '/send' + boxQ, { content: content })
                    .then(function () {
                        setSending(false);
                        if (!state.thread.is_group) awaitReply(others); // group chats: no "typing" stand-in
                        else load(true);
                    })
                    .catch(function (e) {
                        setSending(false);
                        setTyping(false);
                        var why = cleanError(e);
                        setState(function (prev) { return { loading: false, thread: prev.thread, err: why || 'Message not sent — try again.', messages: prev.messages.filter(function (m) { return !m._pending; }) }; });
                        setDraft(content);
                        if (otherUid) restGet('relationship?user_id=' + encodeURIComponent(otherUid)).then(setRel).catch(function () {});
                    });
            } else if (state.thread.is_group && state.thread.project_id) {
                // First message of a workspace's group chat (2026-11-12): the server creates the thread.
                restPost('projects/' + state.thread.project_id + '/send', { content: content })
                    .then(function (d) {
                        setDraft('');
                        setSending(false);
                        if (d.thread) {
                            setState({ loading: false, thread: d.thread, messages: state.messages, err: null });
                            props.onUpdate && props.onUpdate(d.thread);
                        }
                    })
                    .catch(function (e) {
                        setSending(false);
                        setState(function (prev) { return { loading: false, thread: prev.thread, messages: prev.messages, err: cleanError(e) }; });
                    });
            } else {
                // New thread — needs to_user_id from the other participant.
                var other = state.thread.others && state.thread.others[0];
                if (!other) { setSending(false); return; }
                if (rel && !rel.can_message) { setSending(false); return; }
                restPost('threads/new' + boxQ, { to_user_id: other.user_id, content: content, subject: 'Chat' })
                    .then(function (d) {
                        setDraft('');
                        setSending(false);
                        if (d.thread) {
                            var updated = d.thread;
                            setState({ loading: false, thread: updated, messages: state.messages, err: null });
                            props.onUpdate && props.onUpdate(updated);
                        }
                    })
                    .catch(function (e) { setSending(false); setState(function (prev) { return { loading: false, thread: prev.thread, messages: prev.messages, err: cleanError(e) }; }); });
            }
        }

        var other = state.thread.is_group
            ? { display_name: state.thread.project_title || 'Workspace chat', avatar_url: state.thread.project_avatar || '' }
            : ((state.thread.others && state.thread.others[0]) || { display_name: '(no recipient)', avatar_url: '' });
        var isGroup = !!state.thread.is_group;
        return html`
          <div class=${'em-chat-box ' + (collapsed ? 'is-collapsed' : '') + (closing ? ' is-closing' : '') + (props.embedded ? ' em-chat-box--embedded' : '')}>
            <header class="em-chat-box-header" onClick=${function () { if (!props.embedded) setCollapsed(!collapsed); }}>
              ${props.embedded && html`<button type="button" class="em-chat-box-back" onClick=${function (e) { e.stopPropagation(); props.onBack && props.onBack(); }} aria-label="Back to conversations">‹</button>`}
              <img class="em-chat-box-avatar" src=${other.avatar_url || ''} alt="" />
              <span class="em-chat-box-name">${isGroup && state.thread.project_id ? html`<button type="button" class="em-chat-box-name-link" onClick=${function (e) { e.stopPropagation(); openProject(); }} title="Open this project’s workspace">${other.display_name}</button>` : other.display_name}${props.thread.as_user ? html`<span class="em-chat-box-as">as ${props.thread.as_name || state.thread.as_name || 'agent'}</span>` : null}</span>
              ${isGroup && html`
                <span class="em-cx-acts" onClick=${function (e) { e.stopPropagation(); }}>
                  ${state.thread.project_id && html`<button type="button" class="em-cx-act is-primary em-cx-act--open" onClick=${openProject} disabled=${openingProj} title="Open this project’s workspace" aria-label="Open this project’s workspace">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/></svg><span>${openingProj ? 'Opening…' : 'Open project'}</span></button>`}
                  <button type="button" class=${'em-cx-act' + (dlg === 'members' ? ' is-on' : '')} onClick=${openMembers} title="Workspace members">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg><span>Members</span></button>
                  <button type="button" class=${'em-cx-act' + (muted ? ' is-warn' : '')} onClick=${toggleMute} disabled=${!state.thread.id} title=${muted ? 'Unmute: pop up new messages again' : 'Mute: new messages won’t pop up'}>
                    ${muted ? html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.73 21a2 2 0 0 1-3.46 0M18.63 13A17.9 17.9 0 0 1 18 8M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.33-5M1 1l22 22"/></svg>` : html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/></svg>`}<span>${muted ? 'Muted' : 'Mute'}</span></button>
                </span>`}
              ${!isGroup && !props.thread.as_user && rel && rel.exists && !rel.is_agent && html`
                <span class="em-cx-acts" onClick=${function (e) { e.stopPropagation(); }}>
                  ${rel.friend === 'is_friend' ? html`<button type="button" class="em-cx-act" disabled=${busy} onClick=${function () { window.gendConfirm('Remove ' + rel.display_name + ' from your connections?', { danger: true, ok: 'Remove', title: 'Remove connection?' }).then(function (ok) { if (ok) relDo('connect', { do: 'remove' }).catch(function () {}); }); }} title="Remove connection">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M17 11h6"/></svg><span>Unfriend</span></button>`
                  : rel.friend === 'pending' ? html`<button type="button" class="em-cx-act" disabled=${busy} onClick=${function () { relDo('connect', { do: 'cancel' }).catch(function () {}); }} title="Cancel your connection request">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>Requested</span></button>`
                  : rel.friend === 'awaiting_response' ? html`<button type="button" class="em-cx-act is-primary" disabled=${busy} onClick=${function () { relDo('connect', { do: 'accept' }).catch(function () {}); }} title="Accept their connection request">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg><span>Accept</span></button>`
                  : html`<button type="button" class="em-cx-act is-primary" disabled=${busy || rel.blocked || rel.blocked_by} onClick=${function () { relDo('connect', { do: 'add' }).catch(function () {}); }} title="Send a connection request">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/></svg><span>Connect</span></button>`}
                  <button type="button" class=${'em-cx-act' + (dlg === 'report' ? ' is-on' : '')} onClick=${function () { setDlgMsg(''); setDlg(dlg === 'report' ? '' : 'report'); }} title="Report this member">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/></svg><span>Report</span></button>
                  ${rel.can_block && html`<button type="button" class=${'em-cx-act is-danger' + (rel.blocked ? ' is-on' : '')} disabled=${busy} onClick=${function () { if (rel.blocked) { relDo('block', { block: '0' }).catch(function () {}); } else { setDlgMsg(''); setDlg(dlg === 'block' ? '' : 'block'); } }} title=${rel.blocked ? 'Unblock this member' : 'Block this member'}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg><span>${rel.blocked ? 'Unblock' : 'Block'}</span></button>`}
                </span>`}
              ${!props.embedded && html`<button type="button" class="em-chat-box-close" onClick=${function (e) { e.stopPropagation(); closeAnimated(); }} aria-label="Close chat box">×</button>`}
            </header>
            ${!collapsed && html`
              <div class="em-chat-box-body" ref=${bindBody}>
                ${dlg === 'members' && html`
                  <div class="em-cx-panel">
                    <div class="em-cx-panel-head"><b>Workspace members</b>${mem && mem.can_invite ? (window.PMAddPeople ? html`<button type="button" class="em-cx-btn is-primary" onClick=${function () { window.PMAddPeople.open(state.thread.project_id, state.thread.project_title || other.display_name); }}>＋ Invite people</button>` : (mem.invite_url ? html`<a class="em-cx-btn is-primary" href=${mem.invite_url}>＋ Invite people</a>` : null)) : null}</div>
                    ${!mem ? html`<p class="em-cx-muted">Loading…</p>` : (mem.err ? html`<p class="em-cx-muted">${mem.err}</p>` : html`
                      <ul class="em-cx-people">${(mem.members || []).map(function (m) { return html`<li key=${m.user_id}><img src=${m.avatar_url} alt="" /><span>${m.display_name}${m.is_me ? ' (you)' : ''}</span>${m.is_agent ? html`<em>Agent</em>` : null}${!m.in_chat ? html`<em class="is-wait">Invited, not joined</em>` : null}</li>`; })}</ul>`)}
                  </div>`}
                ${dlg === 'report' && rel && html`
                  <div class="em-cx-panel">
                    <div class="em-cx-panel-head"><b>Report ${rel.display_name}</b></div>
                    <p class="em-cx-muted">Reports go to the gend.me moderation team. ${rel.display_name} isn’t told who reported them.</p>
                    <select ref=${repCatRef} class="em-cx-input"><option value="spam">Spam</option><option value="harassment">Harassment or abuse</option><option value="scam">Scam or fraud</option><option value="inappropriate">Inappropriate content</option><option value="other">Something else</option></select>
                    <textarea ref=${repTxtRef} class="em-cx-input" rows="3" maxlength="2000" placeholder="What happened? (optional)"></textarea>
                    ${dlgMsg && html`<p class="em-cx-note">${dlgMsg}</p>`}
                    <div class="em-cx-row"><button type="button" class="em-cx-btn" onClick=${function () { setDlg(''); }}>Cancel</button>
                      <button type="button" class="em-cx-btn is-primary" disabled=${busy} onClick=${function () {
                        relDo('report', { category: repCatRef.current ? repCatRef.current.value : 'other', description: repTxtRef.current ? repTxtRef.current.value : '' })
                          .then(function () { setDlg(''); setState(function (prev) { return Object.assign({}, prev, { err: null }); }); window.setTimeout(function () { setDlgMsg(''); }, 10); window.alert && null; setReportDone(true); }).catch(function () {});
                      }}>Send report</button></div>
                  </div>`}
                ${reportDone && html`<div class="em-cx-toast" role="status">Thanks. Your report was sent to the moderation team.</div>`}
                ${dlg === 'block' && rel && html`
                  <div class="em-cx-panel is-danger">
                    <div class="em-cx-panel-head"><b>Block ${rel.display_name}?</b></div>
                    <p class="em-cx-muted">Neither of you will be able to message the other. You can unblock them any time from here.</p>
                    <textarea ref=${blkTxtRef} class="em-cx-input" rows="2" maxlength="1000" placeholder="Reason (optional, only for the moderation team)"></textarea>
                    ${dlgMsg && html`<p class="em-cx-note">${dlgMsg}</p>`}
                    <div class="em-cx-row"><button type="button" class="em-cx-btn" onClick=${function () { setDlg(''); }}>Cancel</button>
                      <button type="button" class="em-cx-btn is-danger" disabled=${busy} onClick=${function () { relDo('block', { block: '1', reason: blkTxtRef.current ? blkTxtRef.current.value : '' }).then(function () { setDlg(''); }).catch(function () {}); }}>Block</button></div>
                  </div>`}
                ${!isGroup && rel && !rel.can_message && html`
                  <div class="em-cx-gate">
                    <img src=${rel.avatar_url} alt="" />
                    <b>${rel.reason === 'deleted' ? 'This member’s account was deleted' : (rel.reason === 'blocked' ? 'You blocked ' + rel.display_name : (rel.reason === 'unavailable' ? 'You can’t message this member' : 'Connect with ' + rel.display_name + ' to chat'))}</b>
                    <p>${rel.reason === 'not_connected' ? 'Only Project Consultants and site admins can be messaged without a connection. Send a connection request, and you can chat as soon as they accept.' : (rel.reason === 'blocked' ? 'Unblock them to send messages again.' : (rel.reason === 'deleted' ? 'You can still read your past messages.' : 'This member isn’t accepting messages from you.'))}</p>
                    ${rel.reason === 'not_connected' && (rel.friend === 'pending' ? html`<span class="em-cx-pill">Request sent · waiting for ${rel.display_name}</span>`
                      : rel.friend === 'awaiting_response' ? html`<button type="button" class="em-cx-btn is-primary" disabled=${busy} onClick=${function () { relDo('connect', { do: 'accept' }).catch(function () {}); }}>Accept their request</button>`
                      : html`<button type="button" class="em-cx-btn is-primary" disabled=${busy} onClick=${function () { relDo('connect', { do: 'add' }).catch(function () {}); }}>＋ Add connection</button>`)}
                    ${rel.reason === 'blocked' && html`<button type="button" class="em-cx-btn" disabled=${busy} onClick=${function () { relDo('block', { block: '0' }).catch(function () {}); }}>Unblock</button>`}
                  </div>`}
                ${state.loading && html`<div class="em-chat-panel-empty">Loading…</div>`}
                ${state.err && html`<div class="em-chat-panel-empty em-chat-err">${state.err}</div>`}
                ${!state.loading && state.messages.length === 0 && html`
                  <div class="em-chat-panel-empty">${isGroup ? 'No messages yet. Start the conversation with everyone in this workspace.' : 'No messages yet. Say hello.'}</div>
                `}
                ${state.messages.map(function (m, i) {
                  // Stagger only the first load's last few bubbles; anything newer animates in right away.
                  var initial = initialIdsRef.current && initialIdsRef.current[m.id];
                  var delayIndex = initial ? Math.max(0, i - (state.messages.length - 8)) : 0;
                  return html`
                    <div key=${m.id} class=${'em-chat-bubble ' + (m.is_self ? 'is-self' : 'is-other') + (initial ? '' : ' is-new') + (m._pending ? ' is-pending' : '')} style=${{ '--em-i': delayIndex }}>
                      ${!m.is_self && html`<img class="em-chat-bubble-avatar" src=${m.sender_avatar} alt="" />`}
                      <span class="em-chat-bubble-body">
                        ${isGroup && !m.is_self && m.sender_name && html`<span class="em-chat-bubble-who">${m.sender_name}</span>`}
                        <span class="em-chat-bubble-text" onClick=${emChatLinkClick} onMouseOver=${emChatLinkWarm} onTouchStart=${emChatLinkWarm} onFocus=${emChatLinkWarm} dangerouslySetInnerHTML=${{ __html: m.message }}></span>
                        <span class="em-chat-bubble-time">${m._pending ? 'Sending…' : formatTime(m.date_sent)}</span>
                      </span>
                    </div>
                  `;
                })}
                ${typing && html`
                  <div class="em-chat-bubble is-other is-new em-chat-typing" aria-live="polite" aria-label=${other.display_name + ' is typing'}>
                    <img class="em-chat-bubble-avatar" src=${other.avatar_url || ''} alt="" />
                    <span class="em-chat-bubble-body"><span class="em-chat-typing-dots"><i></i><i></i><i></i></span></span>
                  </div>
                `}
              </div>
              <form class="em-chat-box-compose" onSubmit=${function (e) { e.preventDefault(); send(); }}>
                <input
                  type="text"
                  placeholder=${(!isGroup && rel && !rel.can_message) ? 'Messaging is off for this conversation' : ('Message ' + other.display_name + '…')}
                  value=${draft}
                  disabled=${!isGroup && rel && !rel.can_message}
                  onChange=${function (e) { setDraft(e.target.value); }} />
                <button type="submit" disabled=${sending || !draft.trim() || (!isGroup && rel && !rel.can_message)} aria-label="Send">
                  ${sending ? '…' : emIco('send')}
                </button>
              </form>
            `}
          </div>
        `;
    }

    function mount() {
        var root = document.getElementById('em-chat-widget-root');
        if (!root) return;
        root.removeAttribute('data-loading');
        root.textContent = '';
        var tree = html`<${Widget} />`;
        if (wp.element.createRoot) {
            try { wp.element.createRoot(root).render(tree); return; }
            catch (e) { /* fall through */ }
        }
        if (typeof wp.element.render === 'function') wp.element.render(tree, root);
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount);
    } else {
        mount();
    }
    // Expose a fire-from-anywhere helper that other scripts can call.
    window.emChatOpenThread = function (thread) {
        window.dispatchEvent(new CustomEvent('em-chat:open', { detail: { thread: thread } }));
    };
    window.emChatOpenUser = function (user) {
        window.dispatchEvent(new CustomEvent('em-chat:open', { detail: user }));
    };
    // Open the widget's sequence studio from anywhere on the page:
    // emSeqStudioOpen({ action: 'new' }) or
    // emSeqStudioOpen({ action: 'edit', workspaceId: '<id>' }).
    window.emSeqStudioOpen = function (detail) {
        var d = Object.assign({ ts: Date.now() }, detail || {});
        window.__emSeqPending = d;
        window.dispatchEvent(new CustomEvent('em-seq:nav', { detail: d }));
    };
})();

/* Launchers step aside while a popup is open (owner 2026-12-06: on phones the chat bubble and the floating "d." AI
   launcher sat on top of wp-admin popups and covered their buttons). wp-admin only. Sets html.gend-modal-open while a
   modal is showing: a body scroll-lock class, a visible aria-modal dialog, or a visible full-screen overlay /
   backdrop above the page. chat-widget.css then hides this widget's launcher and the <aipa-widget> launcher host; an
   open chat panel is left alone. */
(function () {
    'use strict';
    if (window.__gendModalGuard || !window.MutationObserver) { return; }
    window.__gendModalGuard = true;

    var CLS = 'gend-modal-open';
    var LOCKS = /(^|\s)(gdc-so-locked|modal-open)(\s|$)/;
    var SEL = '[aria-modal="true"], #TB_window, .ui-widget-overlay, [class*="modal"], [class*="popup"], [class*="overlay"], [class*="backdrop"], [class*="drawer"], [class*="lightbox"]';
    var SKIP = '#em-chat-widget-root, .em-chat-widget, .em-chat-panel, aipa-widget, #main-3d-header, #wpadminbar, .gs-nav-scrim';

    function shown(el, cs) {
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) { return false; }
        if (!el.getClientRects().length) { return false; }
        var p = el.parentElement;
        return !(p && parseFloat(getComputedStyle(p).opacity) < 0.05);
    }

    function modalOpen() {
        var body = document.body;
        if (!body) { return false; }
        if (LOCKS.test(body.className)) { return true; }
        var vw = window.innerWidth, vh = window.innerHeight;
        var list = document.querySelectorAll(SEL);
        for (var i = 0; i < list.length; i++) {
            var el = list[i];
            if (el.closest(SKIP)) { continue; }
            var aria = el.getAttribute('aria-modal') === 'true' || el.id === 'TB_window';
            var cs = getComputedStyle(el);
            if (!aria && cs.position !== 'fixed') { continue; }
            if (!shown(el, cs)) { continue; }
            var r = el.getBoundingClientRect();
            if (aria) {
                if (r.width >= 160 && r.height >= 100 && r.bottom > 0 && r.top < vh) { return true; }
                continue;
            }
            // A full-screen layer that takes clicks and sits above the page (decorative backgrounds have no z-index
            // or ignore the pointer).
            var z = parseInt(cs.zIndex, 10);
            if (cs.pointerEvents !== 'none' && z >= 1000 && r.width >= vw * 0.9 && r.height >= vh * 0.9) { return true; }
        }
        return false;
    }

    var timer = null, late = null;
    function check() {
        timer = null;
        document.documentElement.classList.toggle(CLS, modalOpen());
    }
    function queue() {
        if (!timer) { timer = setTimeout(check, 90); }
        // Popups that fade out keep their box for a moment: look again once the transition is over.
        clearTimeout(late);
        late = setTimeout(check, 480);
    }

    function start() {
        if (!document.body || !document.body.classList.contains('wp-admin')) { return; }
        // Attribute changes count only on the body, its children and modal-like elements, so pages that animate
        // through inline styles do not keep the check running.
        new MutationObserver(function (list) {
            for (var i = 0; i < list.length; i++) {
                var m = list[i], t = m.target;
                if (t.nodeType !== 1 || (t.closest && t.closest(SKIP))) { continue; }
                if (m.type === 'attributes' && t !== document.body && t.parentElement !== document.body && !t.matches(SEL)) { continue; }
                if (m.type === 'childList' && !m.addedNodes.length && !m.removedNodes.length) { continue; }
                queue();
                return;
            }
        }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open', 'aria-hidden', 'aria-modal', 'style'] });
        document.addEventListener('transitionend', queue, true);
        window.addEventListener('resize', queue);
        check();
    }
    if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', start); } else { start(); }
})();
