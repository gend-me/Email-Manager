<?php
/**
 * Email lists: automatic enrollment and unenrollment (Talk Flows > Email > Lists > View > Automation, owner 2026-11-26).
 *
 * The rules live in the list's auto_enroll_rules setting (gdc_email_list_settings):
 *   {
 *     enabled: bool,
 *     enroll:   { member_types: [slug], products: [product id], on_registration: bool },
 *     unenroll: { lists: [list id], member_types: [slug], products: [product id], on_email_confirmed: bool }
 *   }
 * Enroll: a member who gets one of the member types, or buys one of the products or services (order processing or
 * completed), or registers on the site (on_registration), is added to the list.
 * Unenroll: someone who joins one of the other lists, gets one of the member types, buys one of the products, or
 * confirms their email address (on_email_confirmed), is taken off it.
 * Rules apply from when they are saved (nobody is added retroactively), and an address that unsubscribed stays so.
 *
 * Also: the applications, forms and chatflows that put people on a list, and the onboarding sequences it starts.
 *
 * @package EmailManager
 */

defined('ABSPATH') || exit;

/** A list's rules in the shape above (older rules, e.g. just { enabled }, are read as empty). */
function em_list_rules($list_id)
{
    $raw = function_exists('em_get_list_auto_enroll_rules') ? em_get_list_auto_enroll_rules((int) $list_id) : array();
    return em_list_rules_clean(is_array($raw) ? $raw : array());
}

function em_list_rules_clean($raw)
{
    $slugs = function ($v) {
        return array_values(array_unique(array_filter(array_map('sanitize_key', (array) $v))));
    };
    $ids = function ($v) {
        return array_values(array_unique(array_filter(array_map('intval', (array) $v), function ($i) { return $i > 0; })));
    };
    $en = isset($raw['enroll']) && is_array($raw['enroll']) ? $raw['enroll'] : array();
    $un = isset($raw['unenroll']) && is_array($raw['unenroll']) ? $raw['unenroll'] : array();
    return array(
        'enabled'  => !empty($raw['enabled']),
        'enroll'   => array(
            'member_types'    => $slugs($en['member_types'] ?? array()),
            'products'        => $ids($en['products'] ?? array()),
            'on_registration' => !empty($en['on_registration']),
        ),
        'unenroll' => array(
            'lists'              => $ids($un['lists'] ?? array()),
            'member_types'       => $slugs($un['member_types'] ?? array()),
            'products'           => $ids($un['products'] ?? array()),
            'on_email_confirmed' => !empty($un['on_email_confirmed']),
        ),
    );
}

/** Every list with switched-on rules: list id => rules (once per request; a save clears it). */
function em_list_rules_active($fresh = false)
{
    static $memo = null;
    if ($memo !== null && !$fresh) {
        return $memo;
    }
    $out = array();
    foreach ((array) (function_exists('em_get_all_lists') ? em_get_all_lists() : array()) as $l) {
        $r = em_list_rules((int) $l['id']);
        if ($r['enabled']) {
            $out[(int) $l['id']] = $r;
        }
    }
    $memo = $out;
    return $out;
}

/** Save a list's rules (em_update_list_auto_enroll_rules() inserts a second row when the value is unchanged). */
function em_list_rules_store($list_id, $rules)
{
    global $wpdb;
    $t    = $wpdb->prefix . 'gdc_email_list_settings';
    $json = wp_json_encode($rules);
    $has  = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $t WHERE list_id = %d AND setting_key = 'auto_enroll_rules'", (int) $list_id));
    if ($has) {
        $wpdb->update($t, array('setting_value' => $json), array('list_id' => (int) $list_id, 'setting_key' => 'auto_enroll_rules'), array('%s'), array('%d', '%s'));
    } else {
        $wpdb->insert($t, array('list_id' => (int) $list_id, 'setting_key' => 'auto_enroll_rules', 'setting_value' => $json), array('%d', '%s', '%s'));
    }
    em_list_rules_active(true);
}

/** Add an address to a list, keeping an existing subscriber's name and status (an unsubscribed address stays so). */
function em_list_rules_enroll($email, $first, $last, $list_id)
{
    if (!is_email($email) || !function_exists('em_add_subscriber')) {
        return;
    }
    $status = 'subscribed';
    if (function_exists('em_get_subscriber') && ($existing = em_get_subscriber($email))) {
        if (!empty($existing->first_name) || !empty($existing->last_name)) {
            $first = (string) $existing->first_name;
            $last  = (string) $existing->last_name;
        }
        if (!empty($existing->status)) {
            $status = (string) $existing->status;
        }
    }
    em_add_subscriber($email, $first, $last, array((int) $list_id), $status);
}

function em_list_rules_unenroll($email, $list_id)
{
    if (!is_email($email) || !function_exists('em_get_subscriber') || !function_exists('em_remove_subscriber')) {
        return;
    }
    $sub = em_get_subscriber($email);
    if ($sub && !empty($sub->id)) {
        em_remove_subscriber((int) $sub->id, (int) $list_id);
    }
}

/** Apply the member-type and product rules for one person. $types / $products: what just happened. */
function em_list_rules_apply($email, $first, $last, $types, $products)
{
    $types    = array_map('sanitize_key', (array) $types);
    $products = array_map('intval', (array) $products);
    foreach (em_list_rules_active() as $list_id => $r) {
        $leave = array_intersect($types, $r['unenroll']['member_types']) || array_intersect($products, $r['unenroll']['products']);
        $join  = array_intersect($types, $r['enroll']['member_types']) || array_intersect($products, $r['enroll']['products']);
        if ($leave) {
            em_list_rules_unenroll($email, $list_id);
        } elseif ($join) {
            em_list_rules_enroll($email, $first, $last, $list_id);
        }
    }
}

// A member type set or changed.
add_action('bp_set_member_type', function ($user_id, $member_type) {
    $user = get_userdata((int) $user_id);
    if (!$user || !$member_type) {
        return;
    }
    em_list_rules_apply($user->user_email, (string) $user->first_name, (string) $user->last_name, (array) $member_type, array());
}, 20, 2);

// A product or service bought (once per order).
function em_list_rules_on_order($order_id)
{
    $order = function_exists('wc_get_order') ? wc_get_order($order_id) : null;
    if (!$order || $order->get_meta('_em_list_rules_done')) {
        return;
    }
    $products = array();
    foreach ($order->get_items() as $item) {
        if (!method_exists($item, 'get_product_id')) {
            continue;
        }
        $products[] = (int) $item->get_product_id();
        if ($item->get_variation_id()) {
            $products[] = (int) $item->get_variation_id();
        }
    }
    $user  = $order->get_user();
    $email = $user ? $user->user_email : (string) $order->get_billing_email();
    em_list_rules_apply($email, (string) $order->get_billing_first_name(), (string) $order->get_billing_last_name(), array(), $products);
    $order->update_meta_data('_em_list_rules_done', time());
    $order->save_meta_data();
}
add_action('woocommerce_order_status_processing', 'em_list_rules_on_order', 20);
add_action('woocommerce_order_status_completed', 'em_list_rules_on_order', 20);

// Joining a list takes the person off the lists that say "leave when they join that one".
add_action('em_list_subscriber_added', function ($list_id, $subscriber_id) {
    static $busy = false;
    if ($busy || !function_exists('em_remove_subscriber')) {
        return;
    }
    $busy = true;
    try {
        foreach (em_list_rules_active() as $other => $r) {
            if ((int) $other !== (int) $list_id && in_array((int) $list_id, $r['unenroll']['lists'], true)) {
                em_remove_subscriber((int) $subscriber_id, (int) $other);
            }
        }
    } finally {
        $busy = false;
    }
}, 20, 2);

/** What can be picked in the rules: member types, other lists, products and services. */
function em_list_rules_options($list_id)
{
    $types = array();
    if (function_exists('bp_get_member_types')) {
        foreach ((array) bp_get_member_types(array(), 'objects') as $slug => $t) {
            // Rules store sanitize_key()'d slugs (some member types have spaces / capitals), so the picker offers the same.
            $types[] = array('value' => sanitize_key((string) $slug), 'label' => isset($t->labels['singular_name']) ? (string) $t->labels['singular_name'] : (string) $slug);
        }
    }
    $lists = array();
    foreach ((array) (function_exists('em_get_all_lists') ? em_get_all_lists() : array()) as $l) {
        if ((int) $l['id'] !== (int) $list_id) {
            $lists[] = array('value' => (int) $l['id'], 'label' => (string) $l['name']);
        }
    }
    $products = array();
    if (function_exists('wc_get_products')) {
        foreach (wc_get_products(array('status' => 'publish', 'limit' => 500, 'orderby' => 'title', 'order' => 'ASC')) as $p) {
            $cats = get_the_terms($p->get_id(), 'product_cat');
            $cat  = is_array($cats) && $cats ? $cats[0]->name : '';
            $products[] = array('value' => (int) $p->get_id(), 'label' => html_entity_decode($p->get_name(), ENT_QUOTES, 'UTF-8'), 'meta' => $cat);
        }
    }
    return array('member_types' => $types, 'lists' => $lists, 'products' => $products);
}

/** Applications, forms and chatflows that put people on the list, and the sequences it starts. */
function em_list_sources($list_id)
{
    $list_id = (int) $list_id;
    $out     = array();
    foreach (get_posts(array('post_type' => array('basic_form', 'chat_form'), 'post_status' => array('publish', 'draft', 'private'), 'posts_per_page' => 300, 'fields' => 'ids')) as $fid) {
        $ids = array_map('intval', (array) get_post_meta($fid, '_chat_form_email_lists', true));
        if (in_array($list_id, $ids, true)) {
            $out[] = array('type' => get_post_type($fid) === 'chat_form' ? __('Chatflow', 'email-manager') : __('Form', 'email-manager'), 'title' => get_the_title($fid) ?: '#' . $fid, 'status' => get_post_status($fid), 'note' => __('Everyone who submits it', 'email-manager'));
        }
    }
    if (post_type_exists('em_posting')) {
        foreach (get_posts(array('post_type' => 'em_posting', 'post_status' => 'any', 'posts_per_page' => 300)) as $p) {
            $steps = get_post_meta($p->ID, '_em_posting_process', true);
            foreach (is_array($steps) ? $steps : array() as $s) {
                if (is_array($s) && (int) ($s['list_id'] ?? 0) === $list_id) {
                    /* translators: %s: step title */
                    $out[] = array('type' => __('Application', 'email-manager'), 'title' => get_the_title($p) ?: '#' . $p->ID, 'status' => get_post_status($p), 'note' => sprintf(__('At the step “%s”', 'email-manager'), (string) ($s['title'] ?? '')));
                }
            }
        }
    }
    $r = em_list_rules($list_id);
    if ($r['enabled'] && (
        $r['enroll']['member_types'] || $r['enroll']['products'] || $r['enroll']['on_registration'] ||
        $r['unenroll']['on_email_confirmed']
    )) {
        $out[] = array('type' => __('Automation', 'email-manager'), 'title' => __('This list’s own rules', 'email-manager'), 'status' => 'publish', 'note' => __('See Automation tab', 'email-manager'));
    }
    if ($r['enabled'] && $r['enroll']['on_registration']) {
        $out[] = array('type' => __('Automation', 'email-manager'), 'title' => __('Site registration', 'email-manager'), 'status' => 'publish', 'note' => __('Added when anyone registers on the site', 'email-manager'));
    }
    $seqs = array();
    foreach ((array) (function_exists('em_sequences') ? em_sequences() : array()) as $seq) {
        if ((int) $seq['list_id'] === $list_id) {
            $seqs[] = array('title' => (string) $seq['name'], 'on' => $seq['status'] === 'active');
        }
    }
    return array('sources' => $out, 'sequences' => $seqs);
}

add_action('rest_api_init', function () {
    register_rest_route('em/v1', '/email-lists/(?P<id>\d+)/rules', array(
        array(
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => function (WP_REST_Request $request) {
                $id = (int) $request['id'];
                if (!function_exists('em_get_list') || !em_get_list($id)) {
                    return new WP_Error('not_found', __('No such list', 'email-manager'), array('status' => 404));
                }
                return array('success' => true, 'rules' => em_list_rules($id), 'options' => em_list_rules_options($id)) + em_list_sources($id);
            },
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => function (WP_REST_Request $request) {
                $id = (int) $request['id'];
                if (!function_exists('em_get_list') || !em_get_list($id)) {
                    return new WP_Error('not_found', __('No such list', 'email-manager'), array('status' => 404));
                }
                // Capture old rules before saving so we can diff member types.
                $old_rules  = em_list_rules($id);
                $rules      = em_list_rules_clean((array) $request->get_json_params());
                $rules['unenroll']['lists'] = array_values(array_diff($rules['unenroll']['lists'], array($id)));
                em_list_rules_store($id, $rules);

                // Backfill: when new member types are added and automation is enabled,
                // immediately enroll existing site members who already have those types.
                $enrolled    = 0;
                $new_types   = isset($rules['enroll']['member_types'])     ? (array) $rules['enroll']['member_types']     : array();
                $old_types   = isset($old_rules['enroll']['member_types']) ? (array) $old_rules['enroll']['member_types'] : array();
                $added_types = array_values(array_diff($new_types, $old_types));

                if ($added_types && !empty($rules['enabled']) && function_exists('bp_get_member_types')) {
                    foreach ($added_types as $type_slug) {
                        // Try direct term lookup first; fall back to sanitize_key match.
                        $term = get_term_by('slug', $type_slug, 'bp_member_type');
                        if (!$term) {
                            foreach (bp_get_member_types(array(), 'objects') as $slug => $t) {
                                if (sanitize_key($slug) === $type_slug) {
                                    $term = get_term_by('slug', $slug, 'bp_member_type');
                                    break;
                                }
                            }
                        }
                        if (!$term || is_wp_error($term)) {
                            continue;
                        }
                        $user_ids = get_objects_in_term((int) $term->term_id, 'bp_member_type');
                        if (is_wp_error($user_ids)) {
                            continue;
                        }
                        foreach ((array) $user_ids as $uid) {
                            $user = get_userdata((int) $uid);
                            if (!$user || !is_email($user->user_email)) {
                                continue;
                            }
                            em_list_rules_enroll(
                                $user->user_email,
                                (string) $user->first_name,
                                (string) $user->last_name,
                                $id
                            );
                            $enrolled++;
                        }
                    }
                }

                return array('success' => true, 'rules' => em_list_rules($id), 'enrolled' => $enrolled);
            },
            'permission_callback' => 'em_rest_lists_permission_check',
        ),
    ));
});


/**
 * Generic on_registration trigger: add new users to any list whose automation has on_registration enabled.
 * If the list also has on_email_confirmed enabled, already-verified accounts (e.g. admin-created) are skipped.
 */
add_action( 'user_register', function ( $user_id ) {
    $user = get_userdata( $user_id );
    if ( ! $user || ! is_email( $user->user_email ) ) {
        return;
    }
    $is_verified = (bool) get_user_meta( $user_id, 'gdc_email_verified_at', true );
    foreach ( em_list_rules_active() as $list_id => $r ) {
        if ( $r['enroll']['on_registration'] && ( ! $is_verified || empty( $r['unenroll']['on_email_confirmed'] ) ) ) {
            em_list_rules_enroll(
                $user->user_email,
                (string) $user->first_name,
                (string) $user->last_name,
                $list_id
            );
        }
    }
}, 20 );

/**
 * Generic on_email_confirmed trigger: remove users from any list whose automation has on_email_confirmed enabled.
 * Fires on both added_user_meta and updated_user_meta watching for gdc_email_verified_at.
 */
function em_list_rules_on_email_confirmed( $user_id ) {
    $user = get_userdata( $user_id );
    if ( ! $user || ! is_email( $user->user_email ) ) {
        return;
    }
    foreach ( em_list_rules_active() as $list_id => $r ) {
        if ( $r['unenroll']['on_email_confirmed'] ) {
            em_list_rules_unenroll( $user->user_email, $list_id );
        }
    }
}

add_action( 'updated_user_meta', function ( $meta_id, $user_id, $meta_key ) {
    if ( 'gdc_email_verified_at' === $meta_key ) {
        em_list_rules_on_email_confirmed( $user_id );
    }
}, 10, 3 );

add_action( 'added_user_meta', function ( $meta_id, $user_id, $meta_key ) {
    if ( 'gdc_email_verified_at' === $meta_key ) {
        em_list_rules_on_email_confirmed( $user_id );
    }
}, 10, 3 );
