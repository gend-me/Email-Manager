<?php
/**
 * REST API Handlers for Email Lists and Subscribers
 *
 * @package EmailManager
 * @since 1.0.0
 */

defined('ABSPATH') || exit;

function em_register_email_manager_routes()
{
    $namespace = 'em/v1';

    // Lists
    register_rest_route($namespace, '/email-lists', array(
        array(
            'methods' => WP_REST_Server::READABLE,
            'callback' => 'em_get_lists_handler',
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
        array(
            'methods' => WP_REST_Server::CREATABLE,
            'callback' => 'em_create_list_handler',
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
    ));

    register_rest_route($namespace, '/email-lists/(?P<id>\d+)', array(
        array(
            'methods' => WP_REST_Server::READABLE,
            'callback' => 'em_get_list_handler',
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
        array(
            'methods' => WP_REST_Server::EDITABLE,
            'callback' => 'em_update_list_handler',
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
        array(
            'methods' => WP_REST_Server::DELETABLE,
            'callback' => 'em_delete_list_handler',
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
    ));

    register_rest_route($namespace, '/email-lists/(?P<id>\d+)/subscribers', array(
        array(
            'methods' => WP_REST_Server::READABLE,
            'callback' => 'em_get_list_subscribers_handler',
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
        array(
            'methods' => WP_REST_Server::CREATABLE, // Add existing subscriber to list
            'callback' => 'em_add_subscriber_to_list_handler', // NOT IMPLEMENTED in original file, but logic exists in JS to call POST to this endpoint? Checking JS...
            // JS calls: POST .../email-lists/ID/subscribers with subscriber_id
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
    ));

    // Subscribers
    register_rest_route($namespace, '/email-subscribers', array(
        array(
            'methods' => WP_REST_Server::CREATABLE,
            'callback' => 'em_add_subscriber_handler',
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
    ));

    register_rest_route($namespace, '/email-lists/(?P<id>\d+)/subscribers/(?P<sub_id>\d+)', array(
        array(
            'methods' => WP_REST_Server::DELETABLE,
            'callback' => 'em_remove_subscriber_handler',
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
    ));

    // Import
    register_rest_route($namespace, '/email-lists/(?P<id>\d+)/subscribers/import', array(
        array(
            'methods' => WP_REST_Server::CREATABLE,
            'callback' => 'em_import_csv_handler',
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
    ));

    // Proposal Emails
    register_rest_route($namespace, '/proposal-emails', array(
        array(
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => 'em_get_proposal_emails_handler',
            'permission_callback' => 'em_rest_permission_check',
        ),
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => 'em_save_proposal_email_handler',
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));

    register_rest_route($namespace, '/proposal-emails/(?P<id>[a-zA-Z0-9_.+-]+)', array(
        array(
            'methods'             => WP_REST_Server::DELETABLE,
            'callback'            => 'em_delete_proposal_email_handler',
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));

    // Send test email
    register_rest_route($namespace, '/send-test-email', array(
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => 'em_send_test_email_handler',
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));

    // Send email
    register_rest_route($namespace, '/send-email', array(
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => 'em_send_email_handler',
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));

    // WooCommerce email enable/disable toggle
    register_rest_route($namespace, '/wc-email-toggle', array(
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => 'em_wc_email_toggle_handler',
            'permission_callback' => 'em_rest_wc_toggle_permission_check',
        ),
    ));

    // WooCommerce email save (subject, heading, full body override)
    register_rest_route($namespace, '/wc-email-save', array(
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => 'em_wc_email_save_handler',
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));

    // WooCommerce email full HTML render (for the editor preview)
    register_rest_route($namespace, '/wc-email-render', array(
        array(
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => 'em_wc_email_render_handler',
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));

    // BuddyPress / Social Network email save (updates bp-email post)
    register_rest_route($namespace, '/bp-email-save', array(
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => 'em_bp_email_save_handler',
            'permission_callback' => 'em_rest_permission_check',
        ),
    ));
}

// ─── Proposal Emails ─────────────────────────────────────────────────────────

define('EM_PROPOSAL_EMAILS_OPTION', 'em_proposal_emails');

function em_get_proposal_emails_handler(WP_REST_Request $request)
{
    $emails = get_option(EM_PROPOSAL_EMAILS_OPTION, array());
    if (!is_array($emails)) $emails = array();
    return array('success' => true, 'emails' => array_values($emails));
}

function em_save_proposal_email_handler(WP_REST_Request $request)
{
    $params = $request->get_json_params();
    $emails = get_option(EM_PROPOSAL_EMAILS_OPTION, array());
    if (!is_array($emails)) $emails = array();

    $id  = (isset($params['_id']) && !empty($params['_id'])) ? sanitize_text_field($params['_id']) : uniqid('proposal_', true);
    $now = current_time('mysql');

    $allowed_statuses = array('draft', 'sent', 'scheduled');
    $status = (isset($params['status']) && in_array($params['status'], $allowed_statuses, true))
        ? $params['status']
        : 'draft';

    $email = array(
        'id'         => $id,
        'label'      => isset($params['label'])     ? sanitize_text_field($params['label'])     : 'Proposal Email',
        'subject'    => isset($params['subject'])   ? sanitize_text_field($params['subject'])   : '',
        'preheader'  => isset($params['preheader']) ? sanitize_text_field($params['preheader']) : '',
        'html'       => isset($params['html'])      ? wp_kses_post($params['html'])             : '',
        'status'     => $status,
        'trigger'    => 'Proposal Sent',
        'section'    => 'proposals',
        'updated_at' => $now,
        'created_at' => $now,
    );

    $found = false;
    foreach ($emails as &$existing) {
        if ($existing['id'] === $id) {
            $email['created_at'] = $existing['created_at'];
            $existing = $email;
            $found    = true;
            break;
        }
    }
    unset($existing);

    if (!$found) {
        $emails[] = $email;
    }

    update_option(EM_PROPOSAL_EMAILS_OPTION, array_values($emails));
    return array('success' => true, 'email' => $email);
}

function em_delete_proposal_email_handler(WP_REST_Request $request)
{
    $id     = sanitize_text_field($request['id']);
    $emails = get_option(EM_PROPOSAL_EMAILS_OPTION, array());
    if (!is_array($emails)) $emails = array();

    $emails = array_values(array_filter($emails, function ($e) use ($id) {
        return $e['id'] !== $id;
    }));

    update_option(EM_PROPOSAL_EMAILS_OPTION, $emails);
    return array('success' => true);
}

// Onboarding emails and newsletters: storage, unsubscribe, the welcome series.
require_once __DIR__ . '/timed-emails.php';

// ─── Outgoing HTML ────────────────────────────────────────────────────────────

/**
 * The HTML a Talk Flows send goes out with. A site with its own email template (gend.me) wraps the body in it through
 * the em_outgoing_email_html filter, preview line included; otherwise the preview line is tucked in front of the body.
 *
 * @param string $body      Email body.
 * @param string $subject   Subject.
 * @param string $preheader Inbox preview line.
 * @param string $to        Recipient, when the send is to one address.
 * @param array  $context   More for the template: unsubscribe (link), label (the kind of email).
 * @return string
 */
function em_outgoing_email_html($body, $subject = '', $preheader = '', $to = '', $context = array())
{
    $html = (string) apply_filters('em_outgoing_email_html', $body, array_merge((array) $context, array('subject' => $subject, 'preheader' => $preheader, 'to' => $to)));
    if ($html === $body && !empty($preheader) && !empty($body)) {
        $html = '<div style="display:none;max-height:0;overflow:hidden;">' . esc_html($preheader) . '</div>' . $body;
    }
    return $html;
}

// ─── Send Test Email ──────────────────────────────────────────────────────────

function em_send_test_email_handler(WP_REST_Request $request)
{
    $params    = $request->get_json_params();
    $to        = isset($params['to'])        ? sanitize_email($params['to'])            : '';
    $subject   = isset($params['subject'])   ? sanitize_text_field($params['subject'])  : '';
    $body      = isset($params['body'])      ? wp_kses_post($params['body'])            : '';
    $preheader = isset($params['preheader']) ? sanitize_text_field($params['preheader']): '';

    if (!is_email($to)) {
        return new WP_Error('invalid_email', 'Invalid email address', array('status' => 400));
    }
    if (empty($subject) && empty($body)) {
        return new WP_Error('missing_content', 'Subject and body are required', array('status' => 400));
    }

    $body = em_outgoing_email_html($body, $subject, $preheader, $to);

    $headers = array('Content-Type: text/html; charset=UTF-8');
    $result  = wp_mail($to, $subject ?: '(Test Email)', $body, $headers);

    if ($result) {
        return array('success' => true, 'message' => 'Test email sent successfully.');
    }
    return new WP_Error('send_failed', 'Failed to send test email. Check your SMTP settings.', array('status' => 500));
}

// ─── Send Email ───────────────────────────────────────────────────────────────

function em_send_email_handler(WP_REST_Request $request)
{
    $params     = $request->get_json_params();
    $recipients = (isset($params['recipients']) && is_array($params['recipients'])) ? $params['recipients'] : array();
    $subject    = isset($params['subject'])   ? sanitize_text_field($params['subject'])  : '';
    $body       = isset($params['body'])      ? wp_kses_post($params['body'])            : '';
    $preheader  = isset($params['preheader']) ? sanitize_text_field($params['preheader']): '';
    $mode       = isset($params['mode'])      ? sanitize_text_field($params['mode'])     : 'immediate';

    // Newsletters (owner 2026-11-26): can go to an email list (its subscribed members, plus anyone added by hand), from
    // a chosen sender, and each send is logged against the newsletter for its results.
    $is_news   = isset($params['kind']) && $params['kind'] === 'newsletter';
    $news_id   = $is_news && isset($params['newsletter_id']) ? sanitize_key($params['newsletter_id']) : '';
    $news_list = $is_news && isset($params['list_id']) ? (int) $params['list_id'] : 0;
    $news_from = ($is_news && function_exists('em_timed_from_address')) ? array('from_name' => isset($params['from_name']) ? sanitize_text_field($params['from_name']) : '', 'from_email' => em_timed_from_address(isset($params['from_email']) ? $params['from_email'] : '')) : array();
    if ($news_list && function_exists('em_get_list_subscribers')) {
        foreach (em_get_list_subscribers($news_list) as $row) {
            if (isset($row['status'], $row['email']) && $row['status'] === 'subscribed' && $row['email'] !== '') {
                $recipients[] = $row['email'];
            }
        }
    }
    $recipients = array_values(array_unique(array_map('strtolower', array_filter(array_map('strval', $recipients)))));
    // A newsletter sent before it was ever saved gets its record now, so its sends are counted (the editor adopts the id).
    if ($is_news && $news_id === '' && function_exists('em_timed_email_save') && !empty($recipients)) {
        $created = em_timed_email_save(array(
            'kind' => 'newsletter', 'label' => isset($params['label']) ? $params['label'] : $subject, 'subject' => $subject,
            'preheader' => $preheader, 'html' => $body, 'list_id' => $news_list,
        ) + $news_from);
        $news_id = $created['id'];
    }
    if (empty($recipients)) {
        return new WP_Error('missing_recipients', $news_list ? 'That list has no subscribed members yet' : 'At least one recipient is required', array('status' => 400));
    }
    if (empty($subject) && empty($body)) {
        return new WP_Error('missing_content', 'Subject and body are required', array('status' => 400));
    }

    $valid_recipients = array_values(array_filter(array_map('sanitize_email', $recipients), 'is_email'));
    if (empty($valid_recipients)) {
        return new WP_Error('invalid_recipients', 'No valid email addresses found', array('status' => 400));
    }

    if ($mode === 'schedule' && !empty($params['schedule_datetime'])) {
        $timestamp = strtotime(sanitize_text_field($params['schedule_datetime']));
        if (!$timestamp || $timestamp <= time()) {
            return new WP_Error('invalid_schedule', 'Schedule time must be in the future', array('status' => 400));
        }
        wp_schedule_single_event($timestamp, 'em_send_scheduled_email', array(
            array(
                'recipients' => $valid_recipients,
                'subject'    => $subject,
                'body'       => $body,
                'preheader'  => $preheader,
                'kind'       => (isset($params['kind']) && $params['kind'] === 'newsletter') ? 'newsletter' : '',
                'newsletter_id' => $news_id,
                'from'       => $news_from,
            )
        ));
        return array('success' => true, 'message' => 'Email scheduled successfully.', 'newsletter_id' => $news_id);
    }

    $headers = array('Content-Type: text/html; charset=UTF-8');
    $sent    = 0;
    $errors  = array();
    $newsletter = isset($params['kind']) && $params['kind'] === 'newsletter' && function_exists('em_timed_email_send');
    foreach ($valid_recipients as $email) {
        if ($newsletter) {
            // Sent one by one with the recipient's name and unsubscribe link; an unsubscribed address is skipped.
            $ok = em_timed_email_send(array('kind' => 'newsletter', 'subject' => $subject, 'preheader' => $preheader, 'html' => $body) + $news_from, $email, '', $news_id !== '' ? array('email_id' => $news_id, 'subscriber_id' => em_newsletter_sub_id($email)) : null);
            em_newsletter_log($news_id, $email, $ok);
            if ($ok) {
                $sent++;
            } else {
                $errors[] = $email;
            }
            continue;
        }
        if (wp_mail($email, $subject, em_outgoing_email_html($body, $subject, $preheader, $email), $headers)) {
            $sent++;
        } else {
            $errors[] = $email;
        }
    }

    if ($sent === 0) {
        return new WP_Error('send_failed', 'Failed to send email. Check your SMTP settings.', array('status' => 500));
    }
    return array('success' => true, 'message' => sprintf('Email sent to %d recipient(s).', $sent), 'sent' => $sent, 'errors' => $errors, 'newsletter_id' => $news_id);
}

/** The list subscriber id of an address (0 when it is not a subscriber). */
function em_newsletter_sub_id($email)
{
    $sub = function_exists('em_get_subscriber') ? em_get_subscriber($email) : null;
    return ($sub && !empty($sub->id)) ? (int) $sub->id : 0;
}

/** One newsletter send in gdc_email_tracking (the address is kept only as a hash, to count people). */
function em_newsletter_log($newsletter_id, $email, $ok)
{
    global $wpdb;
    $newsletter_id = sanitize_key((string) $newsletter_id);
    if ($newsletter_id === '') {
        return;
    }
    $sub = function_exists('em_get_subscriber') ? em_get_subscriber($email) : null;
    $wpdb->insert($wpdb->prefix . 'gdc_email_tracking', array(
        'subscriber_id' => ($sub && !empty($sub->id)) ? (int) $sub->id : 0,
        'email_id'      => $newsletter_id,
        'event_type'    => $ok ? 'sent' : 'skipped',
        'event_data'    => 'h:' . md5(strtolower((string) $email)),
        'created_at'    => current_time('mysql'),
    ), array('%d', '%s', '%s', '%s', '%s'));
}

add_action('em_send_scheduled_email', function ($data) {
    $headers = array('Content-Type: text/html; charset=UTF-8');
    $newsletter = isset($data['kind']) && $data['kind'] === 'newsletter' && function_exists('em_timed_email_send');
    foreach ($data['recipients'] as $email) {
        if ($newsletter) {
            $nid = isset($data['newsletter_id']) ? sanitize_key($data['newsletter_id']) : '';
            $ok = em_timed_email_send(array('kind' => 'newsletter', 'subject' => $data['subject'], 'preheader' => isset($data['preheader']) ? $data['preheader'] : '', 'html' => $data['body']) + (isset($data['from']) && is_array($data['from']) ? $data['from'] : array()), $email, '', $nid !== '' ? array('email_id' => $nid, 'subscriber_id' => em_newsletter_sub_id($email)) : null);
            em_newsletter_log(isset($data['newsletter_id']) ? $data['newsletter_id'] : '', $email, $ok);
            continue;
        }
        wp_mail($email, $data['subject'], em_outgoing_email_html($data['body'], $data['subject'], isset($data['preheader']) ? $data['preheader'] : '', $email), $headers);
    }
});

// ─── WC Email Toggle ──────────────────────────────────────────────────────────

function em_wc_email_toggle_handler(WP_REST_Request $request)
{
    $body    = json_decode($request->get_body(), true);
    $id      = isset($body['email_id']) ? sanitize_key($body['email_id']) : '';
    $enabled = isset($body['enabled']) ? (bool) $body['enabled'] : true;

    if (empty($id)) {
        return new WP_Error('missing_id', 'email_id is required', array('status' => 400));
    }

    // WooCommerce stores email settings as woocommerce_{id}_settings option
    $option_key = 'woocommerce_' . $id . '_settings';
    $settings   = get_option($option_key, array());
    if (!is_array($settings)) {
        $settings = array();
    }
    $settings['enabled'] = $enabled ? 'yes' : 'no';
    update_option($option_key, $settings);

    return array(
        'success'  => true,
        'email_id' => $id,
        'enabled'  => $enabled,
    );
}

function em_rest_permission_check()
{
    return current_user_can('manage_options');
}

/** 2026-11-15: email lists + subscribers: site admins or Talk Flows Manage (dashboard levels). */
function em_rest_lists_permission_check()
{
    return current_user_can('manage_options') || current_user_can('gs_dash_talk_flows_manage');
}

/**
 * 2026-11-15: turning a system email on/off: site admins, or Sales Team Manage for the Sales Team's own emails
 * (ST_Notifications::catalog). Editing copy and recipients (wc-email-save) stays admin-only: the body sanitizer is
 * permissive and extra recipients could copy password-reset mail.
 */
function em_rest_wc_toggle_permission_check(WP_REST_Request $request)
{
    if (current_user_can('manage_options')) return true;
    if (!current_user_can('gs_dash_sales_team_manage') || !class_exists('ST_Notifications') || !method_exists('ST_Notifications', 'catalog')) return false;
    $body = json_decode($request->get_body(), true);
    $id = is_array($body) && isset($body['email_id']) ? sanitize_key($body['email_id']) : '';
    foreach ((array) ST_Notifications::catalog() as $def) {
        if ($id !== '' && isset($def['id']) && $def['id'] === $id) return true;
    }
    return false;
}

// ─── WC Email Save ────────────────────────────────────────────────────────────

/**
 * Save WooCommerce email settings:
 *   - subject / heading  → woocommerce_{id}_settings (used by WC natively)
 *   - body (full HTML)   → em_wc_email_override_{id}  (applied via filter at send-time)
 */
function em_wc_email_save_handler(WP_REST_Request $request)
{
    $body    = json_decode($request->get_body(), true);
    $id      = isset($body['email_id'])           ? sanitize_key($body['email_id'])           : '';
    $subject = isset($body['subject'])            ? sanitize_text_field($body['subject'])      : null;
    $heading = isset($body['heading'])            ? sanitize_text_field($body['heading'])      : null;
    // Use permissive sanitizer — wp_kses_post() strips <html>/<head>/<body>/<style>/<meta>
    // which are all required for full email templates. Permission is already gated to manage_options.
    $html    = isset($body['additional_content']) ? em_sanitize_email_html($body['additional_content']) : null;

    if (empty($id)) {
        return new WP_Error('missing_id', 'email_id is required', array('status' => 400));
    }

    // Persist subject & heading to WooCommerce native settings option
    $wc_key  = 'woocommerce_' . $id . '_settings';
    $wc_opts = get_option($wc_key, array());
    if (!is_array($wc_opts)) $wc_opts = array();
    if ($subject !== null) $wc_opts['subject'] = $subject;
    if ($heading !== null) $wc_opts['heading']  = $heading;
    update_option($wc_key, $wc_opts);

    // Who gets it, when the popup sent recipients (WordPress account emails have none)
    $saved_extra = null;
    if (isset($body['send_primary']) || isset($body['extra_recipients'])) {
        $primary = !isset($body['send_primary']) || (bool) $body['send_primary'];
        $extra   = isset($body['extra_recipients']) && is_array($body['extra_recipients']) ? $body['extra_recipients'] : array();
        // Validate before cleaning: sanitize_email() would squash "a@b.ca,c@d.ca" into one wrong address.
        $extra   = array_filter(array_filter($extra, 'is_string'), 'is_email');
        $saved_extra = array_slice(array_values(array_unique(array_map('strtolower', array_map('sanitize_email', $extra)))), 0, 10);
        if ($primary && !$saved_extra) {
            delete_option('em_wc_email_recipients_' . $id);
        } else {
            update_option('em_wc_email_recipients_' . $id, array('primary' => $primary, 'extra' => $saved_extra), false);
        }
    }

    // Persist full body HTML to our override option
    if ($html !== null) {
        if ($html === '') {
            // Empty body = delete override so WC default is used
            delete_option(EM_WC_OVERRIDE_PREFIX . $id);
        } else {
            update_option(EM_WC_OVERRIDE_PREFIX . $id, $html);
        }
    }

    $result = array(
        'success'  => true,
        'email_id' => $id,
    );
    if ($saved_extra !== null) {
        $result['extra_recipients'] = $saved_extra;
    }
    return $result;
}

// Handler Functions


function em_get_lists_handler(WP_REST_Request $request)
{
    $lists = em_get_all_lists();

    return array(
        'success' => true,
        'lists' => $lists
    );
}

function em_create_list_handler(WP_REST_Request $request)
{
    $params = $request->get_json_params();

    $name = isset($params['name']) ? sanitize_text_field($params['name']) : '';
    $description = isset($params['description']) ? sanitize_textarea_field($params['description']) : '';
    $type = isset($params['type']) ? sanitize_text_field($params['type']) : 'general';
    $auto_enroll_rules = isset($params['auto_enroll_rules']) ? $params['auto_enroll_rules'] : array();

    if (empty($name)) {
        return new WP_Error('missing_name', __('List name is required', 'email-manager'), array('status' => 400));
    }

    $list_id = em_create_list($name, $description, $type, $auto_enroll_rules);

    if ($list_id) {
        $list = em_get_list($list_id);
        return array(
            'success' => true,
            'message' => __('List created successfully', 'email-manager'),
            'list' => $list
        );
    }

    return new WP_Error('create_failed', __('Failed to create list', 'email-manager'), array('status' => 500));
}

function em_get_list_handler(WP_REST_Request $request)
{
    $list_id = (int) $request['id'];
    $list = em_get_list($list_id);

    if (!$list) {
        return new WP_Error('not_found', __('List not found', 'email-manager'), array('status' => 404));
    }

    $auto_enroll_rules = em_get_list_auto_enroll_rules($list_id);
    $list->auto_enroll_rules = $auto_enroll_rules;
    // 2026-11-22: the View popup read subscriber_count from here and always showed 0; same count as the Lists table.
    $list->subscriber_count = em_get_list_subscriber_count($list_id);

    return array(
        'success' => true,
        'list' => $list
    );
}

function em_update_list_handler(WP_REST_Request $request)
{
    $list_id = (int) $request['id'];
    $params = $request->get_json_params();

    $result = em_update_list($list_id, $params);

    if ($result) {
        $list = em_get_list($list_id);
        return array(
            'success' => true,
            'message' => __('List updated successfully', 'email-manager'),
            'list' => $list
        );
    }

    return new WP_Error('update_failed', __('Failed to update list', 'email-manager'), array('status' => 500));
}

function em_delete_list_handler(WP_REST_Request $request)
{
    $list_id = (int) $request['id'];
    // In original code: $delete_subscribers = isset($_GET['delete_subscribers']) && $_GET['delete_subscribers'] === 'true';
    $delete_subscribers = $request->get_param('delete_subscribers') === 'true';

    $result = em_delete_list($list_id, $delete_subscribers);

    if ($result) {
        return array(
            'success' => true,
            'message' => __('List deleted successfully', 'email-manager')
        );
    }

    return new WP_Error('delete_failed', __('Failed to delete list', 'email-manager'), array('status' => 500));
}

function em_get_list_subscribers_handler(WP_REST_Request $request)
{
    $list_id = (int) $request['id'];
    $subscribers = em_get_list_subscribers($list_id);

    return array(
        'success' => true,
        'subscribers' => $subscribers
    );
}

// Added this to handle the JS call: endpoint + '/' + currentListId + '/subscribers' (POST) with subscriber_id
function em_add_subscriber_to_list_handler(WP_REST_Request $request)
{
    global $wpdb;
    $list_id = (int) $request['id'];
    $params = $request->get_json_params();
    $subscriber_id = isset($params['subscriber_id']) ? (int) $params['subscriber_id'] : 0;

    if (!$subscriber_id) {
        return new WP_Error('missing_subscriber', __('Subscriber ID is required', 'email-manager'), array('status' => 400));
    }

    // Manual insertion into join table as no specific function exists in email-subscribers.php for just linking
    // Actually em_add_subscriber handles linking if list_ids provides.
    // But here we are just linking an existing subscriber.
    // Let's check if there is a function. No.
    // Creating manual linking here to match expected JS behavior.

    $table_list_subs = $wpdb->prefix . 'gdc_email_list_subscribers';
    $current_time = current_time('mysql');

    // Check if exists
    $in_list = $wpdb->get_var($wpdb->prepare(
        "SELECT id FROM $table_list_subs WHERE list_id = %d AND subscriber_id = %d",
        $list_id,
        $subscriber_id
    ));

    if (!$in_list) {
        $result = $wpdb->insert(
            $table_list_subs,
            array(
                'list_id' => $list_id,
                'subscriber_id' => $subscriber_id,
                'subscribed_at' => $current_time
            ),
            array('%d', '%d', '%s')
        );
        if ($result) {
            // Same join event the em_add_subscriber() path fires.
            do_action('em_list_subscriber_added', (int) $list_id, (int) $subscriber_id, '');
            return array('success' => true);
        }
        return new WP_Error('db_error', __('Failed to link subscriber', 'email-manager'), array('status' => 500));
    }

    return array('success' => true);
}


function em_add_subscriber_handler(WP_REST_Request $request)
{
    $params = $request->get_json_params();

    $email = isset($params['email']) ? sanitize_email($params['email']) : '';
    $first_name = isset($params['first_name']) ? sanitize_text_field($params['first_name']) : '';
    $last_name = isset($params['last_name']) ? sanitize_text_field($params['last_name']) : '';
    $list_ids = isset($params['list_ids']) ? $params['list_ids'] : array();

    if (!is_email($email)) {
        return new WP_Error('invalid_email', __('Invalid email address', 'email-manager'), array('status' => 400));
    }

    // In original code, it required list_ids.
    // if (empty($list_ids)) {
    //     return new WP_Error('missing_list', __('Please select at least one list', 'gdc'), array('status' => 400));
    // }
    // However, JS logic seems to create subscriber first then link.
    // We will allow empty list_ids for creation, then linking separately if needed.
    // But original code had check. We'll keep it lax if JS does two steps.

    $subscriber_id = em_add_subscriber($email, $first_name, $last_name, $list_ids);

    if ($subscriber_id) {
        return array(
            'success' => true,
            'message' => __('Subscriber added successfully', 'email-manager'),
            'subscriber_id' => $subscriber_id,
            'id' => $subscriber_id // Return id as well for JS convenience
        );
    }

    return new WP_Error('add_failed', __('Failed to add subscriber', 'email-manager'), array('status' => 500));
}

function em_remove_subscriber_handler(WP_REST_Request $request)
{
    // URL: /email-lists/(?P<id>\d+)/subscribers/(?P<sub_id>\d+)
    $list_id = (int) $request['id'];
    $subscriber_id = (int) $request['sub_id'];

    if (!$list_id) {
        return new WP_Error('missing_list_id', __('List ID is required', 'email-manager'), array('status' => 400));
    }

    $result = em_remove_subscriber($subscriber_id, $list_id);

    if ($result) {
        return array(
            'success' => true,
            'message' => __('Subscriber removed successfully', 'email-manager')
        );
    }

    return new WP_Error('remove_failed', __('Failed to remove subscriber', 'email-manager'), array('status' => 500));
}

function em_import_csv_handler(WP_REST_Request $request)
{
    $files = $request->get_file_params();
    $list_id = (int) $request['id'];

    if (!$list_id) {
        return new WP_Error('missing_list_id', __('List ID is required', 'email-manager'), array('status' => 400));
    }

    // In original code, it checked $_FILES['file'] or params.
    // If sent as JSON body with `subscribers` array (from visual inspection of `email-lists-table.js` line 392):
    // data: JSON.stringify({ subscribers })
    // It seems the JS parses CSV client side and sends JSON!
    // Let's check `email-lists-table.js` line 392 again.
    // $.ajax({ url: ... + '/subscribers/import', method: 'POST', contentType: 'application/json', data: JSON.stringify({ subscribers }) })
    // So `email-rest-handlers.php` logic for CSV file upload (lines 168+) seems mismatch with JS!
    // Wait, let me re-read `email-rest-handlers.php`.
    // The original `email-rest-handlers.php` had `gdc_import_csv_handler` using `$request->get_file_params()`.
    // But `email-lists-table.js` uses `data: JSON.stringify({ subscribers })`.
    // It's possible I am looking at a mismatched version or the JS logic I saw was updated.
    // I will support BOTH or prioritize the JS behavior I saw.
    // The JS I saw in `email-lists-table.js`:
    // reader.onload... var subscribers = []; ... $.ajax( ... data: JSON.stringify({ subscribers }) )
    // So the handler MUST accept JSON `subscribers`.

    $params = $request->get_json_params();
    if (isset($params['subscribers']) && is_array($params['subscribers'])) {
        // Handle JSON import
        $results = array('success' => 0, 'errors' => array());
        foreach ($params['subscribers'] as $sub) {
            $email = isset($sub['email']) ? $sub['email'] : '';
            $fname = isset($sub['first_name']) ? $sub['first_name'] : '';
            $lname = isset($sub['last_name']) ? $sub['last_name'] : '';
            if (em_add_subscriber($email, $fname, $lname, array($list_id))) {
                $results['success']++;
            } else {
                $results['errors'][] = "Failed to add $email";
            }
        }
        return array(
            'success' => true,
            'message' => sprintf(__('Imported %d subscribers', 'email-manager'), $results['success']),
            'imported' => $results['success'], // JS expects 'added' or 'imported'? JS: result.added || subscribers.length
            'added' => $results['success'],
            'errors' => $results['errors']
        );
    }

    // Fallback to file check just in case
    if (!isset($files['file']) || $files['file']['error'] !== UPLOAD_ERR_OK) {
        return new WP_Error('upload_error', __('File upload failed or invalid JSON data', 'email-manager'), array('status' => 400));
    }

    $file_path = $files['file']['tmp_name'];
    $result = em_import_subscribers_csv($file_path, $list_id);

    return array(
        'success' => true,
        'message' => sprintf(__('Imported %d subscribers', 'email-manager'), $result['success']),
        'imported' => $result['success'],
        'errors' => $result['errors']
    );
}
