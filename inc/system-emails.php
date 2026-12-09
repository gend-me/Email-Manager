<?php
/**
 * Talk Flows › Email › System Emails (owner 2026-12-05).
 *
 * Every automatic email the web app sends, sorted into eight areas: Account, Store, Proposals, Affiliates, Projects,
 * Contracts, Social and Rewards. Each area is a button; its emails open in a drawer under the buttons. An area shows
 * only when the plugin that sends its emails is active and the web app's dashboard plan includes that dashboard
 * (gend_society_feature_plan_status(); the hub and unconnected sites have no plan, so they show every area).
 *
 * Configure still opens the shared email popup (assets/email-ai-popup.js). Rewards emails (myCred email notices)
 * are new to this page: they save through em/v1/reward-email-save and switch on/off (publish/draft) through
 * em/v1/reward-email-toggle.
 *
 * @package EmailManager
 */

defined('ABSPATH') || exit;

/**
 * The eight areas, in button order. `plan` lists the gend-society dashboard feature slugs that unlock the area (any
 * one is enough); an empty list means the area is never gated (WordPress account emails always send).
 */
function em_sys_email_area_defs()
{
    $defs = array(
        'account'    => array(
            'label' => __('Account', 'email-manager'),
            'blurb' => __('Sign-up, sign-in, password and email-change messages.', 'email-manager'),
            'plan'  => array(),
            'groups' => array(__('Site account', 'email-manager'), __('Customer account', 'email-manager'), __('Member account', 'email-manager')),
        ),
        'store'      => array(
            'label' => __('Store', 'email-manager'),
            'blurb' => __('Orders, payments and subscription reminders from your store.', 'email-manager'),
            'plan'  => array('store'),
            'groups' => array(__('Orders', 'email-manager'), __('Subscription reminders', 'email-manager'), __('Payments', 'email-manager'), __('More store emails', 'email-manager')),
        ),
        'proposals'  => array(
            'label' => __('Proposals', 'email-manager'),
            'blurb' => __('A proposal is sent, opened, agreed or about to lose its saving.', 'email-manager'),
            'plan'  => array('sales'),
            'groups' => array(),
        ),
        'affiliates' => array(
            'label' => __('Affiliates', 'email-manager'),
            'blurb' => __('Commissions and referral team updates for your affiliates.', 'email-manager'),
            'plan'  => array('sales'),
            'groups' => array(__('Commissions', 'email-manager'), __('Referral team', 'email-manager')),
        ),
        'projects'   => array(
            'label' => __('Projects', 'email-manager'),
            'blurb' => __('Project service updates for consultants and customers.', 'email-manager'),
            'plan'  => array('projects'),
            'groups' => array(__('Admins & Project Consultants', 'email-manager'), __('Customers', 'email-manager')),
        ),
        'contracts'  => array(
            'label' => __('Contracts', 'email-manager'),
            'blurb' => __('Execution contract and account manager contract emails.', 'email-manager'),
            'plan'  => array('projects', 'membership'),
            'groups' => array(__('Execution contracts', 'email-manager'), __('Account manager contracts', 'email-manager')),
        ),
        'social'     => array(
            'label' => __('Social', 'email-manager'),
            'blurb' => __('Activity, connections, groups, messages and moderation.', 'email-manager'),
            'plan'  => array('social'),
            'groups' => array(__('Activity & messages', 'email-manager'), __('Connections', 'email-manager'), __('Groups', 'email-manager'), __('Invitations & requests', 'email-manager'), __('Moderation', 'email-manager'), __('More social emails', 'email-manager')),
        ),
        'rewards'    => array(
            'label' => __('Rewards', 'email-manager'),
            'blurb' => __('Points, badges and rank notifications from your reward programs.', 'email-manager'),
            'plan'  => array('rewards'),
            'groups' => array(__('Points & balances', 'email-manager'), __('Badges & ranks', 'email-manager')),
        ),
    );
    return apply_filters('em_sys_email_area_defs', $defs);
}

/** Line icons (24×24, stroke = currentColor) for the area buttons and rows. */
function em_sys_email_icon($key)
{
    $paths = array(
        'account'    => '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
        'store'      => '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
        'proposals'  => '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/>',
        'affiliates' => '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4"/><path d="m15.4 6.5-6.8 4"/>',
        'projects'   => '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 7v7"/><path d="M12 7v4"/><path d="M16 7v9"/>',
        'contracts'  => '<path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>',
        'social'     => '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
        'rewards'    => '<circle cx="12" cy="8" r="6"/><path d="M15.5 12.9 17 22l-5-3-5 3 1.5-9.1"/>',
        'edit'       => '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
        'send'       => '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
        'close'      => '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
        'chevron'    => '<path d="m6 9 6 6 6-6"/>',
    );
    if (!isset($paths[$key])) {
        return '';
    }
    // pathLength="1" lets the CSS redraw each line on hover (stroke-dashoffset 1 → 0) whatever its real length.
    $shapes = preg_replace('/<(path|circle|rect) /', '<$1 pathLength="1" ', $paths[$key]);
    return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' . $shapes . '</svg>';
}

/**
 * Whether the web app's dashboard plan includes an area. No plan information (the hub, an unconnected site, or a
 * site without gend-society) means every area shows, as before.
 */
function em_sys_email_area_in_plan(array $features)
{
    if (!$features || !function_exists('gend_society_feature_plan_status')) {
        return true;
    }
    foreach ($features as $feature) {
        $status = gend_society_feature_plan_status($feature);
        if (!isset($status['state']) || $status['state'] !== 'upgrade') {
            return true; // included, or unknown (no plan to check against)
        }
    }
    return false;
}

/**
 * Area and group of a WooCommerce-registered email. The Sales Team and Projects plugins register their emails as
 * WC_Email classes, so they arrive in the store list; their own catalogs say where each belongs. The id patterns
 * below cover the same emails if a catalog method is ever missing.
 *
 * @return array{0:string,1:string} area key, group label ('' = none)
 */
function em_sys_email_wc_place($id, $class = '')
{
    static $catalog = null;
    $defs = em_sys_email_area_defs();
    $g = function ($area, $i) use ($defs) {
        return isset($defs[$area]['groups'][$i]) ? $defs[$area]['groups'][$i] : '';
    };
    if (null === $catalog) {
        $catalog = array();
        if (class_exists('ST_Notifications') && method_exists('ST_Notifications', 'catalog')) {
            foreach ((array) ST_Notifications::catalog() as $def) {
                if (empty($def['id'])) {
                    continue;
                }
                $grp = isset($def['group']) ? $def['group'] : '';
                $catalog[$def['id']] = 'proposals' === $grp
                    ? array('proposals', '')
                    : array('affiliates', $g('affiliates', 'members' === $grp ? 1 : 0));
            }
        }
        if (class_exists('PSOO_Notify') && method_exists('PSOO_Notify', 'emails')) {
            $psoo = array(
                'admins'    => array('projects', $g('projects', 0)),
                'customers' => array('projects', $g('projects', 1)),
                'execution' => array('contracts', $g('contracts', 0)),
                'account'   => array('contracts', $g('contracts', 1)),
            );
            foreach ((array) PSOO_Notify::emails() as $def) {
                $grp = isset($def['group']) ? $def['group'] : '';
                if (!empty($def['id']) && isset($psoo[$grp])) {
                    $catalog[$def['id']] = $psoo[$grp];
                }
            }
        }
    }
    if (isset($catalog[$id])) {
        return $catalog[$id];
    }
    if ('customer_new_account' === $id || 'customer_reset_password' === $id) {
        return array('account', $g('account', 1));
    }
    if (preg_match('/^(customer_)?st_proposal_/', $id)) {
        return array('proposals', '');
    }
    if (preg_match('/^(customer_)?st_(commission|member)_/', $id, $m)) {
        return array('affiliates', $g('affiliates', 'member' === $m[2] ? 1 : 0));
    }
    if (preg_match('/^psoo_(xf|am)_/', $id, $m)) {
        return array('contracts', $g('contracts', 'am' === $m[1] ? 1 : 0));
    }
    if (preg_match('/^(customer_)?psoo_/', $id, $m)) {
        return array('projects', $g('projects', '' !== $m[1] || 'psoo_next_steps' === $id ? 1 : 0));
    }
    if (0 === strpos($id, 'customer_os_reminder_')) {
        return array('store', $g('store', 1));
    }
    if (preg_match('/stripe|authentication|payment/i', $id . ' ' . $class)) {
        return array('store', $g('store', 2));
    }
    if (preg_match('/order|invoice|customer_note/', $id)) {
        return array('store', $g('store', 0));
    }
    return array('store', $g('store', 3));
}

/** Area and group of a BuddyPress email type. */
function em_sys_email_bp_place($type)
{
    $defs = em_sys_email_area_defs();
    $g = function ($area, $i) use ($defs) {
        return isset($defs[$area]['groups'][$i]) ? $defs[$area]['groups'][$i] : '';
    };
    $type = (string) $type;
    if (in_array($type, array('core-user-activation', 'core-user-registration', 'core-user-registration-with-blog', 'settings-verify-email-change', 'request_reset_password'), true)) {
        return array('account', $g('account', 2));
    }
    if (preg_match('/^(activity|messages)-/', $type)) {
        return array('social', $g('social', 0));
    }
    if (0 === strpos($type, 'friends-')) {
        return array('social', $g('social', 1));
    }
    if (0 === strpos($type, 'groups-')) {
        return array('social', $g('social', 2));
    }
    if (in_array($type, array('bp-members-invitation', 'invite-anyone-invitation'), true) || 0 === strpos($type, 'members-membership-request')) {
        return array('social', $g('social', 3));
    }
    if (preg_match('/^yz/', $type)) {
        return array('social', $g('social', 4));
    }
    return array('social', $g('social', 5));
}

/** Template tags a myCred email notice can use (chips in the popup). */
function em_sys_reward_email_tokens()
{
    $tokens = array('%display_name%', '%user_profile_url%', '%cred_f%');
    if (function_exists('rp_email_notice_template_tags')) {
        foreach ((array) rp_email_notice_template_tags() as $set) {
            foreach ((array) (isset($set['tags']) ? $set['tags'] : array()) as $tag) {
                if (!empty($tag['tag'])) {
                    $tokens[] = (string) $tag['tag'];
                }
            }
        }
    } else {
        $tokens = array_merge($tokens, array('%blog_name%', '%blog_url%', '%amount%', '%new_balance%', '%old_balance%', '%entry%', '%badge_title%', '%rank_title%'));
    }
    return array_values(array_unique($tokens));
}

/**
 * Rewards rows: the site's myCred email notices (any status but trash). Published = on; myCred sends only
 * published notices (mycred_send_new_email).
 */
function em_sys_email_reward_rows()
{
    if (!post_type_exists('mycred_email_notice') || !function_exists('mycred_get_email_notice')) {
        return array();
    }
    $posts = get_posts(array(
        'post_type'   => 'mycred_email_notice',
        'post_status' => array('publish', 'future', 'draft', 'pending', 'private'),
        'numberposts' => 200,
        'orderby'     => 'date',
        'order'       => 'ASC',
    ));
    if (!$posts) {
        return array();
    }
    $defs      = em_sys_email_area_defs();
    $instances = function_exists('mycred_get_email_instances') ? (array) mycred_get_email_instances() : array();
    $refs      = function_exists('mycred_get_all_references') ? (array) mycred_get_all_references() : array();
    $types     = function_exists('mycred_get_types') ? (array) mycred_get_types() : array();
    $recips    = array(
        'user'  => __('Member', 'email-manager'),
        'admin' => __('Site admin', 'email-manager'),
        'both'  => __('Member + site admin', 'email-manager'),
    );
    $tokens = em_sys_reward_email_tokens();
    $rows   = array();
    foreach ($posts as $post) {
        $notice  = mycred_get_email_notice($post->ID);
        $trigger = $notice && method_exists($notice, 'get_trigger') ? (string) $notice->get_trigger() : '';
        $ptypes  = $notice && isset($notice->point_types) ? array_filter((array) $notice->point_types, 'strlen') : array();
        $set     = $notice && is_array($notice->settings) ? $notice->settings : array();
        $recip   = isset($set['recipient'], $recips[$set['recipient']]) ? $recips[$set['recipient']] : $recips['user'];

        // "Task credits added: %cred_f%" → "Task credits added".
        $title = (string) preg_replace('/\s*[:\-–—]?\s*%[a-z0-9_]+%\s*/iu', ' ', $post->post_title);
        $title = (string) preg_replace('/^[\s:\-–—]+|[\s:\-–—]+$/u', '', $title);
        $title = '' !== $title ? $title : __('Untitled reward email', 'email-manager');

        if ('' === $trigger) {
            $when = __('No trigger chosen yet', 'email-manager');
        } elseif (isset($instances[$trigger])) {
            // myCred's wording ("users balance increases", "user gains a badge") reads as "a member's balance increases".
            $event = preg_replace(array('/^users\b/', '/^user\b/'), array('a member’s', 'a member'), (string) $instances[$trigger]);
            /* translators: %s: myCred event, e.g. "a member's balance increases" */
            $when = sprintf(__('Sent when %s', 'email-manager'), $event);
        } elseif (isset($refs[$trigger])) {
            /* translators: %s: myCred reference label */
            $when = sprintf(__('Sent on: %s', 'email-manager'), $refs[$trigger]);
        } else {
            /* translators: %s: custom event key */
            $when = sprintf(__('Sent on: %s', 'email-manager'), ucwords(str_replace(array('_', '-'), ' ', $trigger)));
        }
        $type_names = array();
        foreach ($ptypes as $t) {
            $type_names[] = isset($types[$t]) ? wp_strip_all_tags((string) $types[$t]) : $t;
        }
        $desc = $when . ($type_names ? ' · ' . implode(', ', $type_names) : '');

        $on = 'publish' === $post->post_status;
        $rows[] = array(
            'group'     => $defs['rewards']['groups'][preg_match('/^(badge|rank)_/', $trigger) ? 1 : 0],
            'title'     => $title,
            'desc'      => $desc,
            'recipient' => $recip,
            'subject'   => $post->post_title,
            'enabled'   => $on,
            'data'      => array(
                'section'     => 'rewards',
                'id'          => (string) $post->ID,
                'label'       => $title,
                'subject'     => $post->post_title,
                'preheader'   => '',
                'description' => $desc,
                'html'        => $post->post_content,
                'is_enabled'  => $on,
                'tokens'      => $tokens,
            ),
        );
    }
    return $rows;
}

/**
 * Build every area's rows from the lists the Talk Flows page already loads, then drop the areas this web app
 * can't use (plugin inactive → no rows; dashboard plan without it → hidden).
 *
 * @param array $core_emails  WordPress account emails (em_render_email_manager_page's $gdc_wp_core_emails).
 * @param array $store_emails WC_Email objects.
 * @param array $bp_emails    BuddyPress emails (with 'type' = bp-email-type slug).
 * @return array area key => def + rows
 */
function em_sys_email_areas($core_emails, $store_emails, $bp_emails)
{
    $defs  = em_sys_email_area_defs();
    $areas = array();
    foreach ($defs as $key => $def) {
        $areas[$key] = $def + array('rows' => array());
    }

    // WordPress account emails (Configure = the store popup flow, as before).
    foreach ((array) $core_emails as $e) {
        $areas['account']['rows'][] = array(
            'group'     => $defs['account']['groups'][0],
            'title'     => $e['title'],
            'desc'      => $e['description'],
            'recipient' => $e['recipient'],
            'subject'   => $e['subject'],
            'enabled'   => true,
            'data'      => array(
                'section'     => 'store',
                'id'          => $e['id'],
                'label'       => $e['title'],
                'subject'     => $e['subject'],
                'preheader'   => $e['title'],
                'description' => $e['description'],
                'html'        => get_option('em_wc_email_override_' . $e['id'], ''),
                'is_enabled'  => true,
                'tokens'      => function_exists('em_wp_account_tokens') ? em_wp_account_tokens($e['id']) : array(),
            ),
        );
    }

    // WooCommerce-registered emails: store, plus Sales Team and Projects emails.
    foreach ((array) $store_emails as $email) {
        if (!is_object($email) || empty($email->id)) {
            continue;
        }
        try {
            $subject = $email->get_option('subject', '');
            if ('' === $subject && method_exists($email, 'get_default_subject')) {
                $subject = $email->get_default_subject();
            }
            $heading = $email->get_option('heading', '');
            if ('' === $heading && method_exists($email, 'get_default_heading')) {
                $heading = $email->get_default_heading();
            }
            // Saved override HTML, else the default additional content as a hint (the popup fetches the full render).
            $override_key = defined('EM_WC_OVERRIDE_PREFIX') ? EM_WC_OVERRIDE_PREFIX . $email->id : 'em_wc_email_override_' . $email->id;
            $body = get_option($override_key, '');
            if ('' === $body && method_exists($email, 'get_default_additional_content')) {
                $body = $email->get_default_additional_content();
            }
            $is_customer = (0 === strpos($email->id, 'customer_'));
            $raw_recip   = $email->get_recipient();
            $show_recip  = $is_customer ? __('Customer', 'email-manager') : ($raw_recip ? $raw_recip : get_option('admin_email'));
            $recipients  = function_exists('em_wc_recipients') ? em_wc_recipients($email->id) : array('primary' => true, 'extra' => array());
            $enabled     = $email->is_enabled();
            $title       = $email->get_title();
            $description = $email->get_description();
        } catch (\Throwable $e) {
            continue;
        }
        list($area, $group) = em_sys_email_wc_place($email->id, get_class($email));
        if (!isset($areas[$area])) {
            $area = 'store';
        }
        $areas[$area]['rows'][] = array(
            'group'     => $group,
            'title'     => $title,
            'desc'      => $description,
            'recipient' => function_exists('em_wc_recipient_label') ? em_wc_recipient_label($email->id, $show_recip) : $show_recip,
            'subject'   => $subject,
            'enabled'   => $enabled,
            'data'      => array(
                'section'          => 'store',
                'id'               => $email->id,
                'label'            => $title,
                'subject'          => $subject,
                'preheader'        => $heading,
                'html'             => $body,
                'send_to_customer' => $is_customer,
                'wc_recipient'     => $show_recip,
                'deliver_primary'  => !empty($recipients['primary']),
                'extra_recipients' => isset($recipients['extra']) ? $recipients['extra'] : array(),
                'is_enabled'       => $enabled,
                'tokens'           => function_exists('em_get_wc_email_tokens') ? em_get_wc_email_tokens($email) : array(),
            ),
        );
    }

    // BuddyPress emails: account lifecycle ones go to Account, the rest to Social.
    foreach ((array) $bp_emails as $e) {
        list($area, $group) = em_sys_email_bp_place(isset($e['type']) ? $e['type'] : '');
        $areas[$area]['rows'][] = array(
            'group'     => $group,
            'title'     => $e['title'],
            'desc'      => $e['description'],
            'recipient' => $e['recipient'],
            'subject'   => $e['subject'],
            'enabled'   => true,
            'data'      => array(
                'section'     => 'community',
                'id'          => $e['id'],
                'label'       => $e['title'],
                'subject'     => $e['subject'],
                'preheader'   => $e['subject'],
                'description' => $e['description'],
                'html'        => isset($e['html']) ? $e['html'] : '',
                'is_enabled'  => true,
                'tokens'      => isset($e['tokens']) ? $e['tokens'] : array(),
            ),
        );
    }

    $areas['rewards']['rows'] = em_sys_email_reward_rows();

    foreach ($areas as $key => $area) {
        // Rows in group order (the order the area lists its groups), original order within a group.
        if (!empty($area['groups']) && count($area['rows']) > 1) {
            $rank = array_flip($area['groups']);
            $rows = $area['rows'];
            foreach ($rows as $i => $row) {
                $rows[$i]['_o'] = $i;
            }
            usort($rows, function ($a, $b) use ($rank) {
                $ra = isset($rank[$a['group']]) ? $rank[$a['group']] : 99;
                $rb = isset($rank[$b['group']]) ? $rank[$b['group']] : 99;
                return $ra === $rb ? $a['_o'] - $b['_o'] : $ra - $rb;
            });
            $areas[$key]['rows'] = $rows;
        }
        $available = !empty($areas[$key]['rows']) && em_sys_email_area_in_plan((array) $area['plan']);
        /**
         * Whether an area's button shows. Default: it has emails (its plugin is active) and the dashboard plan
         * includes it.
         */
        if (!apply_filters('em_sys_email_area_available', $available, $key, $areas[$key])) {
            unset($areas[$key]);
        }
    }
    return $areas;
}

/** Print the System Emails panel content: area buttons and the drawer holding each area's list. */
function em_sys_email_render($core_emails, $store_emails, $bp_emails)
{
    $areas = em_sys_email_areas($core_emails, $store_emails, $bp_emails);
    $total = 0;
    foreach ($areas as $area) {
        $total += count($area['rows']);
    }
    ?>
    <div class="em-sys" data-em-sys>
        <header class="em-sys__head">
            <span class="em-sys__eyebrow"><?php esc_html_e('System emails', 'email-manager'); ?></span>
            <h2 class="em-sys__title"><?php esc_html_e('Every automatic email your web app sends', 'email-manager'); ?></h2>
            <p class="em-sys__lead">
                <?php
                /* translators: %d: number of system emails */
                echo esc_html(sprintf(_n('%d email, sorted by area. Choose an area to see its emails, then Configure one to edit its subject, wording and recipients.', '%d emails, sorted by area. Choose an area to see its emails, then Configure one to edit its subject, wording and recipients.', $total, 'email-manager'), $total));
                ?>
            </p>
        </header>

        <?php if (!$areas) : ?>
            <p class="em-sys__empty"><?php esc_html_e('No system emails are available on this web app yet.', 'email-manager'); ?></p>
        <?php else : ?>
        <div class="em-sys__areas" role="group" aria-label="<?php esc_attr_e('System email areas', 'email-manager'); ?>">
            <?php foreach ($areas as $key => $area) :
                $on = 0;
                foreach ($area['rows'] as $row) {
                    $on += $row['enabled'] ? 1 : 0;
                }
                ?>
                <button type="button" class="em-sys-area em-sys-area--<?php echo esc_attr($key); ?>" data-area="<?php echo esc_attr($key); ?>"
                    aria-expanded="false" aria-controls="em-sys-drawer">
                    <span class="em-sys-area__spot" aria-hidden="true"></span>
                    <span class="em-sys-area__icon"><?php echo em_sys_email_icon($key); // phpcs:ignore WordPress.Security.EscapeOutput -- fixed SVG ?></span>
                    <span class="em-sys-area__text">
                        <span class="em-sys-area__label"><?php echo esc_html($area['label']); ?></span>
                        <span class="em-sys-area__meta">
                            <?php
                            /* translators: %d: emails in the area */
                            echo '<span class="em-sys-area__n">' . esc_html(sprintf(_n('%d email', '%d emails', count($area['rows']), 'email-manager'), count($area['rows']))) . '</span>';
                            /* translators: %d: emails in the area that are switched on */
                            echo '<span class="em-sys-area__on' . ($on ? ' is-on' : '') . '">' . esc_html(sprintf(__('%d on', 'email-manager'), $on)) . '</span>';
                            ?>
                        </span>
                    </span>
                    <span class="em-sys-area__chev" aria-hidden="true"><?php echo em_sys_email_icon('chevron'); // phpcs:ignore WordPress.Security.EscapeOutput -- fixed SVG ?></span>
                </button>
            <?php endforeach; ?>
        </div>

        <div class="em-sys__drawer" id="em-sys-drawer" role="region" aria-live="polite" aria-label="<?php esc_attr_e('Emails in the selected area', 'email-manager'); ?>">
            <div class="em-sys__drawer-inner">
                <?php foreach ($areas as $key => $area) : ?>
                    <section class="em-sys-list em-sys-area--<?php echo esc_attr($key); ?>" data-area="<?php echo esc_attr($key); ?>" aria-labelledby="em-sys-h-<?php echo esc_attr($key); ?>" hidden>
                        <header class="em-sys-list__head em-sys-anim">
                            <span class="em-sys-list__icon"><?php echo em_sys_email_icon($key); // phpcs:ignore WordPress.Security.EscapeOutput -- fixed SVG ?></span>
                            <div class="em-sys-list__titles">
                                <h3 class="em-sys-list__title" id="em-sys-h-<?php echo esc_attr($key); ?>"><?php echo esc_html($area['label']); ?></h3>
                                <p class="em-sys-list__blurb"><?php echo esc_html($area['blurb']); ?></p>
                            </div>
                            <button type="button" class="em-sys-list__close" aria-label="<?php esc_attr_e('Close this list', 'email-manager'); ?>"><?php echo em_sys_email_icon('close'); // phpcs:ignore WordPress.Security.EscapeOutput -- fixed SVG ?></button>
                        </header>
                        <ul class="em-sys-list__items" role="list">
                            <?php
                            $last_group = null;
                            foreach ($area['rows'] as $row) :
                                if ('' !== $row['group'] && $row['group'] !== $last_group) :
                                    $last_group = $row['group'];
                                    ?>
                                    <li class="em-sys-group em-sys-anim" role="presentation"><span><?php echo esc_html($row['group']); ?></span></li>
                                <?php endif; ?>
                                <li class="em-sys-item em-sys-anim<?php echo $row['enabled'] ? ' is-on' : ' is-off'; ?>" data-email-id="<?php echo esc_attr($row['data']['id']); ?>" data-section="<?php echo esc_attr($row['data']['section']); ?>">
                                    <span class="em-sys-item__dot" aria-hidden="true"></span>
                                    <div class="em-sys-item__main">
                                        <span class="em-sys-item__title"><?php echo esc_html($row['title']); ?></span>
                                        <?php if ('' !== trim((string) $row['desc'])) : ?>
                                            <span class="em-sys-item__desc"><?php echo esc_html(wp_strip_all_tags((string) $row['desc'])); ?></span>
                                        <?php endif; ?>
                                        <?php if ('' !== trim((string) $row['subject'])) : ?>
                                            <span class="em-sys-item__subject"><b><?php esc_html_e('Subject', 'email-manager'); ?></b> <?php echo esc_html(wp_strip_all_tags((string) $row['subject'])); ?></span>
                                        <?php endif; ?>
                                    </div>
                                    <div class="em-sys-item__side">
                                        <span class="em-sys-item__to" title="<?php esc_attr_e('Recipient', 'email-manager'); ?>"><?php echo em_sys_email_icon('send'); // phpcs:ignore WordPress.Security.EscapeOutput -- fixed SVG ?><span><?php echo esc_html(wp_strip_all_tags((string) $row['recipient'])); ?></span></span>
                                        <span class="em-sys-item__status em-sys-status <?php echo $row['enabled'] ? 'is-on' : 'is-off'; ?>"><?php echo $row['enabled'] ? esc_html__('On', 'email-manager') : esc_html__('Off', 'email-manager'); ?></span>
                                        <button type="button" class="em-sys-item__cfg gdc-email-open-editor"
                                            data-email-b64="<?php echo esc_attr(base64_encode(wp_json_encode($row['data']))); ?>">
                                            <?php echo em_sys_email_icon('edit'); // phpcs:ignore WordPress.Security.EscapeOutput -- fixed SVG ?>
                                            <span><?php esc_html_e('Configure', 'email-manager'); ?></span>
                                        </button>
                                    </div>
                                </li>
                            <?php endforeach; ?>
                        </ul>
                    </section>
                <?php endforeach; ?>
            </div>
        </div>
        <?php endif; ?>
    </div>
    <?php
}

/** Styles and behaviour for the panel, on the Talk Flows page only. */
add_action('admin_enqueue_scripts', function () {
    $page = isset($_GET['page']) ? sanitize_key(wp_unslash($_GET['page'])) : ''; // phpcs:ignore WordPress.Security.NonceVerification
    if ('talk-flows' !== $page || !current_user_can('manage_options')) {
        return;
    }
    $dir = defined('EMAIL_MANAGER_PATH') ? untrailingslashit(EMAIL_MANAGER_PATH) : dirname(__DIR__);
    $url = defined('EMAIL_MANAGER_URL') ? trailingslashit(EMAIL_MANAGER_URL) : plugin_dir_url(__DIR__);
    $css = $dir . '/assets/em-system-emails.css';
    $js  = $dir . '/assets/em-system-emails.js';
    wp_enqueue_style('em-system-emails', $url . 'assets/em-system-emails.css', array(), file_exists($css) ? (string) filemtime($css) : '1');
    wp_enqueue_script('em-system-emails', $url . 'assets/em-system-emails.js', array('jquery'), file_exists($js) ? (string) filemtime($js) : '1', true);
}, 20);

// ─── Rewards (myCred email notices) ──────────────────────────────────────────

add_action('rest_api_init', function () {
    register_rest_route('em/v1', '/reward-email-save', array(
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => 'em_sys_reward_email_save',
            'permission_callback' => 'em_sys_reward_email_permission',
        ),
    ));
    register_rest_route('em/v1', '/reward-email-toggle', array(
        array(
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => 'em_sys_reward_email_toggle',
            'permission_callback' => 'em_sys_reward_email_permission',
        ),
    ));
});

/** Site administrators who can edit that notice (the same gate as the other system email saves, plus edit_post). */
function em_sys_reward_email_permission(WP_REST_Request $request)
{
    if (!current_user_can('manage_options')) {
        return false;
    }
    $body = $request->get_json_params();
    $id   = is_array($body) && isset($body['email_id']) ? absint($body['email_id']) : 0;
    return $id > 0 && 'mycred_email_notice' === get_post_type($id) && current_user_can('edit_post', $id);
}

/** Save a reward email's subject (post title) and body (post content). Trigger and sender stay as they are. */
function em_sys_reward_email_save(WP_REST_Request $request)
{
    $body    = $request->get_json_params();
    $id      = absint($body['email_id']);
    $subject = isset($body['subject']) ? sanitize_text_field((string) $body['subject']) : '';
    if ('' === $subject) {
        return new WP_Error('missing_subject', __('Enter a subject for this email.', 'email-manager'), array('status' => 400));
    }
    $update = array('ID' => $id, 'post_title' => $subject);
    if (isset($body['html'])) {
        // Same rule as the Point Bank email editor (reward-programs rp_ajax_email_notice_save).
        $update['post_content'] = current_user_can('unfiltered_html') ? (string) $body['html'] : wp_kses_post((string) $body['html']);
    }
    $result = wp_update_post(wp_slash($update), true);
    if (is_wp_error($result)) {
        return new WP_Error('save_failed', $result->get_error_message(), array('status' => 500));
    }
    return array('success' => true, 'email_id' => (string) $id);
}

/** Switch a reward email on (publish) or off (draft); myCred sends only published notices. */
function em_sys_reward_email_toggle(WP_REST_Request $request)
{
    $body    = $request->get_json_params();
    $id      = absint($body['email_id']);
    $enabled = !empty($body['enabled']);
    $post    = get_post($id);
    if ($enabled && '' === trim((string) $post->post_content)) {
        return new WP_Error('empty_email', __('Write this email before switching it on.', 'email-manager'), array('status' => 400));
    }
    if ($enabled !== ('publish' === $post->post_status)) {
        $result = wp_update_post(array('ID' => $id, 'post_status' => $enabled ? 'publish' : 'draft'), true);
        if (is_wp_error($result)) {
            return new WP_Error('save_failed', $result->get_error_message(), array('status' => 500));
        }
    }
    return array('success' => true, 'email_id' => (string) $id, 'enabled' => $enabled);
}
