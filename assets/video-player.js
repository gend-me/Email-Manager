/**
 * Video Player Widget (slice 3b).
 *
 * Intercepts clicks on any video-shaped URL anywhere on the site and
 * routes them into a glass mini-player at the bottom-right that can
 * expand to a full-screen modal.
 *
 * Supported sources:
 *   - Direct files: .mp4, .webm, .mov, .m4v, .ogg, .ogv
 *   - YouTube: youtube.com/watch?v=, youtu.be/, /embed/
 *   - Vimeo: vimeo.com/{id}, player.vimeo.com/video/{id}
 *
 * Direct files render in a styled <video> element with custom controls.
 * YouTube/Vimeo embeds use their iframe APIs (with autoplay query
 * params) — the host iframe is themed by us; native controls inside.
 *
 * 2026-12-18: plain DOM instead of wp.element (React). This file was the only reason React,
 * react-dom and wp-element (~50 KB) loaded on visitors' pages; same markup and class names.
 *
 * Programmatic open:
 *   window.emVideoOpen('https://youtu.be/dQw4w9WgXcQ');
 *   window.emVideoOpen({ src: '/foo.mp4', title: 'Demo', poster: '/thumb.jpg' });
 */
(function () {
    /* ── URL detection ──────────────────────────────────────────────── */
    function detectVideo(rawHref) {
        if (! rawHref) return null;
        var u;
        try { u = new URL(rawHref, location.href); }
        catch (e) { return null; }
        var host = u.hostname.toLowerCase();
        var path = u.pathname;

        // Direct video file.
        if (/\.(mp4|webm|mov|m4v|ogg|ogv|m3u8)(\?|#|$)/i.test(path)) {
            return {
                kind:  'direct',
                src:   u.href,
                title: decodeURIComponent(path.split('/').pop()),
            };
        }

        // YouTube — youtube.com/watch?v=, youtu.be/, /embed/, /shorts/
        if (host === 'youtu.be' || /(^|\.)youtube\.com$/.test(host) || /(^|\.)youtube-nocookie\.com$/.test(host)) {
            var ytId = '';
            if (host === 'youtu.be') {
                ytId = path.replace(/^\//, '').split('/')[0];
            } else if (u.searchParams.get('v')) {
                ytId = u.searchParams.get('v');
            } else {
                var em = path.match(/\/(?:embed|shorts|live|v)\/([^\/?]+)/);
                if (em) ytId = em[1];
            }
            if (ytId) {
                var t = u.searchParams.get('t') || u.searchParams.get('start');
                return {
                    kind:    'youtube',
                    src:     'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(ytId)
                             + '?autoplay=1&rel=0&modestbranding=1&playsinline=1'
                             + (t ? '&start=' + parseInt(t, 10) : ''),
                    title:   'YouTube · ' + ytId,
                    embedded: true,
                };
            }
        }

        // Vimeo — vimeo.com/{id}, player.vimeo.com/video/{id}
        if (/(^|\.)vimeo\.com$/.test(host)) {
            var vmId = '';
            var vp = path.match(/\/(?:video\/)?(\d+)/);
            if (vp) vmId = vp[1];
            if (vmId) {
                return {
                    kind:    'vimeo',
                    src:     'https://player.vimeo.com/video/' + vmId + '?autoplay=1&dnt=1',
                    title:   'Vimeo · ' + vmId,
                    embedded: true,
                };
            }
        }
        return null;
    }

    /* ── Player (plain DOM) ──────────────────────────────────────────── */
    var box = null, full = false;
    function mk(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
    function btn(cls, label, sym, onClick) {
        var b = mk('button', cls); b.type = 'button'; b.setAttribute('aria-label', label);
        var s = mk('span'); s.setAttribute('aria-hidden', 'true'); s.textContent = sym; b.appendChild(s);
        b.addEventListener('click', onClick);
        return b;
    }
    function close() {
        if (box && box.parentNode) box.parentNode.removeChild(box);
        box = null; full = false;
    }
    // Mini <-> full keeps the same <video>/<iframe>, so playback carries on.
    function setFull(f) {
        full = !!f;
        if (! box) return;
        box.className = 'em-video-widget ' + (full ? 'is-full' : 'is-mini');
        var bd = box.querySelector('.em-video-backdrop');
        if (full && ! bd) {
            bd = mk('div', 'em-video-backdrop');
            bd.addEventListener('click', function () { setFull(false); });
            box.insertBefore(bd, box.firstChild);
        } else if (! full && bd) {
            bd.parentNode.removeChild(bd);
        }
        var x = box.querySelector('.em-video-btn--size');
        if (x) { x.setAttribute('aria-label', full ? 'Collapse' : 'Expand'); x.firstChild.textContent = full ? '\u2913' : '\u2922'; }
    }
    function show(video, wantFull) {
        var root = document.getElementById('em-video-player-root');
        if (! root) return;
        close();
        box = mk('div');
        var frame = mk('div', 'em-video-frame'), stage = mk('div', 'em-video-stage'), media;
        if (video.kind === 'direct') {
            media = mk('video');
            media.setAttribute('poster', video.poster || '');
            media.controls = true; media.autoplay = true; media.playsInline = true;
            media.setAttribute('playsinline', ''); media.preload = 'metadata';
            media.src = video.src;
        } else {
            media = mk('iframe');
            media.title = video.title || 'Video';
            media.setAttribute('frameborder', '0');
            media.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
            media.setAttribute('allowfullscreen', '');
            media.src = video.src;
        }
        stage.appendChild(media);
        var bar = mk('div', 'em-video-bar'), title = mk('span', 'em-video-title'), acts = mk('span', 'em-video-actions');
        title.textContent = video.title || 'Video';
        acts.appendChild(btn('em-video-btn em-video-btn--size', 'Expand', '\u2922', function () { setFull(! full); }));
        acts.appendChild(btn('em-video-btn em-video-btn--close', 'Close video', '\u00d7', close));
        bar.appendChild(title); bar.appendChild(acts);
        frame.appendChild(stage); frame.appendChild(bar);
        box.appendChild(frame);
        root.appendChild(box);
        setFull(wantFull);
    }

    // Listen for site-wide open events.
    window.addEventListener('em-video:open', function (e) {
        var detail = e.detail || {};
        var info;
        if (typeof detail === 'string') info = detectVideo(detail);
        else if (detail.src && ! detail.kind) info = detectVideo(detail.src) || { kind: 'direct', src: detail.src, title: detail.title || '' };
        else info = detail;
        if (! info) return;
        if (detail && detail.title) info.title = detail.title;
        if (detail && detail.poster) info.poster = detail.poster;
        show(info, !! detail.full);
    });

    // Esc closes full-screen mode (back to mini) on full, or
    // closes outright when in mini.
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || ! box) return;
        if (full) setFull(false);
        else      close();
    });

    /* ── Click interceptor ──────────────────────────────────────────── */
    document.addEventListener('click', function (e) {
        if (e.defaultPrevented) return;
        if (e.button !== 0) return;
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        var a = e.target && e.target.closest ? e.target.closest('a') : null;
        if (! a) return;
        if (a.target === '_blank') return;
        if (a.hasAttribute('data-em-no-video')) return;
        var info = detectVideo(a.getAttribute('href') || '');
        if (! info) return;
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('em-video:open', { detail: info }));
    }, true);

    /* ── Programmatic open helper ───────────────────────────────────── */
    window.emVideoOpen = function (urlOrObj) {
        window.dispatchEvent(new CustomEvent('em-video:open', { detail: urlOrObj }));
    };
})();
