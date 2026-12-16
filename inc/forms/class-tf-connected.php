<?php
/**
 * Talk Flows › Forms: connected forms (2026-12-16, owner: every form on gend.me managed under Talk Flows › Forms,
 * with its steps and where people stop).
 *
 * Some forms do more than send answers: the free build form makes an account part-way through and the launch form is
 * the sign-up checkout. Their screens and back ends stay in the plugins that own them. A plugin registers such a form
 * on the `tf_forms_connected` filter; Talk Flows then lists it under Forms (a basic_form post marked `_tf_connected`),
 * lets the site's admins change its wording (stored in `_tf_texts`, read back with tf_form_text()) and shows its
 * step-by-step funnel: either the owner's own counts (a `funnel` callback) or Talk Flows counts sent from the page with
 * window.TFTrack(slug, event, step) (assets/forms/tf-track.js) and tf_form_count() on the server.
 *
 * Registration (slug => definition):
 *   'title'  => 'Free build form',                 shown in the Forms list
 *   'desc'   => 'What it does, where it shows.',
 *   'where'  => 'https://…/free-build/',            "See it" link
 *   'more'   => 'https://…' (optional)               full report
 *   'steps'  => array( key => array( 'label' => 'Business name',
 *                  'texts' => array( field => array( 'label' => 'Question', 'default' => '…', 'long' => false ) ) ) ),
 *   'funnel' => callable( $days ) (optional)       returns funnel() rows: label, n, stop, err
 */

if (!defined('ABSPATH')) {
    exit;
}

final class TF_Connected
{
    const META  = '_tf_connected';
    const TEXTS = '_tf_texts';
    const MAP   = 'tf_connected_ids';

    private static $all = null;
    private static $texts = array();

    public static function boot()
    {
        add_action('admin_init', array(__CLASS__, 'sync'));
        add_action('save_post_basic_form', array(__CLASS__, 'save'), 25, 2);
        add_action('wp_enqueue_scripts', array(__CLASS__, 'register_tracker'), 1);
        add_action('admin_enqueue_scripts', array(__CLASS__, 'register_tracker'), 1);
    }

    /** Every registered connected form, cleaned. */
    public static function all()
    {
        if (null !== self::$all) {
            return self::$all;
        }
        self::$all = array();
        foreach ((array) apply_filters('tf_forms_connected', array()) as $slug => $d) {
            $slug = sanitize_key($slug);
            if ('' === $slug || !is_array($d) || empty($d['title'])) {
                continue;
            }
            $steps = array();
            foreach ((array) ($d['steps'] ?? array()) as $key => $s) {
                $key = sanitize_key($key);
                if ('' === $key || !is_array($s)) {
                    continue;
                }
                $texts = array();
                foreach ((array) ($s['texts'] ?? array()) as $f => $t) {
                    $f = sanitize_key($f);
                    if ('' !== $f && is_array($t)) {
                        $texts[$f] = array('label' => (string) ($t['label'] ?? $f), 'default' => (string) ($t['default'] ?? ''), 'long' => !empty($t['long']));
                    }
                }
                $steps[$key] = array('label' => (string) ($s['label'] ?? $key), 'texts' => $texts);
            }
            self::$all[$slug] = array(
                'title'  => (string) $d['title'],
                'desc'   => (string) ($d['desc'] ?? ''),
                'where'  => (string) ($d['where'] ?? ''),
                'more'   => (string) ($d['more'] ?? ''),
                'steps'  => $steps,
                'funnel' => isset($d['funnel']) && is_callable($d['funnel']) ? $d['funnel'] : null,
                'sent'   => (string) ($d['sent'] ?? ''),
            );
        }
        return self::$all;
    }

    /** The basic_form post that stands for a connected form (0 until an admin has opened the dashboard once). */
    public static function id($slug)
    {
        $map = get_option(self::MAP, array());
        return is_array($map) ? (int) ($map[$slug] ?? 0) : 0;
    }

    /** The slug of a connected form's post, or ''. */
    public static function slug_of($post_id)
    {
        $slug = (string) get_post_meta((int) $post_id, self::META, true);
        return '' !== $slug && isset(self::all()[$slug]) ? $slug : '';
    }

    /** A connected form's steps in the shape TF_Forms::funnel() and ajax_track() read. */
    public static function as_form($post_id)
    {
        $slug = self::slug_of($post_id);
        if (!$slug) {
            return null;
        }
        $d = self::all()[$slug];
        $steps = array();
        foreach ($d['steps'] as $s) {
            $steps[] = array('title' => $s['label']);
        }
        return array('steps' => $steps, 'funnel' => $d['funnel'], 'connected' => $slug, 'sent' => $d['sent']);
    }

    /** Make (or find again) the Forms entry of each registered form. Runs for people who can manage the site. */
    public static function sync()
    {
        if (!current_user_can('manage_options') || !post_type_exists('basic_form') || wp_doing_ajax()) {
            return;
        }
        $all = self::all();
        if (!$all) {
            return;
        }
        $map = get_option(self::MAP, array());
        $map = is_array($map) ? $map : array();
        $changed = false;
        foreach ($all as $slug => $d) {
            $id = (int) ($map[$slug] ?? 0);
            if ($id && 'basic_form' === get_post_type($id) && $slug === get_post_meta($id, self::META, true)) {
                continue;
            }
            $found = get_posts(array('post_type' => 'basic_form', 'post_status' => 'any', 'numberposts' => 1, 'fields' => 'ids', 'meta_key' => self::META, 'meta_value' => $slug, 'no_found_rows' => true)); // phpcs:ignore WordPress.DB.SlowDBQuery
            $id = $found ? (int) $found[0] : (int) wp_insert_post(array('post_type' => 'basic_form', 'post_status' => 'publish', 'post_title' => $d['title'], 'meta_input' => array(self::META => $slug)));
            if ($id) {
                $map[$slug] = $id;
                $changed = true;
            }
        }
        if ($changed) {
            update_option(self::MAP, $map, false);
        }
    }

    /** Saved wording, or the owner's default. Front-end safe: one cached meta read per form. */
    public static function text($slug, $step, $field, $default)
    {
        if (!isset(self::$texts[$slug])) {
            $id = self::id($slug);
            $t = $id ? get_post_meta($id, self::TEXTS, true) : array();
            self::$texts[$slug] = is_array($t) && $id && 'publish' === get_post_status($id) ? $t : array();
        }
        $v = self::$texts[$slug][$step][$field] ?? '';
        return '' !== trim((string) $v) ? (string) $v : $default;
    }

    /* ================================================================== admin */

    public static function render_box($post)
    {
        $slug = self::slug_of($post->ID);
        $d = self::all()[$slug];
        $saved = get_post_meta($post->ID, self::TEXTS, true);
        $saved = is_array($saved) ? $saved : array();
        wp_nonce_field('tf_connected_save', 'tf_connected_nonce');
        echo '<div class="tf-conn">';
        echo '<p class="tf-conn__lead"><span class="tf-conn__tag">' . esc_html__('Connected form', 'email-manager') . '</span> ' . esc_html($d['desc']) . '</p>';
        $links = array();
        if ($d['where']) {
            $links[] = '<a href="' . esc_url($d['where']) . '" target="_blank" rel="noopener">' . esc_html__('See it on the site', 'email-manager') . '</a>';
        }
        if ($d['more']) {
            $links[] = '<a href="' . esc_url($d['more']) . '">' . esc_html__('Full visitor report', 'email-manager') . '</a>';
        }
        if ($links) {
            echo '<p class="tf-conn__links">' . implode(' · ', $links) . '</p>'; // phpcs:ignore WordPress.Security.EscapeOutput -- escaped above
        }
        $has_texts = false;
        $vars = false;
        echo '<ol class="tf-conn__steps">';
        foreach ($d['steps'] as $key => $s) {
            echo '<li class="tf-conn__step"><h3>' . esc_html($s['label']) . '</h3>';
            foreach ($s['texts'] as $f => $t) {
                $has_texts = true;
                $vars = $vars || false !== strpos($t['default'], '%');
                $val = isset($saved[$key][$f]) && '' !== trim((string) $saved[$key][$f]) ? (string) $saved[$key][$f] : $t['default'];
                $name = 'tf_txt[' . $key . '][' . $f . ']';
                $fid = 'tf-txt-' . $key . '-' . $f;
                echo '<p class="tf-conn__field"><label for="' . esc_attr($fid) . '">' . esc_html($t['label']) . '</label>';
                if ($t['long']) {
                    echo '<textarea id="' . esc_attr($fid) . '" name="' . esc_attr($name) . '" rows="3" class="large-text">' . esc_textarea($val) . '</textarea>';
                } else {
                    echo '<input type="text" id="' . esc_attr($fid) . '" name="' . esc_attr($name) . '" value="' . esc_attr($val) . '" class="large-text">';
                }
                if ($val !== $t['default']) {
                    echo '<span class="tf-conn__changed">' . esc_html__('Changed. Clear the box to go back to the original wording.', 'email-manager') . '</span>';
                }
                echo '</p>';
            }
            echo '</li>';
        }
        echo '</ol>';
        if (!$has_texts) {
            echo '<p class="tf-conn__note">' . esc_html__('This form\'s wording is part of its page. Its steps are listed so you can see where people stop.', 'email-manager') . '</p>';
        } else {
            echo '<p class="tf-conn__note">' . esc_html__('Save to put new wording live. Clear a box to go back to the original wording.', 'email-manager')
                . ($vars ? ' ' . esc_html__('Words like %business% and %name% are filled in with the visitor\'s own answers.', 'email-manager') : '') . '</p>';
        }
        echo '</div>';
    }

    public static function save($post_id, $post)
    {
        $slug = self::slug_of($post_id);
        if (!$slug || !isset($_POST['tf_connected_nonce']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['tf_connected_nonce'])), 'tf_connected_save')) {
            return;
        }
        if ((defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) || wp_is_post_revision($post_id) || !current_user_can('manage_options') || !current_user_can('edit_post', $post_id)) {
            return;
        }
        $in = isset($_POST['tf_txt']) && is_array($_POST['tf_txt']) ? wp_unslash($_POST['tf_txt']) : array(); // phpcs:ignore -- cleaned below, field by field
        $out = array();
        foreach (self::all()[$slug]['steps'] as $key => $s) {
            foreach ($s['texts'] as $f => $t) {
                $raw = (string) ($in[$key][$f] ?? '');
                $v = $t['long'] ? sanitize_textarea_field($raw) : sanitize_text_field($raw);
                $v = function_exists('mb_substr') ? mb_substr($v, 0, $t['long'] ? 1200 : 300) : substr($v, 0, $t['long'] ? 1200 : 300);
                if ('' !== trim($v) && trim($v) !== trim($t['default'])) {
                    $out[$key][$f] = $v;
                }
            }
        }
        update_post_meta($post_id, self::TEXTS, $out);
        unset(self::$texts[$slug]);
    }

    /* ================================================================== counting */

    /** tf-track.js: window.TFTrack(slug, event, step) for pages that print a connected form. */
    public static function register_tracker()
    {
        if (wp_script_is('tf-track', 'registered')) {
            return;
        }
        $map = get_option(self::MAP, array());
        $f = EMAIL_MANAGER_PATH . 'assets/forms/tf-track.js';
        wp_register_script('tf-track', EMAIL_MANAGER_URL . 'assets/forms/tf-track.js', array(), TF_Forms::VER . '.' . (int) @filemtime($f), array('strategy' => 'defer', 'in_footer' => true));
        wp_localize_script('tf-track', 'tfTrackCfg', array(
            'ajax' => admin_url('admin-ajax.php'),
            'ids'  => is_array($map) ? array_map('intval', $map) : array(),
        ));
    }

    /** Server-side count for a connected form (e.g. a checkout that finished after the page left). */
    public static function count($slug, $ev, $step = 0)
    {
        $id = self::id($slug);
        if ($id && in_array($ev, TF_Forms::EVENTS, true)) {
            TF_Forms::bump($id, $ev, (int) $step, function_exists('wp_is_mobile') && wp_is_mobile() ? 'm' : 'd');
        }
    }
}

/** A connected form's wording: the admin's version from Talk Flows › Forms, or $default. */
function tf_form_text($slug, $step, $field, $default)
{
    return TF_Connected::text($slug, $step, $field, $default);
}

/** Count an event for a connected form from the server. */
function tf_form_count($slug, $ev, $step = 0)
{
    TF_Connected::count($slug, $ev, $step);
}

TF_Connected::boot();
