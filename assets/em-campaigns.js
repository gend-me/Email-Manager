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
}(jQuery));
