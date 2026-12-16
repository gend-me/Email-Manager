<?php
/**
 * Talk Flows › Forms (2026-12-16, owner: "all the forms should be built in and managed in the talk flows plugin under
 * forms … separate from chatflows … all the steps and analytics attached to where people get in filling out the forms").
 *
 * A Form (post type basic_form) is now a set of steps, each with fields, shown as an animated popup (or on a page).
 * Its definition lives in `_tf_form`; on save it is also flattened into `_chat_form_questions` and the legacy meta, so
 * the shared submission pipeline (Chat_Forms_Ajax::submit_entry: Submissions list, email alerts, confirmation emails,
 * the chat_form_submission action) handles what people send, unchanged.
 *
 * Analytics: counts only (no cookies, no personal data) per form, day, event, step and device, in
 * {prefix}tf_form_stats. Events: open, start, step (reached), next (finished), err, close, submit, done, fail.
 *
 * Old one-page basic forms (no `_tf_form`) keep rendering as before; the builder imports their questions into a
 * single step the first time they are edited.
 */

if (!defined('ABSPATH')) {
    exit;
}

final class TF_Forms
{
    const META      = '_tf_form';
    const VER       = '1.0.0';
    const TABLE_VER = 1;
    const TYPES     = array('text', 'email', 'tel', 'textarea', 'choice', 'multi', 'select', 'date', 'number', 'consent');
    const EVENTS    = array('open', 'start', 'step', 'next', 'err', 'close', 'submit', 'done', 'fail');
    const MAX_STEPS = 12;
    const MAX_FIELDS = 40;

    /** Set while our own endpoint hands a submission to the shared pipeline. */
    private static $passing = false;
    private static $printed = array();

    public static function boot()
    {
        add_action('add_meta_boxes_basic_form', array(__CLASS__, 'meta_boxes'), 99);
        add_action('admin_enqueue_scripts', array(__CLASS__, 'admin_assets'), 30);
        add_action('save_post_basic_form', array(__CLASS__, 'save'), 20, 2);
        add_filter('pre_do_shortcode_tag', array(__CLASS__, 'shortcode_takeover'), 10, 3);
        add_shortcode('tf_form', array(__CLASS__, 'shortcode'));
        add_action('wp_footer', array(__CLASS__, 'footer_popups'), 5); // before wp_print_footer_scripts (20)
        add_action('transition_post_status', function ($new, $old, $post) { if ('basic_form' === $post->post_type) { wp_cache_delete('tf_popup_ids', 'tf_forms'); } }, 10, 3);
        foreach (array('wp_ajax_', 'wp_ajax_nopriv_') as $p) {
            add_action($p . 'tf_form_submit', array(__CLASS__, 'ajax_submit'));
            add_action($p . 'tf_form_track', array(__CLASS__, 'ajax_track'));
            add_action($p . 'tf_form_nonce', array(__CLASS__, 'ajax_nonce'));
        }
        // A step form only takes submissions through tf_form_submit (it checks every answer against the form).
        add_action('wp_ajax_chat_forms_submit_entry', array(__CLASS__, 'guard_legacy_submit'), 1);
        add_action('wp_ajax_nopriv_chat_forms_submit_entry', array(__CLASS__, 'guard_legacy_submit'), 1);
    }

    /* ================================================================== definition */

    public static function get($form_id)
    {
        $raw = get_post_meta((int) $form_id, self::META, true);
        return is_array($raw) && !empty($raw['steps']) ? self::normalise($raw) : null;
    }

    public static function is_step_form($form_id)
    {
        return 'basic_form' === get_post_type($form_id) && is_array(get_post_meta((int) $form_id, self::META, true));
    }

    private static function txt($v, $max = 300)
    {
        $v = sanitize_text_field((string) $v);
        return function_exists('mb_substr') ? mb_substr($v, 0, $max) : substr($v, 0, $max);
    }

    private static function para($v, $max = 1200)
    {
        $v = sanitize_textarea_field((string) $v);
        return function_exists('mb_substr') ? mb_substr($v, 0, $max) : substr($v, 0, $max);
    }

    private static function key($v, $fallback)
    {
        $k = preg_replace('/[^a-z0-9_]/', '', strtolower((string) $v));
        return '' !== $k ? substr($k, 0, 32) : $fallback;
    }

    /** Every value a form may hold, cleaned and capped. */
    public static function normalise(array $raw)
    {
        $steps = array();
        $seen = array();
        $nf = 0;
        foreach (array_slice((array) ($raw['steps'] ?? array()), 0, self::MAX_STEPS) as $si => $s) {
            if (!is_array($s)) {
                continue;
            }
            $fields = array();
            foreach ((array) ($s['fields'] ?? array()) as $f) {
                if (!is_array($f) || $nf >= self::MAX_FIELDS) {
                    continue;
                }
                $type = in_array($f['type'] ?? '', self::TYPES, true) ? $f['type'] : 'text';
                $id = self::key($f['id'] ?? '', 'f' . ($nf + 1));
                while (isset($seen[$id])) {
                    $id .= 'x';
                }
                $seen[$id] = 1;
                $opts = array();
                if (in_array($type, array('choice', 'multi', 'select'), true)) {
                    foreach (array_slice((array) ($f['options'] ?? array()), 0, 20) as $o) {
                        $label = self::txt(is_array($o) ? ($o['label'] ?? '') : $o, 120);
                        if ('' === $label) {
                            continue;
                        }
                        $opts[] = array('label' => $label, 'desc' => self::txt(is_array($o) ? ($o['desc'] ?? '') : '', 160));
                    }
                    if (!$opts) {
                        continue;
                    }
                }
                $fields[] = array(
                    'id'          => $id,
                    'type'        => $type,
                    'label'       => self::txt($f['label'] ?? '', 200),
                    'help'        => self::txt($f['help'] ?? '', 240),
                    'placeholder' => self::txt($f['placeholder'] ?? '', 120),
                    'required'    => !empty($f['required']),
                    'half'        => !empty($f['half']) && in_array($type, array('text', 'email', 'tel', 'date', 'number', 'select'), true),
                    'options'     => $opts,
                );
                $nf++;
            }
            if (!$fields) {
                continue;
            }
            $steps[] = array(
                'title'  => self::txt($s['title'] ?? '', 120) ?: sprintf(__('Step %d', 'email-manager'), count($steps) + 1),
                'short'  => self::txt($s['short'] ?? '', 40),
                'lead'   => self::para($s['lead'] ?? '', 400),
                'fields' => $fields,
            );
        }
        $d = (array) ($raw['display'] ?? array());
        $look = (array) ($raw['look'] ?? array());
        $done = (array) ($raw['done'] ?? array());
        $note = (array) ($raw['notify'] ?? array());
        $texts = array();
        foreach (array_slice(array_filter(array_map('trim', explode(',', (string) ($d['texts'] ?? '')))), 0, 8) as $t) {
            $texts[] = self::txt($t, 60);
        }
        $paths = array();
        foreach (array_slice(array_filter(array_map('trim', explode(',', (string) ($d['paths'] ?? '')))), 0, 8) as $p) {
            $p = '/' . trim((string) wp_parse_url($p, PHP_URL_PATH), '/');
            $paths[] = '/' === $p ? '/' : $p . '/';
        }
        $emails = array();
        foreach (array_filter(array_map('trim', explode(',', (string) ($note['to'] ?? '')))) as $e) {
            if (is_email($e)) {
                $emails[] = sanitize_email($e);
            }
        }
        $accent = sanitize_hex_color((string) ($look['accent'] ?? ''));
        return array(
            'v'       => 2,
            'steps'   => $steps,
            'intro'   => array('eyebrow' => self::txt($raw['intro']['eyebrow'] ?? '', 60)),
            'display' => array(
                'mode'   => in_array($d['mode'] ?? '', array('popup', 'inline', 'both'), true) ? $d['mode'] : 'popup',
                'texts'  => implode(', ', $texts),
                'paths'  => implode(', ', $paths),
                'button' => self::txt($d['button'] ?? '', 60),
            ),
            'look'    => array(
                'accent' => $accent ? $accent : '',
                'theme'  => in_array($look['theme'] ?? '', array('light', 'dark'), true) ? $look['theme'] : 'light',
            ),
            'submit'  => self::txt($raw['submit'] ?? '', 60),
            'done'    => array(
                'title' => self::txt($done['title'] ?? '', 120),
                'text'  => self::para($done['text'] ?? '', 600),
                'url'   => esc_url_raw((string) ($done['url'] ?? '')),
            ),
            'notify'  => array(
                'to'      => implode(', ', $emails),
                'subject' => self::txt($note['subject'] ?? '', 160),
                'confirm' => !empty($note['confirm']),
            ),
        );
    }

    /** A starting form: what most service businesses ask before a consultation. */
    public static function starter()
    {
        return self::normalise(array(
            'steps'   => array(
                array('title' => __('What can we help with?', 'email-manager'), 'short' => __('Project', 'email-manager'), 'fields' => array(
                    array('id' => 'service', 'type' => 'choice', 'label' => __('Service', 'email-manager'), 'required' => 1, 'options' => array(array('label' => __('Option one', 'email-manager')), array('label' => __('Option two', 'email-manager')))),
                )),
                array('title' => __('Tell us more', 'email-manager'), 'short' => __('Details', 'email-manager'), 'fields' => array(
                    array('id' => 'message', 'type' => 'textarea', 'label' => __('Message', 'email-manager'), 'required' => 1),
                )),
                array('title' => __('How can we reach you?', 'email-manager'), 'short' => __('Contact', 'email-manager'), 'fields' => array(
                    array('id' => 'name', 'type' => 'text', 'label' => __('Full name', 'email-manager'), 'required' => 1, 'half' => 1),
                    array('id' => 'phone', 'type' => 'tel', 'label' => __('Phone', 'email-manager'), 'half' => 1),
                    array('id' => 'email', 'type' => 'email', 'label' => __('Email', 'email-manager'), 'required' => 1),
                )),
            ),
            'display' => array('mode' => 'popup'),
            'notify'  => array('to' => get_option('admin_email'), 'confirm' => 1),
        ));
    }

    /** One-page legacy questions -> one step. */
    private static function from_legacy($form_id)
    {
        $map = array('text' => 'text', 'email' => 'email', 'telephone' => 'tel', 'textarea' => 'textarea', 'multiple' => 'select', 'date' => 'date', 'number' => 'number');
        $fields = array();
        foreach ((array) get_post_meta($form_id, '_chat_form_questions', true) as $i => $q) {
            if (!is_array($q) || empty($map[$q['type'] ?? ''])) {
                continue;
            }
            $opts = array();
            foreach ((array) ($q['options'] ?? array()) as $o) {
                $opts[] = array('label' => is_array($o) ? ($o['label'] ?? '') : (string) $o);
            }
            $fields[] = array('id' => 'q' . $i, 'type' => $map[$q['type']], 'label' => wp_strip_all_tags((string) ($q['text'] ?? '')), 'required' => !empty($q['validation']['required']), 'options' => $opts);
        }
        if (!$fields) {
            return self::starter();
        }
        return self::normalise(array(
            'steps'  => array(array('title' => get_the_title($form_id), 'fields' => $fields)),
            'notify' => array('to' => (string) get_post_meta($form_id, '_chat_form_notification_email', true), 'confirm' => (bool) get_post_meta($form_id, '_chat_form_send_confirmation', true)),
            'done'   => array('text' => wp_strip_all_tags((string) get_post_meta($form_id, '_chat_form_thank_you_message', true))),
        ));
    }

    /** The fields in order, across steps: [ [ step index, field ], ... ]. */
    public static function flat(array $form)
    {
        $out = array();
        foreach ($form['steps'] as $si => $s) {
            foreach ($s['fields'] as $f) {
                $out[] = array($si, $f);
            }
        }
        return $out;
    }

    /* ================================================================== admin: the builder */

    public static function meta_boxes($post)
    {
        global $wp_meta_boxes;
        // The chatflow editor's boxes do not apply to step forms.
        foreach (array('normal', 'side', 'advanced') as $ctx) {
            foreach (array('high', 'core', 'default', 'low') as $pri) {
                foreach (array_keys((array) ($wp_meta_boxes['basic_form'][$ctx][$pri] ?? array())) as $id) {
                    if (0 === strpos($id, 'chat_forms_') || 'postcustom' === $id) {
                        remove_meta_box($id, 'basic_form', $ctx);
                    }
                }
            }
        }
        if (TF_Connected::slug_of($post->ID)) {
            add_meta_box('tf_form_builder', __('Form', 'email-manager'), array('TF_Connected', 'render_box'), 'basic_form', 'normal', 'high');
        } else {
            add_meta_box('tf_form_builder', __('Form', 'email-manager'), array(__CLASS__, 'render_builder'), 'basic_form', 'normal', 'high');
        }
        add_meta_box('tf_form_stats', __('Where people stop', 'email-manager'), array(__CLASS__, 'render_stats_box'), 'basic_form', 'normal', 'default');
    }

    public static function admin_assets($hook)
    {
        $screen = function_exists('get_current_screen') ? get_current_screen() : null;
        if (!$screen || 'basic_form' !== $screen->post_type || 'post' !== $screen->base) {
            return;
        }
        // The chatflow editor's scripts are for chat_form; they have nothing to edit here.
        foreach (array('chat-forms-admin-js', 'chat_forms_widget_launcher_js', 'chat_forms_frontend_js') as $h) {
            wp_dequeue_script($h);
        }
        foreach (array('chat_forms_widget_launcher_css', 'chat_forms_frontend_css') as $h) {
            wp_dequeue_style($h);
        }
        $base = EMAIL_MANAGER_URL . 'assets/forms/';
        $dir = EMAIL_MANAGER_PATH . 'assets/forms/';
        $v = function ($f) use ($dir) { return self::VER . '.' . (int) @filemtime($dir . $f); };
        wp_enqueue_style('tf-form', $base . 'tf-form.css', array(), $v('tf-form.css'));
        wp_enqueue_style('tf-builder', $base . 'tf-builder.css', array('tf-form'), $v('tf-builder.css'));
        wp_enqueue_script('tf-form', $base . 'tf-form.js', array(), $v('tf-form.js'), true);
        wp_enqueue_script('tf-builder', $base . 'tf-builder.js', array('tf-form'), $v('tf-builder.js'), true);
        wp_localize_script('tf-form', 'tfFormsCfg', self::public_cfg(true));
    }

    public static function render_builder($post)
    {
        $form = self::get($post->ID);
        if (!$form) {
            $form = 'auto-draft' === $post->post_status || !get_post_meta($post->ID, '_chat_form_questions', true) ? self::starter() : self::from_legacy($post->ID);
        }
        wp_nonce_field('tf_form_save', 'tf_form_nonce');
        echo '<textarea name="tf_form_json" id="tf-form-json" hidden>' . esc_textarea(wp_json_encode($form)) . '</textarea>';
        echo '<div id="tf-builder" data-form-id="' . (int) $post->ID . '" data-shortcode="' . esc_attr('[tf_form id="' . (int) $post->ID . '"]') . '"></div>';
        echo '<noscript><p>' . esc_html__('The form builder needs JavaScript.', 'email-manager') . '</p></noscript>';
    }

    public static function save($post_id, $post)
    {
        if (!isset($_POST['tf_form_nonce'], $_POST['tf_form_json']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['tf_form_nonce'])), 'tf_form_save')) {
            return;
        }
        if ((defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) || wp_is_post_revision($post_id) || !current_user_can('edit_post', $post_id)) {
            return;
        }
        $raw = json_decode(wp_unslash((string) $_POST['tf_form_json']), true); // phpcs:ignore -- cleaned field by field in normalise().
        if (!is_array($raw)) {
            return;
        }
        $form = self::normalise($raw);
        if (!$form['steps']) {
            return;
        }
        update_post_meta($post_id, self::META, $form);
        wp_cache_delete('tf_popup_ids', 'tf_forms');
        // The shared submission pipeline reads these.
        $questions = array();
        $typemap = array('tel' => 'telephone', 'choice' => 'multiple', 'multi' => 'multiple', 'select' => 'multiple', 'consent' => 'text');
        foreach (self::flat($form) as $row) {
            list($si, $f) = $row;
            $questions[] = array(
                'id'         => $f['id'],
                'text'       => $f['label'],
                'type'       => $typemap[$f['type']] ?? $f['type'],
                'step'       => $si + 1,
                'validation' => array('required' => $f['required'] ? 1 : 0),
                'options'    => array_map(function ($o) { return array('label' => $o['label'], 'value' => $o['label']); }, $f['options']),
            );
        }
        update_post_meta($post_id, '_chat_form_questions', $questions);
        update_post_meta($post_id, '_chat_form_notification_email', $form['notify']['to']);
        update_post_meta($post_id, '_chat_form_email_subject', $form['notify']['subject'] ? $form['notify']['subject'] : sprintf(__('New %s', 'email-manager'), get_the_title($post_id)));
        update_post_meta($post_id, '_chat_form_send_confirmation', $form['notify']['confirm'] ? '1' : '');
        update_post_meta($post_id, '_chat_form_thank_you_message', $form['done']['text']);
        update_post_meta($post_id, '_chat_form_redirect_url', $form['done']['url']);
        delete_post_meta($post_id, '_chat_form_email_rules'); // the alert settings above are the form's
    }

    /* ================================================================== front end */

    public static function public_cfg($admin = false)
    {
        $smtp = get_option('em_smtp_settings', array());
        $key = (string) ($smtp['recaptcha_site_key'] ?? '');
        if ($admin || !function_exists('gend_recaptcha_required') || !gend_recaptcha_required() || empty($smtp['recaptcha_secret_key'])) {
            $key = '';
        }
        return array(
            'ajax'      => admin_url('admin-ajax.php'),
            'nonce'     => wp_create_nonce('chat_forms_submit_nonce'),
            'track'     => $admin ? '' : wp_create_nonce('tf_form_track'),
            'recaptcha' => $key,
            'preview'   => $admin,
            'i18n'      => array(
                'next'      => __('Continue', 'email-manager'),
                'back'      => __('Back', 'email-manager'),
                'send'      => __('Send', 'email-manager'),
                'sending'   => __('Sending…', 'email-manager'),
                'close'     => __('Close', 'email-manager'),
                'stepOf'    => __('Step %1$d of %2$d', 'email-manager'),
                'required'  => __('Please fill this in.', 'email-manager'),
                'pick'      => __('Please choose one.', 'email-manager'),
                'pickSome'  => __('Please choose at least one.', 'email-manager'),
                'email'     => __('Please enter a valid email address.', 'email-manager'),
                'tel'       => __('Please enter a valid phone number.', 'email-manager'),
                'consent'   => __('Please tick this box to continue.', 'email-manager'),
                'doneTitle' => __('Thank you, %s!', 'email-manager'),
                'doneTitle0' => __('Thank you!', 'email-manager'),
                'doneText'  => __('We have your details and will be in touch soon.', 'email-manager'),
                'failed'    => __('Something went wrong. Please try again.', 'email-manager'),
                'optional'  => __('optional', 'email-manager'),
                'select'    => __('Select…', 'email-manager'),
                'previewNote' => __('Preview: nothing is sent.', 'email-manager'),
            ),
        );
    }

    /** What the browser needs to draw one form. */
    public static function client_form($form_id, array $form)
    {
        return array(
            'id'      => (int) $form_id,
            'title'   => get_the_title($form_id),
            'eyebrow' => $form['intro']['eyebrow'],
            'steps'   => $form['steps'],
            'display' => $form['display'],
            'look'    => $form['look'],
            'submit'  => $form['submit'],
            'done'    => $form['done'],
        );
    }

    private static function enqueue_front()
    {
        $base = EMAIL_MANAGER_URL . 'assets/forms/';
        $dir = EMAIL_MANAGER_PATH . 'assets/forms/';
        wp_enqueue_style('tf-form', $base . 'tf-form.css', array(), self::VER . '.' . (int) @filemtime($dir . 'tf-form.css'));
        wp_enqueue_script('tf-form', $base . 'tf-form.js', array(), self::VER . '.' . (int) @filemtime($dir . 'tf-form.js'), array('strategy' => 'defer', 'in_footer' => true));
        static $done = false;
        if (!$done) {
            $done = true;
            wp_localize_script('tf-form', 'tfFormsCfg', self::public_cfg(false));
        }
    }

    private static function print_form($form_id, array $form, $inline)
    {
        $out = '<script type="application/json" class="tf-form-data" data-tf-id="' . (int) $form_id . '">' . wp_json_encode(self::client_form($form_id, $form), JSON_HEX_TAG | JSON_HEX_AMP) . '</script>';
        if ($inline) {
            $out .= '<div class="tff-inline" data-tf-inline="' . (int) $form_id . '"></div>';
        }
        return $out;
    }

    /** [basic_form id=N] on a step form draws the new form (inline). */
    public static function shortcode_takeover($return, $tag, $attr)
    {
        if ('basic_form' !== $tag || false !== $return) {
            return $return;
        }
        $id = (int) ($attr['id'] ?? 0);
        return $id && self::get($id) ? self::shortcode(array('id' => $id)) : $return;
    }

    /** [tf_form id=N] (inline) or [tf_form id=N button="Book a consultation"] (a button that opens the popup). */
    public static function shortcode($atts)
    {
        $atts = shortcode_atts(array('id' => 0, 'button' => ''), (array) $atts, 'tf_form');
        $id = (int) $atts['id'];
        $form = $id && 'publish' === get_post_status($id) ? self::get($id) : null;
        if (!$form) {
            return '';
        }
        self::enqueue_front();
        if ('' !== $atts['button']) {
            $html = isset(self::$printed[$id]) ? '' : self::print_form($id, $form, false);
            self::$printed[$id] = 1;
            return $html . '<a class="tff-open" href="#tf-form-' . $id . '" data-tf-form="' . $id . '">' . esc_html($atts['button']) . '</a>';
        }
        self::$printed[$id] = 1;
        return self::print_form($id, $form, true);
    }

    /** Popup forms with link rules are on every page of the site. */
    public static function footer_popups()
    {
        if (is_admin()) {
            return;
        }
        $ids = wp_cache_get('tf_popup_ids', 'tf_forms');
        if (false === $ids) {
            global $wpdb;
            $ids = array_map('intval', (array) $wpdb->get_col($wpdb->prepare(
                "SELECT p.ID FROM {$wpdb->posts} p JOIN {$wpdb->postmeta} m ON m.post_id = p.ID AND m.meta_key = %s WHERE p.post_type = 'basic_form' AND p.post_status = 'publish' LIMIT 20",
                self::META
            )));
            wp_cache_set('tf_popup_ids', $ids, 'tf_forms', 300);
        }
        $html = '';
        foreach ($ids as $id) {
            if (isset(self::$printed[$id])) {
                continue;
            }
            $form = self::get($id);
            if (!$form || 'inline' === $form['display']['mode']) {
                continue;
            }
            self::$printed[$id] = 1;
            $html .= self::print_form($id, $form, false);
        }
        if ('' !== $html) {
            self::enqueue_front();
            wp_print_styles(array('tf-form'));
            echo $html; // phpcs:ignore -- JSON with tags hex-escaped.
        }
    }

    public static function ajax_nonce()
    {
        nocache_headers();
        wp_send_json_success(array('nonce' => wp_create_nonce('chat_forms_submit_nonce'), 'track' => wp_create_nonce('tf_form_track')));
    }

    /* ================================================================== submissions */

    public static function guard_legacy_submit()
    {
        $id = isset($_POST['form_id']) ? (int) $_POST['form_id'] : 0; // phpcs:ignore WordPress.Security.NonceVerification -- the handler checks it.
        if (!self::$passing && $id && (self::is_step_form($id) || TF_Connected::slug_of($id))) {
            wp_send_json_error(__('Please use the form on the page.', 'email-manager'));
        }
    }

    public static function ajax_submit()
    {
        $id = isset($_POST['form_id']) ? (int) $_POST['form_id'] : 0;
        $form = $id && 'basic_form' === get_post_type($id) && 'publish' === get_post_status($id) ? self::get($id) : null;
        if (!$form) {
            wp_send_json_error(array('message' => __('This form is not available.', 'email-manager')), 404);
        }
        if (!check_ajax_referer('chat_forms_submit_nonce', 'nonce', false)) {
            wp_send_json_error(array('message' => __('Your session expired. Please try again.', 'email-manager'), 'code' => 'nonce'), 403);
        }
        // Robots: the hidden field must stay empty, and nobody finishes a form in under 3 seconds.
        $hp = isset($_POST['tf_website']) ? trim((string) wp_unslash($_POST['tf_website'])) : '';
        $ms = isset($_POST['tf_ms']) ? (int) $_POST['tf_ms'] : 0;
        if ('' !== $hp || ($ms > 0 && $ms < 3000)) {
            wp_send_json_success(array('ok' => 1)); // quietly dropped
        }
        $ip = isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '';
        $rk = 'tf_sub_' . md5($ip . '|' . $id . '|' . wp_salt('nonce'));
        $count = (int) get_transient($rk);
        if ($count >= 8) {
            wp_send_json_error(array('message' => __('Too many tries. Please wait a little and try again.', 'email-manager')), 429);
        }
        set_transient($rk, $count + 1, HOUR_IN_SECONDS);

        $in = isset($_POST['answers']) && is_array($_POST['answers']) ? wp_unslash($_POST['answers']) : array(); // phpcs:ignore -- cleaned per field below.
        $answers = array();
        $errors = array();
        foreach (self::flat($form) as $i => $row) {
            list($si, $f) = $row;
            $v = $in[$f['id']] ?? '';
            switch ($f['type']) {
                case 'multi':
                    $allowed = wp_list_pluck($f['options'], 'label');
                    $vals = array_values(array_intersect(array_map('strval', (array) $v), $allowed));
                    $clean = implode(', ', $vals);
                    break;
                case 'choice':
                case 'select':
                    $clean = in_array((string) $v, wp_list_pluck($f['options'], 'label'), true) ? (string) $v : '';
                    break;
                case 'email':
                    $clean = sanitize_email((string) $v);
                    if ('' !== trim((string) $v) && !is_email($clean)) {
                        $errors[$f['id']] = 'email';
                    }
                    break;
                case 'tel':
                    $clean = self::txt(preg_replace('/[^0-9+().\-\s x]/i', '', (string) $v), 40);
                    if ('' !== $clean && strlen(preg_replace('/\D/', '', $clean)) < 7) {
                        $errors[$f['id']] = 'tel';
                    }
                    break;
                case 'textarea':
                    $clean = self::para($v, 5000);
                    break;
                case 'date':
                    $clean = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $v) ? (string) $v : '';
                    break;
                case 'number':
                    $clean = is_numeric($v) ? (string) (0 + $v) : '';
                    break;
                case 'consent':
                    $clean = !empty($v) ? __('Yes', 'email-manager') : '';
                    break;
                default:
                    $clean = self::txt($v, 300);
            }
            if ($f['required'] && '' === $clean && !isset($errors[$f['id']])) {
                $errors[$f['id']] = 'required';
            }
            $answers[$i] = $clean;
        }
        if ($errors) {
            wp_send_json_error(array('message' => __('Please check the highlighted answers.', 'email-manager'), 'fields' => $errors), 400);
        }
        // The shared pipeline: submission post, email alerts, confirmation email, chat_form_submission action.
        $_POST['answers'] = $answers;
        $_POST['form_id'] = $id;
        $_REQUEST['nonce'] = $_POST['nonce'];
        self::$passing = true;
        if (!class_exists('Chat_Forms_Ajax')) {
            wp_send_json_error(array('message' => __('Something went wrong. Please try again.', 'email-manager')), 500);
        }
        $h = new Chat_Forms_Ajax();
        $h->submit_entry(); // sends the JSON response and exits
    }

    /* ================================================================== analytics */

    private static function table()
    {
        global $wpdb;
        return $wpdb->prefix . 'tf_form_stats';
    }

    public static function ensure_table()
    {
        if ((int) get_option('tf_form_stats_ver') >= self::TABLE_VER) {
            return;
        }
        global $wpdb;
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        dbDelta('CREATE TABLE ' . self::table() . " (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            form_id bigint(20) unsigned NOT NULL,
            day date NOT NULL,
            ev varchar(12) NOT NULL,
            step tinyint(3) unsigned NOT NULL DEFAULT 0,
            dev char(1) NOT NULL DEFAULT 'd',
            n int(10) unsigned NOT NULL DEFAULT 0,
            PRIMARY KEY  (id),
            UNIQUE KEY k (form_id,day,ev,step,dev)
        ) " . $wpdb->get_charset_collate() . ';');
        update_option('tf_form_stats_ver', self::TABLE_VER, false);
    }

    public static function ajax_track()
    {
        $id = isset($_POST['form_id']) ? (int) $_POST['form_id'] : 0;
        $ev = isset($_POST['ev']) ? sanitize_key(wp_unslash($_POST['ev'])) : '';
        $step = isset($_POST['step']) ? (int) $_POST['step'] : 0;
        $dev = isset($_POST['dev']) && in_array($_POST['dev'], array('m', 't', 'd'), true) ? $_POST['dev'] : 'd';
        if (!check_ajax_referer('tf_form_track', 't', false) || !in_array($ev, self::EVENTS, true)) {
            wp_send_json_error(null, 403);
        }
        $form = $id && 'publish' === get_post_status($id) ? (self::get($id) ?: TF_Connected::as_form($id)) : null;
        if (!$form || $step < 0 || $step > count($form['steps'])) {
            wp_send_json_error(null, 404);
        }
        $ua = isset($_SERVER['HTTP_USER_AGENT']) ? (string) $_SERVER['HTTP_USER_AGENT'] : '';
        if ('' === $ua || preg_match('/bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse/i', $ua) || current_user_can('edit_post', $id)) {
            wp_send_json_success(); // robots and the people who edit the form are not counted
        }
        $ip = isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '';
        $rk = 'tf_trk_' . md5($ip . '|' . wp_salt('nonce'));
        $count = (int) get_transient($rk);
        if ($count >= 300) {
            wp_send_json_success();
        }
        set_transient($rk, $count + 1, HOUR_IN_SECONDS);
        self::bump($id, $ev, $step, $dev);
        wp_send_json_success();
    }

    /** Add 1 to a form's count for today. */
    public static function bump($id, $ev, $step, $dev)
    {
        self::ensure_table();
        global $wpdb;
        $wpdb->query($wpdb->prepare(
            'INSERT INTO ' . self::table() . ' (form_id, day, ev, step, dev, n) VALUES (%d, %s, %s, %d, %s, 1) ON DUPLICATE KEY UPDATE n = n + 1',
            $id, current_time('Y-m-d'), $ev, $step, $dev
        ));
    }

    /** Totals for a form: [ ev => [ step => n ] ], plus 'dev' => [ d|t|m => opens ]. */
    public static function totals($form_id, $days = 30)
    {
        if ((int) get_option('tf_form_stats_ver') < 1) {
            return array();
        }
        global $wpdb;
        $since = gmdate('Y-m-d', strtotime(current_time('Y-m-d')) - ((int) $days - 1) * DAY_IN_SECONDS);
        $rows = $wpdb->get_results($wpdb->prepare('SELECT ev, step, dev, SUM(n) n FROM ' . self::table() . ' WHERE form_id = %d AND day >= %s GROUP BY ev, step, dev', $form_id, $since));
        $t = array('dev' => array());
        foreach ((array) $rows as $r) {
            $t[$r->ev][(int) $r->step] = ($t[$r->ev][(int) $r->step] ?? 0) + (int) $r->n;
            if ('open' === $r->ev) {
                $t['dev'][$r->dev] = ($t['dev'][$r->dev] ?? 0) + (int) $r->n;
            }
        }
        return $t;
    }

    /** The funnel rows: label, count, share of opens, and how many stopped there. */
    public static function funnel($form_id, $days = 30)
    {
        $form = self::get($form_id) ?: TF_Connected::as_form($form_id);
        if (!$form) {
            return array();
        }
        if (!empty($form['funnel'])) {
            // A connected form that keeps its own counts: its rows, first row = opens.
            $rows = array_values((array) call_user_func($form['funnel'], $days));
            $opens = $rows ? (int) $rows[0]['n'] : 0;
            foreach ($rows as &$r) {
                $r = array('label' => (string) $r['label'], 'n' => (int) $r['n'], 'stop' => (int) ($r['stop'] ?? 0), 'err' => (int) ($r['err'] ?? 0), 'pct' => $opens ? round((int) $r['n'] / $opens * 100) : 0);
            }
            unset($r);
            return array('rows' => $rows, 'opens' => $opens, 'dev' => array(), 'fail' => 0, 'own' => 1);
        }
        $t = self::totals($form_id, $days);
        $opens = (int) array_sum((array) ($t['open'] ?? array()));
        $rows = array(array('label' => __('Opened the form', 'email-manager'), 'n' => $opens, 'stop' => 0));
        $rows[] = array('label' => __('Started filling it in', 'email-manager'), 'n' => (int) array_sum((array) ($t['start'] ?? array())), 'stop' => (int) (($t['close'][1] ?? 0)));
        foreach ($form['steps'] as $i => $s) {
            $rows[] = array(
                /* translators: 1: step number, 2: step title */
                'label' => sprintf(__('Finished step %1$d: %2$s', 'email-manager'), $i + 1, $s['title']),
                'n'     => (int) ($t['next'][$i + 1] ?? 0),
                'stop'  => (int) ($t['close'][$i + 2] ?? 0),
                'err'   => (int) ($t['err'][$i + 1] ?? 0),
            );
        }
        $rows[] = array('label' => !empty($form['sent']) ? $form['sent'] : __('Sent', 'email-manager'), 'n' => (int) array_sum((array) ($t['done'] ?? array())), 'stop' => 0);
        foreach ($rows as &$r) {
            $r['pct'] = $opens ? round($r['n'] / $opens * 100) : 0;
        }
        unset($r);
        return array('rows' => $rows, 'opens' => $opens, 'dev' => $t['dev'] ?? array(), 'fail' => (int) array_sum((array) ($t['fail'] ?? array())));
    }

    public static function render_stats_box($post)
    {
        $days = 30;
        $f = self::funnel($post->ID, $days);
        echo '<div class="tf-stats">';
        if (empty($f['opens'])) {
            echo '<p class="tf-stats__empty">' . esc_html__('No visits yet. Once people open this form you will see, step by step, how many carry on and where they stop. Only counts are kept: no names, cookies or personal details.', 'email-manager') . '</p></div>';
            return;
        }
        /* translators: %d: days */
        echo '<p class="tf-stats__lead">' . esc_html(sprintf(__('Last %d days. Counts only: no names, cookies or personal details.', 'email-manager'), $days)) . '</p><ol class="tf-stats__rows">';
        $prev = null;
        foreach ($f['rows'] as $r) {
            $drop = null !== $prev && $prev > 0 ? round(($prev - $r['n']) / $prev * 100) : null;
            echo '<li class="tf-stats__row"><div class="tf-stats__top"><span class="tf-stats__label">' . esc_html($r['label']) . '</span><span class="tf-stats__n">' . esc_html(number_format_i18n($r['n'])) . ' <small>(' . esc_html($r['pct']) . '%)</small></span></div>'
                . '<div class="tf-stats__bar"><span style="width:' . esc_attr(max(1, min(100, $r['pct']))) . '%"></span></div>';
            $notes = array();
            if (null !== $drop && $drop > 0) {
                /* translators: %d: percent */
                $notes[] = sprintf(__('%d%% did not get this far', 'email-manager'), $drop);
            }
            if (!empty($r['err'])) {
                /* translators: %d: count */
                $notes[] = sprintf(_n('%d answer needed fixing here', '%d answers needed fixing here', $r['err'], 'email-manager'), $r['err']);
            }
            if ($notes) {
                echo '<p class="tf-stats__note">' . esc_html(implode(' · ', $notes)) . '</p>';
            }
            echo '</li>';
            $prev = $r['n'];
        }
        echo '</ol>';
        $dev = $f['dev'];
        if (!empty($f['own'])) {
            echo '</div>';
            return;
        }
        $tot = max(1, array_sum($dev));
        /* translators: 1: phone %, 2: tablet %, 3: computer % */
        echo '<p class="tf-stats__dev">' . esc_html(sprintf(__('Opened on phones %1$d%%, tablets %2$d%%, computers %3$d%%.', 'email-manager'), round(($dev['m'] ?? 0) / $tot * 100), round(($dev['t'] ?? 0) / $tot * 100), round(($dev['d'] ?? 0) / $tot * 100))) . '</p>';
        if ($f['fail']) {
            /* translators: %d: count */
            echo '<p class="tf-stats__note">' . esc_html(sprintf(_n('%d send failed (connection or server).', '%d sends failed (connection or server).', $f['fail'], 'email-manager'), $f['fail'])) . '</p>';
        }
        echo '</div>';
    }
}

TF_Forms::boot();
require_once __DIR__ . '/class-tf-connected.php';
require_once __DIR__ . '/class-tf-mail.php';
