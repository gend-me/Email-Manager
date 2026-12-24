<?php
/**
 * Talk Flows › Email › Campaigns › Automation (owner 2026-12-23: "each campaign should have their own automation
 * settings and it not be manual code for each, so anyone using the plugin could manage it").
 *
 * Every campaign can carry its own automation, set on its card:
 * - On/off for the whole campaign.
 * - How people join its sequences' lists: as they subscribe (Talk Flows as usual), or from a queue: contacts are
 *   imported (with where each address was published) and added a few a day per list, within the sending hours.
 * - When: weekdays only, from/to hour, time zone (people are added then, so each email goes out about that time).
 * - The letter: sender name and address, plain letter or the site's designed template, opens/clicks tracked or not,
 *   postal address and "why you got this" line in the footer.
 * - Replies (read from the Talk Flows inbox): stop the emails on any reply, a "no thanks" unsubscribes, email the site
 *   admin about replies, optional automatic answer to a "yes".
 * - Stop when the person becomes a member of the site.
 * - 2026-12-24: a "yes" can add them to another list (e.g. one whose sequence sends what they said yes to), and a
 *   social follow-up: people who have not replied some days after their first email are listed, with a message drafted
 *   for the platform they use most (profile links come from the import), for a person to send by hand. Facebook,
 *   Instagram, Threads and LinkedIn give no way to send a first message to someone through their APIs, so nothing here
 *   sends a DM; it opens the conversation and records what was sent.
 *
 * Settings live in the campaign (em_campaigns option, key 'auto'); the queue in {prefix}em_campaign_queue. Nothing here
 * applies to a campaign that has never had automation saved, so campaigns run by other plugins are unchanged.
 */

defined('ABSPATH') || exit;

define('EM_CAMPAIGN_QUEUE_DB_VER', 2); // v2 (2026-12-23): data (extra columns of the import, used as {tokens})

// ─── Storage ─────────────────────────────────────────────────────────────────

function em_campaign_queue_table()
{
    global $wpdb;
    return $wpdb->prefix . 'em_campaign_queue';
}

function em_campaign_queue_install()
{
    if ((int) get_option('em_campaign_queue_db', 0) >= EM_CAMPAIGN_QUEUE_DB_VER) {
        return;
    }
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $t = em_campaign_queue_table();
    dbDelta("CREATE TABLE $t (
        id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
        campaign_id varchar(64) NOT NULL,
        list_id bigint(20) unsigned NOT NULL DEFAULT 0,
        email varchar(190) NOT NULL,
        name varchar(190) NOT NULL DEFAULT '',
        source_url varchar(255) NOT NULL DEFAULT '',
        source_context text NULL,
        data longtext NULL,
        captured_at datetime NULL,
        status varchar(20) NOT NULL DEFAULT 'queued',
        stop_reason varchar(40) NOT NULL DEFAULT '',
        added_at datetime NULL,
        created_at datetime NOT NULL,
        updated_at datetime NOT NULL,
        PRIMARY KEY  (id),
        UNIQUE KEY campaign_email (campaign_id, email),
        KEY campaign_list_status (campaign_id, list_id, status),
        KEY email (email)
    ) {$wpdb->get_charset_collate()};");
    update_option('em_campaign_queue_db', EM_CAMPAIGN_QUEUE_DB_VER, false);
}
add_action('admin_init', 'em_campaign_queue_install');
add_action('em_campaign_auto_tick', 'em_campaign_queue_install', 1);

/** A campaign's automation settings with every default filled in. */
function em_campaign_auto_defaults()
{
    return array(
        'on'        => false,
        'join'      => 'subscribe',          // subscribe | queue
        'daily'     => array(),              // {list_id: new people a day}
        'daily_max' => 50,
        'window'    => array('weekdays' => true, 'from' => 9, 'to' => 12, 'tz' => wp_timezone_string(), 'holidays' => true),
        'from_name' => '',
        'from_email' => '',
        'plain'     => false,
        'track'     => true,
        'address'   => '',
        'reason'    => '',
        'stop_reply' => true,
        'no_unsub'  => true,
        'notify'    => true,
        'yes_on'    => false,
        'yes_subject' => '',
        'yes_text'  => '',
        'yes_list'  => 0,                    // a "yes" also adds them to this list (0 = none)
        'dm'        => array('on' => false, 'days' => 3, 'text' => '', 'note' => ''),   // social follow-up, sent by hand
        'stop_member' => true,
        'require_source' => true,
        'tz_list'   => array(),              // {list_id: time zone} (blank = the sending hours' time zone)
        'thread'    => false,                // follow-ups go out as replies to the first email
        'ramp'      => array(),              // [{date: Y-m-d, n: new people a day}] raised in turn when sending is healthy
        'ramp_done' => array(),              // {date: day it was applied}
        'ramp_told' => array(),              // {date: day the owner was told it waits}
        'test'      => array('on' => false, 'id' => '', 'email_id' => '', 'subject_b' => '', 'html_b' => '', 'started' => ''),
    );
}

/**
 * A plugin that runs a campaign's automation itself (2026-12-23: gend.me's free build outreach, whose people, pages and
 * logos live in its own tables). Filter em_campaign_auto_engine returns, for that campaign, an array:
 *   name    (string)   what runs it, shown on the panel
 *   summary (callable) () => [bool on, string one line]
 *   render  (callable) ($c) echoes the panel's fieldsets (inputs are sent to save as JSON, like the built-in panel)
 *   save    (callable) ($cid, array $in) => true|WP_Error; it checks the user's rights itself
 * Talk Flows then shows that panel and leaves the campaign's sending, queue and replies to the plugin.
 */
function em_campaign_engine($c)
{
    static $cache = array();
    $cid = is_array($c) ? (string) ($c['id'] ?? '') : (string) $c;
    if ($cid === '') {
        return null;
    }
    if (!array_key_exists($cid, $cache)) {
        $cc = is_array($c) ? $c : em_campaign($cid);
        $e  = $cc ? apply_filters('em_campaign_auto_engine', null, $cc) : null;
        $cache[$cid] = (is_array($e) && is_callable($e['render'] ?? null) && is_callable($e['save'] ?? null)) ? $e : null;
    }
    return $cache[$cid];
}

/** The campaign's automation, or null when it has never been set up (the campaign is then left alone). */
function em_campaign_auto($c)
{
    if (!is_array($c)) {
        $c = em_campaign((string) $c);
    }
    if (!is_array($c) || empty($c['auto']) || !is_array($c['auto'])) {
        return null;
    }
    if (em_campaign_engine($c)) {
        return null;   // run by its own plugin: nothing here acts on it
    }
    $a = array_replace(em_campaign_auto_defaults(), $c['auto']);
    $a['window'] = array_replace(em_campaign_auto_defaults()['window'], (array) $a['window']);
    $a['test']   = array_replace(em_campaign_auto_defaults()['test'], (array) $a['test']);
    $a['dm']     = array_replace(em_campaign_auto_defaults()['dm'], (array) $a['dm']);
    return $a;
}

/** The lists a campaign's sequences send to. */
function em_campaign_list_ids($cid)
{
    $ids = array();
    foreach (em_campaign_sequences($cid) as $s) {
        foreach (em_sequence_list_ids($s) as $lid) {
            if (!in_array((int) $lid, $ids, true)) {
                $ids[] = (int) $lid;
            }
        }
    }
    return $ids;
}

/** The campaign a sequence email belongs to, with automation set up, or null. */
function em_campaign_auto_of_email($email)
{
    static $cache = array();
    $sid = is_array($email) ? (string) ($email['sequence_id'] ?? '') : '';
    if ($sid === '') {
        return null;
    }
    if (!array_key_exists($sid, $cache)) {
        $seq = em_sequence($sid);
        $cid = $seq ? (string) ($seq['campaign_id'] ?? '') : '';
        $c   = $cid !== '' ? em_campaign($cid) : null;
        $cache[$sid] = ($c && em_campaign_auto($c)) ? $c : null;
    }
    return $cache[$sid];
}

/**
 * Save a campaign's automation from the page. Checks what a switched-on campaign needs.
 *
 * @return array|WP_Error The saved settings.
 */
function em_campaign_auto_save($cid, array $in)
{
    $all = em_campaigns();
    $at  = null;
    foreach ($all as $i => $x) {
        if ($x['id'] === $cid) {
            $at = $i;
        }
    }
    if ($at === null) {
        return new WP_Error('not_found', __('No such campaign.', 'email-manager'), array('status' => 404));
    }
    if (em_campaign_engine($all[$at])) {
        return new WP_Error('engine', __('This campaign’s automation is run by its own plugin; save it on its panel.', 'email-manager'), array('status' => 400));
    }
    if (!em_campaign_can($all[$at])) {
        return em_campaign_forbidden();
    }
    $a     = em_campaign_auto($all[$at]) ?: em_campaign_auto_defaults();
    $bool  = function ($k) use ($in, &$a) {
        if (array_key_exists($k, $in)) {
            $a[$k] = !empty($in[$k]);
        }
    };
    foreach (array('on', 'plain', 'track', 'stop_reply', 'no_unsub', 'notify', 'yes_on', 'stop_member', 'require_source', 'thread') as $k) {
        $bool($k);
    }
    if (isset($in['join'])) {
        $a['join'] = $in['join'] === 'queue' ? 'queue' : 'subscribe';
    }
    $lists = em_campaign_list_ids($cid);
    if (isset($in['daily'])) {
        $d = array();
        foreach ((array) $in['daily'] as $lid => $n) {
            if (in_array((int) $lid, $lists, true) && (int) $n > 0) {
                $d[(int) $lid] = min(500, (int) $n);
            }
        }
        $a['daily'] = $d;
    }
    if (isset($in['daily_max'])) {
        $a['daily_max'] = max(0, min(2000, (int) $in['daily_max']));
    }
    if (isset($in['window']) && is_array($in['window'])) {
        $w  = $in['window'];
        $tz = isset($w['tz']) ? sanitize_text_field((string) $w['tz']) : $a['window']['tz'];
        if (!in_array($tz, timezone_identifiers_list(), true)) {
            return new WP_Error('bad_tz', __('Choose a time zone from the list, e.g. America/Toronto.', 'email-manager'), array('status' => 400));
        }
        $from = max(0, min(23, (int) ($w['from'] ?? $a['window']['from'])));
        $to   = max(1, min(24, (int) ($w['to'] ?? $a['window']['to'])));
        if ($to <= $from) {
            return new WP_Error('bad_hours', __('The sending hours must end after they start.', 'email-manager'), array('status' => 400));
        }
        $a['window'] = array('weekdays' => !empty($w['weekdays']), 'from' => $from, 'to' => $to, 'tz' => $tz, 'holidays' => !empty($w['holidays']));
    }
    if (isset($in['from_name'])) {
        $a['from_name'] = mb_substr(trim(str_replace(array('"', "\r", "\n"), '', sanitize_text_field((string) $in['from_name']))), 0, 80);
    }
    if (isset($in['from_email'])) {
        $raw = trim((string) $in['from_email']);
        $a['from_email'] = $raw === '' ? '' : em_timed_from_address($raw);
        if ($raw !== '' && $a['from_email'] === '') {
            return new WP_Error('bad_from', sprintf(__('The sender address must be on one of this site’s sending domains: %s.', 'email-manager'), implode(', ', em_timed_from_domains())), array('status' => 400));
        }
    }
    if (isset($in['address'])) {
        $a['address'] = mb_substr(sanitize_textarea_field((string) $in['address']), 0, 300);
    }
    if (isset($in['reason'])) {
        $a['reason'] = mb_substr(sanitize_text_field((string) $in['reason']), 0, 200);
    }
    if (isset($in['yes_subject'])) {
        $a['yes_subject'] = mb_substr(sanitize_text_field((string) $in['yes_subject']), 0, 200);
    }
    if (isset($in['yes_text'])) {
        $a['yes_text'] = mb_substr(sanitize_textarea_field((string) $in['yes_text']), 0, 4000);
    }
    if (isset($in['yes_list'])) {
        $yl = (int) $in['yes_list'];
        if ($yl && !em_get_list($yl)) {
            return new WP_Error('bad_list', __('Choose a list for the people who say yes, or none.', 'email-manager'), array('status' => 400));
        }
        if ($yl && in_array($yl, $lists, true)) {
            return new WP_Error('bad_list', __('People who say yes leave this campaign’s lists, so choose another list for them.', 'email-manager'), array('status' => 400));
        }
        $a['yes_list'] = $yl;
    }
    // Social follow-up (sent by hand): after how many days, and the message (LinkedIn gets the short note).
    if (isset($in['dm']) && is_array($in['dm'])) {
        $dm = $in['dm'];
        $a['dm'] = array(
            'on'   => !empty($dm['on']),
            'days' => max(0, min(30, (int) ($dm['days'] ?? $a['dm']['days']))),
            'text' => mb_substr(sanitize_textarea_field((string) ($dm['text'] ?? $a['dm']['text'])), 0, 1000),
            'note' => mb_substr(sanitize_textarea_field((string) ($dm['note'] ?? $a['dm']['note'])), 0, 300),
        );
        if ($a['dm']['on'] && trim($a['dm']['text']) === '') {
            return new WP_Error('no_dm', __('Write the social follow-up message, or switch it off.', 'email-manager'), array('status' => 400));
        }
    }
    // Each list's own time zone (blank = the sending hours' one).
    if (isset($in['tz_list'])) {
        $tzl = array();
        foreach ((array) $in['tz_list'] as $lid => $tz) {
            $tz = sanitize_text_field((string) $tz);
            if ($tz === '' || !in_array((int) $lid, $lists, true)) {
                continue;
            }
            if (!in_array($tz, timezone_identifiers_list(), true)) {
                return new WP_Error('bad_tz', sprintf(__('“%s” is not a time zone from the list.', 'email-manager'), $tz), array('status' => 400));
            }
            $tzl[(int) $lid] = $tz;
        }
        $a['tz_list'] = $tzl;
    }
    // Planned steps up of the daily amounts: [{date, n}], kept in date order.
    if (isset($in['ramp'])) {
        $ramp = array();
        foreach ((array) $in['ramp'] as $r) {
            $d = sanitize_text_field((string) ($r['date'] ?? ''));
            $n = (int) ($r['n'] ?? 0);
            if ($d === '' && $n <= 0) {
                continue;
            }
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) || $n <= 0) {
                return new WP_Error('bad_ramp', __('Each step up needs a date (YYYY-MM-DD) and a number of new people a day.', 'email-manager'), array('status' => 400));
            }
            $ramp[$d] = min(500, $n);
        }
        ksort($ramp);
        $a['ramp'] = array();
        foreach ($ramp as $d => $n) {
            $a['ramp'][] = array('date' => $d, 'n' => $n);
        }
    }
    // The A/B test: one email, its subject B and/or letter B. A change starts a new test (results count from then).
    if (isset($in['test']) && is_array($in['test'])) {
        $t   = $in['test'];
        $old = $a['test'];
        $new = array(
            'on'        => !empty($t['on']),
            'email_id'  => sanitize_key((string) ($t['email_id'] ?? '')),
            'subject_b' => mb_substr(sanitize_text_field((string) ($t['subject_b'] ?? '')), 0, 200),
            'html_b'    => wp_kses_post((string) ($t['html_b'] ?? '')),
        );
        $mine = array();
        foreach (em_campaign_sequences($cid) as $sq) {
            foreach (em_sequence_emails($sq['id']) as $e) {
                $mine[] = $e['id'];
            }
        }
        if ($new['on'] && (!in_array($new['email_id'], $mine, true) || (trim($new['subject_b']) === '' && trim(wp_strip_all_tags($new['html_b'])) === ''))) {
            return new WP_Error('bad_test', __('For the test, choose one of this campaign’s emails and write its subject B, its letter B, or both.', 'email-manager'), array('status' => 400));
        }
        $changed = $new['email_id'] !== $old['email_id'] || $new['subject_b'] !== $old['subject_b'] || $new['html_b'] !== $old['html_b'] || ($new['on'] && !$old['on']);
        $new['id']      = $changed ? uniqid('t') : (string) $old['id'];
        $new['started'] = $changed ? ($new['on'] ? current_time('mysql', true) : '') : (string) $old['started'];
        $a['test'] = $new;
    }
    // What a switched-on campaign needs.
    if ($a['on']) {
        if (!$lists) {
            return new WP_Error('no_list', __('Give at least one of this campaign’s sequences a list before switching the automation on.', 'email-manager'), array('status' => 400));
        }
        if ($a['join'] === 'queue' && trim($a['address']) === '') {
            return new WP_Error('no_address', __('Emails to people who did not sign up must carry your postal address (anti-spam laws such as CASL and CAN-SPAM). Add it under The letter.', 'email-manager'), array('status' => 400));
        }
        if ($a['yes_on'] && (trim($a['yes_text']) === '' || trim($a['yes_subject']) === '')) {
            return new WP_Error('no_yes', __('Write the automatic answer (subject and text), or switch it off.', 'email-manager'), array('status' => 400));
        }
    }
    $all[$at]['auto']       = $a;
    $all[$at]['updated_at'] = current_time('mysql', true);
    update_option(EM_CAMPAIGNS_OPTION, array_values($all), false);
    return $a;
}

// ─── Queue: import ───────────────────────────────────────────────────────────

/**
 * Add contacts to a campaign's queue for one of its lists. Each row: email, name, source_url, source_context,
 * captured_at. @return array {queued, skipped {reason: n}}
 */
function em_campaign_queue_import($cid, $list_id, array $rows)
{
    global $wpdb;
    em_campaign_queue_install();
    $c = em_campaign($cid);
    $a = $c ? em_campaign_auto($c) : null;
    if (!$c || !in_array((int) $list_id, em_campaign_list_ids($cid), true)) {
        return new WP_Error('bad_list', __('Choose one of this campaign’s lists.', 'email-manager'), array('status' => 400));
    }
    $need_src = $a ? !empty($a['require_source']) : true;
    $sup  = em_campaign_suppressed($c);
    $t    = em_campaign_queue_table();
    $now  = current_time('mysql', true);
    $out  = array('queued' => 0, 'skipped' => array());
    $skip = function ($why) use (&$out) {
        $out['skipped'][$why] = ($out['skipped'][$why] ?? 0) + 1;
    };
    foreach (array_slice($rows, 0, 2000) as $row) {
        $row   = (array) $row;
        $email = strtolower(sanitize_email(mb_substr((string) ($row['email'] ?? ''), 0, 190)));
        if (!is_email($email)) {
            $skip('bad_email');
            continue;
        }
        $src = esc_url_raw(trim((string) ($row['source_url'] ?? '')), array('http', 'https'));
        if ($need_src && $src === '') {
            $skip('no_source');
            continue;
        }
        if (em_is_unsubscribed($email)) {
            $skip('unsubscribed');
            continue;
        }
        if (get_user_by('email', $email)) {
            $skip('already_a_member');
            continue;
        }
        if (isset($sup[$email])) {
            $skip($sup[$email]);
            continue;
        }
        $why = (string) apply_filters('em_campaign_import_skip', '', $row, $email, $c);
        if ($why !== '') {
            $skip(sanitize_key($why));
            continue;
        }
        if ($wpdb->get_var($wpdb->prepare("SELECT id FROM $t WHERE campaign_id = %s AND email = %s", $cid, $email))) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- table name
            $skip('already_queued');
            continue;
        }
        $cap = strtotime((string) ($row['captured_at'] ?? ''));
        // Every other column of the import, kept for the emails' {words} (e.g. {city}).
        $data = array();
        foreach ((array) ($row['data'] ?? array()) as $k => $v) {
            $k = sanitize_key((string) $k);
            if ($k !== '' && $k[0] !== '_' && count($data) < 30 && !in_array($k, array('first_name', 'unsubscribe_url'), true)) {   // _keys: the campaign's own notes
                $data[$k] = mb_substr(sanitize_text_field((string) $v), 0, 500);
            }
        }
        $ok  = $wpdb->insert($t, array(
            'campaign_id' => $cid, 'list_id' => (int) $list_id, 'email' => $email,
            'name' => mb_substr(sanitize_text_field((string) ($row['name'] ?? '')), 0, 190),
            'source_url' => mb_substr($src, 0, 255),
            'source_context' => mb_substr(sanitize_textarea_field((string) ($row['source_context'] ?? '')), 0, 600),
            'data' => $data ? wp_json_encode($data) : null,
            'captured_at' => $cap ? gmdate('Y-m-d H:i:s', $cap) : $now,
            'status' => 'queued', 'created_at' => $now, 'updated_at' => $now,
        ));
        if ($ok) {
            $out['queued']++;
        } else {
            $skip('db');
        }
    }
    return $out;
}

/** Counts per list: queued, added, stopped (and why), replied. */
function em_campaign_queue_counts($cid)
{
    global $wpdb;
    $t = em_campaign_queue_table();
    if (!$wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $t))) {
        return array();
    }
    $out = array();
    foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT list_id, status, stop_reason, COUNT(*) n FROM $t WHERE campaign_id = %s GROUP BY list_id, status, stop_reason", $cid)) as $r) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
        $l = (int) $r->list_id;
        $out[$l] = $out[$l] ?? array('queued' => 0, 'added' => 0, 'stopped' => 0, 'replied' => 0, 'why' => array());
        if ($r->status === 'stopped') {
            $out[$l]['stopped'] += (int) $r->n;
            if (in_array($r->stop_reason, array('replied', 'replied_yes', 'declined'), true)) {
                $out[$l]['replied'] += (int) $r->n;
            }
            $out[$l]['why'][$r->stop_reason] = ($out[$l]['why'][$r->stop_reason] ?? 0) + (int) $r->n;
        } elseif (isset($out[$l][$r->status])) {
            $out[$l][$r->status] += (int) $r->n;
        }
    }
    return $out;
}

// ─── Hourly run ──────────────────────────────────────────────────────────────

add_action('init', function () {
    if (!wp_next_scheduled('em_campaign_auto_tick')) {
        wp_schedule_event(time() + 900, 'hourly', 'em_campaign_auto_tick');
    }
});
add_action('em_campaign_auto_tick', 'em_campaign_auto_tick');

function em_campaign_auto_tick()
{
    global $wpdb;
    if (!$wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', em_campaign_queue_table()))) {
        return;
    }
    if (!$wpdb->get_var("SELECT GET_LOCK('em_campaign_auto_tick', 0)")) {
        return;
    }
    try {
        foreach (em_campaigns() as $c) {
            $a = em_campaign_auto($c);
            if (!$a || !$a['on']) {
                continue;
            }
            em_campaign_auto_stop_checks($c, $a);
            if ($a['join'] === 'queue') {
                $a = em_campaign_auto_ramp($c, $a);
                em_campaign_auto_drip($c, $a);
            }
        }
        em_campaign_queue_retention();
    } finally {
        $wpdb->query("SELECT RELEASE_LOCK('em_campaign_auto_tick')");
    }
}

/** The time zone of one of the campaign's lists: its own, else the sending hours' one. */
function em_campaign_auto_tz($a, $lid = 0)
{
    $tz = (string) ($a['tz_list'][(int) $lid] ?? '');
    return $tz !== '' ? $tz : ((string) $a['window']['tz'] ?: 'UTC');
}

/** Is it sending time for this campaign (and list) now? */
function em_campaign_auto_in_window($a, $lid = 0)
{
    $w = $a['window'];
    try {
        $now = new DateTime('now', new DateTimeZone(em_campaign_auto_tz($a, $lid)));
    } catch (Exception $e) {
        return false;
    }
    if (!empty($w['weekdays']) && (int) $now->format('N') >= 6) {
        return false;
    }
    if (!empty($w['holidays']) && in_array($now->format('m-d'), (array) apply_filters('em_campaign_skip_days', array('12-25', '12-26', '01-01')), true)) {
        return false;
    }
    $h = (int) $now->format('G');
    return $h >= (int) $w['from'] && $h < (int) $w['to'];
}

/** Start of today in the list's (or campaign's) time zone, as UTC. */
function em_campaign_auto_day_start($a, $lid = 0)
{
    try {
        $d = new DateTime('today', new DateTimeZone(em_campaign_auto_tz($a, $lid)));
        $d->setTimezone(new DateTimeZone('UTC'));
        return $d->format('Y-m-d H:i:s');
    } catch (Exception $e) {
        return gmdate('Y-m-d 00:00:00');
    }
}

/** Adds queued people to their lists, within each list's daily amount and the campaign's maximum. */
function em_campaign_auto_drip($c, $a)
{
    global $wpdb;
    $t     = em_campaign_queue_table();
    $since = em_campaign_auto_day_start($a);
    $sup   = em_campaign_suppressed($c);
    $room  = (int) $a['daily_max'] - (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $t WHERE campaign_id = %s AND added_at >= %s", $c['id'], $since)); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
    $added = 0;
    foreach ((array) $a['daily'] as $lid => $n) {
        if ($room <= 0) {
            break;
        }
        if (!em_get_list((int) $lid) || !em_campaign_auto_in_window($a, (int) $lid)) {
            continue;
        }
        // Nobody is added while no switched-on sequence of this campaign sends to the list: people added before a
        // sequence is switched on never get its emails.
        $live = false;
        foreach (em_campaign_sequences($c['id']) as $s) {
            if ($s['status'] === 'active' && in_array((int) $lid, em_sequence_list_ids($s), true)) {
                $live = true;
            }
        }
        if (!$live) {
            continue;
        }
        $left = min($room, (int) $n - (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $t WHERE campaign_id = %s AND list_id = %d AND added_at >= %s", $c['id'], (int) $lid, em_campaign_auto_day_start($a, (int) $lid)))); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
        for ($round = 0; $round < 5 && $left > 0; $round++) {
            $rows = $wpdb->get_results($wpdb->prepare("SELECT * FROM $t WHERE campaign_id = %s AND list_id = %d AND status = 'queued' ORDER BY id ASC LIMIT %d", $c['id'], (int) $lid, $left)); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
            if (!$rows) {
                break;
            }
            foreach ($rows as $p) {
                // Checked again now: anything may have changed since the import.
                if (em_is_unsubscribed($p->email)) {
                    em_campaign_queue_set($p->id, 'stopped', 'unsubscribed');
                    continue;
                }
                if (!empty($a['stop_member']) && get_user_by('email', $p->email)) {
                    em_campaign_queue_set($p->id, 'stopped', 'member');
                    continue;
                }
                if (isset($sup[strtolower($p->email)])) {
                    em_campaign_queue_set($p->id, 'stopped', $sup[strtolower($p->email)]);
                    continue;
                }
                $why = (string) apply_filters('em_campaign_queue_skip', '', $p, $c);
                if ($why !== '') {
                    em_campaign_queue_set($p->id, 'stopped', sanitize_key($why));
                    continue;
                }
                $r = em_add_subscriber($p->email, (string) $p->name, '', array((int) $lid));
                if (!$r || is_wp_error($r)) {
                    em_campaign_queue_set($p->id, 'stopped', 'add_failed');
                    continue;
                }
                $wpdb->update($t, array('status' => 'added', 'added_at' => current_time('mysql', true), 'updated_at' => current_time('mysql', true)), array('id' => $p->id));
                $added++;
                $room--;
                if (--$left <= 0) {
                    break;
                }
            }
        }
    }
    return $added;
}

function em_campaign_queue_set($id, $status, $reason = '')
{
    global $wpdb;
    $wpdb->update(em_campaign_queue_table(), array('status' => $status, 'stop_reason' => $reason, 'updated_at' => current_time('mysql', true)), array('id' => (int) $id));
}

/** Leaves the campaign: off its list, so no further sequence email reaches them. */
function em_campaign_queue_stop($p, $reason)
{
    $s = em_get_subscriber($p->email);
    if ($s && !empty($s->id)) {
        em_remove_subscriber((int) $s->id, (int) $p->list_id);
    }
    em_campaign_queue_set($p->id, 'stopped', $reason);
}

/** Unsubscribed, became a member, replied, or an email could not be delivered: the emails stop. */
function em_campaign_auto_stop_checks($c, $a)
{
    global $wpdb;
    $t     = em_campaign_queue_table();
    $msg   = $wpdb->prefix . 'gdc_inbox_messages';
    $log   = $wpdb->prefix . 'gdc_email_tracking';
    $sub   = $wpdb->prefix . 'gdc_email_subscribers';
    $inbox = !empty($a['stop_reply']) && (bool) $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $msg));
    $sup   = em_campaign_suppressed($c);
    foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT * FROM $t WHERE campaign_id = %s AND status = 'added' ORDER BY id ASC LIMIT 2000", $c['id'])) as $p) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
        if (em_is_unsubscribed($p->email)) {
            em_campaign_queue_set($p->id, 'stopped', 'unsubscribed');
            continue;
        }
        if (!empty($a['stop_member']) && get_user_by('email', $p->email)) {
            em_campaign_queue_stop($p, 'member');
            continue;
        }
        if (isset($sup[strtolower($p->email)])) {
            em_campaign_queue_stop($p, $sup[strtolower($p->email)]);
            continue;
        }
        if ($inbox && ($r = em_campaign_reply_of($p, $msg))) {
            em_campaign_on_reply($c, $a, $p, $r);
            continue;
        }
        if ($wpdb->get_var($wpdb->prepare("SELECT t.id FROM $log t INNER JOIN $sub s ON s.id = t.subscriber_id WHERE s.email = %s AND t.event_type = 'delivery_failed' LIMIT 1", $p->email))) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
            em_campaign_queue_stop($p, 'delivery_failed');
        }
    }
}

/** The first reply from this person since they were added that is not an auto-reply, with its kind (no|yes|other).
 * Inbox received_at is UTC (current_time('mysql', 1)), like added_at. */
function em_campaign_reply_of($p, $table)
{
    global $wpdb;
    $rows = $wpdb->get_results($wpdb->prepare("SELECT id, message_id, subject, body_plain FROM $table WHERE received_at >= %s AND ( sender = %s OR sender LIKE %s ) ORDER BY id ASC LIMIT 20", (string) $p->added_at, $p->email, '%<' . $wpdb->esc_like($p->email) . '>%')); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
    // 2026-12-23 (owner's live test): a reply counts for this campaign when its subject answers one of the campaign's
    // emails. A message with another subject counts only when the person is in no other running campaign: someone in
    // two campaigns once had their "yes" to one taken as the answer to both.
    $pats = em_campaign_subject_patterns((string) $p->campaign_id);
    $alone = !(int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM ' . em_campaign_queue_table() . " WHERE email = %s AND status = 'added' AND campaign_id <> %s", $p->email, (string) $p->campaign_id)); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
    $loose = null;
    foreach ((array) $rows as $r) {
        $k = em_campaign_reply_kind((string) $r->subject, (string) $r->body_plain);
        if ($k === 'auto') {
            continue;
        }
        $r->kind = $k;
        $subj = em_campaign_subject_norm((string) $r->subject);
        foreach ($pats as $re) {
            if (preg_match($re, $subj)) {
                return $r;
            }
        }
        if ($loose === null && $alone && !em_campaign_subject_is_other($subj, (string) $p->campaign_id)) {
            $loose = $r;
        }
    }
    return $loose;
}

/** A subject without Re:/Fwd: prefixes, spacing evened out, lower case. */
function em_campaign_subject_norm($s)
{
    $s = html_entity_decode((string) $s, ENT_QUOTES, 'UTF-8');
    while (preg_match('/^\s*(re|aw|fw|fwd|tr|sv)\s*(\[\d+\])?\s*:\s*/iu', $s)) {
        $s = preg_replace('/^\s*(re|aw|fw|fwd|tr|sv)\s*(\[\d+\])?\s*:\s*/iu', '', $s);
    }
    return mb_strtolower(trim(preg_replace('/\s+/u', ' ', $s)));
}

/** Patterns matching the subjects of a campaign's emails ({tokens} match anything). */
function em_campaign_subject_patterns($cid)
{
    static $cache = array();
    if (isset($cache[$cid])) {
        return $cache[$cid];
    }
    $out = array();
    foreach (em_campaign_sequences($cid) as $s) {
        foreach (em_sequence_emails($s['id']) as $e) {
            $subj = em_campaign_subject_norm((string) ($e['subject'] ?? ''));
            if ($subj === '') {
                continue;
            }
            $parts = preg_split('/\{[a-z0-9_]+\}/', $subj);
            $out[] = '/^' . implode('.*', array_map(function ($x) { return preg_quote($x, '/'); }, $parts)) . '$/u';
        }
    }
    // The A/B test's subject B answers this campaign too.
    $a = em_campaign_auto($cid);
    if ($a && trim((string) $a['test']['subject_b']) !== '') {
        $parts = preg_split('/\{[a-z0-9_]+\}/', em_campaign_subject_norm($a['test']['subject_b']));
        $out[] = '/^' . implode('.*', array_map(function ($x) { return preg_quote($x, '/'); }, $parts)) . '$/u';
    }
    return $cache[$cid] = $out;
}

/** Does this subject answer an email of some other campaign? */
function em_campaign_subject_is_other($subj, $cid)
{
    foreach (em_campaigns() as $c) {
        if ($c['id'] === $cid) {
            continue;
        }
        foreach (em_campaign_subject_patterns($c['id']) as $re) {
            if (preg_match($re, $subj)) {
                return true;
            }
        }
    }
    return false;
}

/** The reply's own words (quoted text below it cut off). */
function em_campaign_reply_top($body)
{
    $top = array();
    foreach (preg_split("/\r\n|\r|\n/", (string) $body) as $line) {
        if (preg_match('/^\s*>|^\s*On .{4,200}wrote:?\s*$|^\s*-{2,}\s*(Original|Forwarded) Message|^\s*(From|Sent|De|Envoyé)\s*:|^\s*Sent from my\b|^\s*Le .{4,200}a écrit\s*:?\s*$/iu', $line)) {
            break;
        }
        $top[] = $line;
    }
    return trim(implode("\n", $top));
}

/** What a reply says: auto (out of office and the like), no, yes or other. */
function em_campaign_reply_kind($subject, $body)
{
    $t = trim(preg_replace('/\s+/u', ' ', mb_substr(em_campaign_reply_top($body), 0, 1200)));
    if (preg_match('/out of (the )?office|auto(matic)?[- ]?(reply|response)|away from (the|my) office|on (vacation|holiday|leave)|annual leave|i am currently away|i\'?m currently away|will be back (on|in)|limited access to email|absence|thank you for (your )?(email|message|contacting|reaching out).{0,120}?\bwe (will|shall)\b.{0,40}?(get back|respond|reply|be in touch)/iu', $subject . ' ' . $t)) {
        return 'auto';
    }
    // 2026-12-24: help desk acknowledgements ("We received your email request! Someone from our team will get back to
    // you…", "-- Please reply above this line --", ticket numbers) stopped a person's follow-ups as if they had answered.
    if (preg_match('/please (type your )?reply above this line|this is an automated (message|response|reply|email)|\b(ticket|request|case) (#|no\.?|number|id)\s*:?\s*\[?#?[a-z0-9-]*\d|\bwe(\'ve| have)? (received|got) your (email|message|request|enquiry|inquiry|note|ticket)\b.{0,200}?(someone|our team|a member of|as soon as possible|business hours|within \d+)/iu', $subject . ' ' . $t)) {
        return 'auto';
    }
    if (preg_match('/\b(remove|unsubscribe|stop (emailing|sending|contacting)|do not (email|contact|send)|don[’\']?t (email|contact|send)|take (us|me) off|no,? thanks?( you)?|not interested|no need|we[’\']?re (all )?set|we are (all )?set)\b|^\W*no\b/iu', $t)) {
        return 'no';
    }
    if (preg_match('/^\W*(yes|yeah|yep|yup|sure|ok|okay|absolutely|definitely|of course|please do|go ahead|sounds good|let[’\']?s do it)\b|\b(i[’\']?m|we[’\']?re|we are|i am) (very |definitely )?interested\b|\b(sounds (good|great|interesting)|go ahead|please (send|do)|send (it|me|us))\b/iu', $t)) {
        return 'yes';
    }
    return 'other';
}

/** A reply: no → unsubscribed (when set) and stopped; yes → stopped and answered (when set); other → stopped. */
function em_campaign_on_reply($c, $a, $p, $r)
{
    if ($r->kind === 'no') {
        if (!empty($a['no_unsub'])) {
            em_unsubscribe($p->email);
        }
        em_campaign_queue_stop($p, 'declined');
    } else {
        em_campaign_queue_stop($p, $r->kind === 'yes' ? 'replied_yes' : 'replied');
    }
    $sent   = $r->kind === 'yes' && !empty($a['yes_on']) ? em_campaign_auto_answer($a, $p, $r) : false;
    $joined = $r->kind === 'yes' ? em_campaign_yes_join($a, $p) : '';
    if (empty($a['notify'])) {
        return;
    }
    $who  = $p->name !== '' ? $p->name : $p->email;
    $what = $r->kind === 'no' ? __('said no thanks', 'email-manager') : ($r->kind === 'yes' ? __('said yes', 'email-manager') : __('replied', 'email-manager'));
    $body = sprintf(__('%1$s (%2$s) %3$s to the "%4$s" campaign. Their emails have stopped.', 'email-manager'), $who, $p->email, $what, $c['name']) . "\n\n"
        . ($r->kind === 'yes' && $sent ? __('Your automatic answer went to them.', 'email-manager') . "\n\n" : '')
        . ($joined !== '' ? sprintf(__('They were added to the list "%s", whose emails answer them.', 'email-manager'), $joined) . "\n\n" : '')
        . ($r->kind === 'yes' && !$sent && $joined === '' ? __('No automatic answer was sent: answer them yourself.', 'email-manager') . "\n\n" : '')
        . ($r->kind === 'no' ? '' : __('They wrote:', 'email-manager') . "\n" . mb_substr(em_campaign_reply_top(wp_strip_all_tags((string) $r->body_plain)), 0, 1500) . "\n\n")
        . __('Answer from the Talk Flows inbox:', 'email-manager') . ' ' . admin_url('admin.php?page=talk-flows') . "\n";
    wp_mail(get_option('admin_email'), sprintf('[%s] %s: %s %s', wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES), $c['name'], $who, $what), $body);
}

/** A "yes" adds them to the campaign's yes list, when it has one (its sequences then send what they said yes to).
 * @return string The list's name, or '' when nobody was added. */
function em_campaign_yes_join($a, $p)
{
    $lid = (int) ($a['yes_list'] ?? 0);
    $l   = $lid ? em_get_list($lid) : null;
    if (!$l || em_is_unsubscribed($p->email)) {
        return '';
    }
    $r = em_add_subscriber($p->email, (string) $p->name, '', array($lid));
    return $r && !is_wp_error($r) ? (string) $l->name : '';
}

/** The automatic answer to a "yes", from the campaign's sender, in the same conversation. */
function em_campaign_auto_answer($a, $p, $r)
{
    $from = $a['from_email'] !== '' ? $a['from_email'] : '';
    $subj = (string) $r->subject;
    while (preg_match('/^\s*(re|aw|fw|fwd|tr)\s*:\s*/i', $subj)) {
        $subj = preg_replace('/^\s*(re|aw|fw|fwd|tr)\s*:\s*/i', '', $subj);
    }
    $subject = trim($subj) !== '' ? 'Re: ' . $subj : $a['yes_subject'];
    $plain = array_map(function ($v) { return wp_specialchars_decode(wp_strip_all_tags((string) $v), ENT_QUOTES); }, em_campaign_row_tokens(em_campaign((string) $p->campaign_id), $p));
    $plain['{first_name}'] = $plain['{name}'];
    $text = strtr($a['yes_text'], $plain) . "\n\n--\n" . em_campaign_footer_text($a, $p->email);
    $headers = array('Content-Type: text/plain; charset=UTF-8');
    if ($from !== '') {
        $headers[] = 'From: "' . ($a['from_name'] !== '' ? $a['from_name'] : wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES)) . '" <' . $from . '>';
    }
    $mid = trim((string) $r->message_id, "<> \t");
    if ($mid !== '') {
        $headers[] = 'In-Reply-To: <' . $mid . '>';
        $headers[] = 'References: <' . $mid . '>';
    }
    return (bool) wp_mail($p->email, $subject, $text, $headers);
}

/** A reply is acted on within a minute, not at the next hourly run. */
add_action('em_inbox_message_inserted', function () {
    if (!wp_next_scheduled('em_campaign_auto_replies')) {
        wp_schedule_single_event(time() + 30, 'em_campaign_auto_replies');
    }
}, 20);
add_action('em_campaign_auto_replies', function () {
    global $wpdb;
    if (!$wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', em_campaign_queue_table()))) {
        return;
    }
    foreach (em_campaigns() as $c) {
        $a = em_campaign_auto($c);
        if ($a && $a['on']) {
            em_campaign_auto_stop_checks($c, $a);
        }
    }
});

/** 12 months after someone was added (or imported, if never added) their queue row goes. */
function em_campaign_queue_retention()
{
    if (get_transient('em_campaign_queue_retention')) {
        return;
    }
    set_transient('em_campaign_queue_retention', 1, 23 * HOUR_IN_SECONDS);
    global $wpdb;
    $t   = em_campaign_queue_table();
    $cut = gmdate('Y-m-d H:i:s', time() - 365 * DAY_IN_SECONDS);
    foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT * FROM $t WHERE COALESCE(added_at, created_at) < %s LIMIT 500", $cut)) as $p) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
        if ($p->status === 'added') {
            em_campaign_queue_stop($p, 'retention');
        }
        $wpdb->delete($t, array('id' => (int) $p->id));
    }
}

/** A deleted campaign's queue goes with it. */
add_action('em_campaign_deleted', function ($cid) {
    global $wpdb;
    $t = em_campaign_queue_table();
    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $t))) {
        $wpdb->delete($t, array('campaign_id' => (string) $cid));
    }
});

// ─── Sending: sender, letter, footer, tracking ───────────────────────────────

/** This person's queue row in a campaign (null when they joined another way). */
function em_campaign_row($cid, $to)
{
    global $wpdb;
    static $cache = array();
    $k = $cid . '|' . strtolower(trim((string) $to));
    if (!array_key_exists($k, $cache)) {
        $t = em_campaign_queue_table();
        $cache[$k] = $wpdb->get_row($wpdb->prepare("SELECT * FROM $t WHERE campaign_id = %s AND email = %s", $cid, strtolower(trim((string) $to)))); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
    }
    return $cache[$k];
}

/**
 * The {words} for one person (escaped): {name}, {business_name}, and every extra column of their import, e.g. {city}.
 * Filter em_campaign_tokens lets a plugin add its own (it gets the row with ->data decoded).
 */
function em_campaign_row_tokens($c, $p, $email = null)
{
    $name = $p && (string) $p->name !== '' ? (string) $p->name : '';
    $fill = array(
        '{name}'          => esc_html($name !== '' ? $name : __('there', 'email-manager')),
        '{business_name}' => esc_html($name !== '' ? $name : __('your business', 'email-manager')),
    );
    $data = $p && !empty($p->data) ? (array) json_decode((string) $p->data, true) : array();
    foreach ($data as $k => $v) {
        $k = (string) $k;
        if (is_scalar($v) && $k !== '' && $k[0] !== '_') {
            $fill['{' . sanitize_key($k) . '}'] = esc_html((string) $v);
        }
    }
    if ($p) {
        $p->data_array = $data;
    }
    return (array) apply_filters('em_campaign_tokens', $fill, $p, $email, $c);
}

/** 'a' or 'b' for this person while the campaign's A/B test runs on this email ('' otherwise). */
function em_campaign_test_variant($a, $p, $email_id = '')
{
    $t = $a['test'];
    if (empty($t['on']) || $t['id'] === '' || !$p || empty($p->added_at) || (string) $p->added_at < (string) $t['started']) {
        return '';
    }
    if ($email_id !== '' && $email_id !== $t['email_id']) {
        return '';
    }
    return crc32($t['id'] . '|' . strtolower((string) $p->email)) % 2 === 0 ? 'a' : 'b';
}

/** The campaign's sender, its A/B test letter, and "Re:" follow-ups in one conversation. */
add_filter('em_timed_email_prepare', function ($email, $to = '') {
    $c = em_campaign_auto_of_email($email);
    if (!$c) {
        return $email;
    }
    $a = em_campaign_auto($c);
    if (trim((string) ($email['from_email'] ?? '')) === '' && $a['from_email'] !== '') {
        $email['from_email'] = $a['from_email'];
    }
    if (trim((string) ($email['from_name'] ?? '')) === '' && $a['from_name'] !== '') {
        $email['from_name'] = $a['from_name'];
    }
    $p = em_campaign_row($c['id'], $to);
    if (!$p) {
        return $email;
    }
    // A/B test: half the people get subject B and/or letter B (by a hash of their address, so always the same half).
    if (em_campaign_test_variant($a, $p, (string) $email['id']) === 'b') {
        if (trim((string) $a['test']['subject_b']) !== '') {
            $email['subject'] = $a['test']['subject_b'];
        }
        if (trim(wp_strip_all_tags((string) $a['test']['html_b'])) !== '') {
            $email['html'] = $a['test']['html_b'];
        }
    }
    // Follow-ups as replies to the first email: "Re: <first subject>", with In-Reply-To / References.
    if (!empty($a['thread'])) {
        $steps = em_sequence_emails((string) $email['sequence_id']);
        $first = $steps[0] ?? null;
        if ($first) {
            $dom = substr((string) strrchr((string) (($email['from_email'] ?? '') ?: get_option('admin_email')), '@'), 1) ?: (string) wp_parse_url(home_url(), PHP_URL_HOST);
            $mid = '<cmp-' . substr(md5(strtolower((string) $to) . '|' . $c['id'] . '|' . $email['sequence_id']), 0, 24) . '@' . $dom . '>';
            $is_first = (string) $first['id'] === (string) $email['id'];
            if (!$is_first) {
                $fs = em_campaign_test_variant($a, $p, (string) $first['id']) === 'b' && trim((string) $a['test']['subject_b']) !== '' ? $a['test']['subject_b'] : (string) $first['subject'];
                $email['subject'] = 'Re: ' . $fs;
            }
            $GLOBALS['em_campaign_thread'] = array('to' => strtolower(trim((string) $to)), 'mid' => $mid, 'first' => $is_first);
        }
    }
    return $email;
}, 10, 2);

/** The thread headers for the one email they were made for. */
add_filter('em_timed_email_headers', function ($headers, $email, $to) {
    $x = $GLOBALS['em_campaign_thread'] ?? null;
    if (!$x || $x['to'] !== strtolower(trim((string) $to))) {
        return $headers;
    }
    unset($GLOBALS['em_campaign_thread']);
    if ($x['first']) {
        $headers[] = 'Message-Id: ' . $x['mid'];   // PHPMailer: moved onto its own Message-ID below
    } else {
        $headers[] = 'In-Reply-To: ' . $x['mid'];
        $headers[] = 'References: ' . $x['mid'];
    }
    return $headers;
}, 10, 3);

/** With PHPMailer, a Message-Id from the headers becomes its MessageID (it would otherwise send two). */
add_action('phpmailer_init', function ($phpmailer) {
    $keep = array();
    $mid  = '';
    foreach ((array) $phpmailer->getCustomHeaders() as $h) {
        if (strtolower((string) $h[0]) === 'message-id') {
            $mid = trim((string) $h[1]);
        } else {
            $keep[] = $h;
        }
    }
    if ($mid === '') {
        return;
    }
    $phpmailer->clearCustomHeaders();
    foreach ($keep as $h) {
        $phpmailer->addCustomHeader($h[0], $h[1]);
    }
    $phpmailer->MessageID = $mid;
}, 1002);

/** {name}, {business_name} and the import's extra columns. */
add_filter('em_timed_email_tokens', function ($fill, $email = array(), $to = '', $user = null) {
    $c = em_campaign_auto_of_email($email);
    if (!$c) {
        return $fill;
    }
    return array_merge($fill, em_campaign_row_tokens($c, em_campaign_row($c['id'], $to), $email));
}, 5, 4);

add_filter('em_timed_email_tokens', function ($fill, $email = array()) {
    if (!em_campaign_auto_of_email($email)) {
        return $fill;
    }
    // A {word} this person's import has no column for is left out rather than sent as written.
    if (preg_match_all('/\{[a-z0-9_]+\}/', (string) ($email['subject'] ?? '') . ' ' . (string) ($email['html'] ?? ''), $m)) {
        foreach (array_unique($m[0]) as $tok) {
            if (!isset($fill[$tok])) {
                $fill[$tok] = '';
            }
        }
    }
    return $fill;
}, 999, 2);

add_filter('em_timed_email_track', function ($on, $email) {
    $c = em_campaign_auto_of_email($email);
    return $c && !em_campaign_auto($c)['track'] ? false : $on;
}, 20, 2);

/**
 * 2026-12-24: with "Count opens and clicks" off, the site-wide link and open-pixel rewriting (EM_UTM_Injector, wp_mail
 * priority 100) is skipped for that one email too, so the campaign really is untracked.
 */
add_filter('em_timed_email_headers', function ($headers, $email, $to) {
    $c = em_campaign_auto_of_email($email);
    if ($c && !em_campaign_auto($c)['track']) {
        $GLOBALS['em_campaign_untracked'] = strtolower(trim((string) $to));
    }
    return $headers;
}, 20, 3);
add_filter('wp_mail', function ($args) {
    $to = $GLOBALS['em_campaign_untracked'] ?? '';
    if ($to === '' || !class_exists('EM_UTM_Injector')) {
        return $args;
    }
    unset($GLOBALS['em_campaign_untracked']);
    $rcpt = is_array($args['to'] ?? null) ? implode(',', $args['to']) : (string) ($args['to'] ?? '');
    if (strpos(strtolower($rcpt), $to) === false || !has_filter('wp_mail', array('EM_UTM_Injector', 'filter_mail'))) {
        return $args;
    }
    remove_filter('wp_mail', array('EM_UTM_Injector', 'filter_mail'), 100);
    $back = function ($a) use (&$back) {
        remove_filter('wp_mail', $back, 101);
        add_filter('wp_mail', array('EM_UTM_Injector', 'filter_mail'), 100, 1);
        return $a;
    };
    add_filter('wp_mail', $back, 101);
    return $args;
}, 99);

add_filter('em_timed_email_context', function ($ctx, $email) {
    $c = em_campaign_auto_of_email($email);
    if (!$c) {
        return $ctx;
    }
    $a = em_campaign_auto($c);
    if ($a['reason'] !== '') {
        $ctx['reason'] = $a['reason'] . ($a['address'] !== '' ? ' · ' . trim(preg_replace('/\s*\n\s*/', ', ', $a['address'])) : '');
    }
    return $ctx;
}, 20, 2);

/** The footer as plain text: sender · address, why they got it, how to stop. */
function em_campaign_footer_text($a, $to)
{
    $who  = $a['from_name'] !== '' ? $a['from_name'] : wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES);
    $addr = trim(preg_replace('/\s*\n\s*/', ', ', $a['address']));
    return $who . ($addr !== '' ? ' · ' . $addr : '') . ($a['reason'] !== '' ? "\n" . $a['reason'] : '') . "\n" . __('Don’t email me again:', 'email-manager') . ' ' . em_unsub_url($to);
}

/** A plain letter: the words, then who it is from, the postal address, why they got it and the unsubscribe link. */
add_filter('em_timed_email_html', function ($html, $email, $to, $body, $unsub) {
    $c = em_campaign_auto_of_email($email);
    if (!$c) {
        return $html;
    }
    $a = em_campaign_auto($c);
    if (empty($a['plain'])) {
        return $html;
    }
    $who  = $a['from_name'] !== '' ? $a['from_name'] : wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES);
    $addr = trim(preg_replace('/\s*\n\s*/', ', ', $a['address']));
    $foot = '<p style="margin:28px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">' . esc_html($who) . ($addr !== '' ? ' · ' . esc_html($addr) : '')
        . ($a['reason'] !== '' ? '<br>' . esc_html($a['reason']) : '')
        . '<br><a href="' . esc_url($unsub) . '" style="color:#6b7280;">' . esc_html__('Don’t email me again', 'email-manager') . '</a></p>';
    // The same letter as plain text alongside (multipart), which inbox providers prefer for personal letters.
    $GLOBALS['em_campaign_alt_body'] = array('to' => strtolower(trim((string) $to)), 'text' => em_campaign_text_of($body) . "\n\n--\n" . em_campaign_footer_text($a, $to));
    return '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:24px;background:#ffffff;">'
        . '<div style="max-width:560px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827;">' . $body . $foot . '</div></body></html>';
}, 20, 5);

function em_campaign_text_of($html)
{
    $t = preg_replace_callback('#<a\b[^>]*href="([^"]*)"[^>]*>(.*?)</a>#is', function ($m) {
        $label = trim(wp_strip_all_tags($m[2]));
        $url   = html_entity_decode($m[1], ENT_QUOTES, 'UTF-8');
        return $label === '' || $label === $url ? $url : $label . ' (' . $url . ')';
    }, (string) $html);
    $t = preg_replace('#<li\b[^>]*>#i', "\n- ", $t);
    $t = preg_replace('#</li>#i', '', $t);
    $t = preg_replace('#<br\s*/?>#i', "\n", $t);
    $t = preg_replace('#</p>|</ul>|</ol>|</h[1-6]>#i', "\n\n", $t);
    $t = wp_specialchars_decode(wp_strip_all_tags($t), ENT_QUOTES);
    $t = preg_replace('/[ \t]+/', ' ', $t);
    $t = preg_replace('/ *\n */', "\n", $t);
    return trim(preg_replace("/\n{3,}/", "\n\n", $t));
}

/** The plain-text copy when mail goes straight to Mailgun's API (gend.me's hub replaces wp_mail; no PHPMailer). */
add_filter('gend_mailgun_message', function ($msg) {
    $x = $GLOBALS['em_campaign_alt_body'] ?? null;
    if (!$x || empty($msg['html']) || isset($msg['text'])) {
        return $msg;
    }
    foreach ((array) ($msg['to'] ?? array()) as $addr) {
        $addr = strtolower(trim((string) $addr));
        if ($addr === $x['to'] || strpos($addr, '<' . $x['to'] . '>') !== false) {
            $msg['text'] = $x['text'];
            unset($GLOBALS['em_campaign_alt_body']);
            break;
        }
    }
    return $msg;
}, 9);

add_action('phpmailer_init', function ($phpmailer) {
    $x = $GLOBALS['em_campaign_alt_body'] ?? null;
    if (!$x) {
        return;
    }
    $to = array_map(function ($r) { return strtolower((string) $r[0]); }, (array) $phpmailer->getToAddresses());
    if (in_array($x['to'], $to, true)) {
        $phpmailer->AltBody = $x['text'];
        unset($GLOBALS['em_campaign_alt_body']);
    }
}, 1001);

/** The campaign card's summary line: waiting and replied. */
add_filter('em_campaign_bar_stats', function ($stats, $c) {
    if (!em_campaign_auto($c)) {
        return $stats;
    }
    $q = 0;
    $r = 0;
    foreach (em_campaign_queue_counts($c['id']) as $n) {
        $q += $n['queued'];
        $r += $n['replied'];
    }
    if ($q) {
        $stats[] = array($q, __('waiting', 'email-manager'));
    }
    if ($r) {
        $stats[] = array($r, __('replied', 'email-manager'));
    }
    return $stats;
}, 10, 2);

// ─── Mail service: refused addresses, sending health, steps up ───────────────

/**
 * Addresses the mail service will not deliver to for this campaign's sender (hard bounces, spam complaints):
 * email => reason. Filter em_campaign_suppressed: the site's mail integration fills it (Talk Flows itself cannot see
 * bounces). Cached per request.
 */
function em_campaign_suppressed($c)
{
    static $cache = array();
    if (!is_array($c)) {
        $c = em_campaign((string) $c);
    }
    if (!is_array($c)) {
        return array();
    }
    // Before the automation is first saved the defaults apply (a contact list can be imported first).
    $a = em_campaign_auto($c) ?: em_campaign_auto_defaults();
    $k = $c['id'] . '|' . strtolower((string) $a['from_email']);
    if (!isset($cache[$k])) {
        $cache[$k] = array_change_key_case((array) apply_filters('em_campaign_suppressed', array(), $c, $a), CASE_LOWER);
    }
    return $cache[$k];
}

/**
 * The campaign's planned steps up: once a day, the next step whose date has come (and at least 6 days after the last
 * one) raises every list's daily amount to its number, when the mail service says sending is healthy (filter
 * em_campaign_health: null = not known, then the step is applied; {ok, why[], summary}). The site admin is told.
 */
function em_campaign_auto_ramp($c, $a)
{
    if (!$a['ramp']) {
        return $a;
    }
    $today = wp_date('Y-m-d');
    $done  = (array) $a['ramp_done'];
    $due   = null;
    $prev  = '';
    foreach ($a['ramp'] as $r) {
        if (isset($done[$r['date']])) {
            $prev = $done[$r['date']];
            continue;
        }
        if ($r['date'] <= $today && ($prev === '' || strtotime($today) - strtotime($prev) >= 6 * DAY_IN_SECONDS)) {
            $due = $r;
        }
        break;
    }
    if (!$due || get_transient('em_campaign_ramp_' . $c['id']) === $today) {
        return $a;
    }
    set_transient('em_campaign_ramp_' . $c['id'], $today, DAY_IN_SECONDS);
    $h    = apply_filters('em_campaign_health', null, $c, $a);
    $site = wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES);
    $sum  = is_array($h) && !empty($h['summary']) ? (string) $h['summary'] . "\n" : '';
    if ($h === null || !empty($h['ok'])) {
        $daily = (array) $a['daily'];
        foreach ($daily as $lid => $n) {
            if ((int) $n > 0 && (int) $n < (int) $due['n']) {
                $daily[$lid] = (int) $due['n'];
            }
        }
        $all = em_campaigns();
        foreach ($all as $i => $x) {
            if ($x['id'] === $c['id']) {
                $all[$i]['auto']['daily']     = $daily;
                $all[$i]['auto']['daily_max'] = max((int) $a['daily_max'], array_sum(array_map('intval', $daily)));
                $all[$i]['auto']['ramp_done'] = $done + array($due['date'] => $today);
                update_option(EM_CAMPAIGNS_OPTION, array_values($all), false);
                $a = em_campaign_auto($all[$i]);
            }
        }
        wp_mail(get_option('admin_email'), sprintf('[%s] %s: raised to %d new people a day per list', $site, $c['name'], (int) $due['n']),
            sprintf("The planned step for %s was applied.\n\n", $due['date']) . $sum . "\n" . admin_url('admin.php?page=talk-flows') . "\n");
        return $a;
    }
    $told = (array) $a['ramp_told'];
    if (empty($told[$due['date']]) || strtotime($today) - strtotime($told[$due['date']]) >= 3 * DAY_IN_SECONDS) {
        $all = em_campaigns();
        foreach ($all as $i => $x) {
            if ($x['id'] === $c['id']) {
                $all[$i]['auto']['ramp_told'] = array($due['date'] => $today) + $told;
                update_option(EM_CAMPAIGNS_OPTION, array_values($all), false);
            }
        }
        wp_mail(get_option('admin_email'), sprintf('[%s] %s: the step to %d a day waits', $site, $c['name'], (int) $due['n']),
            sprintf("The planned step for %s waits because: %s.\nIt is checked again every day and applied as soon as sending is healthy.\n\n", $due['date'], implode('; ', (array) ($h['why'] ?? array()))) . $sum);
    }
    return $a;
}

/**
 * The A/B test's results since it started, per variant: people who got the email, replied, said yes, said no,
 * unsubscribed, email failed.
 */
function em_campaign_test_results($c, $a)
{
    global $wpdb;
    $t = $a['test'];
    if ($t['id'] === '' || $t['started'] === '' || $t['email_id'] === '') {
        return null;
    }
    $q   = em_campaign_queue_table();
    $log = $wpdb->prefix . 'gdc_email_tracking';
    $sub = $wpdb->prefix . 'gdc_email_subscribers';
    $out = array();
    foreach (array('a', 'b') as $v) {
        $out[$v] = array('got' => 0, 'replied' => 0, 'yes' => 0, 'no' => 0, 'unsub' => 0, 'failed' => 0);
    }
    $rows = $wpdb->get_results($wpdb->prepare("SELECT q.email, q.added_at, q.status, q.stop_reason, (SELECT COUNT(*) FROM $log l INNER JOIN $sub s ON s.id = l.subscriber_id WHERE s.email = q.email AND l.email_id = %s AND l.event_type = 'sent') AS got FROM $q q WHERE q.campaign_id = %s AND q.added_at >= %s LIMIT 5000", $t['email_id'], $c['id'], $t['started'])); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
    foreach ((array) $rows as $r) {
        $v = em_campaign_test_variant($a, $r);
        if ($v === '' || !(int) $r->got) {
            continue;
        }
        $o = &$out[$v];
        $o['got']++;
        if (in_array($r->stop_reason, array('replied', 'replied_yes', 'declined'), true)) {
            $o['replied']++;
        }
        $o['yes']    += $r->stop_reason === 'replied_yes' ? 1 : 0;
        $o['no']     += $r->stop_reason === 'declined' ? 1 : 0;
        $o['unsub']  += $r->stop_reason === 'unsubscribed' ? 1 : 0;
        $o['failed'] += in_array($r->stop_reason, array('delivery_failed', 'bounced', 'complained'), true) ? 1 : 0;
        unset($o);
    }
    return $out;
}

// ─── REST ────────────────────────────────────────────────────────────────────

add_action('rest_api_init', function () {
    $can = function (WP_REST_Request $r) {
        return em_rest_permission_check() && em_campaign_can(sanitize_key($r['id']));
    };
    register_rest_route('em/v1', '/campaigns/(?P<id>[a-z0-9_]+)/automation', array(
        'methods'             => WP_REST_Server::CREATABLE,
        'permission_callback' => $can,
        'callback'            => function (WP_REST_Request $r) {
            $e = em_campaign_engine(sanitize_key($r['id']));
            if ($e) {
                $ok = call_user_func($e['save'], sanitize_key($r['id']), (array) $r->get_json_params());
                return is_wp_error($ok) ? $ok : array('success' => true);
            }
            $a = em_campaign_auto_save(sanitize_key($r['id']), (array) $r->get_json_params());
            return is_wp_error($a) ? $a : array('success' => true, 'automation' => $a);
        },
    ));
    register_rest_route('em/v1', '/campaigns/(?P<id>[a-z0-9_]+)/queue', array(
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'permission_callback' => $can,
            'callback'            => function (WP_REST_Request $r) {
                $b   = (array) $r->get_json_params();
                $res = em_campaign_queue_import(sanitize_key($r['id']), (int) ($b['list_id'] ?? 0), (array) ($b['rows'] ?? array()));
                return is_wp_error($res) ? $res : array('success' => true) + $res;
            },
        ),
        array(
            // Removes the people still waiting on one list (those already in the emails stay).
            'methods'             => WP_REST_Server::DELETABLE,
            'permission_callback' => $can,
            'callback'            => function (WP_REST_Request $r) {
                global $wpdb;
                $n = $wpdb->delete(em_campaign_queue_table(), array('campaign_id' => sanitize_key($r['id']), 'list_id' => (int) $r['list_id'], 'status' => 'queued'));
                return array('success' => true, 'removed' => (int) $n);
            },
        ),
    ));
});

// ─── Social follow-up (sent by hand) ─────────────────────────────────────────

/** The platforms a follow-up can go to, in the order tried when the import names no main one. */
function em_campaign_dm_platforms()
{
    return array('linkedin' => 'LinkedIn', 'instagram' => 'Instagram', 'facebook' => 'Facebook', 'threads' => 'Threads');
}

/** Their profile links from the import (columns linkedin, instagram, facebook, threads), checked against each site. */
function em_campaign_dm_profiles($data)
{
    $hosts = array(
        'linkedin'  => '/^(?:[a-z]{2,3}\.)?linkedin\.com$/',
        'instagram' => '/^instagram\.com$/',
        'facebook'  => '/^(?:m\.|web\.)?(?:facebook|fb)\.com$/',
        'threads'   => '/^threads\.(?:net|com)$/',
    );
    $out = array();
    foreach ($hosts as $k => $re) {
        $u = trim((string) ($data[$k] ?? ''));
        if ($u === '') {
            continue;
        }
        if (!preg_match('#^https?://#i', $u)) {
            $u = 'https://' . ltrim($u, '/');
        }
        $u    = esc_url_raw($u, array('http', 'https'));
        $host = preg_replace('/^www\./', '', strtolower((string) wp_parse_url($u, PHP_URL_HOST)));
        $path = trim((string) wp_parse_url($u, PHP_URL_PATH), '/');
        if ($u !== '' && preg_match($re, $host) && $path !== '') {
            $out[$k] = array('url' => $u, 'path' => $path);
        }
    }
    return $out;
}

/** Where a message can be started: a person on LinkedIn (not a company page), any of the others. */
function em_campaign_dm_open($platform, $prof)
{
    $path = $prof['path'];
    $seg  = explode('/', $path);
    switch ($platform) {
        case 'linkedin':
            return $seg[0] === 'in' && !empty($seg[1]) ? $prof['url'] : '';
        case 'instagram':
            return preg_match('/^[a-z0-9._]{1,30}$/i', $seg[0]) && !in_array(strtolower($seg[0]), array('p', 'reel', 'reels', 'explore', 'stories'), true) ? 'https://ig.me/m/' . rawurlencode($seg[0]) : '';
        case 'facebook':
            // A page or profile name opens Messenger; profile.php?id= and the like open the profile.
            return preg_match('/^[a-z0-9.\-]{3,80}$/i', $seg[0]) && !in_array(strtolower($seg[0]), array('profile.php', 'pages', 'groups', 'people', 'pg'), true) ? 'https://m.me/' . rawurlencode($seg[0]) : $prof['url'];
        case 'threads':
            return strpos($seg[0], '@') === 0 ? $prof['url'] : '';   // messages are sent from the profile in the app
    }
    return '';
}

/** The one platform to follow up on: the import's main_platform when it can be messaged there, else the first that can. */
function em_campaign_dm_pick($data, $profiles)
{
    $order = array_keys(em_campaign_dm_platforms());
    $main  = strtolower(trim((string) ($data['main_platform'] ?? '')));
    if (in_array($main, $order, true)) {
        array_unshift($order, $main);
    }
    foreach (array_unique($order) as $k) {
        if (isset($profiles[$k]) && em_campaign_dm_open($k, $profiles[$k]) !== '') {
            return $k;
        }
    }
    return '';
}

/** One person's follow-up: platform, links and the drafted message (plain text). */
function em_campaign_dm_item($c, $a, $p)
{
    $data = $p->data ? (array) json_decode((string) $p->data, true) : array();
    $prof = em_campaign_dm_profiles($data);
    $plat = em_campaign_dm_pick($data, $prof);
    $fill = array_map(function ($v) { return wp_specialchars_decode(wp_strip_all_tags((string) $v), ENT_QUOTES); }, em_campaign_row_tokens($c, $p));
    $first = trim((string) ($data['hi'] ?? ''));
    if ($first === '') {
        $first = (string) $p->name !== '' ? strtok((string) $p->name, ' ') : __('there', 'email-manager');
    }
    $fill['{first_name}'] = $first;
    $fill['{sent}']       = $p->added_at ? wp_date('M j', strtotime($p->added_at . ' UTC')) : '';
    $tpl  = $plat === 'linkedin' && trim((string) $a['dm']['note']) !== '' ? (string) $a['dm']['note'] : (string) $a['dm']['text'];
    $text = trim(preg_replace('/\{[a-z0-9_]+\}/', '', strtr($tpl, $fill)));
    $dm   = isset($data['_dm']) && is_array($data['_dm']) ? $data['_dm'] : null;
    $links = array();
    foreach ($prof as $k => $x) {
        $links[] = array('platform' => $k, 'label' => em_campaign_dm_platforms()[$k], 'url' => $x['url'], 'open' => em_campaign_dm_open($k, $x));
    }
    return array(
        'id'          => (int) $p->id,
        'campaign_id' => (string) $c['id'],
        'campaign'    => (string) $c['name'],
        'name'        => (string) $p->name,
        'business'    => (string) ($data['business'] ?? ''),
        'city'        => trim((string) ($data['city'] ?? '') . ((string) ($data['region'] ?? '') !== '' ? ', ' . $data['region'] : ''), ', '),
        'website'     => esc_url_raw((string) ($data['website'] ?? '')),
        'email'       => (string) $p->email,
        'emailed'     => (string) $p->added_at,
        'status'      => (string) $p->status,
        'platform'    => $plat,
        'label'       => $plat !== '' ? em_campaign_dm_platforms()[$plat] : '',
        'open'        => $plat !== '' ? em_campaign_dm_open($plat, $prof[$plat]) : '',
        'is_note'     => $plat === 'linkedin' && trim((string) $a['dm']['note']) !== '',
        'text'        => $text,
        'links'       => $links,
        'dm'          => $dm,
    );
}

/**
 * Follow-ups for the campaigns this user may run: 'due' = still in the emails (no reply, not stopped), first email
 * at least the set days ago, a profile to message, nothing sent yet; 'done' = sent, skipped or said yes, newest first.
 */
function em_campaign_dm_list($show = 'due', $only = '')
{
    global $wpdb;
    static $counts = null;   // 'none': only the counts, once a page (every campaign card asks)
    if ($show === 'none' && $counts !== null) {
        return $counts;
    }
    $t = em_campaign_queue_table();
    $out = array('campaigns' => array(), 'items' => array());
    if (!$wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $t))) {
        return $out;
    }
    foreach (em_campaigns() as $c) {
        $a = em_campaign_auto($c);
        if (!$a || empty($a['dm']['on']) || !em_campaign_can($c)) {
            continue;
        }
        $cut  = gmdate('Y-m-d H:i:s', time() - (int) $a['dm']['days'] * DAY_IN_SECONDS);
        $due  = 0;
        $done = 0;
        $items = array();
        // At most a few hundred people a campaign are in its emails at once (12-month retention, a few a day).
        foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT * FROM $t WHERE campaign_id = %s AND added_at IS NOT NULL AND data IS NOT NULL ORDER BY added_at ASC LIMIT 2000", $c['id'])) as $p) { // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
            $data = (array) json_decode((string) $p->data, true);
            if (!empty($data['_dm'])) {
                $done++;
                if ($show === 'done' && ($only === '' || $only === $c['id'])) {
                    $items[] = $p;
                }
                continue;
            }
            if ($p->status !== 'added' || (string) $p->added_at > $cut) {
                continue;
            }
            $prof = em_campaign_dm_profiles($data);
            if (em_campaign_dm_pick($data, $prof) === '') {
                continue;
            }
            $due++;
            if ($show === 'due' && ($only === '' || $only === $c['id'])) {
                $items[] = $p;
            }
        }
        $out['campaigns'][] = array('id' => $c['id'], 'name' => $c['name'], 'days' => (int) $a['dm']['days'], 'due' => $due, 'done' => $done);
        foreach ($items as $p) {
            $out['items'][] = em_campaign_dm_item($c, $a, $p);
        }
    }
    if ($show === 'none') {
        $counts = $out;
    }
    if ($show === 'done') {
        usort($out['items'], function ($x, $y) { return strcmp((string) ($y['dm']['at'] ?? ''), (string) ($x['dm']['at'] ?? '')); });
        $out['items'] = array_slice($out['items'], 0, 100);
    }
    return $out;
}

/**
 * Record a follow-up: messaged (on a platform), skip, yes (they said yes in the DM: they leave the emails, join the
 * yes list, and get the automatic answer by email when it is on) or undo.
 */
function em_campaign_dm_mark($cid, $qid, $action, $platform = '')
{
    global $wpdb;
    $c = em_campaign($cid);
    $a = $c ? em_campaign_auto($c) : null;
    $t = em_campaign_queue_table();
    $p = $a ? $wpdb->get_row($wpdb->prepare("SELECT * FROM $t WHERE id = %d AND campaign_id = %s", (int) $qid, $cid)) : null; // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
    if (!$p) {
        return new WP_Error('not_found', __('That person is not in this campaign.', 'email-manager'), array('status' => 404));
    }
    $data = (array) json_decode((string) $p->data, true);
    if ($action === 'undo') {
        unset($data['_dm']);
    } elseif (in_array($action, array('messaged', 'skip', 'yes'), true)) {
        $platform = array_key_exists($platform, em_campaign_dm_platforms()) ? $platform : '';
        if ($action === 'messaged' && $platform === '') {
            return new WP_Error('bad_platform', __('Say where the message was sent.', 'email-manager'), array('status' => 400));
        }
        $data['_dm'] = array('at' => current_time('mysql', true), 'by' => get_current_user_id(), 'what' => $action, 'platform' => $platform);
    } else {
        return new WP_Error('bad_action', __('Unknown action.', 'email-manager'), array('status' => 400));
    }
    $wpdb->update($t, array('data' => wp_json_encode($data), 'updated_at' => current_time('mysql', true)), array('id' => (int) $p->id));
    $note = '';
    if ($action === 'yes' && $p->status === 'added') {
        em_campaign_queue_stop($p, 'replied_yes');
        $joined = em_campaign_yes_join($a, $p);
        $note   = $joined !== '' ? sprintf(__('Their emails stopped and they were added to “%s”.', 'email-manager'), $joined) : __('Their emails stopped. Send them what they said yes to.', 'email-manager');
    }
    $p->data = wp_json_encode($data);
    return array('success' => true, 'note' => $note, 'item' => em_campaign_dm_item($c, $a, $p));
}

add_action('rest_api_init', function () {
    register_rest_route('em/v1', '/campaign-followups', array(
        'methods'             => WP_REST_Server::READABLE,
        'permission_callback' => function () {
            return em_rest_permission_check();   // each campaign is checked with em_campaign_can in the list
        },
        'callback'            => function (WP_REST_Request $r) {
            $show = $r['show'] === 'done' ? 'done' : 'due';
            return em_campaign_dm_list($show, sanitize_key((string) $r['campaign']));
        },
    ));
    register_rest_route('em/v1', '/campaigns/(?P<id>[a-z0-9_]+)/followups/(?P<qid>\d+)', array(
        'methods'             => WP_REST_Server::CREATABLE,
        'permission_callback' => function (WP_REST_Request $r) {
            return em_rest_permission_check() && em_campaign_can(sanitize_key($r['id']));
        },
        'callback'            => function (WP_REST_Request $r) {
            $b = (array) $r->get_json_params();
            return em_campaign_dm_mark(sanitize_key($r['id']), (int) $r['qid'], sanitize_key((string) ($b['action'] ?? '')), sanitize_key((string) ($b['platform'] ?? '')));
        },
    ));
});

// ─── The panel on the campaign card ──────────────────────────────────────────

function em_campaign_auto_render($c)
{
    // Run by its own plugin: that plugin's settings, saved through it.
    $e = em_campaign_engine($c);
    if ($e) {
        $sum = is_callable($e['summary'] ?? null) ? (array) call_user_func($e['summary']) : array(false, '');
        echo '<details class="em-ca em-ca--engine" id="' . esc_attr('em-cmp-auto-' . $c['id']) . '" data-cmp-id="' . esc_attr($c['id']) . '">';
        echo '<summary><span class="em-ca__title">' . esc_html__('Automation', 'email-manager') . '</span><span class="gdc-list-pill is-' . (!empty($sum[0]) ? 'active' : 'draft') . '">' . esc_html(!empty($sum[0]) ? __('On', 'email-manager') : __('Off', 'email-manager')) . '</span><small>' . esc_html((string) ($sum[1] ?? '')) . '</small></summary>';
        echo '<form class="em-ca__form" novalidate>';
        if (!empty($e['name'])) {
            echo '<p class="description">' . esc_html(sprintf(__('Run by %s.', 'email-manager'), (string) $e['name'])) . '</p>';
        }
        call_user_func($e['render'], $c);
        echo '<div class="em-ca__actions"><button type="submit" class="button button-primary">' . esc_html__('Save automation', 'email-manager') . '</button><span class="em-ca-msg" role="status"></span></div>';
        echo '</form></details>';
        return;
    }
    // A campaign whose automation still runs elsewhere (set in the campaign's data, not in code) says where.
    if (!empty($c['auto_elsewhere']['url'])) {
        echo '<p class="em-seq__note em-cmp-auto-else">' . esc_html((string) ($c['auto_elsewhere']['note'] ?? __('This campaign’s automation is managed on its own page for now.', 'email-manager'))) . ' <a href="' . esc_url((string) $c['auto_elsewhere']['url']) . '">' . esc_html__('Open it', 'email-manager') . '</a></p>';
        return;
    }
    $set    = em_campaign_auto($c);
    $a      = $set ?: em_campaign_auto_defaults();
    $lists  = em_campaign_list_ids($c['id']);
    $counts = em_campaign_queue_counts($c['id']);
    $id     = 'em-cmp-auto-' . $c['id'];
    $words  = array('unsubscribed' => __('unsubscribed', 'email-manager'), 'member' => __('became members', 'email-manager'), 'replied' => __('replied', 'email-manager'), 'replied_yes' => __('said yes', 'email-manager'), 'declined' => __('said no', 'email-manager'), 'delivery_failed' => __('email failed', 'email-manager'), 'add_failed' => __('could not be added', 'email-manager'), 'retention' => __('removed after 12 months', 'email-manager'));
    $chk    = function ($name, $on, $label, $hint = '') {
        return '<label class="em-ca__check"><input type="checkbox" name="' . esc_attr($name) . '" value="1"' . checked($on, true, false) . '> <span>' . esc_html($label) . ($hint !== '' ? '<small>' . esc_html($hint) . '</small>' : '') . '</span></label>';
    };
    $state = !$set ? __('Not set up', 'email-manager') : ($a['on'] ? __('On', 'email-manager') : __('Off', 'email-manager'));
    $sum   = !$set ? __('People join as they subscribe; emails use the sequence settings.', 'email-manager')
        : ($a['join'] === 'queue'
            ? sprintf(__('Adds people from a queue, %1$d a day at most, %2$s %3$02d:00–%4$02d:00 %5$s', 'email-manager'), (int) $a['daily_max'], $a['window']['weekdays'] ? __('weekdays', 'email-manager') : __('every day', 'email-manager'), (int) $a['window']['from'], (int) $a['window']['to'], $a['window']['tz'])
            : __('People join as they subscribe.', 'email-manager'));

    echo '<details class="em-ca" id="' . esc_attr($id) . '" data-cmp-id="' . esc_attr($c['id']) . '">';
    echo '<summary><span class="em-ca__title">' . esc_html__('Automation', 'email-manager') . '</span><span class="gdc-list-pill is-' . ($set && $a['on'] ? 'active' : 'draft') . '">' . esc_html($state) . '</span><small>' . esc_html($sum) . '</small></summary>';
    echo '<form class="em-ca__form" novalidate>';

    // 1. On and how people join.
    echo '<fieldset><legend>' . esc_html__('How people join', 'email-manager') . '</legend>';
    echo $chk('on', $set && $a['on'], __('Automation on', 'email-manager'), __('Off: nobody new is added and no reply is acted on. People are only added to a list once a switched-on sequence sends to it, so switch the sequence and its emails on too.', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo '<label class="em-ca__radio"><input type="radio" name="join" value="subscribe"' . checked($a['join'], 'subscribe', false) . '> <span>' . esc_html__('As they subscribe', 'email-manager') . '<small>' . esc_html__('Forms, sign-ups and list rules add people; the sequences email them as usual.', 'email-manager') . '</small></span></label>';
    echo '<label class="em-ca__radio"><input type="radio" name="join" value="queue"' . checked($a['join'], 'queue', false) . '> <span>' . esc_html__('From a queue, a few a day', 'email-manager') . '<small>' . esc_html__('For outreach to people who have not signed up: import contacts below; they are added to their list a few a day, in the sending hours.', 'email-manager') . '</small></span></label>';
    echo '</fieldset>';

    // 2. Lists, queue and daily amounts.
    echo '<fieldset class="em-ca__queue"><legend>' . esc_html__('Lists and daily amounts', 'email-manager') . '</legend>';
    if (!$lists) {
        echo '<p class="em-seq-empty">' . esc_html__('Give this campaign’s sequences a list first (on each sequence card).', 'email-manager') . '</p>';
    } else {
        echo '<div class="gdc-table-wrap"><table class="widefat gdc-list-table em-ca__lists"><thead><tr><th>' . esc_html__('List', 'email-manager') . '</th><th>' . esc_html__('Waiting', 'email-manager') . '</th><th>' . esc_html__('In the emails', 'email-manager') . '</th><th>' . esc_html__('Stopped', 'email-manager') . '</th><th>' . esc_html__('New a day', 'email-manager') . '</th><th>' . esc_html__('Time zone', 'email-manager') . '</th><th></th></tr></thead><tbody>';
        foreach ($lists as $lid) {
            $l   = em_get_list($lid);
            $n   = $counts[$lid] ?? array('queued' => 0, 'added' => 0, 'stopped' => 0, 'why' => array());
            $why = array();
            foreach ($n['why'] as $k => $v) {
                $why[] = ($words[$k] ?? str_replace('_', ' ', $k)) . ' ' . (int) $v;
            }
            echo '<tr data-list-id="' . (int) $lid . '"><td><strong>' . esc_html($l ? $l->name : '#' . $lid) . '</strong></td><td>' . (int) $n['queued'] . '</td><td>' . (int) $n['added'] . '</td><td>' . (int) $n['stopped'] . ($why ? '<small class="em-seq__abs">' . esc_html(implode(', ', $why)) . '</small>' : '') . '</td>';
            echo '<td><input type="number" min="0" max="500" name="daily[' . (int) $lid . ']" value="' . esc_attr((int) ($a['daily'][$lid] ?? 0)) . '" aria-label="' . esc_attr(sprintf(__('New people a day for %s', 'email-manager'), $l ? $l->name : '#' . $lid)) . '"></td>';
            echo '<td><input type="text" class="em-ca__tz" name="tz_list[' . (int) $lid . ']" list="em-ca-tz" value="' . esc_attr((string) ($a['tz_list'][$lid] ?? '')) . '" placeholder="' . esc_attr($a['window']['tz']) . '" aria-label="' . esc_attr(sprintf(__('Time zone for %s (blank: the sending hours’ one)', 'email-manager'), $l ? $l->name : '#' . $lid)) . '"></td>';
            echo '<td>' . ((int) $n['queued'] ? '<button type="button" class="button button-small button-link-delete em-ca-clear">' . esc_html__('Remove waiting', 'email-manager') . '</button>' : '') . '</td></tr>';
        }
        echo '</tbody></table></div>';
        echo '<label class="em-ca__inline">' . esc_html__('All lists together, at most', 'email-manager') . ' <input type="number" min="0" max="2000" name="daily_max" value="' . esc_attr((int) $a['daily_max']) . '"> ' . esc_html__('new people a day', 'email-manager') . '</label>';
        echo '<div class="em-ca__import"><p class="em-ca__sub">' . esc_html__('Import contacts', 'email-manager') . '</p>';
        echo '<p class="description">' . esc_html__('A CSV file with a header row: email, name, source_url (the page where the address is published), source_context (the words around it). Any other column becomes a {word} for the emails, e.g. a "city" column fills {city}. Only addresses people publish for business contact. Members, unsubscribed addresses, addresses that bounced or complained, and people already in this campaign are skipped.', 'email-manager') . '</p>';
        echo '<div class="em-ca__importrow"><select class="em-ca-import-list" aria-label="' . esc_attr__('List to import into', 'email-manager') . '">';
        foreach ($lists as $lid) {
            $l = em_get_list($lid);
            echo '<option value="' . (int) $lid . '">' . esc_html($l ? $l->name : '#' . $lid) . '</option>';
        }
        echo '</select><input type="file" class="em-ca-import-file" accept=".csv,text/csv" aria-label="' . esc_attr__('CSV file', 'email-manager') . '"><button type="button" class="button em-ca-import">' . esc_html__('Import', 'email-manager') . '</button></div>';
        echo $chk('require_source', $a['require_source'], __('Every address needs the page it was published on', 'email-manager'), __('Keeps the proof of where each address came from (needed for implied consent under CASL).', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
        echo '<p class="em-ca-import-msg" role="status"></p></div>';
    }
    echo '</fieldset>';

    // 3. When.
    $w = $a['window'];
    echo '<fieldset><legend>' . esc_html__('Sending hours', 'email-manager') . '</legend>';
    echo '<p class="description">' . esc_html__('People are added from the queue only in these hours, so each of their emails goes out about then.', 'email-manager') . '</p>';
    echo '<div class="em-ca__row"><label>' . esc_html__('From', 'email-manager') . ' <input type="number" min="0" max="23" name="window[from]" value="' . esc_attr((int) $w['from']) . '">:00</label>';
    echo '<label>' . esc_html__('to', 'email-manager') . ' <input type="number" min="1" max="24" name="window[to]" value="' . esc_attr((int) $w['to']) . '">:00</label>';
    echo '<label>' . esc_html__('Time zone', 'email-manager') . ' <input type="text" name="window[tz]" list="em-ca-tz" value="' . esc_attr($w['tz']) . '"></label></div>';
    echo $chk('window[weekdays]', !empty($w['weekdays']), __('Weekdays only', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo $chk('window[holidays]', !empty($w['holidays']), __('Not on Christmas Day, Boxing Day or New Year’s Day', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo '</fieldset>';

    // 4. The letter.
    echo '<fieldset><legend>' . esc_html__('The letter', 'email-manager') . '</legend>';
    echo '<div class="em-ca__row"><label>' . esc_html__('Sender name', 'email-manager') . ' <input type="text" name="from_name" maxlength="80" value="' . esc_attr($a['from_name']) . '" placeholder="' . esc_attr(get_bloginfo('name')) . '"></label>';
    echo '<label>' . esc_html__('Sender address', 'email-manager') . ' <input type="email" name="from_email" value="' . esc_attr($a['from_email']) . '" placeholder="' . esc_attr('name@' . (em_timed_from_domains()[0] ?? '')) . '"></label></div>';
    echo '<p class="description">' . esc_html(sprintf(__('Used for emails in this campaign that have no sender of their own. Sending domains: %s. Replies to it reach the Talk Flows inbox when the address has a mailbox there.', 'email-manager'), implode(', ', em_timed_from_domains()))) . '</p>';
    echo $chk('thread', $a['thread'], __('Send the follow-ups as replies to the first email', 'email-manager'), __('They go out as “Re: …” in the same conversation, like a person following up.', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo $chk('plain', $a['plain'], __('Send as a plain letter', 'email-manager'), __('No design: reads like a personal email, lands in the main inbox and gets more replies.', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo $chk('track', $a['track'], __('Count opens and clicks', 'email-manager'), __('Adds a tracking image and link redirects. Leave it off for cold outreach.', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo '<label class="em-ca__block">' . esc_html__('Postal address in the footer', 'email-manager') . '<textarea name="address" rows="3" maxlength="300">' . esc_textarea($a['address']) . '</textarea></label>';
    echo '<label class="em-ca__block">' . esc_html__('Why they got it (footer line)', 'email-manager') . '<input type="text" name="reason" maxlength="200" value="' . esc_attr($a['reason']) . '" placeholder="' . esc_attr__('e.g. You got this because your business address is published on your website.', 'email-manager') . '"></label>';
    echo '<p class="description">' . esc_html__('In the emails, {name} is the name imported with each contact; each extra column of the import is a {word} too.', 'email-manager') . '</p>';
    echo '</fieldset>';

    // 4b. A/B test.
    $emails = array();
    foreach (em_campaign_sequences($c['id']) as $sq) {
        foreach (em_sequence_emails($sq['id']) as $e) {
            $emails[] = array($e['id'], $sq['name'] . ' · ' . sprintf(__('day %d', 'email-manager'), (int) $e['days']) . ' · ' . $e['subject']);
        }
    }
    $tt = $a['test'];
    echo '<fieldset class="em-ca__test"><legend>' . esc_html__('A/B test', 'email-manager') . '</legend>';
    echo '<p class="description">' . esc_html__('Half the people (always the same half) get subject B and/or letter B of one email; the rest get the email as written. Results count people added since the test started. Changing the test starts it again.', 'email-manager') . '</p>';
    echo $chk('test[on]', !empty($tt['on']), __('Test running', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo '<label class="em-ca__block">' . esc_html__('Email', 'email-manager') . '<select name="test[email_id]"><option value="">' . esc_html__('Choose an email', 'email-manager') . '</option>';
    foreach ($emails as $e) {
        echo '<option value="' . esc_attr($e[0]) . '"' . selected($tt['email_id'], $e[0], false) . '>' . esc_html($e[1]) . '</option>';
    }
    echo '</select></label>';
    echo '<label class="em-ca__block">' . esc_html__('Subject B (blank: the same subject)', 'email-manager') . '<input type="text" name="test[subject_b]" maxlength="200" value="' . esc_attr($tt['subject_b']) . '"></label>';
    echo '<label class="em-ca__block">' . esc_html__('Letter B (HTML; blank: the same letter)', 'email-manager') . '<textarea name="test[html_b]" rows="5">' . esc_textarea($tt['html_b']) . '</textarea></label>';
    $res = $set ? em_campaign_test_results($c, $a) : null;
    if ($res) {
        echo '<div class="gdc-table-wrap"><table class="widefat gdc-list-table em-ca__lists em-ca__results"><thead><tr><th></th><th>' . esc_html__('Got it', 'email-manager') . '</th><th>' . esc_html__('Replied', 'email-manager') . '</th><th>' . esc_html__('Yes', 'email-manager') . '</th><th>' . esc_html__('No', 'email-manager') . '</th><th>' . esc_html__('Unsubscribed', 'email-manager') . '</th><th>' . esc_html__('Failed', 'email-manager') . '</th></tr></thead><tbody>';
        foreach (array('a' => __('A (as written)', 'email-manager'), 'b' => __('B', 'email-manager')) as $v => $lab) {
            $o = $res[$v];
            $pc = function ($n) use ($o) { return (int) $n . ($o['got'] ? ' <small>(' . round(100 * $n / $o['got']) . '%)</small>' : ''); };
            echo '<tr><td><strong>' . esc_html($lab) . '</strong></td><td>' . (int) $o['got'] . '</td><td>' . $pc($o['replied']) . '</td><td>' . $pc($o['yes']) . '</td><td>' . $pc($o['no']) . '</td><td>' . $pc($o['unsub']) . '</td><td>' . $pc($o['failed']) . '</td></tr>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- numbers
        }
        echo '</tbody></table></div><p class="description">' . esc_html(sprintf(__('Since %s.', 'email-manager'), get_date_from_gmt($tt['started'], 'M j, H:i'))) . '</p>';
    }
    echo '</fieldset>';

    // 4c. Steps up.
    echo '<fieldset class="em-ca__ramp"><legend>' . esc_html__('Steps up', 'email-manager') . '</legend>';
    echo '<p class="description">' . esc_html__('On each date (and at least 6 days after the last step), every list’s daily amount is raised to the number, when sending is healthy (where the mail service reports it). You get an email either way.', 'email-manager') . '</p>';
    $ramp = array_values((array) $a['ramp']);
    for ($i = 0; $i < max(3, count($ramp) + 1); $i++) {
        $r    = $ramp[$i] ?? array('date' => '', 'n' => '');
        $done = !empty($r['date']) && isset($a['ramp_done'][$r['date']]);
        echo '<div class="em-ca__row"><label>' . esc_html__('From', 'email-manager') . ' <input type="date" name="ramp[' . $i . '][date]" value="' . esc_attr($r['date']) . '"></label><label><input type="number" min="0" max="500" name="ramp[' . $i . '][n]" value="' . esc_attr($r['n']) . '"> ' . esc_html__('a day per list', 'email-manager') . '</label>' . ($done ? '<small>' . esc_html(sprintf(__('applied %s', 'email-manager'), $a['ramp_done'][$r['date']])) . '</small>' : '') . '</div>';
    }
    echo '</fieldset>';

    // 5. Replies and stopping.
    echo '<fieldset><legend>' . esc_html__('Replies and stopping', 'email-manager') . '</legend>';
    echo $chk('stop_reply', $a['stop_reply'], __('Stop the emails when someone replies', 'email-manager'), __('Read from the Talk Flows inbox. Out-of-office replies are ignored.', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo $chk('no_unsub', $a['no_unsub'], __('A "no thanks" reply unsubscribes them', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo $chk('notify', $a['notify'], sprintf(__('Email me about replies (%s)', 'email-manager'), get_option('admin_email'))); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo $chk('stop_member', $a['stop_member'], __('Stop when they become a member of this site', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo $chk('yes_on', $a['yes_on'], __('Answer a "yes" automatically', 'email-manager'), __('Sent from the sender address, in the same conversation, with the footer.', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo '<div class="em-ca__yes"><label class="em-ca__block">' . esc_html__('Subject (used when their reply has none)', 'email-manager') . '<input type="text" name="yes_subject" maxlength="200" value="' . esc_attr($a['yes_subject']) . '"></label>';
    echo '<label class="em-ca__block">' . esc_html__('Answer (plain text; {name} is their name)', 'email-manager') . '<textarea name="yes_text" rows="5" maxlength="4000">' . esc_textarea($a['yes_text']) . '</textarea></label></div>';
    echo '<label class="em-ca__block">' . esc_html__('A "yes" also adds them to', 'email-manager') . '<select name="yes_list"><option value="0">' . esc_html__('No list', 'email-manager') . '</option>';
    static $all_lists = null;
    $all_lists = $all_lists ?? (array) em_get_all_lists();
    foreach ($all_lists as $l) {
        $l = (object) $l;
        if (!in_array((int) $l->id, $lists, true)) {
            echo '<option value="' . (int) $l->id . '"' . selected((int) $a['yes_list'], (int) $l->id, false) . '>' . esc_html($l->name) . '</option>';
        }
    }
    echo '</select><small>' . esc_html__('That list’s sequences then send them what they said yes to.', 'email-manager') . '</small></label>';
    echo '</fieldset>';

    // 6. Social follow-up, sent by hand.
    $dm = $a['dm'];
    echo '<fieldset class="em-ca__dmset"><legend>' . esc_html__('Social follow-up', 'email-manager') . '</legend>';
    echo '<p class="description">' . esc_html__('People still in the emails, with no reply, some days after their first email are listed under Socials › Influencers › Follow-ups, with this message drafted for the one platform they use most. You send it yourself: Facebook, Instagram, Threads and LinkedIn do not let apps start a conversation. Their profiles come from the import’s linkedin, instagram, facebook and threads columns (only links their own website shows), and main_platform picks one.', 'email-manager') . '</p>';
    echo $chk('dm[on]', !empty($dm['on']), __('List people for a social follow-up', 'email-manager')); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
    echo '<div class="em-ca__dm"><label class="em-ca__inline">' . esc_html__('After', 'email-manager') . ' <input type="number" min="0" max="30" name="dm[days]" value="' . esc_attr((int) $dm['days']) . '"> ' . esc_html__('days with no reply', 'email-manager') . '</label>';
    echo '<label class="em-ca__block">' . esc_html__('Message ({first_name}, {name}, {sent} = the day of the first email, and the import’s columns)', 'email-manager') . '<textarea name="dm[text]" rows="5" maxlength="1000">' . esc_textarea($dm['text']) . '</textarea></label>';
    echo '<label class="em-ca__block">' . esc_html__('LinkedIn connection note (300 characters at most; blank: the message)', 'email-manager') . '<textarea name="dm[note]" rows="3" maxlength="300">' . esc_textarea($dm['note']) . '</textarea></label>';
    if ($set && !empty($dm['on'])) {
        $due = 0;
        foreach (em_campaign_dm_list('none', $c['id'])['campaigns'] as $x) {
            $due = $x['id'] === $c['id'] ? $x : $due;
        }
        if ($due) {
            echo '<p class="description">' . esc_html(sprintf(__('Due now: %1$d. Sent or skipped so far: %2$d.', 'email-manager'), (int) $due['due'], (int) $due['done'])) . '</p>';
        }
    }
    echo '</div></fieldset>';

    echo '<div class="em-ca__actions"><button type="submit" class="button button-primary">' . esc_html__('Save automation', 'email-manager') . '</button><span class="em-ca-msg" role="status"></span></div>';
    echo '</form></details>';
}

/** The time zone suggestions, once per page. */
add_action('admin_footer', function () {
    if (!isset($_GET['page']) || $_GET['page'] !== 'talk-flows') { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
        return;
    }
    echo '<datalist id="em-ca-tz">';
    foreach (timezone_identifiers_list() as $z) {
        echo '<option value="' . esc_attr($z) . '">';
    }
    echo '</datalist>';
});
