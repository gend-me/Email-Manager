<?php
/**
 * Talk Flows › Email › Campaigns (owner 2026-12-08).
 *
 * A campaign gathers, under one name, the sequences and the single emails of one piece of marketing:
 * - Sequences work exactly as on Onboarding Emails (lists, days, on/off). A sequence with a campaign_id is shown in its
 *   campaign instead of on that tab, and can be moved back.
 * - Single emails (timed email kind 'campaign') are sent by another plugin when something happens, found by their code
 *   key (for example gend_offer/c_started). Their copy and on/off switch live here; the plugin decides when they go out
 *   and what fills their {words}. They sit in the campaign's groups, and a group may have one switch for all of them.
 *
 * A campaign can ask for a capability beyond manage_options ('cap', set by the plugin that registers it): the gend.me
 * free build campaign needs manage_network. That check covers its sequences and emails in every route that changes them.
 */

defined('ABSPATH') || exit;

define('EM_CAMPAIGNS_OPTION', 'em_campaigns');

/**
 * Every campaign, in the order they were created.
 *
 * @return array Each: id, name, label, description, cap, groups [{id, name, note, status ('' = no switch|active|draft)}].
 */
function em_campaigns()
{
    $all = get_option(EM_CAMPAIGNS_OPTION, array());
    return is_array($all) ? array_values(array_filter($all, 'is_array')) : array();
}

/**
 * One campaign.
 *
 * @param string $id Id.
 * @return array|null
 */
function em_campaign($id)
{
    $id = (string) $id;
    if ($id === '') {
        return null;
    }
    foreach (em_campaigns() as $c) {
        if ($c['id'] === $id) {
            return $c;
        }
    }
    return null;
}

/**
 * May the current user change this campaign, its sequences and its emails?
 *
 * @param array|string $c Campaign or its id.
 * @return bool
 */
function em_campaign_can($c)
{
    if (!is_array($c)) {
        $c = em_campaign((string) $c);
    }
    if (!is_array($c)) {
        return false;
    }
    $cap = !empty($c['cap']) ? (string) $c['cap'] : 'manage_options';
    return current_user_can('manage_options') && current_user_can($cap);
}

/** May the current user change this sequence? Only a sequence in a campaign they cannot change is refused. */
function em_campaign_seq_can($seq)
{
    $cid = is_array($seq) ? (string) ($seq['campaign_id'] ?? '') : '';
    return $cid === '' || !em_campaign($cid) || em_campaign_can($cid);
}

/** May the current user change this timed email (a campaign email, or an email in a campaign's sequence)? */
function em_campaign_timed_can($email)
{
    if (!is_array($email)) {
        return true;
    }
    $kind = (string) ($email['kind'] ?? '');
    if ($kind === 'campaign') {
        return em_campaign_can((string) ($email['campaign_id'] ?? ''));
    }
    if ($kind === 'onboarding' && !empty($email['sequence_id'])) {
        return em_campaign_seq_can(em_sequence((string) $email['sequence_id']));
    }
    return true;
}

/** The refusal the routes give. */
function em_campaign_forbidden()
{
    return new WP_Error('forbidden', __('Only a network administrator can change this campaign.', 'email-manager'), array('status' => 403));
}

/**
 * Create or change a campaign. Only the fields given change.
 *
 * From the page ($code false): name, description, and one group's switch (group + group_status).
 * From the plugin that owns it ($code true), also: a fixed id, label (the small label at the top of its emails), cap
 * and groups [{id, name, note, switch, status}]. A group keeps its switch position when the plugin registers it again.
 *
 * @param array $data Fields.
 * @param bool  $code Called by code, not the page.
 * @return array|WP_Error The saved campaign.
 */
function em_campaign_save($data, $code = false)
{
    $all = em_campaigns();
    $id  = isset($data['id']) ? sanitize_key($data['id']) : '';
    $now = current_time('mysql', true);
    $c   = null;
    $at  = count($all);
    foreach ($all as $i => $x) {
        if ($id !== '' && $x['id'] === $id) {
            $c  = $x;
            $at = $i;
            break;
        }
    }
    if ($c === null) {
        if ($id !== '' && !$code) {
            return new WP_Error('not_found', __('No such campaign.', 'email-manager'), array('status' => 404));
        }
        $c = array(
            'id' => $id !== '' ? $id : uniqid('cmp_'), 'name' => '', 'label' => '', 'description' => '', 'cap' => '',
            'groups' => array(), 'created_at' => $now,
        );
    } elseif (!$code && !em_campaign_can($c)) {
        return em_campaign_forbidden();
    }
    if (isset($data['name'])) {
        $c['name'] = mb_substr(sanitize_text_field($data['name']), 0, 120);
    }
    if ($c['name'] === '') {
        $c['name'] = __('New campaign', 'email-manager');
    }
    if (isset($data['description'])) {
        $c['description'] = mb_substr(sanitize_textarea_field($data['description']), 0, 600);
    }
    if ($code) {
        if (isset($data['label'])) {
            $c['label'] = mb_substr(sanitize_text_field($data['label']), 0, 40);
        }
        if (isset($data['cap'])) {
            $c['cap'] = sanitize_key($data['cap']);
        }
        if (isset($data['groups'])) {
            $old = array();
            foreach ((array) $c['groups'] as $g) {
                $old[$g['id']] = $g;
            }
            $groups = array();
            foreach ((array) $data['groups'] as $g) {
                $gid = sanitize_key($g['id'] ?? '');
                if ($gid === '') {
                    continue;
                }
                $status = '';
                if (!empty($g['switch'])) {
                    $status = !empty($old[$gid]['status']) ? $old[$gid]['status'] : ((($g['status'] ?? '') === 'active') ? 'active' : 'draft');
                }
                $groups[] = array(
                    'id'     => $gid,
                    'name'   => mb_substr(sanitize_text_field($g['name'] ?? ''), 0, 120),
                    'note'   => mb_substr(sanitize_text_field($g['note'] ?? ''), 0, 400),
                    'status' => $status,
                );
            }
            $c['groups'] = $groups;
        }
    }
    $switched = null;
    if (isset($data['group'], $data['group_status'])) {
        $gid = sanitize_key($data['group']);
        foreach ($c['groups'] as $i => $g) {
            if ($g['id'] === $gid && $g['status'] !== '') {
                $c['groups'][$i]['status'] = $data['group_status'] === 'active' ? 'active' : 'draft';
                $switched = array($gid, $c['groups'][$i]['status']);
            }
        }
        if ($switched === null) {
            return new WP_Error('no_group', __('That group has no on/off switch.', 'email-manager'), array('status' => 400));
        }
    }
    $c['updated_at'] = $now;
    $all[$at] = $c;
    update_option(EM_CAMPAIGNS_OPTION, array_values($all), false);
    if ($switched) {
        /** A group was switched on or off: the plugin that sends its emails may keep its own setting in step. */
        do_action('em_campaign_group_switched', $c['id'], $switched[0], $switched[1]);
    }
    return $c;
}

/**
 * A group's switch: active, draft, or '' when the group has none (or does not exist).
 *
 * @param string $cid Campaign id.
 * @param string $gid Group id.
 * @return string
 */
function em_campaign_group_status($cid, $gid)
{
    $c = em_campaign($cid);
    foreach ($c ? (array) $c['groups'] : array() as $g) {
        if ($g['id'] === $gid) {
            return (string) $g['status'];
        }
    }
    return '';
}

/**
 * Remove a campaign. Its sequences go back to Onboarding Emails unchanged. A campaign with emails another plugin sends
 * cannot be removed: the plugin would put them back.
 *
 * @param string $id Id.
 * @return true|WP_Error
 */
function em_campaign_delete($id)
{
    $c = em_campaign($id);
    if (!$c) {
        return new WP_Error('not_found', __('No such campaign.', 'email-manager'), array('status' => 404));
    }
    if (!em_campaign_can($c)) {
        return em_campaign_forbidden();
    }
    if (em_campaign_emails($id)) {
        return new WP_Error('in_use', __('Another plugin sends emails from this campaign, so it stays. Switch its emails off instead.', 'email-manager'), array('status' => 400));
    }
    $seqs    = em_sequences();
    $changed = false;
    foreach ($seqs as $i => $s) {
        if (($s['campaign_id'] ?? '') === $id) {
            $seqs[$i]['campaign_id'] = '';
            $changed = true;
        }
    }
    if ($changed) {
        update_option(EM_SEQUENCES_OPTION, array_values($seqs), false);
    }
    update_option(EM_CAMPAIGNS_OPTION, array_values(array_filter(em_campaigns(), function ($x) use ($id) {
        return $x['id'] !== $id;
    })), false);
    do_action('em_campaign_deleted', $id);
    return true;
}

/**
 * A campaign's sequences, oldest first.
 *
 * @param string $cid Campaign id.
 * @return array
 */
function em_campaign_sequences($cid)
{
    return array_values(array_filter(em_sequences(), function ($s) use ($cid) {
        return ($s['campaign_id'] ?? '') === $cid;
    }));
}

/**
 * A campaign's single emails, in their order.
 *
 * @param string $cid Campaign id.
 * @return array
 */
function em_campaign_emails($cid)
{
    $out = array_values(array_filter(em_timed_emails('campaign'), function ($e) use ($cid) {
        return ($e['campaign_id'] ?? '') === $cid;
    }));
    usort($out, function ($a, $b) {
        return (int) ($a['order'] ?? 0) - (int) ($b['order'] ?? 0);
    });
    return $out;
}

/**
 * The single email with this code key.
 *
 * @param string $key Key, e.g. gend_offer/c_started.
 * @return array|null
 */
function em_campaign_email_by_key($key)
{
    foreach (em_timed_emails('campaign') as $e) {
        if (($e['key'] ?? '') === $key) {
            return $e;
        }
    }
    return null;
}

/**
 * For the plugin that sends it: adds a single email to a campaign the first time, with its copy and on/off position. Later
 * calls change only what the plugin owns: its campaign and group, its order, when it is sent, who gets it, the {words}
 * it fills in and whether it can be switched off. The copy and the switch are Talk Flows' from then on.
 *
 * @param string $key Code key (a-z, 0-9, _ / -).
 * @param array  $f   campaign_id (required), group, order, when, to, tokens[], required; the first time also label,
 *                    subject, preheader, html, status (active|draft).
 * @return array|WP_Error The email.
 */
function em_campaign_email_put($key, array $f)
{
    em_sequences(); // The one-time sequence migration rewrites em_timed_emails: let it run first.
    $key = preg_replace('#[^a-z0-9_/-]#', '', strtolower((string) $key));
    $cid = sanitize_key($f['campaign_id'] ?? '');
    if ($key === '' || !em_campaign($cid)) {
        return new WP_Error('bad_email', __('A campaign email needs a key and a campaign.', 'email-manager'));
    }
    $emails = em_timed_emails();
    $now    = current_time('mysql', true);
    $e      = null;
    $at     = count($emails);
    foreach ($emails as $i => $x) {
        if (($x['kind'] ?? '') === 'campaign' && ($x['key'] ?? '') === $key) {
            $e  = $x;
            $at = $i;
            break;
        }
    }
    if ($e === null) {
        $e = array(
            'id' => uniqid('cme_'), 'kind' => 'campaign', 'key' => $key, 'label' => '', 'subject' => '', 'preheader' => '',
            'html' => '', 'status' => 'draft', 'days' => 0, 'activated_at' => '', 'sent_at' => '', 'created_at' => $now,
        );
        foreach (array('label', 'subject', 'preheader') as $field) {
            if (isset($f[$field])) {
                $e[$field] = sanitize_text_field($f[$field]);
            }
        }
        if (isset($f['html'])) {
            $e['html'] = wp_kses_post($f['html']);
        }
        if (($f['status'] ?? '') === 'active') {
            $e['status']       = 'active';
            $e['activated_at'] = $now;
        }
    }
    $e['campaign_id'] = $cid;
    if (isset($f['group'])) {
        $e['group'] = sanitize_key($f['group']);
    }
    if (isset($f['order'])) {
        $e['order'] = (int) $f['order'];
    }
    if (isset($f['when'])) {
        $e['when'] = mb_substr(sanitize_text_field($f['when']), 0, 300);
    }
    if (isset($f['to'])) {
        $e['to'] = mb_substr(sanitize_text_field($f['to']), 0, 80);
    }
    if (isset($f['tokens'])) {
        $e['tokens'] = array_values(array_unique(array_filter(array_map('sanitize_key', (array) $f['tokens']))));
    }
    if (isset($f['required'])) {
        $e['required'] = $f['required'] ? 1 : 0;
    }
    if (!empty($e['required'])) {
        $e['status'] = 'active';
    }
    if ($e['label'] === '') {
        $e['label'] = __('Campaign email', 'email-manager');
    }
    $e['updated_at'] = $now;
    $emails[$at] = $e;
    update_option(EM_TIMED_EMAILS_OPTION, array_values($emails), false);
    return $e;
}

// ─── REST ────────────────────────────────────────────────────────────────────

add_action('rest_api_init', function () {
    register_rest_route('em/v1', '/campaigns', array(
        array(
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => function () {
                $out = array();
                foreach (em_campaigns() as $c) {
                    if (!em_campaign_can($c)) {
                        continue;
                    }
                    $c['sequences'] = em_campaign_sequences($c['id']);
                    $c['emails']    = em_campaign_emails($c['id']);
                    $out[] = $c;
                }
                return array('success' => true, 'campaigns' => $out);
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => function (WP_REST_Request $request) {
                $params = (array) $request->get_json_params();
                $c = em_campaign_save(array_intersect_key($params, array_flip(array('id', 'name', 'description', 'group', 'group_status'))));
                return is_wp_error($c) ? $c : array('success' => true, 'campaign' => $c);
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));
    register_rest_route('em/v1', '/campaigns/(?P<id>[a-z0-9_]+)', array(
        array(
            'methods'             => WP_REST_Server::DELETABLE,
            'callback'            => function (WP_REST_Request $request) {
                $res = em_campaign_delete(sanitize_key($request['id']));
                return is_wp_error($res) ? $res : array('success' => true);
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));
});

// ─── The Campaigns tab ───────────────────────────────────────────────────────

/**
 * Talk Flows › Email › Campaigns: a card per campaign; inside it, its sequences (the Onboarding Emails cards) and its
 * groups of single emails, each opening like a sequence.
 */
function em_render_campaigns()
{
    $all = array_values(array_filter(em_campaigns(), 'em_campaign_can'));

    echo '<form class="em-cmp-new" hidden>';
    echo '<label><span>' . esc_html__('Campaign name', 'email-manager') . '</span><input type="text" class="em-cmp-new-name" required maxlength="120" placeholder="' . esc_attr__('e.g. Spring launch', 'email-manager') . '"></label>';
    echo '<div class="em-cmp-new__actions"><button type="submit" class="button button-primary">' . esc_html__('Create campaign', 'email-manager') . '</button> <button type="button" class="button em-cmp-new-cancel">' . esc_html__('Cancel', 'email-manager') . '</button></div>';
    echo '</form>';

    if (!$all) {
        echo '<p class="em-seq-empty">' . esc_html__('No campaigns yet. Add one, then add its sequences or move a sequence into it from Onboarding Emails.', 'email-manager') . '</p>';
        return;
    }

    // Results of the single emails come from the plugin that sends them (Talk Flows does not log those sends).
    $singles = em_timed_emails('campaign');
    $stats   = (array) apply_filters('em_campaign_email_stats', array(), $singles);
    $blank   = array('sent' => 0, 'skipped' => 0, 'failed' => 0, 'people' => 0, 'last' => '');
    $stat    = function ($n, $label) {
        return '<span class="em-seq__stat"><b>' . esc_html($n) . '</b><small>' . esc_html($label) . '</small></span>';
    };
    $tracked = array();
    foreach (em_timed_emails('onboarding') as $e) {
        $tracked[] = $e['id'];
    }
    $seq_stats = em_timed_email_stats($tracked);

    foreach ($all as $c) {
        $seqs   = em_campaign_sequences($c['id']);
        $emails = em_campaign_emails($c['id']);

        // The campaign's totals: its sequences' sends (Talk Flows' log) and its single emails' (the plugin's).
        $n_emails = count($emails);
        $sent     = 0;
        $skipped  = 0;
        $last     = '';
        $on       = 0;
        foreach ($seqs as $s) {
            if ($s['status'] === 'active') {
                $on++;
            }
            foreach (em_sequence_emails($s['id']) as $e) {
                $n_emails++;
                $st       = $seq_stats[$e['id']] ?? $blank;
                $sent    += (int) $st['sent'];
                $skipped += (int) $st['skipped'];
                $last     = max($last, (string) $st['last']);
            }
        }
        foreach ($emails as $e) {
            $st       = array_merge($blank, (array) ($stats[$e['id']] ?? array()));
            $sent    += (int) $st['sent'];
            $skipped += (int) $st['skipped'] + (int) $st['failed'];
            $last     = max($last, (string) $st['last']);
        }
        foreach ((array) $c['groups'] as $g) {
            if ($g['status'] === 'active') {
                $on++;
            }
        }
        $body_id = 'em-cmp-body-' . $c['id'];
        $parts   = array(
            sprintf(_n('%d sequence', '%d sequences', count($seqs), 'email-manager'), count($seqs)),
            sprintf(_n('%d email', '%d emails', $n_emails, 'email-manager'), $n_emails),
        );
        $parts = array_merge($parts, em_campaign_extra_stats($c));

        echo '<section class="em-cmp" data-cmp-id="' . esc_attr($c['id']) . '">';
        echo '<button type="button" class="em-cmp__bar" aria-expanded="false" aria-controls="' . esc_attr($body_id) . '">';
        echo '<span class="em-cmp__chev" aria-hidden="true"></span>';
        echo '<span class="em-cmp__headline"><span class="em-cmp__kicker">' . esc_html__('Campaign', 'email-manager') . '</span><strong>' . esc_html($c['name']) . '</strong><small>' . esc_html(implode(' · ', $parts)) . '</small></span>';
        echo '<span class="gdc-list-pill is-' . ($on ? 'active' : 'draft') . '">' . esc_html($on ? sprintf(__('%d on', 'email-manager'), $on) : __('Off', 'email-manager')) . '</span>';
        echo '<span class="em-cmp__stats">' . $stat(number_format_i18n(count($seqs)), _n('sequence', 'sequences', count($seqs), 'email-manager')) . $stat(number_format_i18n($n_emails), _n('email', 'emails', $n_emails, 'email-manager')) . $stat(number_format_i18n($sent), __('sent', 'email-manager')) . $stat(number_format_i18n($skipped), __('not sent', 'email-manager')) . $stat($last !== '' ? mysql2date('M j', $last) : '-', __('last sent', 'email-manager')) . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in $stat
        echo '</button>';

        echo '<div class="em-cmp__body" id="' . esc_attr($body_id) . '"><div class="em-cmp__inner">';
        echo '<div class="em-cmp__head">';
        echo '<div class="em-cmp__title"><input type="text" class="em-cmp-name" maxlength="120" value="' . esc_attr($c['name']) . '" aria-label="' . esc_attr__('Campaign name', 'email-manager') . '"></div>';
        echo '<form class="em-cmp-addseq"><input type="text" class="em-cmp-addseq-name" maxlength="120" required placeholder="' . esc_attr__('New sequence name', 'email-manager') . '" aria-label="' . esc_attr__('New sequence name', 'email-manager') . '"><button type="submit" class="button">' . esc_html__('+ Add sequence', 'email-manager') . '</button></form>';
        if (!$emails) {
            echo '<button type="button" class="button button-small button-link-delete em-seq-delete em-cmp-delete">' . esc_html__('Delete campaign', 'email-manager') . '</button>';
        }
        echo '</div>';
        if ($c['description'] !== '') {
            echo '<p class="em-seq__note">' . esc_html($c['description']) . '</p>';
        }
        // 2026-12-23: the campaign's own automation (who joins, when, the letter, replies).
        if (function_exists('em_campaign_auto_render')) {
            em_campaign_auto_render($c);
        }

        echo '<div class="em-cmp__list">';
        if ($seqs) {
            echo '<p class="em-cmp__sub">' . esc_html__('Sequences', 'email-manager') . '</p>';
            em_render_sequences($c['id']);
        }

        // Single emails, by group; an email in a group the campaign no longer has is listed last.
        $groups = (array) $c['groups'];
        $known  = wp_list_pluck($groups, 'id');
        $other  = array_filter($emails, function ($e) use ($known) {
            return !in_array((string) ($e['group'] ?? ''), $known, true);
        });
        if ($other) {
            $groups[] = array('id' => '', 'name' => __('Other emails', 'email-manager'), 'note' => '', 'status' => '');
        }
        $shown = false;
        foreach ($groups as $g) {
            $mine = array_values(array_filter($emails, function ($e) use ($g, $known) {
                $eg = (string) ($e['group'] ?? '');
                return $g['id'] === '' ? !in_array($eg, $known, true) : $eg === $g['id'];
            }));
            if (!$mine) {
                continue;
            }
            if (!$shown) {
                echo '<p class="em-cmp__sub">' . esc_html__('Emails sent when something happens', 'email-manager') . '</p>';
                $shown = true;
            }
            em_render_campaign_group($c, $g, $mine, $stats, $stat);
        }
        if (!$seqs && !$emails) {
            echo '<p class="em-seq-empty">' . esc_html__('Nothing in this campaign yet. Add a sequence above, or move one here from Onboarding Emails (its Campaign menu).', 'email-manager') . '</p>';
        }
        echo '</div>';
        echo '</div></div>';
        echo '</section>';
    }
}

/**
 * 2026-12-08: results the plugin behind a campaign adds to its card's summary line (for example how many people used
 * their code). Filter em_campaign_bar_stats returns [[number, label], ...]; shown as "3 codes used".
 *
 * @param array $c Campaign.
 * @return string[] Plain text (escaped when printed).
 */
function em_campaign_extra_stats($c)
{
    $out = array();
    foreach (array_slice((array) apply_filters('em_campaign_bar_stats', array(), $c), 0, 3) as $x) {
        if (is_array($x) && count($x) === 2) {
            $out[] = (is_numeric($x[0]) ? number_format_i18n((int) $x[0]) : (string) $x[0]) . ' ' . (string) $x[1];
        }
    }
    return $out;
}

/**
 * One group of a campaign's single emails, as a card that opens like a sequence.
 *
 * @param array    $c      Campaign.
 * @param array    $g      Group.
 * @param array    $emails The group's emails.
 * @param array    $stats  id => { sent, skipped, failed, people, last }.
 * @param callable $stat   Results cell.
 */
function em_render_campaign_group($c, $g, $emails, $stats, $stat)
{
    $blank   = array('sent' => 0, 'skipped' => 0, 'failed' => 0, 'people' => 0, 'last' => '');
    $has_sw  = $g['status'] !== '';
    $g_on    = $g['status'] === 'active';
    $n_on    = 0;
    $sent    = 0;
    $people  = 0;
    $skipped = 0;
    $last    = '';
    foreach ($emails as $e) {
        $st = array_merge($blank, (array) ($stats[$e['id']] ?? array()));
        if ($e['status'] === 'active') {
            $n_on++;
        }
        $sent    += (int) $st['sent'];
        $people  += (int) $st['people'];
        $skipped += (int) $st['skipped'] + (int) $st['failed'];
        $last     = max($last, (string) $st['last']);
    }
    $on_label = $has_sw
        ? ($g_on ? __('On', 'email-manager') : __('Off', 'email-manager'))
        : sprintf(__('%1$d of %2$d on', 'email-manager'), $n_on, count($emails));
    $is_on   = $has_sw ? $g_on : $n_on > 0;
    $key     = 'grp_' . $c['id'] . '_' . ($g['id'] !== '' ? $g['id'] : 'other');
    $body_id = 'em-seq-body-' . $key;
    $dash    = '–';

    echo '<section class="em-seq em-cmp-group" data-seq-id="' . esc_attr($key) . '" data-cmp-id="' . esc_attr($c['id']) . '" data-group="' . esc_attr($g['id']) . '">';
    echo '<button type="button" class="em-seq__bar" aria-expanded="false" aria-controls="' . esc_attr($body_id) . '">';
    echo '<span class="em-seq__chev" aria-hidden="true"></span>';
    echo '<span class="em-seq__headline"><strong>' . esc_html($g['name']) . '</strong><small>' . esc_html__('Sent when something happens', 'email-manager') . '</small></span>';
    echo '<span class="gdc-list-pill is-' . ($is_on ? 'active' : 'draft') . '">' . esc_html($on_label) . '</span>';
    echo '<span class="em-seq__stats" title="' . esc_attr__('Opens and clicks are not tracked for these emails.', 'email-manager') . '">' . $stat(number_format_i18n(count($emails)), _n('email', 'emails', count($emails), 'email-manager')) . $stat(number_format_i18n($sent), __('sent', 'email-manager')) . $stat(number_format_i18n($people), __('people reached', 'email-manager')) . $stat($dash, __('opened', 'email-manager')) . $stat($dash, __('clicked', 'email-manager')) . $stat(number_format_i18n($skipped), __('not sent', 'email-manager')) . $stat($last !== '' ? mysql2date('M j', $last) : '-', __('last sent', 'email-manager')) . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in $stat
    echo '</button>';
    echo '<div class="em-seq__body" id="' . esc_attr($body_id) . '"><div class="em-seq__inner">';
    echo '<div class="em-seq__head">';
    echo '<div class="em-seq__title"><span class="em-cmp-gname">' . esc_html($g['name']) . '</span><span class="em-seq__count">' . esc_html(sprintf(_n('%d email', '%d emails', count($emails), 'email-manager'), count($emails))) . '</span></div>';
    if ($has_sw) {
        echo '<label class="em-seq__switch"><input type="checkbox" class="em-cmp-gtoggle" ' . checked($g_on, true, false) . ' aria-label="' . esc_attr(sprintf(__('%s on or off', 'email-manager'), $g['name'])) . '"> <span class="gdc-list-pill is-' . ($g_on ? 'active' : 'draft') . '">' . esc_html($g_on ? __('On', 'email-manager') : __('Off', 'email-manager')) . '</span></label>';
    }
    echo '</div>';
    $note = $g['note'] !== '' ? $g['note'] : __('Another plugin sends these when something happens. Their words and on/off switch are here.', 'email-manager');
    if ($has_sw && !$g_on) {
        $note .= ' ' . __('The group is off: none of these go out until it is switched on.', 'email-manager');
    }
    echo '<p class="em-seq__note">' . esc_html($note) . '</p>';

    echo '<div class="gdc-table-wrap"><table class="widefat gdc-list-table em-seq__emails em-cmp__emails"><thead><tr>';
    echo '<th>' . esc_html__('Email', 'email-manager') . '</th><th>' . esc_html__('When', 'email-manager') . '</th><th>' . esc_html__('Sent', 'email-manager') . '</th><th>' . esc_html__('Not sent', 'email-manager') . '</th><th>' . esc_html__('Last sent', 'email-manager') . '</th><th>' . esc_html__('On', 'email-manager') . '</th><th>' . esc_html__('Actions', 'email-manager') . '</th>';
    echo '</tr></thead><tbody>';
    foreach ($emails as $e) {
        $st   = array_merge($blank, (array) ($stats[$e['id']] ?? array()));
        $on   = $e['status'] === 'active';
        $toks = !empty($e['tokens']) ? '{' . implode('}, {', (array) $e['tokens']) . '}' : '';
        echo '<tr data-timed-id="' . esc_attr($e['id']) . '">';
        echo '<td><strong class="gdc-list-title">' . esc_html($e['label']) . '</strong><br><span class="description">' . esc_html($e['subject'] !== '' ? $e['subject'] : __('No subject yet.', 'email-manager')) . '</span>';
        if ($toks !== '') {
            echo '<small class="em-cmp__toks">' . esc_html(sprintf(__('Filled in for each person: %s', 'email-manager'), $toks)) . '</small>';
        }
        echo '</td>';
        echo '<td><span class="em-cmp__when">' . esc_html((string) ($e['when'] ?? '')) . '</span>' . (!empty($e['to']) ? '<small class="em-seq__abs">' . esc_html($e['to']) . '</small>' : '') . '</td>';
        echo '<td>' . esc_html(number_format_i18n((int) $st['sent'])) . '</td>';
        echo '<td>' . esc_html(number_format_i18n((int) $st['skipped'] + (int) $st['failed'])) . '</td>';
        echo '<td>' . esc_html($st['last'] !== '' ? mysql2date('M j', $st['last']) : '-') . '</td>';
        if (!empty($e['required'])) {
            echo '<td><span class="gdc-list-pill is-active" title="' . esc_attr__('Always sent: the person asked for it.', 'email-manager') . '">' . esc_html__('Always', 'email-manager') . '</span></td>';
        } else {
            echo '<td><label class="em-seq__switch"><input type="checkbox" class="em-timed-toggle em-cmp-etoggle" ' . checked($on, true, false) . ' aria-label="' . esc_attr(sprintf(__('%s on or off', 'email-manager'), $e['label'])) . '"> <span class="gdc-list-pill is-' . ($on ? 'active' : 'draft') . '">' . esc_html($on ? __('On', 'email-manager') : __('Off', 'email-manager')) . '</span></label></td>';
        }
        echo '<td><span class="em-timed-actions"><button type="button" class="button button-small gdc-email-open-editor" data-email-section="timed" data-email-b64="' . esc_attr(em_timed_email_editor_data($e)) . '">' . esc_html__('Edit', 'email-manager') . '</button></span></td>';
        echo '</tr>';
    }
    echo '</tbody></table></div>';
    echo '</div></div>';
    echo '</section>';
}
