/**
 * Email Lists Table Management
 * Handles dynamic loading and interaction with email lists table
 */
(function ($) {
    'use strict';

    var config = window.gdcEmailConfig || {};
    var currentListId = null;

    /**
     * Load and populate lists table from REST API
     */
    function loadListsTable() {
        var $table = $('#gdc-email-lists-table');
        var $tbody = $table.find('tbody');

        if (!$table.length) {
            return; // Table not on page
        }

        // Show loading state
        $tbody.html('<tr><td colspan="5" style="text-align:center; padding: 40px;"><div class="spinner is-active" style="float:none; margin: 0 auto;"></div> Loading lists...</td></tr>');

        console.log('[GDC Email List] Loading table from:', config.listsEndpoint || config.root + 'em/v1/email-lists');
        // Fetch lists from API
        $.ajax({
            url: config.listsEndpoint || config.root + 'em/v1/email-lists',
            method: 'GET',
            beforeSend: function (xhr) {
                xhr.setRequestHeader('X-WP-Nonce', config.nonce || '');
            }
        })
            .done(function (response) {
                console.log('[GDC Email List] Table data received:', response);
                var lists = response && response.lists ? response.lists : (Array.isArray(response) ? response : []);

                if (!lists || lists.length === 0) {
                    $tbody.html('<tr><td colspan="5" style="text-align:center; padding: 40px; color: #64748b;">No lists found. Click "Add New List" to create one.</td></tr>');
                    return;
                }

                // Clear and populate table
                $tbody.empty();
                $.each(lists, function (i, list) {
                    var createdDate = list.created_at ? new Date(list.created_at).toLocaleDateString() : 'N/A';
                    var description = list.description
                        ? escapeHtml(list.description)
                        : '<span class="gdc-lists-muted">No description</span>';
                    var subscriberCount = parseInt(list.subscriber_count, 10) || 0;

                    var $row = $('<tr>').attr('data-search', ((list.name || '') + ' ' + (list.description || '')).toLowerCase());
                    $row.append('<td class="gdc-lists-name"><strong>' + escapeHtml(list.name) + '</strong></td>');
                    $row.append('<td class="gdc-lists-desc">' + description + '</td>');
                    $row.append('<td class="gdc-lists-count"><span class="gdc-lists-pill' + (subscriberCount ? '' : ' is-zero') + '">' + subscriberCount + '</span></td>');
                    $row.append('<td class="gdc-lists-date">' + escapeHtml(createdDate) + '</td>');

                    // Actions column
                    var $actions = $('<td class="gdc-lists-actions"></td>');
                    var $viewBtn = $('<button type="button" class="gdc-lists-btn gdc-list-view-btn">View</button>').data('listId', list.id);
                    var $deleteBtn = $('<button type="button" class="gdc-lists-btn gdc-lists-btn--danger gdc-list-delete-btn">Delete</button>')
                        .data('listId', list.id)
                        .data('listName', list.name);

                    $actions.append($viewBtn).append($deleteBtn);
                    $row.append($actions);

                    $tbody.append($row);
                });
            })
            .fail(function (xhr) {
                var msg = 'Failed to load lists.';
                if (xhr.responseJSON && xhr.responseJSON.message) {
                    msg = xhr.responseJSON.message;
                }
                $tbody.html('<tr><td colspan="5" style="text-align:center; padding: 40px; color: #ef4444;">' + escapeHtml(msg) + '</td></tr>');
            });
    }

    /**
     * Helper to escape HTML
     */
    function escapeHtml(text) {
        return $('<div/>').text(text).html();
    }

    /**
     * Delete list with confirmation
     */
    function deleteList(listId, listName) {
        if (!confirm('Are you sure you want to delete the list "' + listName + '"?\n\nThis will remove all subscriber associations with this list.')) {
            return;
        }

        $.ajax({
            url: (config.listsEndpoint || config.root + 'em/v1/email-lists') + '/' + listId,
            method: 'DELETE',
            beforeSend: function (xhr) {
                xhr.setRequestHeader('X-WP-Nonce', config.nonce || '');
            }
        })
            .done(function () {
                // Refresh table
                loadListsTable();
            })
            .fail(function (xhr) {
                var msg = 'Failed to delete list.';
                if (xhr.responseJSON && xhr.responseJSON.message) {
                    msg = xhr.responseJSON.message;
                }
                alert(msg);
            });
    }

    /**
     * View list details
     */
    function viewList(listId) {
        currentListId = listId;

        // Fetch list details
        $.ajax({
            url: (config.listsEndpoint || config.root + 'em/v1/email-lists') + '/' + listId,
            method: 'GET',
            beforeSend: function (xhr) {
                xhr.setRequestHeader('X-WP-Nonce', config.nonce || '');
            }
        })
            .done(function (response) {
                var list = response && response.list ? response.list : response;

                // Populate modal with list details (2026-11-26 redesign: header, stats, Overview / Automation / Subscribers)
                $('#gdc-view-list-title').text(list.name);
                $('#gdc-view-list-description').text(list.description || 'No description yet.').toggleClass('is-empty', !list.description);
                $('#gdc-view-list-count').text(parseInt(list.subscriber_count, 10) || 0);
                $('#gdc-view-list-created').text(list.created_at ? new Date(list.created_at.replace(' ', 'T')).toLocaleDateString() : '-');
                $('#gdc-view-list-auto-enroll').text('…');
                switchListTab('overview');

                // Show modal
                $('.gdc-email-view-list-modal').addClass('open').attr('aria-hidden', 'false');
                loadListRules(listId);

                // Load subscribers for this list
                loadListSubscribers(listId);
            })
            .fail(function (xhr) {
                var msg = 'Failed to load list details.';
                if (xhr.responseJSON && xhr.responseJSON.message) {
                    msg = xhr.responseJSON.message;
                }
                alert(msg);
            });
    }

    /**
     * Load subscribers for a list
     */
    function loadListSubscribers(listId) {
        var $tbody = $('#gdc-view-list-subscribers-table tbody');
        $tbody.html('<tr><td colspan="5" style="text-align:center; padding: 20px;"><div class="spinner is-active" style="float:none; margin: 0 auto;"></div> Loading subscribers...</td></tr>');

        $.ajax({
            url: (config.listsEndpoint || config.root + 'em/v1/email-lists') + '/' + listId + '/subscribers',
            method: 'GET',
            beforeSend: function (xhr) {
                xhr.setRequestHeader('X-WP-Nonce', config.nonce || '');
            }
        })
            .done(function (response) {
                var subscribers = response && response.subscribers ? response.subscribers : (Array.isArray(response) ? response : []);

                if (!subscribers || subscribers.length === 0) {
                    $tbody.html('<tr><td colspan="5" style="text-align:center; padding: 20px; color: #64748b;">No subscribers yet.</td></tr>');
                    return;
                }

                $tbody.empty();
                $.each(subscribers, function (i, sub) {
                    var $row = $('<tr>');
                    $row.append('<td>' + escapeHtml(sub.email) + '</td>');
                    $row.append('<td>' + escapeHtml(sub.first_name || '-') + '</td>');
                    $row.append('<td>' + escapeHtml(sub.last_name || '-') + '</td>');
                    $row.append('<td><span class="em-sk-status' + (sub.status === 'subscribed' ? ' is-on' : '') + '">' + escapeHtml(String(sub.status || '')) + '</span></td>');

                    var $removeBtn = $('<button class="button button-small button-link-delete gdc-remove-subscriber-btn">Remove</button>')
                        .data('subscriberId', sub.id)
                        .data('email', sub.email);
                    $row.append($('<td>').append($removeBtn));

                    $tbody.append($row);
                });
            })
            .fail(function () {
                $tbody.html('<tr><td colspan="5" style="text-align:center; padding: 20px; color: #ef4444;">Failed to load subscribers.</td></tr>');
            });
    }

    /**
     * Close view list modal
     */
    function closeViewListModal() {
        $('.gdc-email-view-list-modal').removeClass('open').attr('aria-hidden', 'true');
        currentListId = null;
    }

    /**
     * Create modal HTML
     */
    function createViewListModal() {
        var html = `
<div class="gdc-email-view-list-modal em-lv" aria-hidden="true">
  <div class="em-lv__box" role="dialog" aria-modal="true" aria-labelledby="gdc-view-list-title">
    <header class="em-lv__head">
      <div class="em-lv__titles">
        <span class="em-lv__eyebrow">Email list</span>
        <h3 id="gdc-view-list-title">List</h3>
        <p id="gdc-view-list-description" class="em-lv__desc"></p>
      </div>
      <button type="button" class="em-lv__x" data-action="close-view" aria-label="Close">&times;</button>
    </header>
    <div class="em-lv__stats">
      <div><span>Subscribers</span><strong id="gdc-view-list-count">0</strong></div>
      <div><span>Created</span><strong id="gdc-view-list-created">-</strong></div>
      <div><span>Automation</span><strong id="gdc-view-list-auto-enroll">-</strong></div>
      <div><span>Onboarding sequences</span><strong id="gdc-view-list-seqs">-</strong></div>
    </div>
    <nav class="em-lv__tabs gdc-list-tabs" role="tablist">
      <button type="button" class="gdc-list-tab active" data-tab="overview" role="tab">Overview</button>
      <button type="button" class="gdc-list-tab" data-tab="automation" role="tab">Automation</button>
      <button type="button" class="gdc-list-tab" data-tab="subscribers" role="tab">Subscribers</button>
    </nav>

    <div class="gdc-list-tab-content em-lv__pane" data-content="overview">
      <h4 class="em-lv__h">Enrolled by</h4>
      <p class="em-lv__sub">Applications, forms and chatflows that add people to this list, and its own automation.</p>
      <div class="em-lv__sources" id="em-lv-sources"><p class="em-lv__muted">Loading…</p></div>
      <h4 class="em-lv__h">Onboarding sequences it starts</h4>
      <div class="em-lv__sources" id="em-lv-seqs"><p class="em-lv__muted">Loading…</p></div>
    </div>

    <div class="gdc-list-tab-content em-lv__pane" data-content="automation" style="display:none">
      <label class="em-lv__switch"><input type="checkbox" id="em-lv-enabled"> <span><strong>Automation on</strong><small>Rules apply from when they are saved. When you add a member type, existing members with that type are enrolled immediately. Unsubscribed addresses stay unsubscribed.</small></span></label>
      <div class="em-lv__rules">
        <section class="em-lv__rule em-lv__rule--in">
          <h4>Add people automatically when they…</h4>
          <label class="em-lv__toggle" data-toggle="enroll.on_registration">
            <input type="checkbox" class="em-lv__toggle-cb" data-flag="enroll.on_registration">
            <span><strong>Register on the site</strong><small>Added to this list the moment anyone creates an account.</small></span>
          </label>
          <div class="em-lv__pick" data-pick="enroll.member_types" data-title="Get a member type"></div>
          <div class="em-lv__pick" data-pick="enroll.products" data-title="Buy a product or service"></div>
        </section>
        <section class="em-lv__rule em-lv__rule--out">
          <h4>Take people off when they…</h4>
          <label class="em-lv__toggle" data-toggle="unenroll.on_email_confirmed">
            <input type="checkbox" class="em-lv__toggle-cb" data-flag="unenroll.on_email_confirmed">
            <span><strong>Confirm their email address</strong><small>Removed from this list once their email is verified.</small></span>
          </label>
          <div class="em-lv__pick" data-pick="unenroll.lists" data-title="Join another list"></div>
          <div class="em-lv__pick" data-pick="unenroll.member_types" data-title="Change to a member type"></div>
          <div class="em-lv__pick" data-pick="unenroll.products" data-title="Buy a product or service"></div>
        </section>
      </div>
      <div class="em-lv__foot"><span class="em-lv__msg" id="em-lv-msg" aria-live="polite"></span><button type="button" class="em-lv__save" id="em-lv-save">Save automation</button></div>
    </div>

    <div class="gdc-list-tab-content em-lv__pane" data-content="subscribers" style="display: none;">
      <div class="em-lv__subbar">
        <input type="search" id="gdc-view-list-search-sub" placeholder="Search subscribers...">
        <button type="button" class="button button-primary" id="gdc-view-list-add-sub">+ Add Subscriber</button>
        <button type="button" class="button" id="gdc-view-list-upload-csv">Upload CSV</button>
      </div>
      <div id="gdc-view-list-subscribers-wrap">
        <table class="widefat striped" id="gdc-view-list-subscribers-table">
          <thead>
            <tr>
              <th>Email</th>
              <th>First Name</th>
              <th>Last Name</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
    </div>
  </div>
</div>
`;
        $('body').append(html);
    }

    /* ── Automation (rules) ───────────────────────────────────────────────── */
    var rulesState = null;
    function rulesUrl(listId) { return (config.listsEndpoint || config.root + 'em/v1/email-lists') + '/' + listId + '/rules'; }
    function switchListTab(tab) {
        $('.gdc-list-tab').removeClass('active').attr('aria-selected', 'false');
        $('.gdc-list-tab[data-tab="' + tab + '"]').addClass('active').attr('aria-selected', 'true');
        $('.gdc-list-tab-content').hide();
        $('.gdc-list-tab-content[data-content="' + tab + '"]').show();
    }
    function getPath(obj, path) { return path.split('.').reduce(function (o, k) { return o ? o[k] : undefined; }, obj); }
    function setPath(obj, path, v) { var ks = path.split('.'); var o = obj; ks.slice(0, -1).forEach(function (k) { o = o[k] = o[k] || {}; }); o[ks[ks.length - 1]] = v; }
    function optionsFor(path) {
        var o = (rulesState && rulesState.options) || {};
        if (/member_types$/.test(path)) return o.member_types || [];
        if (/products$/.test(path)) return o.products || [];
        if (/lists$/.test(path)) return o.lists || [];
        return [];
    }
    function renderPick($pick) {
        var path = $pick.data('pick'), opts = optionsFor(path), sel = (getPath(rulesState.rules, path) || []).map(String);
        var chosen = opts.filter(function (x) { return sel.indexOf(String(x.value)) > -1; });
        var html = '<div class="em-lv__pick-head"><strong>' + escapeHtml($pick.data('title')) + '</strong><span class="em-lv__pick-n">' + (chosen.length ? chosen.length + ' chosen' : 'None') + '</span></div>';
        html += '<div class="em-lv__chips">' + (chosen.length ? chosen.map(function (x) { return '<span class="em-lv__chip">' + escapeHtml(x.label) + '<button type="button" data-unpick="' + escapeHtml(String(x.value)) + '" aria-label="Remove">&times;</button></span>'; }).join('') : '') + '</div>';
        if (!opts.length) {
            html += '<p class="em-lv__muted">Nothing to choose from yet.</p>';
        } else {
            html += '<details class="em-lv__more"><summary>Choose…</summary><input type="search" class="em-lv__filter" placeholder="Search"><div class="em-lv__opts">'
                + opts.map(function (x) { return '<label data-q="' + escapeHtml((x.label + ' ' + (x.meta || '')).toLowerCase()) + '"><input type="checkbox" value="' + escapeHtml(String(x.value)) + '"' + (sel.indexOf(String(x.value)) > -1 ? ' checked' : '') + '> <span>' + escapeHtml(x.label) + (x.meta ? ' <small>' + escapeHtml(x.meta) + '</small>' : '') + '</span></label>'; }).join('')
                + '</div></details>';
        }
        var wasOpen = $pick.find('details').prop('open');
        $pick.html(html);
        if (wasOpen) $pick.find('details').prop('open', true);
    }
    function renderRules() {
        $('#em-lv-enabled').prop('checked', !!rulesState.rules.enabled);
        // Render boolean toggles
        $('.em-lv__toggle-cb').each(function () {
            var flag = $(this).data('flag');
            $(this).prop('checked', !!getPath(rulesState.rules, flag));
        });
        $('.em-lv__pick').each(function () { renderPick($(this)); });
        var r = rulesState.rules, n = r.enroll.member_types.length + r.enroll.products.length + (r.enroll.on_registration ? 1 : 0) + r.unenroll.lists.length + r.unenroll.member_types.length + r.unenroll.products.length + (r.unenroll.on_email_confirmed ? 1 : 0);
        $('#gdc-view-list-auto-enroll').text(r.enabled ? (n ? 'On · ' + n + ' rule' + (n === 1 ? '' : 's') : 'On · no rules') : 'Off');
        var src = rulesState.sources || [];
        $('#em-lv-sources').html(src.length ? src.map(function (x) { return '<div class="em-lv__src"><span class="em-lv__tag">' + escapeHtml(x.type) + '</span><strong>' + escapeHtml(x.title) + '</strong><small>' + escapeHtml(x.note || '') + (x.status && x.status !== 'publish' ? ' · ' + escapeHtml(x.status) : '') + '</small></div>'; }).join('') : '<p class="em-lv__muted">Nothing adds people to this list automatically yet.</p>');
        var seqs = rulesState.sequences || [];
        $('#gdc-view-list-seqs').text(seqs.length);
        $('#em-lv-seqs').html(seqs.length ? seqs.map(function (x) { return '<div class="em-lv__src"><span class="em-lv__tag ' + (x.on ? 'is-on' : '') + '">' + (x.on ? 'On' : 'Off') + '</span><strong>' + escapeHtml(x.title) + '</strong></div>'; }).join('') : '<p class="em-lv__muted">No onboarding sequence is attached to this list.</p>');
    }
    function loadListRules(listId) {
        rulesState = null;
        $('#em-lv-msg').text('');
        $.ajax({ url: rulesUrl(listId), method: 'GET', beforeSend: function (xhr) { xhr.setRequestHeader('X-WP-Nonce', config.nonce || ''); } })
            .done(function (res) { if (!res || !res.rules) return; rulesState = res; renderRules(); })
            .fail(function () { $('#em-lv-sources, #em-lv-seqs').html('<p class="em-lv__muted">Could not load.</p>'); });
    }
    /**
     * Bind event handlers
     */
    function bindEvents() {
        // View list button
        // Client-side filter for the "Search subscriber lists" box.
        $(document).on('input', '#gdc-email-lists-search', function () {
            var q = $.trim($(this).val()).toLowerCase();
            $('#gdc-email-lists-table tbody tr[data-search]').each(function () {
                $(this).toggle(!q || $(this).attr('data-search').indexOf(q) !== -1);
            });
        });

        $(document).on('click', '.gdc-list-view-btn', function () {
            var listId = $(this).data('listId');
            viewList(listId);
        });

        // Delete list button
        $(document).on('click', '.gdc-list-delete-btn', function () {
            var listId = $(this).data('listId');
            var listName = $(this).data('listName');
            deleteList(listId, listName);
        });

        // Close view modal
        $(document).on('click', '[data-action="close-view"]', closeViewListModal);
        $(document).on('click', '.gdc-email-view-list-modal', function (e) {
            if (e.target === e.currentTarget) {
                closeViewListModal();
            }
        });

        // Engagement subtab switching (Lists, Onboarding Emails, Newsletters)
        // Scoped to the clicked button's own tab: page-wide, a click on Forms › Submissions also hid Chatflows › Flows
        // and every Support panel, which have no visible sub-tab button to bring them back.
        $(document).on('click', '.gdc-subtab', function () {
            var subtab = $(this).data('subtab');
            var $scope = $(this).closest('.gdc-sub-tabpanel');
            if (!$scope.length) { $scope = $(document); }

            // Update subtab buttons
            $scope.find('.gdc-subtab').removeClass('active').css({
                'border-bottom': '2px solid transparent',
                'color': '#64748b',
                'font-weight': '500'
            });
            $(this).addClass('active').css({
                'border-bottom': '2px solid #6366f1',
                'color': '#6366f1',
                'font-weight': '600'
            });

            // Show corresponding content
            $scope.find('.gdc-subtab-panel').attr('hidden', true).hide();
            $scope.find('.gdc-subtab-panel[data-subpanel="' + subtab + '"]').removeAttr('hidden').show();
        });

        // Tab switching within list view modal
        $(document).on('click', '.gdc-list-tab', function () { switchListTab($(this).data('tab')); });

        // Automation: pick / unpick, filter, on/off, save
        $(document).on('change', '.em-lv__opts input[type="checkbox"]', function () {
            if (!rulesState) return;
            var $pick = $(this).closest('.em-lv__pick'), path = $pick.data('pick');
            var vals = $pick.find('.em-lv__opts input:checked').map(function () { return /lists$|products$/.test(path) ? parseInt(this.value, 10) : this.value; }).get();
            setPath(rulesState.rules, path, vals);
            renderPick($pick);
        });
        $(document).on('click', '[data-unpick]', function () {
            if (!rulesState) return;
            var $pick = $(this).closest('.em-lv__pick'), path = $pick.data('pick'), v = String($(this).data('unpick'));
            setPath(rulesState.rules, path, (getPath(rulesState.rules, path) || []).filter(function (x) { return String(x) !== v; }));
            renderPick($pick);
        });
        $(document).on('input', '.em-lv__filter', function () {
            var q = $.trim($(this).val()).toLowerCase();
            $(this).siblings('.em-lv__opts').find('label').each(function () { $(this).toggle(!q || $(this).attr('data-q').indexOf(q) > -1); });
        });
        $(document).on('change', '#em-lv-enabled', function () { if (rulesState) rulesState.rules.enabled = this.checked; });
        // Boolean flag toggles (on_registration, on_email_confirmed)
        $(document).on('change', '.em-lv__toggle-cb', function () {
            if (!rulesState) return;
            var flag = $(this).data('flag');
            setPath(rulesState.rules, flag, this.checked);
        });
        $(document).on('click', '#em-lv-save', function () {
            if (!rulesState || !currentListId) return;
            var $b = $(this).prop('disabled', true), $m = $('#em-lv-msg').text('Saving…').removeClass('is-error');
            $.ajax({ url: rulesUrl(currentListId), method: 'POST', contentType: 'application/json', data: JSON.stringify(rulesState.rules),
                beforeSend: function (xhr) { xhr.setRequestHeader('X-WP-Nonce', config.nonce || ''); } })
                .done(function (res) { if (res && res.rules) { rulesState.rules = res.rules; renderRules(); } $m.text('Saved.'); })
                .fail(function () { $m.text('Could not save. Please try again.').addClass('is-error'); })
                .always(function () { $b.prop('disabled', false); });
        });
        $(document).on('keydown', function (e) { if (e.key === 'Escape' && $('.gdc-email-view-list-modal').hasClass('open')) closeViewListModal(); });

        // Add subscriber button
        $(document).on('click', '#gdc-view-list-add-sub', function () {
            if ($('#gdc-add-subscriber-form').length) {
                $('#gdc-add-subscriber-form').slideToggle();
                return;
            }
            var $form = $(`<div id="gdc-add-subscriber-form" style="background:#f8fafc;padding:15px;border-radius:6px;margin-bottom:15px;border:1px solid #e2e8f0"><h4 style="margin:0 0 10px 0">Add New Subscriber</h4><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px"><input type="email" id="gdc-new-sub-email" placeholder="Email *" required style="padding:8px"><input type="text" id="gdc-new-sub-fname" placeholder="First Name" style="padding:8px"><input type="text" id="gdc-new-sub-lname" placeholder="Last Name" style="padding:8px"></div><div style="display:flex;gap:10px"><button type="button" class="button button-primary" id="gdc-submit-new-sub">Add</button><button type="button" class="button" id="gdc-cancel-new-sub">Cancel</button><span id="gdc-add-sub-status" style="margin-left:10px;display:none"></span></div></div>`);
            $('#gdc-view-list-subscribers-wrap').before($form);
        });

        $(document).on('click', '#gdc-cancel-new-sub', function () {
            $('#gdc-add-subscriber-form').slideUp(function () { $(this).remove(); });
        });

        $(document).on('click', '#gdc-submit-new-sub', function () {
            var email = $('#gdc-new-sub-email').val().trim();
            var $status = $('#gdc-add-sub-status'), $btn = $(this);
            if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $status.text('Valid email required').css('color', '#ef4444').show(); return; }
            $btn.prop('disabled', true).text('Adding...'); $status.text('Adding...').css('color', '#22d3ee').show();
            $.ajax({
                url: config.subscribersEndpoint || config.root + 'em/v1/email-subscribers',
                method: 'POST',
                contentType: 'application/json',
                beforeSend: function (xhr) { xhr.setRequestHeader('X-WP-Nonce', config.nonce || ''); },
                data: JSON.stringify({
                    email: email,
                    first_name: $('#gdc-new-sub-fname').val().trim(),
                    last_name: $('#gdc-new-sub-lname').val().trim(),
                    status: 'subscribed'
                })
            })
                .done(function (sub) {
                    $.ajax({
                        url: (config.listsEndpoint || config.root + 'em/v1/email-lists') + '/' + currentListId + '/subscribers',
                        method: 'POST',
                        contentType: 'application/json',
                        beforeSend: function (xhr) { xhr.setRequestHeader('X-WP-Nonce', config.nonce || ''); },
                        data: JSON.stringify({ subscriber_id: sub.id })
                    })
                        .done(function () {
                            $status.text('Added!').css('color', '#22c55e').show(); $('#gdc-new-sub-email,#gdc-new-sub-fname,#gdc-new-sub-lname').val('');
                            setTimeout(function () { loadListSubscribers(currentListId); loadListsTable(); $('#gdc-add-subscriber-form').slideUp(function () { $('#gdc-add-subscriber-form').remove(); }); }, 1000);
                        })
                        .fail(function (xhr) {
                            var errorMsg = (xhr.responseJSON && xhr.responseJSON.message) ? xhr.responseJSON.message : 'Failed';
                            $status.text(errorMsg).css('color', '#ef4444').show(); $btn.prop('disabled', false).text('Add');
                        });
                })
                .fail(function (xhr) {
                    var errorMsg = (xhr.responseJSON && xhr.responseJSON.message) ? xhr.responseJSON.message : 'Failed';
                    $status.text(errorMsg).css('color', '#ef4444').show(); $btn.prop('disabled', false).text('Add');
                });
        });

        // Upload CSV button
        $(document).on('click', '#gdc-view-list-upload-csv', function () {
            var $fileInput = $('<input type="file" accept=".csv" style="display:none;">');
            $fileInput.on('change', function (e) {
                var file = e.target.files[0];
                if (!file || !file.name.endsWith('.csv')) { alert('Please select a CSV file.'); return; }
                var $status = $('<div id="gdc-csv-upload-status" style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:white;padding:30px;border-radius:8px;box-shadow:0 4px 6px rgba(0,0,0,0.1);z-index:10000;text-align:center;"><div class="spinner is-active" style="float:none;margin:0 auto 15px;"></div><p style="margin:0;font-weight:600;color:#6366f1;">Uploading and processing CSV...</p></div>');
                $('body').append($status);
                var reader = new FileReader();
                reader.onload = function (event) {
                    var lines = event.target.result.split('\n').filter(function (l) { return l.trim(); });
                    if (lines.length < 2) { $status.remove(); alert('CSV must contain header + data rows.'); return; }
                    var headers = lines[0].toLowerCase().split(',').map(function (h) { return h.trim(); });
                    var emailIdx = headers.findIndex(function (h) { return h.includes('email'); });
                    var fnameIdx = headers.findIndex(function (h) { return h.includes('first'); });
                    var lnameIdx = headers.findIndex(function (h) { return h.includes('last'); });
                    if (emailIdx === -1) { $status.remove(); alert('CSV must contain an "email" column.'); return; }
                    var subscribers = [];
                    for (var i = 1; i < lines.length; i++) {
                        var cols = lines[i].split(',').map(function (c) { return c.trim().replace(/^"|"$/g, ''); });
                        var email = cols[emailIdx];
                        if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                            subscribers.push({ email: email, first_name: fnameIdx !== -1 ? cols[fnameIdx] : '', last_name: lnameIdx !== -1 ? cols[lnameIdx] : '' });
                        }
                    }
                    if (subscribers.length === 0) { $status.remove(); alert('No valid emails found.'); return; }
                    $status.find('p').text('Adding ' + subscribers.length + ' subscribers...');
                    $.ajax({
                        url: (config.listsEndpoint || config.root + 'em/v1/email-lists') + '/' + currentListId + '/subscribers/import',
                        method: 'POST',
                        contentType: 'application/json',
                        beforeSend: function (xhr) { xhr.setRequestHeader('X-WP-Nonce', config.nonce || ''); },
                        data: JSON.stringify({ subscribers: subscribers })
                    })
                        .done(function (result) {
                            $status.find('.spinner').removeClass('is-active');
                            $status.find('p').html('<span style="color:#22c55e">✓ Imported ' + (result.added || subscribers.length) + '!</span>');
                            setTimeout(function () { $status.remove(); loadListSubscribers(currentListId); loadListsTable(); }, 2000);
                        })
                        .fail(function (xhr) {
                            $status.find('.spinner').removeClass('is-active');
                            var errorMsg = (xhr.responseJSON && xhr.responseJSON.message) ? xhr.responseJSON.message : 'Import failed';
                            $status.find('p').html('<span style="color:#ef4444">✗ ' + errorMsg + '</span><br><button class="button" onclick="$(\'#gdc-csv-upload-status\').remove()" style="margin-top:10px">Close</button>');
                        });
                };
                reader.readAsText(file);
            });
            $fileInput.click();
        });

        // Remove subscriber button
        $(document).on('click', '.gdc-remove-subscriber-btn', function () {
            var subscriberId = $(this).data('subscriberId'), email = $(this).data('email');
            if (!confirm('Remove "' + email + '" from this list?')) return;
            $.ajax({
                url: (config.listsEndpoint || config.root + 'em/v1/email-lists') + '/' + currentListId + '/subscribers/' + subscriberId,
                method: 'DELETE',
                beforeSend: function (xhr) { xhr.setRequestHeader('X-WP-Nonce', config.nonce || ''); }
            })
                .done(function () { loadListSubscribers(currentListId); loadListsTable(); })
                .fail(function (xhr) {
                    var errorMsg = (xhr.responseJSON && xhr.responseJSON.message) ? xhr.responseJSON.message : 'Failed to remove subscriber.';
                    alert(errorMsg);
                });
        });
    }

    /**
     * Initialize
     */
    function init() {
        createViewListModal();
        bindEvents();
        loadListsTable();
    }

    // Expose globally for external refresh
    window.gdcRefreshListsTable = loadListsTable;

    // Initialize on DOM ready
    $(document).ready(function () {
        // Only init on email page with lists table
        if ($('#gdc-email-lists-table').length) {
            init();
        }
    });

})(jQuery);
