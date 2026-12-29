<?php
/**
 * Onboarding emails and newsletters (Talk Flows > Email).
 *
 * Both are "timed" emails kept in one option, em_timed_emails:
 * - Onboarding: emails grouped into sequences (option em_email_sequences, 2026-11-22). A sequence is attached to an
 *   email list; each of its emails goes out a set number of days after someone subscribes to that list. A sequence
 *   only sends while it is switched on, and only to people who subscribed after it was switched on (or after its list
 *   was changed), so switching one on never emails a list's existing subscribers. Sends are logged in
 *   gdc_email_tracking (email_id = the email's id, event_type sent|skipped), so nobody gets the same email twice.
 * - Newsletters: written here and sent from the editor to the people chosen there.
 *
 * Every one of these emails carries an unsubscribe link, and nobody who has used it is sent another. The bodies can
 * use {first_name}; {unsubscribe_url} is also filled, for a body that wants its own link.
 *
 * @package EmailManager
 */

defined('ABSPATH') || exit;

define('EM_TIMED_EMAILS_OPTION', 'em_timed_emails');

// ─── Storage ─────────────────────────────────────────────────────────────────

/** The domains an onboarding email or newsletter may be sent from: this site's own (filter em_timed_from_domains). */
function em_timed_from_domains()
{
    $host = strtolower((string) wp_parse_url(home_url(), PHP_URL_HOST));
    $host = preg_replace('/^www\./', '', $host);
    return array_values(array_unique(array_filter((array) apply_filters('em_timed_from_domains', array($host)))));
}

/** A valid sender address on an allowed domain, or ''. */
function em_timed_from_address($raw)
{
    $addr = strtolower(sanitize_email((string) $raw));
    if ($addr === '' || !is_email($addr)) {
        return '';
    }
    $domain = substr(strrchr($addr, '@'), 1);
    return in_array($domain, em_timed_from_domains(), true) ? $addr : '';
}

/**
 * Every onboarding email and newsletter, or one kind.
 *
 * @param string $kind onboarding, newsletter, or empty for both.
 * @return array
 */
function em_timed_emails($kind = '')
{
    $emails = get_option(EM_TIMED_EMAILS_OPTION, array());
    $emails = is_array($emails) ? array_values(array_filter($emails, 'is_array')) : array();
    if ($kind !== '') {
        $emails = array_values(array_filter($emails, function ($e) use ($kind) {
            return isset($e['kind']) && $e['kind'] === $kind;
        }));
    }
    if ($kind === 'onboarding') {
        usort($emails, function ($a, $b) {
            return (int) $a['days'] - (int) $b['days'];
        });
    }
    return $emails;
}

/**
 * One timed email.
 *
 * @param string $id Id.
 * @return array|null
 */
function em_timed_email($id)
{
    foreach (em_timed_emails() as $email) {
        if ($email['id'] === $id) {
            return $email;
        }
    }
    return null;
}

/**
 * Create or change a timed email. Only the fields given change.
 *
 * @param array $data id (empty = new), kind, label, subject, preheader, html, status, days.
 * @return array The saved email.
 */
function em_timed_email_save($data)
{
    em_sequences(); // Runs the one-time sequence migration first: it rewrites em_timed_emails.
    $emails = em_timed_emails();
    $id     = isset($data['id']) ? sanitize_key($data['id']) : '';
    $now    = current_time('mysql', true);
    $email  = null;
    foreach ($emails as $i => $existing) {
        if ($id !== '' && $existing['id'] === $id) {
            $email = $existing;
            $at    = $i;
            break;
        }
    }
    if ($email === null) {
        $kind  = (isset($data['kind']) && in_array($data['kind'], array('onboarding', 'campaign'), true)) ? $data['kind'] : 'newsletter';
        $email = array(
            'id' => $id !== '' ? $id : uniqid($kind === 'onboarding' ? 'onb_' : ($kind === 'campaign' ? 'cme_' : 'news_')),
            'kind' => $kind, 'label' => '', 'subject' => '', 'preheader' => '', 'html' => '',
            'status' => 'draft', 'days' => 1, 'activated_at' => '', 'sent_at' => '', 'created_at' => $now,
        );
        $at = count($emails);
    }
    foreach (array('label', 'subject', 'preheader') as $field) {
        if (isset($data[$field])) {
            $email[$field] = sanitize_text_field($data[$field]);
        }
    }
    if (isset($data['html'])) {
        $email['html'] = wp_kses_post($data['html']);
    }
    // Who it is sent from (owner 2026-11-26): a name and an address on this site's own domain (anything else would
    // fail SPF/DMARC or be rewritten by the mail service). Empty = the site's default sender.
    if (isset($data['from_name'])) {
        $email['from_name'] = mb_substr(sanitize_text_field($data['from_name']), 0, 80);
    }
    if (isset($data['from_email'])) {
        $email['from_email'] = em_timed_from_address($data['from_email']);
    }
    if ($email['kind'] === 'newsletter' && isset($data['list_id'])) {
        $email['list_id'] = max(0, (int) $data['list_id']);
    }
    if ($email['kind'] === 'onboarding') {
        // Every onboarding email belongs to a sequence: the one asked for, else the one it is in, else the first.
        $seq_id = isset($data['sequence_id']) ? sanitize_key($data['sequence_id']) : (isset($email['sequence_id']) ? $email['sequence_id'] : '');
        if ($seq_id === '' || !em_sequence($seq_id)) {
            $first  = em_sequences();
            $seq_id = $first ? $first[0]['id'] : em_sequence_save(array('name' => __('Welcome series', 'email-manager')))['id'];
        }
        $is_new = !isset($email['sequence_id']);
        $email['sequence_id'] = $seq_id;
        // A new email lands two days after the sequence's last one (the first one goes out on the day they subscribe).
        if ($is_new && !isset($data['days'])) {
            $last = -2;
            foreach ($emails as $other) {
                if (isset($other['kind'], $other['sequence_id']) && $other['kind'] === 'onboarding' && $other['sequence_id'] === $seq_id) {
                    $last = max($last, (int) $other['days']);
                }
            }
            $email['days'] = min(365, $last + 2);
        }
    }
    if (isset($data['days'])) {
        $email['days'] = max(0, min(365, (int) $data['days']));
    }
    if (isset($data['status'])) {
        $allowed = in_array($email['kind'], array('onboarding', 'campaign'), true) ? array('draft', 'active') : array('draft', 'scheduled', 'sent');
        $status  = in_array($data['status'], $allowed, true) ? $data['status'] : 'draft';
        // 2026-12-08: a campaign email the person asks for themselves (e.g. confirm your email) cannot be switched off.
        if ($email['kind'] === 'campaign' && !empty($email['required'])) {
            $status = 'active';
        }
        // A step sends to members who join from the moment it is switched on.
        if ($status === 'active' && $email['status'] !== 'active') {
            $email['activated_at'] = $now;
        }
        if (in_array($status, array('sent', 'scheduled'), true)) {
            $email['sent_at'] = $now;
        }
        $email['status'] = $status;
    }
    if ($email['label'] === '') {
        $email['label'] = $email['kind'] === 'onboarding' ? __('Onboarding email', 'email-manager') : ($email['kind'] === 'campaign' ? __('Campaign email', 'email-manager') : __('Newsletter', 'email-manager'));
    }
    $email['updated_at'] = $now;
    $emails[$at] = $email;
    update_option(EM_TIMED_EMAILS_OPTION, array_values($emails), false);
    return $email;
}

/**
 * Remove a timed email.
 *
 * @param string $id Id.
 */
function em_timed_email_delete($id)
{
    $email = em_timed_email($id);
    if ($email && $email['kind'] === 'campaign' && !empty($email['key'])) {
        return false;
    }
    update_option(EM_TIMED_EMAILS_OPTION, array_values(array_filter(em_timed_emails(), function ($e) use ($id) {
        return $e['id'] !== $id;
    })), false);
}

// ─── Sequences ───────────────────────────────────────────────────────────────

define('EM_SEQUENCES_OPTION', 'em_email_sequences');

/**
 * Every onboarding sequence, oldest first. The first call on a site moves its existing onboarding emails into a
 * "Welcome series" sequence with no list (so it sends nothing until a list is chosen and it is switched on).
 *
 * @return array Each: id, name, list_id, status (draft|active), activated_at (GMT), created_at, updated_at.
 */
function em_sequences()
{
    $seqs = get_option(EM_SEQUENCES_OPTION, null);
    if (!is_array($seqs)) {
        $seqs   = array();
        $emails = get_option(EM_TIMED_EMAILS_OPTION, array());
        $emails = is_array($emails) ? array_values(array_filter($emails, 'is_array')) : array();
        $moved  = false;
        foreach ($emails as $i => $e) {
            if (isset($e['kind']) && $e['kind'] === 'onboarding' && empty($e['sequence_id'])) {
                if (!$seqs) {
                    $now    = current_time('mysql', true);
                    $seqs[] = array(
                        'id' => 'seq_welcome', 'name' => __('Welcome series', 'email-manager'), 'list_id' => 0,
                        'status' => 'draft', 'activated_at' => '', 'created_at' => $now, 'updated_at' => $now,
                    );
                }
                $emails[$i]['sequence_id'] = 'seq_welcome';
                $moved = true;
            }
        }
        update_option(EM_SEQUENCES_OPTION, $seqs, false);
        if ($moved) {
            update_option(EM_TIMED_EMAILS_OPTION, $emails, false);
        }
    }
    return array_values(array_filter($seqs, 'is_array'));
}

/**
 * One sequence.
 *
 * @param string $id Id.
 * @return array|null
 */
function em_sequence($id)
{
    foreach (em_sequences() as $seq) {
        if ($seq['id'] === $id) {
            return $seq;
        }
    }
    return null;
}

/**
 * The emails of one sequence, in sending order.
 *
 * @param string $id Sequence id.
 * @return array
 */
function em_sequence_emails($id)
{
    return array_values(array_filter(em_timed_emails('onboarding'), function ($e) use ($id) {
        return isset($e['sequence_id']) && $e['sequence_id'] === $id;
    }));
}

/**
 * Return the valid positive list IDs attached to a sequence (supports both multi-list `list_ids` and legacy `list_id`).
 *
 * @param array $seq Sequence array.
 * @return int[]
 */
function em_sequence_list_ids($seq)
{
    $raw = array();
    if (!empty($seq['list_ids']) && is_array($seq['list_ids'])) {
        $raw = $seq['list_ids'];
    } elseif (!empty($seq['list_id'])) {
        $raw = array((int) $seq['list_id']);
    }
    $out = array();
    foreach ($raw as $lid) {
        $lid = (int) $lid;
        if ($lid > 0 && !in_array($lid, $out, true)) {
            $out[] = $lid;
        }
    }
    return $out;
}

/**
 * Create or change a sequence. Only the fields given change.
 *
 * @param array $data id (empty = new), name, list_ids (or list_id), status (draft|active), include_existing, send_first_now,
 *                    campaign_id ('' = none: shown on Onboarding Emails).
 * @return array|WP_Error The saved sequence.
 */
function em_sequence_save($data)
{
    $seqs = em_sequences();
    $id   = isset($data['id']) ? sanitize_key($data['id']) : '';
    $now  = current_time('mysql', true);
    $seq  = null;
    $at   = count($seqs);
    foreach ($seqs as $i => $existing) {
        if ($id !== '' && $existing['id'] === $id) {
            $seq = $existing;
            $at  = $i;
            break;
        }
    }
    if ($seq === null) {
        $seq = array(
            'id' => uniqid('seq_'), 'name' => '', 'list_id' => 0, 'list_ids' => array(), 'status' => 'draft',
            'activated_at' => '', 'created_at' => $now,
        );
    }
    if (isset($data['name'])) {
        $seq['name'] = sanitize_text_field($data['name']);
    }
    if ($seq['name'] === '') {
        $seq['name'] = __('New sequence', 'email-manager');
    }
    if (isset($data['campaign_id'])) {
        $cid = sanitize_key((string) $data['campaign_id']);
        if ($cid !== '' && !(function_exists('em_campaign') && em_campaign($cid))) {
            return new WP_Error('no_campaign', __('That campaign no longer exists.', 'email-manager'), array('status' => 400));
        }
        $seq['campaign_id'] = $cid;
    }
    if (isset($data['list_ids']) || isset($data['list_id'])) {
        $raw_ids = isset($data['list_ids']) ? (array) $data['list_ids'] : (is_array($data['list_id']) ? $data['list_id'] : array($data['list_id']));
        $list_ids = array();
        foreach ($raw_ids as $lid) {
            $lid = (int) $lid;
            if ($lid <= 0) {
                continue;
            }
            if (!(function_exists('em_get_list') && em_get_list($lid))) {
                return new WP_Error('no_list', __('One of the selected lists no longer exists.', 'email-manager'), array('status' => 400));
            }
            if (!in_array($lid, $list_ids, true)) {
                $list_ids[] = $lid;
            }
        }
        $prev_ids = em_sequence_list_ids($seq);
        $a = $prev_ids;
        $b = $list_ids;
        sort($a);
        sort($b);
        // Changing lists while active resets activation time so new lists' existing subscribers aren't emailed unexpectedly.
        if ($a !== $b && $seq['status'] === 'active') {
            $seq['activated_at'] = $now;
        }
        $seq['list_ids'] = $list_ids;
        $seq['list_id']  = $list_ids ? $list_ids[0] : 0;
    }
    $send_now = false;
    if (isset($data['status'])) {
        $status = $data['status'] === 'active' ? 'active' : 'draft';
        $valid_lists = array_filter(em_sequence_list_ids($seq), function ($lid) {
            return function_exists('em_get_list') && em_get_list($lid);
        });
        if ($status === 'active' && !$valid_lists) {
            return new WP_Error('no_list', __('Choose at least one list for this sequence before switching it on.', 'email-manager'), array('status' => 400));
        }
        if ($status === 'active' && $seq['status'] !== 'active') {
            $seq['activated_at'] = $now;
            // Owner 2026-11-27: the list's existing subscribers can be included; they count from this moment.
            $seq['include_existing'] = !empty($data['include_existing']) ? 1 : 0;
            $send_now = !empty($data['include_existing']) && !empty($data['send_first_now']);
        }
        $seq['status'] = $status;
    }
    $seq['updated_at'] = $now;
    $seqs[$at] = $seq;
    update_option(EM_SEQUENCES_OPTION, array_values($seqs), false);
    if ($send_now) {
        $seq['sent_now'] = em_sequence_send_first_now($seq);
    }
    return $seq;
}

/**
 * Put a sequence's emails in this order with these days (owner 2026-11-27: drag-and-drop, each email N days after the
 * one above). Other emails keep their places.
 *
 * @param string $seq_id Sequence id.
 * @param array  $items  [{id, days}] in sending order.
 * @return array|WP_Error The sequence's emails.
 */
function em_sequence_reorder($seq_id, $items)
{
    $emails = em_timed_emails();
    $mine   = array();
    $slots  = array();
    foreach ($emails as $i => $e) {
        if (isset($e['kind'], $e['sequence_id']) && $e['kind'] === 'onboarding' && $e['sequence_id'] === $seq_id) {
            $mine[$e['id']] = $e;
            $slots[] = $i;
        }
    }
    $order = array();
    foreach ((array) $items as $it) {
        $id = isset($it['id']) ? sanitize_key($it['id']) : '';
        if ($id === '' || !isset($mine[$id]) || isset($order[$id])) {
            return new WP_Error('bad_order', __('That list of emails does not match the sequence.', 'email-manager'), array('status' => 400));
        }
        $e = $mine[$id];
        $e['days'] = max(0, min(365, (int) ($it['days'] ?? $e['days'])));
        $e['updated_at'] = current_time('mysql', true);
        $order[$id] = $e;
    }
    if (count($order) !== count($mine)) {
        return new WP_Error('bad_order', __('That list of emails does not match the sequence.', 'email-manager'), array('status' => 400));
    }
    $order = array_values($order);
    foreach ($slots as $k => $i) {
        $emails[$i] = $order[$k];
    }
    update_option(EM_TIMED_EMAILS_OPTION, array_values($emails), false);
    return em_sequence_emails($seq_id);
}

/**
 * Remove a sequence and its emails.
 *
 * @param string $id Id.
 */
function em_sequence_delete($id)
{
    update_option(EM_SEQUENCES_OPTION, array_values(array_filter(em_sequences(), function ($s) use ($id) {
        return $s['id'] !== $id;
    })), false);
    update_option(EM_TIMED_EMAILS_OPTION, array_values(array_filter(em_timed_emails(), function ($e) use ($id) {
        return !(isset($e['kind'], $e['sequence_id']) && $e['kind'] === 'onboarding' && $e['sequence_id'] === $id);
    })), false);
}

// ─── REST ────────────────────────────────────────────────────────────────────

add_action('rest_api_init', function () {
    register_rest_route('em/v1', '/timed-emails', array(
        array(
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => function () {
                return array('success' => true, 'emails' => em_timed_emails());
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => function (WP_REST_Request $request) {
                $params = (array) $request->get_json_params();
                if (isset($params['_id']) && !isset($params['id'])) {
                    $params['id'] = $params['_id'];
                }
                if (!empty($params['id']) && !em_timed_email(sanitize_key($params['id']))) {
                    return new WP_Error('not_found', 'No such email', array('status' => 404));
                }
                if (!empty($params['sequence_id']) && !em_sequence(sanitize_key($params['sequence_id']))) {
                    return new WP_Error('not_found', 'No such sequence', array('status' => 404));
                }
                // 2026-12-08: campaign emails are added by the plugin that sends them, never from here.
                $existing = !empty($params['id']) ? em_timed_email(sanitize_key($params['id'])) : null;
                if (!$existing && isset($params['kind']) && $params['kind'] === 'campaign') {
                    return new WP_Error('bad_kind', 'Campaign emails are added by the plugin that sends them', array('status' => 400));
                }
                if (function_exists('em_campaign_timed_can')) {
                    $target = $existing ? $existing : array('kind' => 'onboarding', 'sequence_id' => isset($params['sequence_id']) ? sanitize_key($params['sequence_id']) : '');
                    if (!em_campaign_timed_can($target)) {
                        return em_campaign_forbidden();
                    }
                }
                unset($params['key'], $params['campaign_id'], $params['group'], $params['when'], $params['tokens'], $params['required'], $params['to'], $params['order']);
                return array('success' => true, 'email' => em_timed_email_save($params));
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));
    register_rest_route('em/v1', '/timed-emails/(?P<id>[a-z0-9_]+)', array(
        array(
            'methods'             => WP_REST_Server::DELETABLE,
            'callback'            => function (WP_REST_Request $request) {
                $email = em_timed_email(sanitize_key($request['id']));
                if ($email && function_exists('em_campaign_timed_can') && !em_campaign_timed_can($email)) {
                    return em_campaign_forbidden();
                }
                if (em_timed_email_delete(sanitize_key($request['id'])) === false) {
                    return new WP_Error('in_use', __('Another plugin sends this email, so it stays. Switch it off instead.', 'email-manager'), array('status' => 400));
                }
                return array('success' => true);
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));
    register_rest_route('em/v1', '/email-sequences', array(
        array(
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => function () {
                $out = array();
                foreach (em_sequences() as $seq) {
                    $seq['emails'] = em_sequence_emails($seq['id']);
                    $out[] = $seq;
                }
                return array('success' => true, 'sequences' => $out);
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => function (WP_REST_Request $request) {
                $params = (array) $request->get_json_params();
                if (!empty($params['id']) && !em_sequence(sanitize_key($params['id']))) {
                    return new WP_Error('not_found', 'No such sequence', array('status' => 404));
                }
                // 2026-12-08: the sequence's campaign, and the one it moves to, must both be the user's to change.
                if (function_exists('em_campaign_seq_can')) {
                    $now_in = !empty($params['id']) ? em_sequence(sanitize_key($params['id'])) : null;
                    if (($now_in && !em_campaign_seq_can($now_in)) || (!empty($params['campaign_id']) && !em_campaign_seq_can(array('campaign_id' => sanitize_key($params['campaign_id']))))) {
                        return em_campaign_forbidden();
                    }
                }
                $seq = em_sequence_save($params);
                return is_wp_error($seq) ? $seq : array('success' => true, 'sequence' => $seq);
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));
    register_rest_route('em/v1', '/email-sequences/(?P<id>[a-z0-9_]+)/order', array(
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => function (WP_REST_Request $request) {
                $id = sanitize_key($request['id']);
                if (!em_sequence($id)) {
                    return new WP_Error('not_found', 'No such sequence', array('status' => 404));
                }
                if (function_exists('em_campaign_seq_can') && !em_campaign_seq_can(em_sequence($id))) {
                    return em_campaign_forbidden();
                }
                $params = (array) $request->get_json_params();
                $res    = em_sequence_reorder($id, isset($params['items']) ? (array) $params['items'] : array());
                return is_wp_error($res) ? $res : array('success' => true, 'emails' => $res);
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));
    register_rest_route('em/v1', '/email-sequences/(?P<id>[a-z0-9_]+)', array(
        array(
            'methods'             => WP_REST_Server::DELETABLE,
            'callback'            => function (WP_REST_Request $request) {
                $seq = em_sequence(sanitize_key($request['id']));
                if ($seq && function_exists('em_campaign_seq_can') && !em_campaign_seq_can($seq)) {
                    return em_campaign_forbidden();
                }
                em_sequence_delete(sanitize_key($request['id']));
                return array('success' => true);
            },
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));
});

// ─── Unsubscribe ─────────────────────────────────────────────────────────────

/**
 * The key unsubscribe links are signed with. Kept in the database: wp-config salts are not stable on every host, and
 * a link has to keep working long after its email was sent.
 *
 * @return string
 */
function em_unsub_secret()
{
    $secret = (string) get_option('em_unsub_secret', '');
    if (strlen($secret) < 32) {
        $secret = wp_generate_password(64, false, false);
        update_option('em_unsub_secret', $secret, false);
    }
    return $secret;
}

/**
 * A recipient's unsubscribe link, good for 400 days.
 *
 * @param string $email Recipient.
 * @return string
 */
function em_unsub_url($email)
{
    $payload = rtrim(strtr(base64_encode(strtolower(trim($email))), '+/', '-_'), '=') . '.' . (time() + 400 * DAY_IN_SECONDS);
    return add_query_arg('em_unsub', $payload . '.' . hash_hmac('sha256', $payload, em_unsub_secret()), home_url('/'));
}

/**
 * The address inside an unsubscribe link, when the link is genuine and in date.
 *
 * @param string $token The em_unsub value.
 * @return string Empty when not valid.
 */
function em_unsub_email_from_token($token)
{
    $parts = explode('.', (string) $token);
    if (count($parts) !== 3 || !ctype_digit($parts[1]) || (int) $parts[1] < time()) {
        return '';
    }
    if (!hash_equals(hash_hmac('sha256', $parts[0] . '.' . $parts[1], em_unsub_secret()), $parts[2])) {
        return '';
    }
    $email = (string) base64_decode(strtr($parts[0], '-_', '+/'), true);
    return is_email($email) ? $email : '';
}

/**
 * Has this address unsubscribed from onboarding emails and newsletters?
 *
 * @param string $email Address.
 * @return bool
 */
function em_is_unsubscribed($email)
{
    $list = get_option('em_unsubscribed', array());
    return is_array($list) && isset($list[hash('sha256', strtolower(trim($email)))]);
}

/**
 * Record an unsubscribe. The address is kept as a hash; a matching list subscriber is marked unsubscribed too.
 *
 * @param string $email Address.
 */
function em_unsubscribe($email)
{
    $list = get_option('em_unsubscribed', array());
    $list = is_array($list) ? $list : array();
    $list[hash('sha256', strtolower(trim($email)))] = time();
    update_option('em_unsubscribed', $list, false);
    if (function_exists('em_get_subscriber') && function_exists('em_update_subscriber_status')) {
        $subscriber = em_get_subscriber($email);
        if ($subscriber && !empty($subscriber->id)) {
            em_update_subscriber_status((int) $subscriber->id, 'unsubscribed');
        }
    }
}

/**
 * The unsubscribe page. Opening the link only asks: mail scanners follow links, so the unsubscribe itself needs the
 * button (or a mail app's one-click request, which arrives as a POST).
 */
add_action('template_redirect', function () {
    if (!isset($_GET['em_unsub'])) {
        return;
    }
    $token = sanitize_text_field(wp_unslash($_GET['em_unsub']));
    $email = em_unsub_email_from_token($token);
    $name  = get_bloginfo('name');
    nocache_headers();
    if ($email === '') {
        wp_die(esc_html__('This unsubscribe link is no longer valid. Please use the link in a more recent email.', 'email-manager'), esc_html__('Unsubscribe', 'email-manager'), array('response' => 400));
    }
    if (isset($_SERVER['REQUEST_METHOD']) && $_SERVER['REQUEST_METHOD'] === 'POST') {
        em_unsubscribe($email);
        wp_die(
            '<h1>' . esc_html__('You’re unsubscribed', 'email-manager') . '</h1><p>' . esc_html(sprintf(
                /* translators: 1: email address, 2: site name */
                __('%1$s won’t get onboarding emails or newsletters from %2$s any more. Emails about your account, orders and payments still arrive.', 'email-manager'),
                $email,
                $name
            )) . '</p>',
            esc_html__('Unsubscribed', 'email-manager'),
            array('response' => 200)
        );
    }
    wp_die(
        '<h1>' . esc_html__('Unsubscribe', 'email-manager') . '</h1><p>' . esc_html(sprintf(
            /* translators: 1: email address, 2: site name */
            __('Stop onboarding emails and newsletters from %2$s to %1$s?', 'email-manager'),
            $email,
            $name
        )) . '</p><form method="post"><button type="submit" style="padding:10px 22px;font-size:15px;cursor:pointer;">' . esc_html__('Yes, unsubscribe me', 'email-manager') . '</button></form>',
        esc_html__('Unsubscribe', 'email-manager'),
        array('response' => 200)
    );
}, 1);

// ─── Sending ─────────────────────────────────────────────────────────────────

/**
 * Send one onboarding email or newsletter to one address: placeholders filled, unsubscribe link and header added.
 *
 * @param array  $email Timed email (subject, preheader, html, kind).
 * @param string $to    Recipient.
 * @param string $name  First name to use when the address has no account here (a list subscriber).
 * @return bool Accepted for delivery. False for an address that has unsubscribed.
 */
function em_timed_email_send($email, $to, $name = '', $track = null)
{
    if (!is_email($to) || em_is_unsubscribed($to)) {
        return false;
    }
    // 2026-12-23: a campaign's automation may fill in what the email leaves empty (its sender).
    $email = (array) apply_filters('em_timed_email_prepare', $email, $to);
    $user  = get_user_by('email', $to);
    $first = $user ? (trim((string) $user->first_name) !== '' ? $user->first_name : $user->display_name) : trim((string) $name);
    $unsub = em_unsub_url($to);
    $fill  = array(
        '{first_name}'      => esc_html($first !== '' ? $first : __('there', 'email-manager')),
        '{unsubscribe_url}' => esc_url($unsub),
    );
    // More placeholders from other plugins, e.g. {confirm_url} or {app_url} (owner 2026-11-27). Values must be escaped.
    $fill = (array) apply_filters('em_timed_email_tokens', $fill, $email, $to, $user);
    // The same placeholders in the subject, as plain text (owner 2026-11-27: e.g. {position}).
    $email['subject'] = strtr((string) $email['subject'], array_map(function ($v) { return wp_specialchars_decode(wp_strip_all_tags((string) $v), ENT_QUOTES); }, array_diff_key($fill, array('{first_name}' => 1, '{unsubscribe_url}' => 1))));
    $subject = wp_strip_all_tags(strtr((string) $email['subject'], array('{first_name}' => $first !== '' ? $first : __('there', 'email-manager'))));
    // 2026-12-08: another plugin may send this email as its own page (free build outreach: a plain letter). It must keep
    // the unsubscribe link; the check below adds one if it is missing.
    $own     = apply_filters('em_timed_email_html', null, $email, $to, strtr((string) $email['html'], $fill), $unsub);
    // 2026-12-08: a campaign can set the template's top label and footer line (why they got it), e.g. the bonus trial
    // code emails go to Instagram sign-ups who have no account.
    $html    = is_string($own) && $own !== '' ? $own : em_outgoing_email_html(strtr((string) $email['html'], $fill), $subject, (string) $email['preheader'], $to, array_merge(array(
        'label'       => $email['kind'] === 'onboarding' ? __('Welcome', 'email-manager') : __('News', 'email-manager'),
    ), array_intersect_key((array) apply_filters('em_timed_email_context', array(), $email, $to), array('label' => 1, 'reason' => 1)), array(
        'unsubscribe' => $unsub,
    )));
    // Without a site email template the link still has to be in the email.
    if (strpos($html, 'em_unsub=') === false) {
        $html .= '<p style="font-size:12px;color:#777;text-align:center;"><a href="' . esc_url($unsub) . '" style="color:#777;">' . esc_html__('Unsubscribe from these emails', 'email-manager') . '</a></p>';
    }
    // 2026-12-08: open/click tracking can be turned off per email (free build outreach sends none).
    if (is_array($track) && !empty($track['email_id']) && apply_filters('em_timed_email_track', true, $email, $to)) {
        // 2026-12-12: opens only, links left as written, when a plugin asks (free build outreach).
        $html = em_track_decorate($html, sanitize_key($track['email_id']), (int) ($track['subscriber_id'] ?? 0), $to, (bool) apply_filters('em_timed_email_track_links', true, $email, $to));
    }
    $headers = array(
        'Content-Type: text/html; charset=UTF-8',
        'List-Unsubscribe: <' . esc_url_raw($unsub) . '>',
        'List-Unsubscribe-Post: List-Unsubscribe=One-Click',
    );
    $from      = em_timed_from_address(isset($email['from_email']) ? $email['from_email'] : '');
    $raw_name  = isset($email['from_name']) ? trim(str_replace(array('"', "\r", "\n"), '', (string) $email['from_name'])) : '';
    $override_from = null;
    if ($from !== '' || $raw_name !== '') {
        $smtp_cfg = get_option('em_smtp_settings', array());
        if (empty($smtp_cfg)) {
            $smtp_cfg = get_option('gdc_smtp_settings', array());
        }
        $eff_email = $from !== '' ? $from : (string) ($smtp_cfg['from_email'] ?? get_option('admin_email'));
        $eff_name  = $raw_name !== '' ? $raw_name : (string) ($smtp_cfg['from_name'] ?? wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES));
        if ($eff_email !== '') {
            $headers[] = 'From: "' . $eff_name . '" <' . $eff_email . '>';
        }
        // EM_Email_SMTP::configure_phpmailer runs at priority 999 and overwrites From/FromName; apply per-email identity at 1000.
        $override_from = function ($phpmailer) use ($eff_email, $eff_name) {
            if ($eff_email !== '') {
                $phpmailer->From   = $eff_email;
                $phpmailer->Sender = $eff_email;
            }
            if ($eff_name !== '') {
                $phpmailer->FromName = $eff_name;
            }
        };
        add_action('phpmailer_init', $override_from, 1000);
    }
    // 2026-12-23: a campaign may add headers (follow-ups as replies: In-Reply-To / References).
    $headers = (array) apply_filters('em_timed_email_headers', $headers, $email, $to);
    try {
        return (bool) wp_mail($to, $subject, $html, $headers);
    } finally {
        if ($override_from) {
            remove_action('phpmailer_init', $override_from, 1000);
        }
    }
}

// ─── Open + click tracking (owner 2026-11-26) ────────────────────────────────
// Onboarding emails and newsletters carry a 1x1 image (opens) and send their links through a signed redirect (clicks).
// Stored in gdc_email_tracking: the email, the recipient (subscriber id and a hash of the address), the event and,
// for a click, the link. No IP address or browser details. The unsubscribe link is never rewritten.

function em_track_hash($email)
{
    return 'h:' . md5(strtolower(trim((string) $email)));
}

function em_track_token($email_id, $subscriber_id, $hash)
{
    $payload = rtrim(strtr(base64_encode(wp_json_encode(array((string) $email_id, (int) $subscriber_id, (string) $hash))), '+/', '-_'), '=');
    return $payload . '.' . substr(hash_hmac('sha256', 'trk|' . $payload, em_unsub_secret()), 0, 20);
}

function em_track_parse($token)
{
    $parts = explode('.', (string) $token);
    if (count($parts) !== 2 || !hash_equals(substr(hash_hmac('sha256', 'trk|' . $parts[0], em_unsub_secret()), 0, 20), $parts[1])) {
        return null;
    }
    $data = json_decode((string) base64_decode(strtr($parts[0], '-_', '+/')), true);
    return (is_array($data) && count($data) === 3) ? array('email_id' => sanitize_key($data[0]), 'subscriber_id' => (int) $data[1], 'hash' => preg_replace('/[^a-z0-9:]/', '', (string) $data[2])) : null;
}

function em_track_link_sig($token, $url)
{
    return substr(hash_hmac('sha256', 'lnk|' . $token . '|' . $url, em_unsub_secret()), 0, 16);
}

/** Add the open image and route the links through the click redirect. */
function em_track_decorate($html, $email_id, $subscriber_id, $to, $links = true)
{
    $token = em_track_token($email_id, $subscriber_id, em_track_hash($to));
    $base  = home_url('/');
    if ($links) $html = preg_replace_callback('#(<a\b[^>]*?\bhref=)(["\'])(https?://[^"\']+)\2#i', function ($m) use ($token, $base) {
        $url = html_entity_decode($m[3], ENT_QUOTES, 'UTF-8');
        if (strpos($url, 'em_unsub=') !== false || strpos($url, 'em_trk=') !== false) {
            return $m[0];
        }
        $go = add_query_arg(array('em_trk' => 'c', 'd' => $token, 'u' => rawurlencode($url), 's' => em_track_link_sig($token, $url)), $base);
        return $m[1] . $m[2] . esc_url($go) . $m[2];
    }, (string) $html);
    $pixel = '<img src="' . esc_url(add_query_arg(array('em_trk' => 'o', 'd' => $token), $base)) . '" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;margin:0;padding:0;opacity:0;">';
    return stripos($html, '</body>') !== false ? preg_replace('#</body>#i', $pixel . '</body>', $html, 1) : $html . $pixel;
}

function em_track_log($t, $type, $url = '')
{
    global $wpdb;
    if (!$t || $t['email_id'] === '') {
        return;
    }
    $wpdb->insert($wpdb->prefix . 'gdc_email_tracking', array(
        'subscriber_id' => max(0, (int) $t['subscriber_id']),
        'email_id'      => $t['email_id'],
        'event_type'    => $type,
        'event_data'    => $t['hash'] . ($url !== '' ? '|' . substr($url, 0, 400) : ''),
        'created_at'    => current_time('mysql'),
    ), array('%d', '%s', '%s', '%s', '%s'));
}

// The open image and the click redirect: ?em_trk=o|c&d=<token>[&u=<link>&s=<signature>].
add_action('init', function () {
    if (empty($_GET['em_trk']) || empty($_GET['d'])) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- signed token
        return;
    }
    $kind  = (string) $_GET['em_trk']; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
    $token = (string) wp_unslash($_GET['d']); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
    $t     = em_track_parse($token);
    nocache_headers();
    header('X-Robots-Tag: noindex, nofollow');
    if ($kind === 'c') {
        $url = isset($_GET['u']) ? rawurldecode((string) wp_unslash($_GET['u'])) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
        $sig = isset($_GET['s']) ? (string) $_GET['s'] : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
        // Only links this site signed: never an open redirect.
        if ($t && $url !== '' && preg_match('#^https?://#i', $url) && hash_equals(em_track_link_sig($token, $url), $sig)) {
            em_track_log($t, 'click', $url);
            wp_redirect($url, 302); // phpcs:ignore WordPress.Security.SafeRedirect.wp_redirect_wp_redirect -- signed link from our own email
            exit;
        }
        wp_safe_redirect(home_url('/'), 302);
        exit;
    }
    if ($kind === 'o' && $t) {
        em_track_log($t, 'open');
    }
    header('Content-Type: image/gif');
    echo base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    exit;
}, 1);

// ─── Onboarding series ───────────────────────────────────────────────────────

add_action('init', function () {
    if (!wp_next_scheduled('em_onboarding_tick')) {
        wp_schedule_event(time() + 600, 'hourly', 'em_onboarding_tick');
    }
});

/**
 * Hourly: each email of a switched-on sequence goes to the subscribers of its list who subscribed after the sequence
 * was switched on, are due it, and have not had it. Each send is logged before it goes out, under a database lock so
 * two overlapping runs cannot both send it.
 */
add_action('em_onboarding_tick', 'em_sequences_tick');

/**
 * 2026-12-08: another plugin may hold back one sequence email from one person (for example a reminder to use a trial
 * code they have already used). The filter returns '' to send, or a short reason; the email is then logged as skipped
 * (counted under "not sent") and that person never gets it.
 *
 * @return bool True when it was held back (and logged).
 */
function em_sequence_step_held($step, $seq, $row, $list_ids)
{
    global $wpdb;
    $why = (string) apply_filters('em_sequence_step_skip', '', $step, $seq, (string) $row->email);
    if ($why === '') {
        return false;
    }
    $wpdb->insert($wpdb->prefix . 'gdc_email_tracking', array(
        'subscriber_id' => (int) $row->id,
        'email_id'      => $step['id'],
        'event_type'    => 'skipped',
        'event_data'    => wp_json_encode(array('sequence' => $seq['id'], 'list' => $list_ids[0], 'reason' => substr(sanitize_key($why), 0, 40))),
        'created_at'    => current_time('mysql'),
    ), array('%d', '%s', '%s', '%s', '%s'));
    return true;
}

/**
 * Immediately send the first ready email of an active sequence to existing subscribers on its lists.
 *
 * @param array $seq Active sequence.
 * @return int Number of emails sent.
 */
function em_sequence_send_first_now($seq)
{
    global $wpdb;
    if (!function_exists('em_get_list')) {
        return 0;
    }
    $list_ids = array_values(array_filter(em_sequence_list_ids($seq), function ($lid) {
        return (bool) em_get_list($lid);
    }));
    if (!$list_ids) {
        return 0;
    }
    $first_step = null;
    foreach (em_sequence_emails($seq['id']) as $step) {
        if ($step['html'] !== '' && $step['subject'] !== '') {
            $first_step = $step;
            break;
        }
    }
    if (!$first_step) {
        return 0;
    }
    $t_ls  = $wpdb->prefix . 'gdc_email_list_subscribers';
    $t_sub = $wpdb->prefix . 'gdc_email_subscribers';
    $t_log = $wpdb->prefix . 'gdc_email_tracking';
    $in    = implode(',', array_fill(0, count($list_ids), '%d'));
    $params = array_merge($list_ids, array($first_step['id']));
    $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT s.id, s.email, s.first_name FROM $t_ls ls INNER JOIN $t_sub s ON s.id = ls.subscriber_id
         WHERE ls.list_id IN ($in) AND s.status = 'subscribed'
           AND NOT EXISTS (SELECT 1 FROM $t_log t WHERE t.subscriber_id = s.id AND t.email_id = %s AND t.event_type IN ('sent', 'skipped'))
           AND (SELECT COUNT(*) FROM $t_log t WHERE t.subscriber_id = s.id AND t.email_id = %s AND t.event_type = 'delivery_failed') < 3
         GROUP BY s.id
         ORDER BY s.id ASC LIMIT 200",
        array_merge($list_ids, array($first_step['id'], $first_step['id']))
    ));
    $sent_count = 0;
    foreach ((array) $rows as $row) {
        if (em_sequence_step_held($first_step, $seq, $row, $list_ids)) {
            continue;
        }
        // Send first, then record — so a delivery failure leaves no phantom 'sent' row and the next tick retries.
        $ok = em_timed_email_send($first_step, $row->email, (string) $row->first_name, array('email_id' => $first_step['id'], 'subscriber_id' => (int) $row->id));
        $wpdb->insert($t_log, array(
            'subscriber_id' => (int) $row->id,
            'email_id'      => $first_step['id'],
            'event_type'    => $ok ? 'sent' : 'delivery_failed',
            'event_data'    => wp_json_encode(array('sequence' => $seq['id'], 'list' => $list_ids[0], 'lists' => $list_ids, 'immediate' => 1)),
            'created_at'    => current_time('mysql'),
        ), array('%d', '%s', '%s', '%s', '%s'));
        if ($ok) {
            $sent_count++;
        }
    }
    return $sent_count;
}

function em_sequences_tick()
{
    global $wpdb;
    if (!function_exists('em_get_list')) {
        return;
    }
    $lock = $wpdb->prefix . 'em_seq_tick';
    if ((string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 0)', $lock)) !== '1') {
        return;
    }
    $t_ls  = $wpdb->prefix . 'gdc_email_list_subscribers';
    $t_sub = $wpdb->prefix . 'gdc_email_subscribers';
    $t_log = $wpdb->prefix . 'gdc_email_tracking';
    try {
        foreach (em_sequences() as $seq) {
            if ($seq['status'] !== 'active' || empty($seq['activated_at'])) {
                continue;
            }
            // 2026-12-29: another plugin may hold a whole sequence for now (a weekend, a holiday, outside office hours).
            // Nothing is skipped or logged: the emails that are due go at the next run that is not held.
            if (apply_filters('em_sequence_wait', false, $seq)) {
                continue;
            }
            // How late an email may still go (days). A held sequence needs more than the usual three.
            $late = max(3, min(14, (int) apply_filters('em_sequence_late_days', 3, $seq)));
            $list_ids = array_values(array_filter(em_sequence_list_ids($seq), function ($lid) {
                return (bool) em_get_list($lid);
            }));
            if (!$list_ids) {
                continue;
            }
            $in = implode(',', array_fill(0, count($list_ids), '%d'));
            foreach (em_sequence_emails($seq['id']) as $step) {
                if ($step['html'] === '' || $step['subject'] === '') {
                    continue;
                }
                $days = (int) $step['days'];
                // Not before the sequence was switched on, and never more than $late (normally three) days late: a missed
                // day is skipped.
                $after  = max(strtotime($seq['activated_at'] . ' UTC'), time() - ($days + $late) * DAY_IN_SECONDS);
                $before = time() - $days * DAY_IN_SECONDS;
                if ($after > $before) {
                    continue;
                }
                // subscribed_at is written in site time (current_time('mysql')). With include_existing, people who were
                // already on the list start from the moment the sequence was switched on.
                $start = !empty($seq['include_existing'])
                    ? $wpdb->prepare('GREATEST(ls.subscribed_at, %s)', get_date_from_gmt($seq['activated_at']))
                    : 'ls.subscribed_at';
                $params = array_merge(
                    $list_ids,
                    array(
                        get_date_from_gmt(gmdate('Y-m-d H:i:s', $after)),
                        get_date_from_gmt(gmdate('Y-m-d H:i:s', $before)),
                        $step['id'],
                    )
                );
                $rows = $wpdb->get_results($wpdb->prepare(
                    "SELECT s.id, s.email, s.first_name FROM $t_ls ls INNER JOIN $t_sub s ON s.id = ls.subscriber_id
                     WHERE ls.list_id IN ($in) AND $start >= %s AND $start <= %s AND s.status = 'subscribed'
                       AND NOT EXISTS (SELECT 1 FROM $t_log t WHERE t.subscriber_id = s.id AND t.email_id = %s AND t.event_type IN ('sent', 'skipped'))
                       AND (SELECT COUNT(*) FROM $t_log t WHERE t.subscriber_id = s.id AND t.email_id = %s AND t.event_type = 'delivery_failed') < 3
                     GROUP BY s.id
                     ORDER BY MIN($start) ASC LIMIT 50",
                    array_merge($params, array($step['id']))
                ));
                foreach ((array) $rows as $row) {
                    if (em_sequence_step_held($step, $seq, $row, $list_ids)) {
                        continue;
                    }
                    // Send first, then record — so a delivery failure leaves no phantom 'sent' row.
                    $ok = em_timed_email_send($step, $row->email, (string) $row->first_name, array('email_id' => $step['id'], 'subscriber_id' => (int) $row->id));
                    $wpdb->insert($t_log, array(
                        'subscriber_id' => (int) $row->id,
                        'email_id'      => $step['id'],
                        'event_type'    => $ok ? 'sent' : 'delivery_failed',
                        'event_data'    => wp_json_encode(array('sequence' => $seq['id'], 'list' => $list_ids[0], 'lists' => $list_ids)),
                        'created_at'    => current_time('mysql'),
                    ), array('%d', '%s', '%s', '%s', '%s'));
                }
            }
        }
    } finally {
        $wpdb->query($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
    }
}

/**
 * How many people each email has gone to.
 *
 * @param array $ids Email ids.
 * @return array id => count.
 */
function em_sequence_sent_counts($ids)
{
    global $wpdb;
    $ids = array_values(array_filter(array_map('sanitize_key', (array) $ids)));
    if (!$ids) {
        return array();
    }
    $t_log = $wpdb->prefix . 'gdc_email_tracking';
    $rows  = $wpdb->get_results($wpdb->prepare(
        "SELECT email_id, COUNT(*) AS c FROM $t_log WHERE event_type = 'sent' AND email_id IN (" . implode(',', array_fill(0, count($ids), '%s')) . ') GROUP BY email_id',
        $ids
    ));
    $out = array();
    foreach ((array) $rows as $r) {
        $out[$r->email_id] = (int) $r->c;
    }
    return $out;
}

/**
 * Sending results per email (gdc_email_tracking): sent, skipped (unsubscribed or undeliverable), people reached and
 * the last send. Opens and clicks are not tracked for these emails.
 *
 * @param array $ids Email ids.
 * @return array id => { sent, skipped, people, last }
 */
function em_timed_email_stats($ids)
{
    global $wpdb;
    $ids = array_values(array_filter(array_map('sanitize_key', (array) $ids)));
    $out = array();
    foreach ($ids as $id) {
        $out[$id] = array('sent' => 0, 'skipped' => 0, 'people' => 0, 'last' => '', 'opened' => 0, 'clicked' => 0);
    }
    if (!$ids) {
        return $out;
    }
    $t_log = $wpdb->prefix . 'gdc_email_tracking';
    $rows  = $wpdb->get_results($wpdb->prepare(
        "SELECT email_id, SUM(event_type = 'sent') AS sent, SUM(event_type = 'skipped') AS skipped,
                COUNT(DISTINCT CASE WHEN event_type = 'sent' THEN CONCAT(subscriber_id, ':', COALESCE(event_data, '')) END) AS people,
                MAX(CASE WHEN event_type = 'sent' THEN created_at END) AS last,
                COUNT(DISTINCT CASE WHEN event_type = 'open' THEN SUBSTRING_INDEX(event_data, '|', 1) END) AS opened,
                COUNT(DISTINCT CASE WHEN event_type = 'click' THEN SUBSTRING_INDEX(event_data, '|', 1) END) AS clicked
         FROM $t_log WHERE email_id IN (" . implode(',', array_fill(0, count($ids), '%s')) . ") AND event_type IN ('sent', 'skipped', 'open', 'click') GROUP BY email_id",
        $ids
    ));
    foreach ((array) $rows as $r) {
        $out[$r->email_id] = array('sent' => (int) $r->sent, 'skipped' => (int) $r->skipped, 'people' => (int) $r->people, 'last' => (string) $r->last, 'opened' => (int) $r->opened, 'clicked' => (int) $r->clicked);
    }
    return $out;
}

/** People who opened / clicked any email of a sequence. */
function em_sequence_engagement($email_ids)
{
    global $wpdb;
    $ids = array_values(array_filter(array_map('sanitize_key', (array) $email_ids)));
    if (!$ids) {
        return array('opened' => 0, 'clicked' => 0);
    }
    $t_log = $wpdb->prefix . 'gdc_email_tracking';
    $row   = $wpdb->get_row($wpdb->prepare(
        "SELECT COUNT(DISTINCT CASE WHEN event_type = 'open' THEN SUBSTRING_INDEX(event_data, '|', 1) END) AS opened,
                COUNT(DISTINCT CASE WHEN event_type = 'click' THEN SUBSTRING_INDEX(event_data, '|', 1) END) AS clicked
         FROM $t_log WHERE event_type IN ('open', 'click') AND email_id IN (" . implode(',', array_fill(0, count($ids), '%s')) . ')',
        $ids
    ));
    return array('opened' => $row ? (int) $row->opened : 0, 'clicked' => $row ? (int) $row->clicked : 0);
}

/** People a sequence has reached (distinct subscribers sent any of its emails). */
function em_sequence_people($email_ids)
{
    global $wpdb;
    $ids = array_values(array_filter(array_map('sanitize_key', (array) $email_ids)));
    if (!$ids) {
        return 0;
    }
    $t_log = $wpdb->prefix . 'gdc_email_tracking';
    return (int) $wpdb->get_var($wpdb->prepare(
        "SELECT COUNT(DISTINCT subscriber_id) FROM $t_log WHERE event_type = 'sent' AND email_id IN (" . implode(',', array_fill(0, count($ids), '%s')) . ')',
        $ids
    ));
}

// ─── Admin rows ──────────────────────────────────────────────────────────────

/**
 * What the editor needs to open a timed email.
 *
 * @param array $email Timed email.
 * @return string JSON for the Edit button's data-email.
 */
function em_timed_email_editor_data($email)
{
    // Base64-encode the JSON so that HTML entities in the email body
    // (quotes, angle-brackets, etc.) cannot corrupt the data-email attribute.
    // The JS click-handler already prefers data-email-b64 over data-email.
    return base64_encode(wp_json_encode(array(
        'section'   => 'timed',
        '_id'       => $email['id'],
        'kind'      => $email['kind'],
        'label'     => $email['label'],
        'subject'   => $email['subject'],
        'preheader' => $email['preheader'],
        'html'      => $email['html'],
        'status'    => $email['status'],
        'days'      => (int) $email['days'],
        'sequence_id' => isset($email['sequence_id']) ? $email['sequence_id'] : '',
        'from_name'   => isset($email['from_name']) ? $email['from_name'] : '',
        'from_email'  => isset($email['from_email']) ? $email['from_email'] : '',
        'list_id'     => isset($email['list_id']) ? (int) $email['list_id'] : 0,
        'from_domains' => em_timed_from_domains(),
    )));
}

/**
 * Returns the data-attribute name and value to use for the email editor button.
 * Uses base64 so HTML special chars in email bodies do not break attribute parsing.
 *
 * @param array $email Timed email.
 * @return array [attr_name => attr_value] e.g. ['data-email-b64' => '...']
 */
function em_timed_email_editor_attr($email)
{
    return array('data-email-b64' => em_timed_email_editor_data($email));
}

/**
 * The Onboarding Emails tab: one card per sequence: its name, list and on/off switch, then its emails in order.
 *
 * @param string|null $campaign_id null: Onboarding Emails (sequences in no campaign, with the new-sequence form);
 *                                 a campaign id: that campaign's sequences only (Campaigns tab, 2026-12-08).
 */
function em_render_sequences($campaign_id = null)
{
    static $styled = false;
    $campaigns = function_exists('em_campaigns') ? array_values(array_filter(em_campaigns(), 'em_campaign_can')) : array();
    $cids      = wp_list_pluck($campaigns, 'id');
    $all_cids  = function_exists('em_campaigns') ? wp_list_pluck(em_campaigns(), 'id') : array();
    $seqs      = array_values(array_filter(em_sequences(), function ($s) use ($campaign_id, $all_cids) {
        $in = (string) ($s['campaign_id'] ?? '');
        if ($campaign_id === null) {
            return $in === '' || !in_array($in, $all_cids, true); // a campaign that is gone leaves its sequences here
        }
        return $in === $campaign_id;
    }));
    $lists = function_exists('em_get_all_lists') ? em_get_all_lists() : array();
    $names = array();
    foreach ($lists as $l) {
        $names[(int) $l['id']] = $l['name'];
    }
    $render_multiselect = function ($selected_ids, $extra_class = '') use ($lists) {
        $selected_ids = array_map('intval', (array) $selected_ids);
        $labels = array();
        foreach ($lists as $l) {
            if (in_array((int) $l['id'], $selected_ids, true)) {
                $labels[] = $l['name'];
            }
        }
        $summary = $labels ? implode(', ', $labels) : __('Choose lists…', 'email-manager');
        $html  = '<div class="em-seq-ms ' . esc_attr($extra_class) . '">';
        $html .= '<button type="button" class="em-seq-ms__btn" aria-expanded="false"><span class="em-seq-ms__label">' . esc_html($summary) . '</span><span class="em-seq-ms__caret" aria-hidden="true">▾</span></button>';
        $html .= '<div class="em-seq-ms__pop" hidden>';
        if (!$lists) {
            $html .= '<div class="em-seq-ms__empty">' . esc_html__('No lists yet.', 'email-manager') . '</div>';
        } else {
            $html .= '<div class="em-seq-ms__opts">';
            foreach ($lists as $l) {
                $lid = (int) $l['id'];
                $checked = in_array($lid, $selected_ids, true) ? ' checked' : '';
                $html .= '<label class="em-seq-ms__opt"><input type="checkbox" value="' . esc_attr($lid) . '"' . $checked . '><span>' . esc_html($l['name']) . ' <small>(' . esc_html(number_format_i18n((int) $l['subscriber_count'])) . ')</small></span></label>';
            }
            $html .= '</div>';
            if ($extra_class === '') {
                $html .= '<div class="em-seq-ms__foot"><button type="button" class="button button-primary button-small em-seq-ms__apply">' . esc_html__('Apply', 'email-manager') . '</button></div>';
            }
        }
        $html .= '</div></div>';
        return $html;
    };

    // The new-sequence form, opened by Add New Sequence (Onboarding Emails only).
    if ($campaign_id === null) {
        echo '<form class="em-seq-new" hidden>';
        echo '<label><span>' . esc_html__('Sequence name', 'email-manager') . '</span><input type="text" class="em-seq-new-name" required maxlength="120" placeholder="' . esc_attr__('e.g. Influencer welcome', 'email-manager') . '"></label>';
        echo '<div class="em-seq-new__lists"><span>' . esc_html__('Attached to lists', 'email-manager') . '</span>' . $render_multiselect(array(), 'em-seq-new-ms') . '</div>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
        echo '<div class="em-seq-new__actions"><button type="submit" class="button button-primary">' . esc_html__('Create sequence', 'email-manager') . '</button> <button type="button" class="button em-seq-new-cancel">' . esc_html__('Cancel', 'email-manager') . '</button></div>';
        echo '</form>';
    }

    if (!$styled) {
        $styled = true;
        echo '<style>.em-seq.is-open .em-seq__inner{overflow:visible}.em-seq-ms{position:relative;min-width:210px}.em-seq-ms__btn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:38px;padding:0 12px;background:rgba(2,6,23,.7);color:#e2e8f0;border:1px solid rgba(129,140,248,.3);border-radius:10px;font:inherit;font-size:14px;cursor:pointer;text-align:left}.em-seq-ms__btn:hover,.em-seq-ms__btn[aria-expanded="true"]{border-color:#818cf8}.em-seq-ms__label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:240px}.em-seq-ms__caret{color:#94a3b8;font-size:12px;flex:none}.em-seq-ms__pop{position:absolute;top:calc(100% + 6px);left:0;min-width:260px;max-width:340px;z-index:60;background:#0f1422;border:1px solid rgba(129,140,248,.4);border-radius:12px;box-shadow:0 18px 40px -10px rgba(0,0,0,.75);padding:8px}.em-seq-ms__pop[hidden]{display:none}.em-seq-ms__opts{max-height:220px;overflow-y:auto;display:flex;flex-direction:column;gap:2px}.em-seq-ms__opt{display:flex!important;flex-direction:row!important;align-items:center!important;gap:8px!important;padding:7px 10px;border-radius:8px;cursor:pointer;color:#e2e8f0!important;font-size:13px!important;font-weight:500!important;text-transform:none!important;letter-spacing:0!important;margin:0!important}.em-seq-ms__opt:hover{background:rgba(129,140,248,.14)}.em-seq-ms__opt small{color:#94a3b8}.em-seq-ms__foot{display:flex;justify-content:flex-end;padding-top:8px;margin-top:6px;border-top:1px solid rgba(255,255,255,.08)}.em-seq-ms__empty{padding:10px;color:#94a3b8;font-size:13px}.em-seq-new__lists{display:flex;flex-direction:column;gap:6px;flex:1 1 220px;color:#94a3b8;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}.em-seq__emails tr[draggable] td:first-child{position:relative;padding-left:30px}.em-seq__grip{position:absolute;left:8px;top:50%;transform:translateY(-50%);cursor:grab;color:#64748b;letter-spacing:-2px;font-size:14px;user-select:none}.em-seq__emails tr.is-dragging{opacity:.45}.em-seq__emails tr.is-drop-before td{box-shadow:inset 0 2px 0 #b608c9}.em-seq__emails tr.is-drop-after td{box-shadow:inset 0 -2px 0 #b608c9}.em-seq__abs{display:block;margin-top:4px;color:#64748b;font-size:11px}.em-timed-actions{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.button.em-timed-delete{min-width:28px!important;width:28px!important;height:28px!important;padding:0!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;font-size:14px!important;line-height:1!important;text-decoration:none!important;color:#f87171!important;border-color:rgba(248,113,113,.25)!important;background:rgba(248,113,113,.08)!important;border-radius:8px!important}.button.em-timed-delete:hover{color:#fff!important;background:rgba(239,68,68,.28)!important;border-color:rgba(239,68,68,.5)!important}.em-seq-modal{position:fixed;inset:0;z-index:100100;display:grid;place-items:center;background:rgba(2,6,23,.7)}.em-seq-modal__box{width:min(480px,calc(100vw - 32px));padding:24px;border-radius:18px;background:#0f1422;border:1px solid rgba(255,255,255,.12);color:#e2e8f0;box-shadow:0 30px 80px -20px #000}.em-seq-modal__box h3{margin:0 0 8px;color:#fff;font-size:18px}.em-seq-modal__box p{margin:0 0 16px;color:#94a3b8;line-height:1.5}.em-seq-modal__opt{display:flex;gap:10px;align-items:flex-start;width:100%;margin:0 0 10px;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03);color:#e2e8f0;text-align:left;cursor:pointer;font:inherit}.em-seq-modal__opt:hover{border-color:#b608c9;background:rgba(182,8,201,.1)}.em-seq-modal__opt b{display:block;color:#fff;margin-bottom:2px}.em-seq-modal__opt small{color:#94a3b8;line-height:1.45}.em-seq-modal__cancel{margin-top:4px;background:none;border:0;color:#94a3b8;cursor:pointer;font:inherit}</style>';
    }
    if (!$seqs) {
        if ($campaign_id !== null) {
            return;
        }
        echo '<p class="em-seq-empty">' . esc_html__('No sequences yet. Add one, attach it to a list, then add the emails it sends.', 'email-manager') . '</p>';
        return;
    }

    $all_ids = array();
    foreach (em_timed_emails('onboarding') as $e) {
        $all_ids[] = $e['id'];
    }
    $sent  = em_sequence_sent_counts($all_ids);
    $stats = em_timed_email_stats($all_ids);
    $counts = array();
    foreach ($lists as $l) {
        $counts[(int) $l['id']] = (int) $l['subscriber_count'];
    }

    foreach ($seqs as $seq) {
        $emails   = em_sequence_emails($seq['id']);
        $list_ids = array_values(array_filter(em_sequence_list_ids($seq), function ($lid) use ($names) {
            return isset($names[$lid]);
        }));
        $on      = $seq['status'] === 'active';
        $listed  = !empty($list_ids);
        $list_names = array();
        $total_subs = 0;
        foreach ($list_ids as $lid) {
            $list_names[] = $names[$lid];
            $total_subs  += ($counts[$lid] ?? 0);
        }
        $list_label = implode(', ', $list_names);
        if (!$listed) {
            $note = __('Choose one or more lists to start this sequence. Nothing is sent until it has a list and is switched on.', 'email-manager');
        } elseif (!$on) {
            /* translators: %s: list name(s) */
            $note = sprintf(__('Off. When you switch it on you choose: only people who subscribe to %s from then on, or existing subscribers as well (scheduled or send 1st email now).', 'email-manager'), $list_label);
        } else {
            /* translators: 1: list name(s), 2: date */
            $note = !empty($seq['include_existing'])
                ? sprintf(__('On since %2$s, for everyone on %1$s: existing subscribers count from that day, new ones from the day they subscribe.', 'email-manager'), $list_label, mysql2date(get_option('date_format'), get_date_from_gmt($seq['activated_at'])))
                : sprintf(__('On. Emailing people who subscribe to %1$s, counting from the day they subscribe (since %2$s).', 'email-manager'), $list_label, mysql2date(get_option('date_format'), get_date_from_gmt($seq['activated_at'])));
        }

        // Owner 2026-11-26: each sequence is one row (title + results); clicking it opens its emails and settings.
        $ids     = wp_list_pluck($emails, 'id');
        $s_sent  = 0;
        $s_skip  = 0;
        $s_last  = '';
        foreach ($ids as $eid) {
            $s_sent += $stats[$eid]['sent'];
            $s_skip += $stats[$eid]['skipped'];
            if ($stats[$eid]['last'] > $s_last) {
                $s_last = $stats[$eid]['last'];
            }
        }
        $people = em_sequence_people($ids);
        $eng    = em_sequence_engagement($ids);
        $rate   = function ($n) use ($people) { return $people ? number_format_i18n($n) . ' (' . round($n / $people * 100) . '%)' : number_format_i18n($n); };
        $body_id = 'em-seq-body-' . $seq['id'];
        $stat = function ($n, $label) { return '<span class="em-seq__stat"><b>' . esc_html($n) . '</b><small>' . esc_html($label) . '</small></span>'; };
        echo '<section class="em-seq" data-seq-id="' . esc_attr($seq['id']) . '">';
        echo '<button type="button" class="em-seq__bar" aria-expanded="false" aria-controls="' . esc_attr($body_id) . '">';
        echo '<span class="em-seq__chev" aria-hidden="true"></span>';
        $headline_sub = $listed
            ? sprintf(_n('List: %1$s · %2$s subscribers', 'Lists: %1$s · %2$s subscribers', count($list_ids), 'email-manager'), $list_label, number_format_i18n($total_subs))
            : __('No list yet', 'email-manager');
        echo '<span class="em-seq__headline"><strong>' . esc_html($seq['name']) . '</strong><small>' . esc_html($headline_sub) . '</small></span>';
        echo '<span class="gdc-list-pill is-' . ($on ? 'active' : 'draft') . '">' . esc_html($on ? __('On', 'email-manager') : __('Off', 'email-manager')) . '</span>';
        echo '<span class="em-seq__stats">' . $stat(number_format_i18n(count($emails)), _n('email', 'emails', count($emails), 'email-manager')) . $stat(number_format_i18n($s_sent), __('sent', 'email-manager')) . $stat(number_format_i18n($people), __('people reached', 'email-manager')) . $stat($rate($eng['opened']), __('opened', 'email-manager')) . $stat($rate($eng['clicked']), __('clicked', 'email-manager')) . $stat(number_format_i18n($s_skip), __('skipped', 'email-manager')) . $stat($s_last !== '' ? mysql2date('M j', $s_last) : '-', __('last sent', 'email-manager')) . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in $stat
        echo '</button>';
        echo '<div class="em-seq__body" id="' . esc_attr($body_id) . '"><div class="em-seq__inner">';
        echo '<div class="em-seq__head">';
        echo '<div class="em-seq__title"><input type="text" class="em-seq-name" maxlength="120" value="' . esc_attr($seq['name']) . '" aria-label="' . esc_attr__('Sequence name', 'email-manager') . '">';
        echo '<span class="em-seq__count">' . esc_html(sprintf(_n('%d email', '%d emails', count($emails), 'email-manager'), count($emails))) . '</span></div>';
        echo '<div class="em-seq__list"><span>' . esc_html__('Lists', 'email-manager') . '</span>' . $render_multiselect($list_ids) . '</div>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
        if ($campaigns) {
            // 2026-12-08: move the sequence into a campaign (Campaigns tab) or back to Onboarding Emails.
            $now_in = (string) ($seq['campaign_id'] ?? '');
            echo '<label class="em-seq__list em-seq__cmp"><span>' . esc_html__('Campaign', 'email-manager') . '</span><select class="em-seq-campaign">';
            echo '<option value=""' . selected(!in_array($now_in, $cids, true), true, false) . '>' . esc_html__('None (Onboarding Emails)', 'email-manager') . '</option>';
            foreach ($campaigns as $cmp) {
                echo '<option value="' . esc_attr($cmp['id']) . '"' . selected($now_in, $cmp['id'], false) . '>' . esc_html($cmp['name']) . '</option>';
            }
            echo '</select></label>';
        }
        echo '<label class="em-seq__switch"><input type="checkbox" class="em-seq-toggle" ' . checked($on, true, false) . '> <span class="gdc-list-pill is-' . ($on ? 'active' : 'draft') . '">' . esc_html($on ? __('On', 'email-manager') : __('Off', 'email-manager')) . '</span></label>';
        echo '<button type="button" class="button button-small button-link-delete em-seq-delete">' . esc_html__('Delete sequence', 'email-manager') . '</button>';
        echo '</div>';
        echo '<p class="em-seq__note">' . esc_html($note) . '</p>';

        echo '<div class="gdc-table-wrap"><table class="widefat gdc-list-table em-seq__emails" data-seq-id="' . esc_attr($seq['id']) . '"><thead><tr>';
        echo '<th>' . esc_html__('Email', 'email-manager') . '</th><th>' . esc_html__('When', 'email-manager') . '</th><th>' . esc_html__('Sent', 'email-manager') . '</th><th>' . esc_html__('Skipped', 'email-manager') . '</th><th>' . esc_html__('Opened', 'email-manager') . '</th><th>' . esc_html__('Clicked', 'email-manager') . '</th><th>' . esc_html__('Actions', 'email-manager') . '</th>';
        echo '</tr></thead><tbody>';
        if (!$emails) {
            echo '<tr><td colspan="7" class="gdc-list-empty">' . esc_html__('No emails in this sequence yet.', 'email-manager') . '</td></tr>';
        }
        $prev_days = 0;
        foreach ($emails as $n => $email) {
            $gap = $n === 0 ? (int) $email['days'] : max(0, (int) $email['days'] - $prev_days);
            $prev_days = (int) $email['days'];
            echo '<tr data-timed-id="' . esc_attr($email['id']) . '" data-days="' . esc_attr((int) $email['days']) . '" draggable="true">';
            echo '<td><span class="em-seq__grip" aria-hidden="true" title="' . esc_attr__('Drag to reorder', 'email-manager') . '">⋮⋮</span><strong class="gdc-list-title">' . esc_html($email['label']) . '</strong><br><span class="description">' . esc_html($email['subject'] !== '' ? $email['subject'] : __('No subject yet: this email is skipped until it has one.', 'email-manager')) . '</span></td>';
            echo '<td><label class="em-seq__days"><input type="number" class="small-text em-seq-gap" min="0" max="365" value="' . esc_attr($gap) . '"> <span class="em-seq__gaplbl">' . esc_html($n === 0 ? __('days after subscribing', 'email-manager') : __('days after the email above', 'email-manager')) . '</span></label><small class="em-seq__abs">' . esc_html(sprintf(__('Day %d', 'email-manager'), (int) $email['days'])) . '</small></td>';
            echo '<td>' . esc_html(number_format_i18n(isset($sent[$email['id']]) ? $sent[$email['id']] : 0)) . '</td>';
            echo '<td>' . esc_html(number_format_i18n($stats[$email['id']]['skipped'] ?? 0)) . '</td>';
            echo '<td>' . esc_html(number_format_i18n($stats[$email['id']]['opened'] ?? 0)) . '</td>';
            echo '<td>' . esc_html(number_format_i18n($stats[$email['id']]['clicked'] ?? 0)) . '</td>';
            echo '<td><span class="em-timed-actions"><button type="button" class="button button-small gdc-email-open-editor" data-email-section="timed" data-email-b64="' . esc_attr(em_timed_email_editor_data($email)) . '">' . esc_html__('Edit', 'email-manager') . '</button>';
            echo '<button type="button" class="button button-small button-link-delete em-timed-delete" aria-label="' . esc_attr__('Delete', 'email-manager') . '" title="' . esc_attr__('Delete', 'email-manager') . '">&times;</button></span></td>';
            echo '</tr>';
        }
        echo '</tbody></table></div>';
        echo '<button type="button" class="button em-seq-add-email">' . esc_html__('+ Add email to this sequence', 'email-manager') . '</button>';
        echo '</div></div>';
        echo '</section>';
    }
}

/**
 * The rows of the Onboarding Emails or Newsletters table.
 *
 * @param string $kind onboarding or newsletter.
 */
function em_render_timed_email_rows($kind)
{
    $emails = em_timed_emails($kind);
    $cols   = $kind === 'newsletter' ? 9 : 4;
    $stats  = $kind === 'newsletter' ? em_timed_email_stats(wp_list_pluck($emails, 'id')) : array();
    $lnames = array();
    foreach ((array) (function_exists('em_get_all_lists') ? em_get_all_lists() : array()) as $l) {
        $lnames[(int) $l['id']] = $l['name'];
    }
    if (!$emails) {
        echo '<tr><td colspan="' . (int) $cols . '">' . esc_html($kind === 'onboarding'
            ? __('No onboarding emails yet. Add the first step of your welcome series.', 'email-manager')
            : __('No newsletters yet. Create one to get started.', 'email-manager')) . '</td></tr>';
        return;
    }
    foreach ($emails as $email) {
        $on = $email['status'] === 'active';
        echo '<tr data-timed-id="' . esc_attr($email['id']) . '">';
        echo '<td><strong class="gdc-list-title">' . esc_html($email['label']) . '</strong><br><span class="description">' . esc_html($email['subject']) . '</span></td>';
        if ($kind === 'onboarding') {
            echo '<td><label><input type="number" class="small-text em-timed-days" min="0" max="365" value="' . esc_attr((int) $email['days']) . '"> ' . esc_html__('days after joining', 'email-manager') . '</label></td>';
            echo '<td><label><input type="checkbox" class="em-timed-toggle" ' . checked($on, true, false) . '> <span class="gdc-list-pill is-' . ($on ? 'active' : 'draft') . '">' . esc_html($on ? __('On', 'email-manager') : __('Off', 'email-manager')) . '</span></label></td>';
        } else {
            $when = $email['sent_at'] !== '' ? mysql2date(get_option('date_format'), get_date_from_gmt($email['sent_at'])) : '—';
            $st   = $stats[$email['id']] ?? array('sent' => 0, 'skipped' => 0, 'people' => 0, 'last' => '', 'opened' => 0, 'clicked' => 0);
            $lid  = isset($email['list_id']) ? (int) $email['list_id'] : 0;
            echo '<td>' . esc_html($lid && isset($lnames[$lid]) ? $lnames[$lid] : __('Chosen people', 'email-manager')) . '</td>';
            echo '<td>' . esc_html(number_format_i18n($st['sent'])) . '</td>';
            echo '<td>' . esc_html(number_format_i18n($st['skipped'])) . '</td>';
            echo '<td>' . esc_html(number_format_i18n($st['opened'] ?? 0)) . '</td>';
            echo '<td>' . esc_html(number_format_i18n($st['clicked'] ?? 0)) . '</td>';
            echo '<td>' . esc_html($when) . '</td>';
            echo '<td><span class="gdc-list-pill is-' . esc_attr($email['status']) . '">' . esc_html(ucfirst($email['status'])) . '</span></td>';
        }
        echo '<td><span class="em-timed-actions"><button type="button" class="button button-small gdc-email-open-editor" data-email-section="timed" data-email-b64="' . esc_attr(em_timed_email_editor_data($email)) . '">' . esc_html__('Edit', 'email-manager') . '</button>';
        echo '<button type="button" class="button button-small button-link-delete em-timed-delete" aria-label="' . esc_attr__('Delete', 'email-manager') . '" title="' . esc_attr__('Delete', 'email-manager') . '">&times;</button></span></td>';
        echo '</tr>';
    }
}

// Talk Flows › Email › Campaigns (2026-12-08).
require_once __DIR__ . '/campaigns.php';
require_once __DIR__ . '/campaign-automation.php'; // per-campaign automation (owner 2026-12-23)
