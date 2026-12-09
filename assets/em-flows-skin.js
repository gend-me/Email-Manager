/* Talk Flows › Email (2026-12-05): on phones the Lists, Onboarding Emails and Newsletters tables stack each row as a
   card (assets/em-flows-skin.css). Each cell is given its column's name in data-label, which the card shows above the
   value. Rows added later (the lists load over REST) are labelled as they arrive. */
(function () {
    'use strict';

    function label(root) {
        Array.prototype.forEach.call(root.querySelectorAll('table'), function (table) {
            var heads = Array.prototype.map.call(table.querySelectorAll('thead th'), function (th) {
                return th.textContent.replace(/\s+/g, ' ').trim();
            });
            Array.prototype.forEach.call(table.querySelectorAll('tbody > tr'), function (tr) {
                Array.prototype.forEach.call(tr.children, function (td, i) {
                    if (heads[i] && !td.hasAttribute('colspan') && td.getAttribute('data-label') !== heads[i]) {
                        td.setAttribute('data-label', heads[i]);
                    }
                });
            });
        });
    }

    function start() {
        Array.prototype.forEach.call(document.querySelectorAll('.gdc-email-page .em-sk'), function (panel) {
            label(panel);
            if (!window.MutationObserver) {
                return;
            }
            var queued = false;
            new MutationObserver(function () {
                if (queued) {
                    return;
                }
                queued = true;
                window.requestAnimationFrame(function () {
                    queued = false;
                    label(panel);
                });
            }).observe(panel, { childList: true, subtree: true });
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
