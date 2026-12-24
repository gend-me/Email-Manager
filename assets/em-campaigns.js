/* Talk Flows › Email › Campaigns (owner 2026-12-08): open and close campaigns, create, rename and delete them, add a
   sequence to one, and switch a group of single emails on or off. Sequence cards inside a campaign keep their own
   handlers (email-manager-admin.php); a single email's switch and Edit button use the timed email ones. */
(function ($) {
    'use strict';

    var cfg = window.GDC_EMAIL_AI_CONFIG || {};
    var root = cfg.root || '/wp-json/';
    var cmpUrl = root + 'em/v1/campaigns';
    var seqUrl = root + 'em/v1/email-sequences';

    function send(url, method, data) {
        return $.ajax({
            url: url,
            method: method,
            contentType: 'application/json',
            beforeSend: function (xhr) { xhr.setRequestHeader('X-WP-Nonce', cfg.nonce || ''); },
            data: data ? JSON.stringify(data) : undefined
        });
    }
    function fail(xhr) {
        window.alert((xhr && xhr.responseJSON && xhr.responseJSON.message) || 'Could not save. Please try again.');
    }
    function reload() {
        window.location.hash = '#tab=email&subtab=campaigns';
        window.location.reload();
    }

    // Open campaigns stay open across reloads (like the sequences).
    var openKey = 'em-cmp-open';
    function openIds() { try { return JSON.parse(window.sessionStorage.getItem(openKey) || '[]') || []; } catch (e) { return []; } }
    function setOpen($c, open) {
        $c.toggleClass('is-open', open).children('.em-cmp__bar').attr('aria-expanded', open ? 'true' : 'false');
        var id = String($c.data('cmp-id'));
        var ids = openIds().filter(function (x) { return x !== id; });
        if (open) { ids.push(id); }
        try { window.sessionStorage.setItem(openKey, JSON.stringify(ids)); } catch (e) {}
    }

    $(function () {
        openIds().forEach(function (id) {
            var $c = $('.em-cmp').filter(function () { return String($(this).data('cmp-id')) === id; });
            if (!$c.length) { return; }
            $c.addClass('is-open no-anim').children('.em-cmp__bar').attr('aria-expanded', 'true');
            setTimeout(function () { $c.removeClass('no-anim'); }, 50);
        });
        // Only campaign: open it.
        var $only = $('.em-cmp');
        if ($only.length === 1 && !openIds().length) { setOpen($only, true); }
    });

    $(document).on('click', '.em-cmp > .em-cmp__bar', function () {
        var $c = $(this).parent();
        setOpen($c, !$c.hasClass('is-open'));
    });

    // New campaign.
    $(document).on('click', '#gdc-email-add-campaign', function (e) {
        e.preventDefault();
        $('.em-cmp-new').removeAttr('hidden').find('.em-cmp-new-name').trigger('focus');
    });
    $(document).on('click', '.em-cmp-new-cancel', function () {
        var $f = $('.em-cmp-new').attr('hidden', true);
        if ($f[0]) { $f[0].reset(); }
    });
    $(document).on('submit', '.em-cmp-new', function (e) {
        e.preventDefault();
        var $btn = $(this).find('[type="submit"]').prop('disabled', true);
        send(cmpUrl, 'POST', { name: $.trim($(this).find('.em-cmp-new-name').val()) })
            .done(function (r) {
                if (r && r.campaign && r.campaign.id) {
                    var ids = openIds();
                    ids.push(String(r.campaign.id));
                    try { window.sessionStorage.setItem(openKey, JSON.stringify(ids)); } catch (x) {}
                }
                reload();
            })
            .fail(function (xhr) { $btn.prop('disabled', false); fail(xhr); });
    });

    // Rename.
    $(document).on('change', '.em-cmp-name', function () {
        var $in = $(this), name = $.trim($in.val());
        if (!name) { return; }
        var $c = $in.closest('.em-cmp');
        send(cmpUrl, 'POST', { id: String($c.data('cmp-id')), name: name })
            .done(function () { $c.find('> .em-cmp__bar .em-cmp__headline strong').text(name); })
            .fail(fail);
    });

    // A new sequence in this campaign: lists, emails and the switch are set on its card, as on Onboarding Emails.
    $(document).on('submit', '.em-cmp-addseq', function (e) {
        e.preventDefault();
        var $f = $(this), name = $.trim($f.find('.em-cmp-addseq-name').val());
        if (!name) { return; }
        var $btn = $f.find('[type="submit"]').prop('disabled', true);
        send(seqUrl, 'POST', { name: name, campaign_id: String($f.closest('.em-cmp').data('cmp-id')) })
            .done(reload)
            .fail(function (xhr) { $btn.prop('disabled', false); fail(xhr); });
    });

    // Delete (its sequences go back to Onboarding Emails).
    $(document).on('click', '.em-cmp-delete', function () {
        var $c = $(this).closest('.em-cmp');
        if (!window.confirm('Delete this campaign? Its sequences move back to Onboarding Emails, unchanged.')) { return; }
        send(cmpUrl + '/' + encodeURIComponent(String($c.data('cmp-id'))), 'DELETE').done(reload).fail(fail);
    });

    // A group's switch: every email in it goes out, or none does.
    $(document).on('change', '.em-cmp-gtoggle', function () {
        var $box = $(this).prop('disabled', true), on = $box.is(':checked');
        var $g = $box.closest('.em-cmp-group');
        var $pills = $box.siblings('.gdc-list-pill').add($g.find('> .em-seq__bar > .gdc-list-pill'));
        send(cmpUrl, 'POST', { id: String($g.data('cmp-id')), group: String($g.data('group')), group_status: on ? 'active' : 'draft' })
            .done(function () {
                $pills.text(on ? 'On' : 'Off').toggleClass('is-active', on).toggleClass('is-draft', !on);
                $box.prop('disabled', false);
            })
            .fail(function (xhr) { $box.prop('checked', !on).prop('disabled', false); fail(xhr); });
    });

    // ── Automation panel (2026-12-23): each campaign's own settings, queue import and daily amounts. ──
    function autoData($f) {
        var d = { daily: {}, window: {}, tz_list: {}, test: {}, ramp: {} };
        $f.find('input, textarea, select').each(function () {
            var el = this, name = el.name;
            if (!name || el.type === 'file' || $(el).closest('.em-ca__import').length && name !== 'require_source') { return; }
            var v = el.type === 'checkbox' ? el.checked : (el.type === 'radio' ? (el.checked ? el.value : undefined) : el.value);
            if (v === undefined) { return; }
            // name, name[key] or name[key][sub]
            var m = name.match(/^([a-z_]+)(?:\[([^\]]*)\])?(?:\[([^\]]*)\])?$/);
            if (!m) { return; }
            if (m[2] === undefined) { d[m[1]] = v; return; }
            d[m[1]] = d[m[1]] || {};
            if (m[3] === undefined) { d[m[1]][m[2]] = v; return; }
            d[m[1]][m[2]] = d[m[1]][m[2]] || {};
            d[m[1]][m[2]][m[3]] = v;
        });
        d.ramp = Object.keys(d.ramp).map(function (k) { return d.ramp[k]; });
        return d;
    }
    function autoShow($f) {
        var queue = $f.find('input[name="join"]:checked').val() === 'queue';
        $f.find('.em-ca__queue').toggleClass('is-muted', !queue);
        $f.find('.em-ca__yes').prop('hidden', !$f.find('input[name="yes_on"]').is(':checked'));
        $f.find('.em-ca__dm').prop('hidden', !$f.find('input[name="dm[on]"]').is(':checked'));
    }
    $(function () { $('.em-ca__form').each(function () { autoShow($(this)); }); });
    $(document).on('change', '.em-ca__form input[name="join"], .em-ca__form input[name="yes_on"], .em-ca__form input[name="dm[on]"]', function () { autoShow($(this).closest('form')); });

    function autoUrl($el, path) { return cmpUrl + '/' + encodeURIComponent(String($el.closest('.em-ca').data('cmp-id'))) + path; }
    function keepOpen($el) {
        var $c = $el.closest('.em-cmp'), id = String($c.data('cmp-id'));
        var ids = openIds().filter(function (x) { return x !== id; }); ids.push(id);
        try { window.sessionStorage.setItem(openKey, JSON.stringify(ids)); window.sessionStorage.setItem('em-ca-open', id); } catch (e) {}
    }
    $(function () {
        var id = null;
        try { id = window.sessionStorage.getItem('em-ca-open'); window.sessionStorage.removeItem('em-ca-open'); } catch (e) {}
        if (id) { $('.em-ca').filter(function () { return String($(this).data('cmp-id')) === id; }).attr('open', true); }
    });

    $(document).on('submit', '.em-ca__form', function (e) {
        e.preventDefault();
        var $f = $(this), $btn = $f.find('[type="submit"]').prop('disabled', true), $msg = $f.find('.em-ca-msg').text('Saving…');
        send(autoUrl($f, '/automation'), 'POST', autoData($f))
            .done(function () { keepOpen($f); reload(); })
            .fail(function (xhr) { $btn.prop('disabled', false); $msg.text(''); fail(xhr); });
    });

    // CSV: a header row, then rows; quoted fields may hold commas, quotes ("") and line breaks.
    function parseCsv(text) {
        var rows = [], row = [], f = '', q = false, i, ch;
        text = String(text).replace(/^\uFEFF/, '');
        for (i = 0; i < text.length; i++) {
            ch = text[i];
            if (q) {
                if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else { q = false; } } else { f += ch; }
            } else if (ch === '"') { q = true; }
            else if (ch === ',') { row.push(f); f = ''; }
            else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && text[i + 1] === '\n') { i++; }
                row.push(f); f = '';
                if (row.join('').trim() !== '') { rows.push(row); }
                row = [];
            } else { f += ch; }
        }
        row.push(f);
        if (row.join('').trim() !== '') { rows.push(row); }
        return rows;
    }
    function contactsOf(text) {
        var rows = parseCsv(text);
        if (rows.length < 2) { return []; }
        var head = rows[0].map(function (h) { return String(h).trim().toLowerCase().replace(/[^a-z_]+/g, '_'); });
        var col = function (names) { for (var k = 0; k < names.length; k++) { var at = head.indexOf(names[k]); if (at > -1) { return at; } } return -1; };
        var c = { email: col(['email', 'email_address', 'e_mail']), name: col(['name', 'business_name', 'company', 'first_name']), source_url: col(['source_url', 'source', 'email_source_page', 'url', 'page']), source_context: col(['source_context', 'context', 'notes']), captured_at: col(['captured_at', 'date']) };
        if (c.email < 0) { return null; }
        var used = Object.keys(c).map(function (k) { return c[k]; });
        return rows.slice(1).map(function (r) {
            var o = { data: {} };
            Object.keys(c).forEach(function (k) { if (c[k] > -1) { o[k] = $.trim(r[c[k]] || ''); } });
            // Every other column: a {word} for the emails.
            head.forEach(function (h, i) { if (used.indexOf(i) < 0 && h && $.trim(r[i] || '') !== '') { o.data[h] = $.trim(r[i]); } });
            return o;
        }).filter(function (o) { return o.email; });
    }
    $(document).on('click', '.em-ca-import', function () {
        var $b = $(this), $box = $b.closest('.em-ca__import'), file = $box.find('.em-ca-import-file')[0].files[0];
        var $msg = $box.find('.em-ca-import-msg');
        if (!file) { $msg.text('Choose a CSV file first.'); return; }
        var reader = new FileReader();
        reader.onload = function () {
            var rows = contactsOf(reader.result);
            if (rows === null) { $msg.text('The file needs an "email" column in its header row.'); return; }
            if (!rows.length) { $msg.text('No contacts found in the file.'); return; }
            $b.prop('disabled', true);
            var list = parseInt($box.find('.em-ca-import-list').val(), 10), total = { queued: 0, skipped: {} }, chunks = [];
            for (var i = 0; i < rows.length; i += 500) { chunks.push(rows.slice(i, i + 500)); }
            var next = function () {
                if (!chunks.length) {
                    var why = Object.keys(total.skipped).map(function (k) { return k.replace(/_/g, ' ') + ' ' + total.skipped[k]; }).join(', ');
                    $msg.text(total.queued + ' added to the queue' + (why ? '; skipped: ' + why : '') + '. Reloading…');
                    keepOpen($b);
                    setTimeout(reload, 1800);
                    return;
                }
                $msg.text('Importing… ' + total.queued + ' so far');
                send(autoUrl($b, '/queue'), 'POST', { list_id: list, rows: chunks.shift() })
                    .done(function (r) {
                        total.queued += (r && r.queued) || 0;
                        $.each((r && r.skipped) || {}, function (k, n) { total.skipped[k] = (total.skipped[k] || 0) + n; });
                        next();
                    })
                    .fail(function (xhr) { $b.prop('disabled', false); $msg.text(''); fail(xhr); });
            };
            next();
        };
        reader.readAsText(file);
    });
    $(document).on('click', '.em-ca-clear', function () {
        var $b = $(this), list = $b.closest('tr').data('list-id');
        if (!window.confirm('Remove everyone still waiting on this list? People already in the emails stay.')) { return; }
        $b.prop('disabled', true);
        send(autoUrl($b, '/queue?list_id=' + encodeURIComponent(list)), 'DELETE').done(function () { keepOpen($b); reload(); }).fail(function (xhr) { $b.prop('disabled', false); fail(xhr); });
    });
}(jQuery));
