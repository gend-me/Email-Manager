<?php
/**
 * Talk Flows › Forms: the emails a form sends (2026-12-16, owner: "the emails need to be custom branded to the site
 * and that needs to be added to the setup emails for styling").
 *
 * The alert to the site's team and the confirmation to the visitor are drawn in the site's own brand: its logo, name,
 * colours and fonts. The brand comes from the site's style guide (Global Styles palette); a site set up through the
 * chat gets its approved setup brand through the `tf_mail_brand` filter (gend-society inc/setup-brand.php), the same
 * guide its store and social emails use. On gend.me itself the network template (gend_email_wrap) is used.
 *
 * Answers are shown under each question's own wording (not "Question 1"), and the alert has a reply button and a
 * Reply-To header that reach the visitor.
 */

if (!defined('ABSPATH')) {
    exit;
}

final class TF_Mail
{
    /** The site's brand for emails: name, home, logo, colours, font stacks. */
    public static function brand()
    {
        $pal = array();
        foreach ((array) (function_exists('wp_get_global_settings') ? wp_get_global_settings(array('color', 'palette', 'theme')) : array()) as $e) {
            $hex = is_array($e) ? sanitize_hex_color((string) ($e['color'] ?? '')) : '';
            if ($hex && strlen($hex) === 7) {
                $pal[(string) $e['slug']] = $hex;
            }
        }
        $pick = function () use ($pal) {
            foreach (func_get_args() as $slug) {
                if (!empty($pal[$slug])) {
                    return $pal[$slug];
                }
            }
            return '';
        };
        $logo_id = (int) get_theme_mod('custom_logo');
        $logo_id = $logo_id ? $logo_id : (int) get_option('site_logo'); // the logo for light backgrounds
        $brand = array(
            'name'       => wp_specialchars_decode((string) get_option('blogname'), ENT_QUOTES),
            'home'       => home_url('/'),
            'logo'       => $logo_id ? (string) wp_get_attachment_image_url($logo_id, 'medium') : '',
            'primary'    => $pick('brand-primary', 'primary', 'contrast') ?: '#1f2937',
            'background' => $pick('base', 'background') ?: '#ffffff',
            'text'       => $pick('contrast', 'foreground') ?: '#1f2937',
            'heading'    => $pick('accent-1', 'contrast') ?: '#111827',
            'link'       => $pick('brand-action', 'brand-secondary', 'brand-primary', 'primary') ?: '#2563eb',
            'caption'    => $pick('accent-4', 'accent-2') ?: '#6b7280',
            'heading_stack' => 'Georgia, serif',
            'body_stack'    => 'Helvetica, Arial, sans-serif',
        );
        $brand = (array) apply_filters('tf_mail_brand', $brand);
        foreach (array('primary', 'background', 'text', 'heading', 'link', 'caption') as $k) {
            $hex = sanitize_hex_color((string) ($brand[$k] ?? ''));
            $brand[$k] = $hex && strlen($hex) === 7 ? $hex : '#333333';
        }
        foreach (array('heading_stack', 'body_stack') as $k) {
            $brand[$k] = preg_match('/^[A-Za-z0-9 ,\'-]{2,120}$/', (string) $brand[$k]) ? (string) $brand[$k] : 'Helvetica, Arial, sans-serif';
        }
        return $brand;
    }

    private static function mix($a, $b, $t)
    {
        $a = sscanf($a, '#%02x%02x%02x');
        $b = sscanf($b, '#%02x%02x%02x');
        $o = '#';
        foreach (array(0, 1, 2) as $i) {
            $o .= sprintf('%02x', (int) round($a[$i] + ($b[$i] - $a[$i]) * $t));
        }
        return $o;
    }

    private static function on($hex)
    {
        $c = sscanf($hex, '#%02x%02x%02x');
        return (0.299 * $c[0] + 0.587 * $c[1] + 0.114 * $c[2]) > 150 ? '#14181f' : '#ffffff';
    }

    /**
     * The answers as [ label, value ] rows, labelled with each question's own words.
     *
     * @param int   $form_id Form.
     * @param array $data    Stored answers (_chat_submission_data).
     */
    public static function rows($form_id, $data)
    {
        $labels = array();
        $types = array();
        if (class_exists('TF_Forms') && ($form = TF_Forms::get($form_id))) {
            foreach (TF_Forms::flat($form) as $row) {
                $labels[] = $row[1]['label'];
                $types[] = $row[1]['type'];
            }
        } else {
            foreach ((array) get_post_meta($form_id, '_chat_form_questions', true) as $q) {
                $labels[] = is_array($q) ? wp_strip_all_tags((string) ($q['text'] ?? $q['label'] ?? '')) : '';
                $types[] = is_array($q) ? (string) ($q['type'] ?? '') : '';
            }
        }
        $rows = array();
        foreach ((array) $data as $i => $a) {
            if (is_array($a) && (isset($a['answer']) || isset($a['question']))) {
                $label = (string) ($a['question'] ?? '');
                $val = is_array($a['answer'] ?? '') ? implode(', ', $a['answer']) : (string) ($a['answer'] ?? '');
            } else {
                $label = is_numeric($i) && !empty($labels[(int) $i]) ? $labels[(int) $i] : (is_numeric($i) ? sprintf(__('Answer %d', 'email-manager'), (int) $i + 1) : ucwords(str_replace('_', ' ', (string) $i)));
                $val = is_array($a) ? implode(', ', array_map('strval', $a)) : (string) $a;
            }
            $rows[] = array('label' => wp_strip_all_tags($label), 'value' => $val, 'type' => is_numeric($i) ? ($types[(int) $i] ?? '') : '');
        }
        return $rows;
    }

    /** The visitor's name and email, from the answers. */
    public static function who(array $rows)
    {
        $name = '';
        $guess = '';
        $email = '';
        foreach ($rows as $r) {
            $v = trim($r['value']);
            if (!$email && ('email' === $r['type'] || is_email($v))) {
                $email = is_email($v) ? $v : '';
            }
            if ($name || '' === $v || is_email($v) || !preg_match('/\bname\b|^nom\b/i', $r['label'])) {
                continue;
            }
            // "Full name" / "Your name" is the person; "Event name" or "Company name" is not.
            if (preg_match('/^\s*(full\s+|your\s+|first\s+|contact\s+)?name\s*\*?\s*$|^nom\b/i', $r['label'])) {
                $name = $v;
            } elseif (!$guess && !preg_match('/\b(event|company|business|organi[sz]ation|venue|project|site|brand|team|store|shop|pet|child|file)\b/i', $r['label'])) {
                $guess = $v;
            }
        }
        $name = $name ? $name : $guess;
        return array('name' => $name, 'first' => $name ? strtok($name, ' ') : '', 'email' => $email);
    }

    private static function rows_html(array $rows, array $b)
    {
        $line = self::mix($b['background'], $b['text'], 0.12);
        $out = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin:6px 0 8px;">';
        foreach ($rows as $r) {
            $v = '' !== trim($r['value']) ? nl2br(esc_html($r['value'])) : '<span style="color:' . $b['caption'] . ';">' . esc_html__('(left blank)', 'email-manager') . '</span>';
            if ('email' === $r['type'] && is_email($r['value'])) {
                $v = '<a href="mailto:' . esc_attr($r['value']) . '" style="color:' . $b['link'] . ';">' . esc_html($r['value']) . '</a>';
            } elseif ('tel' === $r['type'] && preg_match('/\d{7,}/', preg_replace('/\D/', '', $r['value']))) {
                $v = '<a href="tel:' . esc_attr(preg_replace('/[^\d+]/', '', $r['value'])) . '" style="color:' . $b['link'] . ';">' . esc_html($r['value']) . '</a>';
            }
            $out .= '<tr><td style="padding:12px 0 2px;font-family:' . $b['body_stack'] . ';font-size:12px;line-height:1.4;letter-spacing:0.06em;text-transform:uppercase;color:' . $b['caption'] . ';">' . esc_html($r['label']) . '</td></tr>'
                . '<tr><td style="padding:0 0 12px;border-bottom:1px solid ' . $line . ';font-family:' . $b['body_stack'] . ';font-size:16px;line-height:1.55;color:' . $b['text'] . ';">' . $v . '</td></tr>';
        }
        return $out . '</table>';
    }

    private static function button($url, $label, array $b)
    {
        $bg = $b['link'];
        return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 4px;"><tr><td bgcolor="' . $bg . '" style="border-radius:999px;background-color:' . $bg . ';">'
            . '<a href="' . esc_url($url) . '" style="display:inline-block;padding:13px 26px;font-family:' . $b['body_stack'] . ';font-size:15px;font-weight:700;line-height:1;color:' . self::on($bg) . ';text-decoration:none;border-radius:999px;">' . esc_html($label) . '</a></td></tr></table>';
    }

    /**
     * The whole email in the site's brand.
     *
     * @param string $eyebrow Small line above the heading.
     * @param string $heading Heading.
     * @param string $inner   Body HTML (inline styles).
     * @param string $foot    Footer line (plain text).
     * @param string $pre     Inbox preview line.
     */
    public static function shell($eyebrow, $heading, $inner, $foot, $pre = '')
    {
        $b = self::brand();
        if (is_main_site() && function_exists('gend_email_brand_on') && gend_email_brand_on() && function_exists('gend_email_wrap')) {
            return gend_email_wrap('<p style="margin:0 0 6px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;">' . esc_html($eyebrow) . '</p>' . $inner, array('heading' => $heading, 'preheader' => $pre, 'reason' => $foot, 'title' => $heading));
        }
        $outer = self::mix($b['background'], $b['text'], 0.06);
        $line = self::mix($b['background'], $b['text'], 0.12);
        $logo = '' !== $b['logo']
            ? '<img src="' . esc_url($b['logo']) . '" alt="' . esc_attr($b['name']) . '" width="150" style="display:block;width:150px;max-width:60%;height:auto;border:0;">'
            : '<span style="font-family:' . $b['heading_stack'] . ';font-size:22px;font-weight:700;color:' . $b['heading'] . ';">' . esc_html($b['name']) . '</span>';
        $privacy = get_privacy_policy_url();
        return '<!DOCTYPE html><html><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            . '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>' . esc_html($heading) . '</title>'
            . '<style>@media only screen and (max-width:620px){.tfm-pad{padding:26px 20px!important}.tfm-h1{font-size:25px!important}}</style></head>'
            . '<body style="margin:0;padding:0;background-color:' . $outer . ';">'
            . ('' !== $pre ? '<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:' . $outer . ';">' . esc_html($pre) . '</div>' : '')
            . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="' . $outer . '" style="width:100%;background-color:' . $outer . ';"><tr><td align="center" style="padding:30px 12px 36px;">'
            . '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">'
            . '<tr><td style="padding:0 6px 18px;"><a href="' . esc_url($b['home']) . '" style="text-decoration:none;">' . $logo . '</a></td></tr>'
            . '<tr><td bgcolor="' . $b['background'] . '" style="background-color:' . $b['background'] . ';border:1px solid ' . $line . ';border-radius:16px;overflow:hidden;">'
            . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="height:5px;line-height:5px;font-size:0;background-color:' . $b['primary'] . ';border-radius:15px 15px 0 0;">&nbsp;</td></tr>'
            . '<tr><td class="tfm-pad" style="padding:34px 38px 32px;font-family:' . $b['body_stack'] . ';font-size:16px;line-height:1.6;color:' . $b['text'] . ';">'
            . '<p style="margin:0 0 8px;font-family:' . $b['body_stack'] . ';font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:' . $b['link'] . ';">' . esc_html($eyebrow) . '</p>'
            . '<h1 class="tfm-h1" style="margin:0 0 14px;font-family:' . $b['heading_stack'] . ';font-size:29px;line-height:1.18;font-weight:700;color:' . $b['heading'] . ';">' . esc_html($heading) . '</h1>'
            . $inner . '</td></tr></table></td></tr>'
            . '<tr><td align="center" style="padding:20px 14px 0;font-family:' . $b['body_stack'] . ';font-size:12px;line-height:1.6;color:' . $b['caption'] . ';">'
            . esc_html($foot) . '<br>&copy; ' . esc_html(date_i18n('Y')) . ' <a href="' . esc_url($b['home']) . '" style="color:' . $b['caption'] . ';">' . esc_html($b['name']) . '</a>'
            . ($privacy ? ' &middot; <a href="' . esc_url($privacy) . '" style="color:' . $b['caption'] . ';">' . esc_html__('Privacy Policy', 'email-manager') . '</a>' : '')
            . '</td></tr></table></td></tr></table></body></html>';
    }

    /** The alert to the site's team. */
    public static function alert($form_id, $data, $submission_id = 0)
    {
        $b = self::brand();
        $rows = self::rows($form_id, $data);
        $who = self::who($rows);
        $title = get_the_title($form_id);
        $src = $submission_id ? (string) get_post_meta($submission_id, '_chat_submission_source_url', true) : '';
        $src_label = $submission_id ? (string) get_post_meta($submission_id, '_chat_submission_source_label', true) : '';
        $lead = $who['name']
            /* translators: 1: person, 2: date and time */
            ? sprintf(__('%1$s filled in the form on %2$s.', 'email-manager'), $who['name'], date_i18n(get_option('date_format') . ' ' . get_option('time_format')))
            /* translators: %s: date and time */
            : sprintf(__('Someone filled in the form on %s.', 'email-manager'), date_i18n(get_option('date_format') . ' ' . get_option('time_format')));
        $inner = '<p style="margin:0 0 10px;color:' . $b['caption'] . ';">' . esc_html($lead) . '</p>' . self::rows_html($rows, $b);
        if ($who['email']) {
            /* translators: %s: first name */
            $inner .= self::button('mailto:' . $who['email'] . '?subject=' . rawurlencode('Re: ' . $title), $who['first'] ? sprintf(__('Reply to %s', 'email-manager'), $who['first']) : __('Reply by email', 'email-manager'), $b);
        }
        $links = array('<a href="' . esc_url(admin_url('admin.php?page=talk-flows#tab=forms&subtab=submissions')) . '" style="color:' . $b['link'] . ';">' . esc_html__('See every entry in Talk Flows', 'email-manager') . '</a>');
        if ($src) {
            /* translators: %s: page */
            $links[] = esc_html__('Sent from', 'email-manager') . ' <a href="' . esc_url($src) . '" style="color:' . $b['link'] . ';">' . esc_html($src_label ? $src_label : $src) . '</a>';
        }
        $inner .= '<p style="margin:18px 0 0;font-size:14px;color:' . $b['caption'] . ';">' . implode(' &middot; ', $links) . '</p>';
        /* translators: 1: form, 2: site */
        return self::shell(__('New form entry', 'email-manager'), $title, $inner, sprintf(__('You get this email because alerts for the %1$s form on %2$s come to this address.', 'email-manager'), $title, $b['name']), $lead);
    }

    /** The confirmation to the visitor. */
    public static function confirmation($form_id, $data)
    {
        $b = self::brand();
        $rows = self::rows($form_id, $data);
        $who = self::who($rows);
        // gend.me audit 2026-12-17: anyone can type any address into a public form, so the visitor's copy repeats
        // their answers and name only when it goes to the signed-in member's own address. Otherwise it is a plain
        // thank-you (the form cannot be used to send chosen text to someone else's inbox).
        $cur = is_user_logged_in() ? wp_get_current_user() : null;
        $own = $cur && $who['email'] && 0 === strcasecmp((string) $cur->user_email, (string) $who['email']);
        if (!$own) {
            $who['first'] = '';
        }
        $text = '';
        if (class_exists('TF_Forms') && ($form = TF_Forms::get($form_id))) {
            $text = str_replace('{name}', $who['first'], (string) $form['done']['text']);
        }
        if ('' === trim($text)) {
            $text = wp_strip_all_tags((string) get_post_meta($form_id, '_chat_form_thank_you_message', true));
        }
        if ('' === trim($text)) {
            $text = __('We have your details and will be in touch soon.', 'email-manager');
        }
        /* translators: %s: first name */
        $heading = $who['first'] ? sprintf(__('Thank you, %s!', 'email-manager'), $who['first']) : __('Thank you!', 'email-manager');
        $inner = '<p style="margin:0 0 18px;">' . esc_html($text) . '</p>'
            . ($own ? '<p style="margin:0 0 2px;font-size:13px;font-weight:700;color:' . $b['heading'] . ';">' . esc_html__('What you sent us', 'email-manager') . '</p>'
            . self::rows_html($rows, $b) : '')
            . self::button($b['home'], sprintf(__('Visit %s', 'email-manager'), $b['name']), $b);
        /* translators: 1: form, 2: site */
        return self::shell(get_the_title($form_id), $heading, $inner, sprintf(__('You get this email because you filled in the %1$s form on %2$s.', 'email-manager'), get_the_title($form_id), $b['name']), $text);
    }

    /**
     * Subject for the visitor's copy: the form's own subject (post meta _chat_form_confirmation_subject) when set,
     * else "<form title>: thank you", else the site-wide line (2026-12-28, content review decision 13).
     */
    public static function confirmation_subject($form_id)
    {
        $own = trim(wp_strip_all_tags((string) get_post_meta($form_id, '_chat_form_confirmation_subject', true)));
        if ('' !== $own) {
            return wp_specialchars_decode($own, ENT_QUOTES);
        }
        $title = trim(wp_strip_all_tags((string) get_the_title($form_id)));
        if ('' !== $title) {
            /* translators: %s: form title */
            return sprintf(__('%s: thank you', 'email-manager'), wp_specialchars_decode($title, ENT_QUOTES));
        }
        /* translators: %s: site */
        return sprintf(__('Thanks for reaching out to %s', 'email-manager'), wp_specialchars_decode((string) get_option('blogname'), ENT_QUOTES));
    }
}
