/**
 * Talk Flows › Email › System Emails (2026-12-05).
 *
 * Area buttons open a drawer with that area's emails. Opening: the drawer grows from the buttons and the rows
 * arrive one after another. Switching: the open rows rise and dissolve, the drawer resizes to the next list and its
 * rows arrive. Clicking the open area (or ×, or Escape) closes the drawer. Clicks during a transition are queued;
 * the last one wins.
 *
 * Also keeps each row's On/Off pill and its Configure data in step with saves made in the email popup.
 * Deep link: admin.php?page=talk-flows#tab=email&subtab=system-emails&area=store
 */
(function ($) {
    'use strict';

    var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    // Must match the durations in em-system-emails.css.
    // inBase: delay before the first row on a fresh open; inSwap: the same when replacing another list (the drawer
    // is already open, so the rows can follow the departing ones sooner).
    var T = reduce
        ? { outDur: 150, outStep: 0, outCap: 0, inDur: 200, inStep: 0, inBase: 0, inSwap: 0, inCap: 0, height: 0 }
        : { outDur: 300, outStep: 16, outCap: 8, inDur: 800, inStep: 42, inBase: 150, inSwap: 40, inCap: 16, height: 660 };

    function parseB64(btn) {
        try { return JSON.parse(decodeURIComponent(escape(window.atob(btn.getAttribute('data-email-b64') || '')))); } catch (e) { return null; }
    }
    function writeB64(btn, data) {
        try { btn.setAttribute('data-email-b64', window.btoa(unescape(encodeURIComponent(JSON.stringify(data))))); } catch (e) {}
    }
    function parseJSON(s) {
        if (!s || typeof s !== 'string') { return null; }
        try { return JSON.parse(s); } catch (e) { return null; }
    }

    function SystemEmails(root) {
        this.$root = $(root);
        this.$drawer = this.$root.find('.em-sys__drawer');
        this.$inner = this.$root.find('.em-sys__drawer-inner');
        this.area = null;
        this.busy = false;
        this.queued = undefined;
        this.timers = [];
        this.bind();
    }

    SystemEmails.prototype.bind = function () {
        var self = this;
        var $root = this.$root;

        // Pointer-tracked spotlight and a slight 3D tilt on the area tiles.
        $root.on('pointermove', '.em-sys-area', function (e) {
            var r = this.getBoundingClientRect();
            var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
            this.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
            this.style.setProperty('--my', (y * 100).toFixed(1) + '%');
            if (!reduce && e.pointerType !== 'touch') {
                this.style.setProperty('--ry', ((x - 0.5) * 9).toFixed(2) + 'deg');
                this.style.setProperty('--rx', ((0.5 - y) * 7).toFixed(2) + 'deg');
            }
        }).on('pointerleave', '.em-sys-area', function () {
            this.style.removeProperty('--rx');
            this.style.removeProperty('--ry');
        });

        $root.on('click', '.em-sys-area', function () { self.select(String($(this).data('area'))); });
        $(window).on('resize', function () {
            window.clearTimeout(self.aimT);
            self.aimT = window.setTimeout(function () { if (self.area) { self.aim(self.area); } }, 120);
        });
        $root.on('click', '.em-sys-list__close', function () {
            var area = self.area;
            self.select(null);
            if (area) { $root.find('.em-sys-area[data-area="' + area + '"]').trigger('focus'); }
        });

        // Arrow keys move between tiles; Escape inside the drawer closes it.
        $root.on('keydown', '.em-sys-area', function (e) {
            var $tiles = $root.find('.em-sys-area'), i = $tiles.index(this), n = $tiles.length, to = -1;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { to = (i + 1) % n; }
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { to = (i - 1 + n) % n; }
            else if (e.key === 'Home') { to = 0; }
            else if (e.key === 'End') { to = n - 1; }
            if (to > -1) { e.preventDefault(); $tiles.eq(to).trigger('focus'); }
        });
        this.$drawer.on('keydown', function (e) {
            if (e.key === 'Escape' && self.area && !$('.gdc-email-ai-modal.open').length) {
                var area = self.area;
                self.select(null);
                $root.find('.em-sys-area[data-area="' + area + '"]').trigger('focus');
            }
        });

        // Remember which Configure button opened the popup (runs before the popup's document-level handler).
        $root.on('click', '.em-sys-item__cfg', function () { self.lastBtn = this; });
    };

    SystemEmails.prototype.later = function (fn, ms) {
        var t = window.setTimeout(fn, ms);
        this.timers.push(t);
        return t;
    };

    SystemEmails.prototype.section = function (area) {
        return area ? this.$root.find('.em-sys-list[data-area="' + area + '"]') : $();
    };

    /**
     * A tile was clicked (or × / Escape → null). Clicking the area that is open, or about to open, closes it.
     * During a transition the request waits and the last one wins; the tiles answer at once.
     */
    SystemEmails.prototype.select = function (clicked) {
        var heading = this.queued !== undefined ? this.queued : this.area;
        var next = (clicked && clicked !== heading && this.section(clicked).length) ? clicked : null;
        if (this.busy) {
            this.queued = next;
            this.setTiles(next);
            return;
        }
        this.go(next);
    };

    /** Move the drawer to `next` (an area key, or null to close). */
    SystemEmails.prototype.go = function (next) {
        var self = this, prev = this.area;
        this.setTiles(next);
        if (next === prev) { return; }
        var $prev = this.section(prev), $next = this.section(next);
        this.area = next;
        this.busy = true;
        this.setHash(next);

        var exitMs = prev ? this.leave($prev) : 0;
        // Switching waits for the old rows to finish leaving (they share the drawer); closing starts folding the
        // drawer while they are still fading.
        var wait = next ? exitMs : Math.round(exitMs * 0.45);

        this.later(function () {
            var from = self.$drawer.outerHeight();
            if (next) {
                self.aim(next);
                $prev.attr('hidden', true).removeClass('is-leaving');
                $next.removeAttr('hidden');
                self.$drawer.addClass('is-open');
                self.enter($next, prev ? T.inSwap : T.inBase);
                var to = self.$inner.outerHeight(true); // the drawer's content with the new list in place
                self.resize(from, to);
                // Scroll once the drawer has grown: at height 0 the page has no room to scroll into yet.
                self.later(function () { self.reveal(); }, T.height ? 320 : 0);
            } else {
                self.resize(from, 0);
                self.$drawer.removeClass('is-open');
                self.later(function () { if (self.area !== prev) { $prev.attr('hidden', true).removeClass('is-leaving'); } }, T.height);
            }
            // Take the next request once the new rows are on their way (or the drawer is half folded).
            self.later(function () {
                self.busy = false;
                if (self.queued !== undefined) {
                    var q = self.queued;
                    self.queued = undefined;
                    self.go(q);
                }
            }, next ? Math.min((prev ? T.inSwap : T.inBase) + 200, 360) : Math.round(T.height * 0.5));
        }, wait);
    };

    /** Tiles: aria-expanded on the chosen one; the rest step back. */
    SystemEmails.prototype.setTiles = function (area) {
        this.$root.find('.em-sys-area').each(function () {
            this.setAttribute('aria-expanded', String(this.getAttribute('data-area') === area));
        });
        this.$root.toggleClass('has-open', !!area);
    };

    /** Tint the drawer with the area's colour and centre its top light under the tile. */
    SystemEmails.prototype.aim = function (area) {
        var tile = this.$root.find('.em-sys-area[data-area="' + area + '"]')[0];
        var drawer = this.$drawer[0];
        if (!tile || !drawer) { return; }
        var acc = (window.getComputedStyle(tile).getPropertyValue('--em-sys-acc') || '').trim();
        if (acc) { drawer.style.setProperty('--em-sys-tint', acc); }
        var tr = tile.getBoundingClientRect(), ir = this.$inner[0].getBoundingClientRect();
        var x = Math.max(40, Math.min(ir.width - 40, tr.left + tr.width / 2 - ir.left));
        drawer.style.setProperty('--em-sys-beam', Math.round(x) + 'px');
    };

    /** Animate the drawer height; settle on auto so later content changes are not clipped. */
    SystemEmails.prototype.resize = function (from, to) {
        var d = this.$drawer[0];
        if (this.resizeEnd) { window.clearTimeout(this.resizeEnd); }
        if (!T.height) {
            d.style.height = to ? 'auto' : '0px';
            return;
        }
        d.style.height = from + 'px';
        void d.offsetHeight; // commit the start height before transitioning
        d.style.height = to + 'px';
        this.resizeEnd = window.setTimeout(function () {
            if (to) { d.style.height = 'auto'; }
        }, T.height + 40);
    };

    /** Stagger the arriving rows. */
    SystemEmails.prototype.enter = function ($sec, base) {
        var $els = $sec.find('.em-sys-anim');
        $els.each(function (i) { this.style.setProperty('--i', String(Math.min(i, T.inCap))); });
        $sec[0].style.setProperty('--em-sys-base', base + 'ms');
        $sec.removeClass('is-leaving is-entering');
        void $sec[0].offsetWidth; // restart the animations if this list was just leaving
        $sec.addClass('is-entering');
        var total = base + Math.min($els.length, T.inCap) * T.inStep + T.inDur + 500; // + glint tail
        if ($sec.data('emSysEnterT')) { window.clearTimeout($sec.data('emSysEnterT')); }
        $sec.data('emSysEnterT', window.setTimeout(function () { $sec.removeClass('is-entering'); }, total));
    };

    /** Rows rise and dissolve, top first. Returns how long it takes. Rows out of view leave together. */
    SystemEmails.prototype.leave = function ($sec) {
        if ($sec.data('emSysEnterT')) { window.clearTimeout($sec.data('emSysEnterT')); }
        var vh = window.innerHeight || 800, o = 0;
        $sec.find('.em-sys-anim').each(function () {
            var r = this.getBoundingClientRect();
            var seen = r.bottom > 0 && r.top < vh;
            this.style.setProperty('--o', String(seen ? Math.min(o++, T.outCap) : 0));
        });
        $sec.removeClass('is-entering').addClass('is-leaving');
        return T.outDur + Math.min(o, T.outCap) * T.outStep;
    };

    /** Bring the drawer into view when it opens below the fold. */
    SystemEmails.prototype.reveal = function () {
        var el = this.$drawer[0];
        if (!el || !el.getBoundingClientRect) { return; }
        var top = el.getBoundingClientRect().top, vh = window.innerHeight || 800;
        if (top > vh - 160) {
            window.scrollBy({ top: top - vh * 0.35, behavior: reduce ? 'auto' : 'smooth' });
        }
    };

    /** Keep the open area in the address so a reload comes back to it. */
    SystemEmails.prototype.setHash = function (area) {
        if (!window.history || !window.history.replaceState) { return; }
        var h = (window.location.hash || '').replace(/&area=[a-z0-9_-]*/i, '');
        if (!/subtab=system-emails/.test(h)) { h = '#tab=email&subtab=system-emails'; }
        try { window.history.replaceState(null, '', h + (area ? '&area=' + area : '')); } catch (e) {}
    };

    // ── Popup saves → rows ─────────────────────────────────────────────────
    SystemEmails.prototype.refreshTile = function (area) {
        var $sec = this.section(area);
        var total = $sec.find('.em-sys-item').length, on = $sec.find('.em-sys-item.is-on').length;
        var $meta = this.$root.find('.em-sys-area[data-area="' + area + '"] .em-sys-area__meta');
        var txt = $meta.text();
        // "24 emails · 20 on" → swap the numbers, keep the (translated) words.
        var n = 0;
        if ((txt.match(/\d+/g) || []).length === 2) {
            $meta.text(txt.replace(/\d+/g, function () { return String(n++ === 0 ? total : on); }));
        }
    };

    SystemEmails.prototype.afterAjax = function (url, req, res) {
        var btn = this.lastBtn;
        if (!btn || !res || !res.success || !req) { return; }
        var data = parseB64(btn);
        if (!data || String(req.email_id) !== String(data.id)) { return; }
        var $row = $(btn).closest('.em-sys-item');

        if (/\/(wc|reward)-email-toggle/.test(url)) {
            var on = !!(typeof res.enabled === 'boolean' ? res.enabled : req.enabled);
            data.is_enabled = on;
            $row.toggleClass('is-on', on).toggleClass('is-off', !on);
            $row.find('.em-sys-status').toggleClass('is-on', on).toggleClass('is-off', !on)
                .text(on ? (this.$root.data('on') || 'On') : (this.$root.data('off') || 'Off'));
            this.refreshTile($row.closest('.em-sys-list').data('area'));
        } else if (/\/(wc|bp)-email-save/.test(url)) {
            if (typeof req.subject === 'string') { data.subject = req.subject; }
            if (typeof req.heading === 'string') { data.preheader = req.heading; }
            if (typeof req.additional_content === 'string') { data.html = req.additional_content; }
            if (Array.isArray(res.extra_recipients)) { data.extra_recipients = res.extra_recipients; }
            if (typeof req.send_primary === 'boolean') { data.deliver_primary = req.send_primary; }
        } else if (/\/reward-email-save/.test(url)) {
            if (typeof req.subject === 'string') { data.subject = req.subject; }
            if (typeof req.html === 'string') { data.html = req.html; }
        } else {
            return;
        }
        if (typeof data.subject === 'string') {
            var $subj = $row.find('.em-sys-item__subject');
            if ($subj.length) {
                $subj.contents().filter(function () { return this.nodeType === 3; }).remove();
                $subj.append(document.createTextNode(' ' + data.subject));
            }
        }
        writeB64(btn, data);
    };

    $(function () {
        var root = document.querySelector('[data-em-sys]');
        if (!root) { return; }
        var sys = new SystemEmails(root);
        $(root).data('on', $.trim($(root).find('.em-sys-status.is-on').first().text()) || 'On')
            .data('off', $.trim($(root).find('.em-sys-status.is-off').first().text()) || 'Off');

        $(document).ajaxSuccess(function (e, xhr, opts) {
            if (!opts || !opts.url || !/\/em\/v1\/(wc|bp|reward)-email-(save|toggle)/.test(opts.url)) { return; }
            sys.afterAjax(opts.url, parseJSON(opts.data), xhr.responseJSON || parseJSON(xhr.responseText));
        });

        // Deep link: #…&subtab=system-emails&area=<key>. The page's own script opens the sub-tab first.
        var m = (window.location.hash || '').match(/subtab=system-emails.*?&area=([a-z0-9_-]+)/i);
        if (m) {
            window.setTimeout(function () {
                if ($(root).closest('.gdc-subtab-panel').is(':visible')) { sys.select(m[1]); }
            }, 250);
        }
    });
})(jQuery);
