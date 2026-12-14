<?php
/**
 * Plugin Name: Talk Flows
 * Description: Automate high-touch communication and keep your users engaged with targeted community updates.
 * Version:     1.0.1
 * Author:      By GenD
 * Author URI:  https://gend.me/
 * Text Domain: email-manager
 */

defined('ABSPATH') || exit;

// Define plugin constants
// Asset version = newest mtime of the plugin's CSS/JS (cached 5 min). It used to be time() + 25, which minted a new URL for
// every asset on every request: nothing could be cached by the browser or the static layer, and each page view re-downloaded
// the plugin's CSS/JS from the hub. It still changes whenever a file is deployed.
$em_asset_ver = wp_cache_get('em_asset_ver', 'email-manager');
if (!$em_asset_ver) {
    $em_asset_ver = 1;
    foreach ((array) glob(plugin_dir_path(__FILE__) . 'assets/*.{css,js}', GLOB_BRACE) as $em_f) {
        $em_asset_ver = max($em_asset_ver, (int) @filemtime($em_f));
    }
    wp_cache_set('em_asset_ver', $em_asset_ver, 'email-manager', 300);
}
define('EMAIL_MANAGER_VERSION', (int) $em_asset_ver);
unset($em_asset_ver, $em_f);
define('EMAIL_MANAGER_PATH', plugin_dir_path(__FILE__));
define('EMAIL_MANAGER_URL', plugin_dir_url(__FILE__)); // Renamed to EM_URL in the instruction, but keeping original for consistency with other defines.
define('EM_PATH', EMAIL_MANAGER_PATH); // Added for GitHub Updater
define('EM_URL', EMAIL_MANAGER_URL); // Added for GitHub Updater

// GitHub Updater
if (file_exists(EM_PATH . 'inc/class-gend-github-updater.php')) {
    require_once EM_PATH . 'inc/class-gend-github-updater.php';
    new GenD_GitHub_Updater(__FILE__, 'gend-me/Email-Manager');
}

// Integration with GenD Core (if needed in future)
// For now, it stands alone.

// Include required files
require_once EMAIL_MANAGER_PATH . 'inc/email-database.php';
require_once EMAIL_MANAGER_PATH . 'inc/email-lists.php';
require_once EMAIL_MANAGER_PATH . 'inc/email-subscribers.php';
require_once EMAIL_MANAGER_PATH . 'inc/list-rules.php'; // auto enroll / unenroll rules (owner 2026-11-26)
require_once EMAIL_MANAGER_PATH . 'inc/email-rest-handlers.php';
require_once EMAIL_MANAGER_PATH . 'inc/email-logs.php';
require_once EMAIL_MANAGER_PATH . 'inc/email-smtp.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-webhook.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-threading.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-user-provisioning.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-attachments.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-rest-list.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-admin.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-hub-registry.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-send.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-participants.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-search.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-kind-migration.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-outbound-queue.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-diagnostics.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-idempotency-ledger.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-sanitizer.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-labels.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-tracking.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-contacts.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-signature.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-vacation.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-filters.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-grants.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-drafts.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-admin-create.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-customer-card.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-bp-messages-tabs.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-bootstrap.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-recovery-email.php';
require_once EMAIL_MANAGER_PATH . 'inc/chat-widget.php';
require_once EMAIL_MANAGER_PATH . 'inc/video-player.php';
require_once EMAIL_MANAGER_PATH . 'inc/member-applications.php';
require_once EMAIL_MANAGER_PATH . 'inc/postings-ats.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-dm.php';
require_once EMAIL_MANAGER_PATH . 'inc/inbox-rest-output-guard.php';
require_once EMAIL_MANAGER_PATH . 'inc/email-templates.php';
require_once EMAIL_MANAGER_PATH . 'inc/wc-email-override.php';
require_once EMAIL_MANAGER_PATH . 'inc/applications.php';
require_once EMAIL_MANAGER_PATH . 'inc/postings.php';
require_once EMAIL_MANAGER_PATH . 'inc/support.php';
require_once EMAIL_MANAGER_PATH . 'inc/personas.php';
require_once EMAIL_MANAGER_PATH . 'inc/chats.php';
require_once EMAIL_MANAGER_PATH . 'inc/leo-integration.php';
require_once EMAIL_MANAGER_PATH . 'inc/leo-oauth.php';
require_once EMAIL_MANAGER_PATH . 'inc/email-manager-admin.php';
require_once EMAIL_MANAGER_PATH . 'inc/forms/class-chat-forms-core.php';

// Initialize Forms System
add_action('plugins_loaded', 'em_initialize_forms_system');
function em_initialize_forms_system()
{
    $chat_forms = new Chat_Forms_Core();
    $chat_forms->run();
}

// Activation Hook
register_activation_hook(__FILE__, 'em_activate_plugin');
function em_activate_plugin()
{
    // Create database tables
    if (function_exists('em_maybe_create_email_tables')) {
        em_maybe_create_email_tables();
    }
    if (function_exists('em_inbox_maybe_create_tables')) {
        em_inbox_maybe_create_tables();
    }
    if (function_exists('em_inbox_thread_maybe_create_tables')) {
        em_inbox_thread_maybe_create_tables();
    }
    if (function_exists('em_inbox_get_or_create_hmac_secret')) {
        em_inbox_get_or_create_hmac_secret();
    }
}

// Admin Init Hook
add_action('admin_init', 'em_admin_init');
function em_admin_init()
{
    // Ensure tables exist
    if (function_exists('em_maybe_create_email_tables')) {
        em_maybe_create_email_tables();
    }
    if (function_exists('em_inbox_maybe_create_tables')) {
        em_inbox_maybe_create_tables();
    }
    if (function_exists('em_inbox_thread_maybe_create_tables')) {
        em_inbox_thread_maybe_create_tables();
    }
}

/**
 * Resolve full email data array for a given email ID.
 * Searches WP core emails, WooCommerce emails, and BuddyPress emails.
 * Returns null if not found.
 */
function em_resolve_email_data_by_id( $id ) {
    if ( empty( $id ) ) return null;

    // 1. WordPress core / account emails
    $core_ids = array(
        'new_user_registration' => array( 'section' => 'account', 'label' => 'New User Registration', 'subject' => '[' . wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ) . '] New User Registration' ),
        'new_user_welcome'      => array( 'section' => 'account', 'label' => 'New User Welcome',      'subject' => '[' . wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ) . '] Your username and password' ),
        'password_reset'        => array( 'section' => 'account', 'label' => 'Password Reset',        'subject' => '[' . wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ) . '] Password Reset' ),
        'email_change_confirmation' => array( 'section' => 'account', 'label' => 'Email Change Confirmation', 'subject' => '[' . wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ) . '] Email Change Confirmation' ),
    );
    if ( isset( $core_ids[ $id ] ) ) {
        return array_merge( array( 'id' => $id, 'html' => '', 'description' => '' ), $core_ids[ $id ] );
    }

    // 2. WooCommerce emails. WC() fatals when WooCommerce's helper function
    // exists but the WooCommerce class never finished loading (the
    // "installation incomplete" mode). Gate on class_exists('WooCommerce')
    // before calling WC() — see same fix in inc/email-manager-admin.php.
    if ( class_exists( 'WC_Emails' ) || ( class_exists('WooCommerce') && function_exists('WC') && WC()->mailer() ) ) {
        try {
            $emails = class_exists('WC_Emails')
                ? WC_Emails::instance()->get_emails()
                : WC()->mailer()->get_emails();
            foreach ( $emails as $email ) {
                if ( $email->id === $id ) {
                    $subject = $email->get_option('subject', '');
                    if ( empty($subject) && method_exists($email, 'get_default_subject') ) {
                        try { $subject = $email->get_default_subject(); } catch ( Exception $e ) { $subject = ''; }
                    }
                    $heading = $email->get_option('heading', '');
                    if ( empty($heading) && method_exists($email, 'get_default_heading') ) {
                        try { $heading = $email->get_default_heading(); } catch ( Exception $e ) { $heading = ''; }
                    }
                    $is_customer = ( strpos($email->id, 'customer_') === 0 );
                    return array(
                        'id'               => $email->id,
                        'section'          => 'store',
                        'label'            => $email->get_title(),
                        'subject'          => $subject,
                        'preheader'        => $heading,
                        'html'             => function_exists('em_get_wc_email_body_template') ? em_get_wc_email_body_template($email) : '',
                        'description'      => $email->get_description(),
                        'send_to_customer' => $is_customer,
                        'wc_recipient'     => $is_customer ? 'Customer' : ( $email->get_recipient() ?: get_option('admin_email') ),
                        'deliver_primary'  => !function_exists('em_wc_recipients') || em_wc_recipients($email->id)['primary'],
                        'extra_recipients' => function_exists('em_wc_recipients') ? em_wc_recipients($email->id)['extra'] : array(),
                        'is_enabled'       => $email->is_enabled(),
                        'tokens'           => function_exists('em_get_wc_email_tokens') ? em_get_wc_email_tokens($email) : array(),
                    );
                }
            }
        } catch ( Exception $e ) { /* silently skip */ }
    }

    // 3. BuddyPress / social emails — look up by post slug
    if ( function_exists('bp_get_email') ) {
        $bp_email = bp_get_email( $id );
        if ( ! is_wp_error($bp_email) && $bp_email ) {
            return array(
                'id'          => $id,
                'section'     => 'social',
                'label'       => $bp_email->get_subject(),
                'subject'     => $bp_email->get_subject(),
                'html'        => $bp_email->get_content_html(),
                'description' => '',
            );
        }
    }

    // Not found — return minimal data so JS can still open a blank editor
    return array(
        'id'      => $id,
        'section' => 'account',
        'label'   => ucwords( str_replace( array('_', '-'), ' ', $id ) ),
        'subject' => '',
        'html'    => '',
    );
}

// Enqueue Assets
add_action('admin_enqueue_scripts', 'em_enqueue_assets');
function em_enqueue_assets($hook)
{
    $current_page = isset($_GET['page']) ? sanitize_key(wp_unslash($_GET['page'])) : '';
    $is_em_page = (strpos($hook, 'talk-flows') !== false)
        || $current_page === 'talk-flows'
        || $current_page === 'gdc-store-settings'
        || $current_page === 'gdc-social-network-settings';
    if ($is_em_page) {

        // Enqueue WP Media
        wp_enqueue_media();

        // TinyMCE/Quicktags for the Apply Process step email editor (Visual/Text toggle).
        wp_enqueue_editor();

        // Enqueue Email AI Popup
        wp_enqueue_style('em-email-ai-popup', EMAIL_MANAGER_URL . 'assets/email-ai-popup.css', array(), EMAIL_MANAGER_VERSION . '-l2');
        wp_enqueue_style('em-admin-dashboard', EMAIL_MANAGER_URL . 'assets/admin-dashboard-base.css', array(), EMAIL_MANAGER_VERSION);
        wp_enqueue_style('em-email-manager-admin', EMAIL_MANAGER_URL . 'assets/email-manager-admin.css', array(), EMAIL_MANAGER_VERSION);
        wp_enqueue_script('em-email-ai-popup', EMAIL_MANAGER_URL . 'assets/email-ai-popup.js', array('jquery'), EMAIL_MANAGER_VERSION, true);

        // Enqueue Lists Table Script
        wp_enqueue_script('em-email-lists-table', EMAIL_MANAGER_URL . 'assets/email-lists-table.js', array('jquery', 'em-email-ai-popup'), EMAIL_MANAGER_VERSION . '-l2', true);

        // Applications + Support shared assets ("-p2" busts cache for the Postings rework)
        wp_enqueue_style('em-app-support', EMAIL_MANAGER_URL . 'assets/em-app-support.css', array('em-email-manager-admin'), EMAIL_MANAGER_VERSION . '-p6');
        // Lists, Onboarding Emails, Newsletters and their popups in the System Emails look (2026-12-05); Talk Flows only.
        if ($current_page === 'talk-flows' || strpos($hook, 'talk-flows') !== false) {
            wp_enqueue_style('em-flows-skin', EMAIL_MANAGER_URL . 'assets/em-flows-skin.css', array('em-email-ai-popup', 'em-email-manager-admin', 'em-app-support'), EMAIL_MANAGER_VERSION);
            wp_enqueue_script('em-flows-skin', EMAIL_MANAGER_URL . 'assets/em-flows-skin.js', array(), EMAIL_MANAGER_VERSION, true);
            // Email › Campaigns (2026-12-08): campaign cards around the sequence cards, and their buttons.
            wp_enqueue_style('em-campaigns', EMAIL_MANAGER_URL . 'assets/em-campaigns.css', array('em-flows-skin'), EMAIL_MANAGER_VERSION);
            wp_enqueue_script('em-campaigns', EMAIL_MANAGER_URL . 'assets/em-campaigns.js', array('jquery', 'em-email-ai-popup'), EMAIL_MANAGER_VERSION, true);
        }
        wp_enqueue_script('em-app-support', EMAIL_MANAGER_URL . 'assets/em-app-support.js', array('jquery'), EMAIL_MANAGER_VERSION . '-p4', true);
        wp_localize_script('em-app-support', 'EM_AS_CONFIG', array(
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'nonce'   => wp_create_nonce('em_app_support'),
        ));

        // Postings (Applications ▸ Postings sub-tab) admin behaviors.
        wp_enqueue_script('em-postings', EMAIL_MANAGER_URL . 'assets/em-postings.js', array('jquery', 'em-app-support'), EMAIL_MANAGER_VERSION . '-p6', true);
        wp_localize_script('em-postings', 'EM_POSTINGS_CONFIG', array(
            'ajaxUrl'   => admin_url('admin-ajax.php'),
            'nonce'     => wp_create_nonce('em_app_support'),
            // Analytics is fetched over REST first: unlike admin-ajax it doesn't
            // boot the whole admin (several seconds on this site), and it
            // falls back to admin-ajax if the REST call is refused.
            'restRoot'  => esc_url_raw(rest_url('em/v1/')),
            'restNonce' => wp_create_nonce('wp_rest'),
            'applyBase' => class_exists('EM_Postings') ? EM_Postings::landing_url('__SLUG__') : '',
            'roles'     => class_exists('EM_Postings') ? EM_Postings::get_role_choices() : array(),
            'actionModes'   => class_exists('EM_Postings') ? EM_Postings::action_mode_choices() : array(),
            'actionUpdates' => class_exists('EM_Postings') ? EM_Postings::action_update_choices() : array(),
            'contracts'     => class_exists('EM_Postings') ? EM_Postings::contracts_config() : array(),
            'boards'        => class_exists('EM_Postings') ? EM_Postings::boards_config() : array(),
            'affiliates'    => class_exists('EM_Postings') ? EM_Postings::affiliates_config() : array(),
            'boardStatuses' => class_exists('EM_Postings') ? EM_Postings::board_status_choices() : array(),
            'currency'      => function_exists('get_woocommerce_currency_symbol') ? html_entity_decode(get_woocommerce_currency_symbol(), ENT_QUOTES, 'UTF-8') : '$',
            'i18n'      => array(
                'copied'       => __('Copied!', 'email-manager'),
                'copyUrl'      => __('Copy landing URL', 'email-manager'),
                'confirmDelete'=> __('Delete this posting? Its landing page will stop working. The linked form and any applications are kept.', 'email-manager'),
                'newPosting'   => __('New Posting', 'email-manager'),
                'editPosting'  => __('Edit Posting', 'email-manager'),
                'saveFailed'   => __('Could not save. Please try again.', 'email-manager'),
                'creating'     => __('Creating…', 'email-manager'),
            ),
        ));

        // Resolve configure email data server-side so the JS can open the popup directly.
        $configure_email_data = null;
        if ( ! empty( $_GET['configure'] ) ) {
            $configure_email_data = em_resolve_email_data_by_id( sanitize_text_field( wp_unslash( $_GET['configure'] ) ) );
        }

        // Localize Script
        wp_localize_script('em-email-ai-popup', 'GDC_EMAIL_AI_CONFIG', array( // Keeping GDC_ prefix for compatibility if JS uses it
            'root'                  => esc_url_raw(rest_url()),
            'nonce'                 => wp_create_nonce('wp_rest'),
            'listsEndpoint'         => rest_url('em/v1/email-lists'),
            'subscribersEndpoint'   => rest_url('em/v1/email-subscribers'),
            'proposalEmailsEndpoint'=> rest_url('em/v1/proposal-emails'),
            'testEmailEndpoint'     => rest_url('em/v1/send-test-email'),
            'sendEmailEndpoint'     => rest_url('em/v1/send-email'),
            'wcEmailSaveEndpoint'   => rest_url('em/v1/wc-email-save'),
            'wcEmailToggleEndpoint' => rest_url('em/v1/wc-email-toggle'),
            'wcEmailRenderEndpoint' => rest_url('em/v1/wc-email-render'),
            'bpEmailSaveEndpoint'   => rest_url('em/v1/bp-email-save'),
            'configureEmail'        => $configure_email_data,
        ));
        // Also localize for email lists table if it uses a separate config object, 
        // but analysis showed it uses GDC_EMAIL_AI_CONFIG or gdcEmailConfig. 
        // Let's ensure compatibility.
        wp_localize_script('em-email-lists-table', 'gdcEmailConfig', array(
            'root' => esc_url_raw(rest_url()),
            'nonce' => wp_create_nonce('wp_rest'),
            'listsEndpoint' => rest_url('em/v1/email-lists'),
            'subscribersEndpoint' => rest_url('em/v1/email-subscribers')
        ));
    }
}

// REST API Init
add_action('rest_api_init', 'em_register_rest_routes');
function em_register_rest_routes()
{
    // Registered in inc/email-rest-handlers.php
    if (function_exists('em_register_email_manager_routes')) {
        em_register_email_manager_routes();
    }
}

// Admin Menu
add_action('admin_menu', 'em_register_admin_menu', 1100);
function em_register_admin_menu()
{
    if (defined('GDC_VERSION') || defined('GS_VERSION')) {
        $parent_slug = defined('GS_VERSION') ? 'gs-app' : 'gdc-app';
        add_submenu_page(
            $parent_slug,
            __('Talk Flows', 'email-manager'),
            __('Talk Flows', 'email-manager'),
            'manage_options',
            'talk-flows',
            'em_render_email_manager_page'
        );
    } else {
        add_menu_page(
            __('Talk Flows', 'email-manager'),
            __('Talk Flows', 'email-manager'),
            'manage_options',
            'talk-flows',
            'em_render_email_manager_page',
            'dashicons-email',
            30
        );
    }
}

// =====================================================================
// === Section 14-04 (EMAIL-01..03): UTM Injection + Click Tracking ===
// =====================================================================
//
// Phase 14 slot 48 — wp_mail middleware that injects UTM params + 1x1 open
// tracking pixel into outbound emails matching configured destination
// domains, plus REST endpoints (/email/open + /email/click) that write
// wp_cc_clicks rows tagged utm_source='email' so email-attributed opens +
// clicks segregate from organic/social/ads in the click ledger.
//
// Per-campaign UTM template is editable in the Talk Flows admin sub-tab
// at ?page=talk-flows&subtab=utm with CLICK-06 controlled vocab
// (wp_options gend_cc_utm_campaigns + gend_cc_utm_contents) — free-text
// submissions rejected via WP_Error('cc_utm_invalid').
//
// Bootstrap priority 48 (Phase 14 slot 45-50: 14-01=45, 14-02=46, 14-03=47).
//
require_once EMAIL_MANAGER_PATH . 'inc/class-em-utm-injector.php';
require_once EMAIL_MANAGER_PATH . 'inc/class-em-click-tracker.php';
require_once EMAIL_MANAGER_PATH . 'inc/class-em-utm-template-admin.php';

add_action('plugins_loaded', function () {
    if (class_exists('EM_UTM_Injector')) {
        EM_UTM_Injector::register();
    }
    if (class_exists('EM_UTM_Template_Admin')) {
        EM_UTM_Template_Admin::register();
    }
}, 48);

add_action('rest_api_init', function () {
    if (class_exists('EM_Click_Tracker')) {
        EM_Click_Tracker::register_routes();
    }
});

// Activation: ensure the wp_em_utm_templates table exists (raw CREATE TABLE
// IF NOT EXISTS — never dbDelta per v1.0 hard rule). Wired into the
// existing em_activate_plugin via this dedicated hook so the original
// callback stays narrowly-scoped.
register_activation_hook(__FILE__, function () {
    if (class_exists('EM_UTM_Template_Admin')) {
        EM_UTM_Template_Admin::install_schema();
    }
});


// ─── Legacy slug redirect ────────────────────────────────────────────────────
// The admin page moved from ?page=email-manager to ?page=talk-flows
// (2026-08-25). Old links land on the new slug with every other query arg
// preserved (the #tab= hash survives client-side).
add_action('admin_init', function () {
    if (!is_admin() || !isset($_GET['page']) || 'email-manager' !== $_GET['page']) {
        return;
    }
    $args = array();
    foreach (wp_unslash($_GET) as $k => $v) {
        if (is_scalar($v)) {
            $args[sanitize_key($k)] = sanitize_text_field((string) $v);
        }
    }
    $args['page'] = 'talk-flows';
    wp_safe_redirect(add_query_arg($args, admin_url('admin.php')));
    exit;
});
