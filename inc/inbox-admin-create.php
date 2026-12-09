<?php
/**
 * Member Inbox: admin "Add new inbox" REST endpoint (slice 2ss).
 *
 * Admin-only path that creates a new WP user + provisions them as
 * the owner of an inbox address. Used when an operator wants to
 * pre-create a mailbox before the first inbound message arrives.
 *
 * Two modes:
 *   - new_user (default): create a WP user whose user_email == the
 *     inbox address. em_inbox_address user_meta is stamped to the same
 *     value. A password is auto-generated; if send_invite=true the
 *     user gets the WP "set your password" email.
 *   - existing_user: assigns the inbox address to an existing user
 *     (looked up by email) via em_inbox_address user_meta only — does
 *     NOT change their user_email.
 *
 * Endpoint:
 *   POST /em/v1/inbox/admin/inboxes
 *   body: { email, display_name?, send_invite?, role?, mode? }
 *
 * @package EmailManager
 * @since   1.5.0
 */

defined('ABSPATH') || exit;

add_action('rest_api_init', function () {
    register_rest_route('em/v1', '/inbox/admin/inboxes', array(
        'methods'             => WP_REST_Server::CREATABLE,
        'callback'            => 'em_inbox_admin_create_inbox',
        'permission_callback' => function () { return current_user_can('manage_options'); },
    ));
    register_rest_route('em/v1', '/inbox/admin/domains', array(
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => function () { return rest_ensure_response(array('domains' => em_inbox_admin_mail_domains())); },
        'permission_callback' => function () { return current_user_can('manage_options'); },
    ));
});

/**
 * The domains this site may create inbox addresses on: the Talk Flows
 * receiving domain plus whatever the host adds (on gend.me: the Web App's
 * own mapped domains). Empty = no restriction (single sites without a
 * configured domain keep the old free-form behaviour).
 */
function em_inbox_admin_allowed_domains() {
    $base = array();
    if (function_exists('em_inbox_default_domain') && em_inbox_default_domain() !== '') $base[] = em_inbox_default_domain();
    $host = strtolower(preg_replace('/^www\./i', '', (string) wp_parse_url(home_url(), PHP_URL_HOST)));
    if ($host !== '') $base[] = $host;
    $all = (array) apply_filters('em_inbox_allowed_domains', $base, get_current_blog_id());
    return array_values(array_unique(array_filter(array_map('strtolower', $all))));
}

/** Domain picker rows: [{domain, status, label, ready}]. */
function em_inbox_admin_mail_domains() {
    $rows = array_map(function ($d) { return array('domain' => $d, 'status' => '', 'label' => '', 'ready' => null); }, em_inbox_admin_allowed_domains());
    return array_values((array) apply_filters('em_inbox_mail_domains', $rows, get_current_blog_id()));
}

function em_inbox_admin_create_inbox(WP_REST_Request $r) {
    $body = $r->get_json_params();
    if (! is_array($body)) $body = $r->get_params() ?: array();

    // The picker sends local + domain; older clients send a full email.
    if (empty($body['email']) && ! empty($body['local']) && ! empty($body['domain'])) {
        $body['email'] = trim((string) $body['local']) . '@' . trim((string) $body['domain']);
    }
    $email        = strtolower(trim((string) ($body['email'] ?? '')));
    $display_name = trim((string) ($body['display_name'] ?? ''));
    $send_invite  = ! empty($body['send_invite']);
    $role         = (string) ($body['role'] ?? 'subscriber');
    $mode         = (string) ($body['mode'] ?? 'new_user');

    if (! is_email($email)) {
        return new WP_Error('em_addinbox_bad_email', 'A valid email is required', array('status' => 400));
    }
    if (! in_array($role, array('subscriber', 'contributor', 'author', 'editor', 'administrator'), true)) {
        return new WP_Error('em_addinbox_bad_role', 'role must be a standard WP role', array('status' => 400));
    }
    if (! in_array($mode, array('new_user', 'existing_user'), true)) {
        return new WP_Error('em_addinbox_bad_mode', 'mode must be new_user or existing_user', array('status' => 400));
    }

    // An inbox address decides where mail is delivered, so a site may only
    // hand out addresses on its own domains (a sub-site admin must not be able
    // to claim admin@gend.me or another customer's domain). Network admins may
    // use any domain.
    $domain = substr(strrchr($email, '@'), 1);
    if (! current_user_can('manage_network_options')) {
        $allowed = em_inbox_admin_allowed_domains();
        if ($allowed && ! in_array($domain, $allowed, true)) {
            return new WP_Error('em_addinbox_bad_domain',
                'Inbox addresses on this site must end in @' . implode(' or @', $allowed) . '.',
                array('status' => 403));
        }
    }

    $existing = get_user_by('email', $email);

    // One inbox per address, network-wide: refuse an address that already
    // belongs to someone else's inbox.
    $holders = get_users(array('meta_key' => 'em_inbox_address', 'meta_value' => $email, 'fields' => 'ID', 'number' => 2, 'blog_id' => 0));
    foreach ((array) $holders as $holder) {
        if (! $existing || (int) $holder !== (int) $existing->ID) {
            return new WP_Error('em_addinbox_taken', 'That address is already another inbox.', array('status' => 409));
        }
    }

    if ($mode === 'existing_user') {
        if (! $existing) {
            return new WP_Error('em_addinbox_no_user',
                'No WP user with email ' . $email . '. Switch to mode=new_user to create one.',
                array('status' => 404));
        }
        update_user_meta($existing->ID, 'em_inbox_address', $email);
        return rest_ensure_response(array(
            'ok'      => true,
            'user_id' => (int) $existing->ID,
            'email'   => $email,
            'mode'    => 'existing_user',
            'created' => false,
        ));
    }

    // mode === 'new_user'
    if ($existing) {
        // Idempotent: an admin re-running with the same email just gets
        // the existing user back rather than an error — but we still
        // ensure the inbox address meta is set.
        update_user_meta($existing->ID, 'em_inbox_address', $email);
        return rest_ensure_response(array(
            'ok'           => true,
            'user_id'      => (int) $existing->ID,
            'email'        => $email,
            'mode'         => 'new_user',
            'created'      => false,
            'already_existed' => true,
        ));
    }

    // Derive a unique username from the email local part.
    $base = sanitize_user(strstr($email, '@', true), true);
    if ($base === '') $base = 'inbox';
    $login = $base;
    $i = 1;
    while (username_exists($login)) {
        $login = $base . $i;
        $i++;
        if ($i > 999) {
            return new WP_Error('em_addinbox_login_exhausted', 'Cannot generate a unique username', array('status' => 500));
        }
    }

    $password = wp_generate_password(20, true, true);
    $uid = wp_insert_user(array(
        'user_login'   => $login,
        'user_email'   => $email,
        'user_pass'    => $password,
        'display_name' => $display_name !== '' ? $display_name : $base,
        'role'         => $role,
    ));
    if (is_wp_error($uid)) {
        return new WP_Error('em_addinbox_create_failed', $uid->get_error_message(), array('status' => 500));
    }

    update_user_meta($uid, 'em_inbox_address', $email);

    if ($send_invite) {
        // Use the WP "new user notification" email which contains a
        // password-reset link. The 'user' kind sends only to the new
        // user (not the admin).
        wp_new_user_notification($uid, null, 'user');
    }

    return rest_ensure_response(array(
        'ok'      => true,
        'user_id' => (int) $uid,
        'email'   => $email,
        'login'   => $login,
        'mode'    => 'new_user',
        'created' => true,
        'invite_sent' => (bool) $send_invite,
    ));
}
