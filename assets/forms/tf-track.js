/* Talk Flows › Forms: counts for connected forms (forms whose screens are built by another plugin, such as the
 * gend.me launch checkout). window.TFTrack(slug, event, step) adds 1 to today's count for that form, event and step.
 * Counts only: no cookies, nothing stored on the device, nothing personal. Robots are not counted. */
(function () {
	'use strict';
	var C = window.tfTrackCfg;
	window.TFTrack = function () {};
	if (!C || !C.ajax || !C.ids) { return; }
	var ua = navigator.userAgent || '';
	if (navigator.webdriver || /bot|crawl|spider|headless|lighthouse|pagespeed/i.test(ua)) { return; }
	var tok = null;
	function post(data) {
		var fd = new FormData();
		Object.keys(data).forEach(function (k) { fd.append(k, data[k]); });
		return fd;
	}
	function dev() {
		var w = window.innerWidth || 1200, touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
		return w < 640 ? 'm' : (touch && w < 1100 ? 't' : 'd');
	}
	function token() {
		// Pages can be cached: a fresh counting token is fetched the first time something is counted.
		if (!tok) {
			tok = fetch(C.ajax, { method: 'POST', credentials: 'same-origin', body: post({ action: 'tf_form_nonce' }) })
				.then(function (r) { return r.json(); })
				.then(function (j) { return j && j.success ? j.data.track : ''; })
				.catch(function () { return ''; });
		}
		return tok;
	}
	window.TFTrack = function (slug, ev, step) {
		var id = C.ids[slug];
		if (!id) { return; }
		token().then(function (t) {
			if (!t) { return; }
			var fd = post({ action: 'tf_form_track', form_id: id, ev: ev, step: step || 0, dev: dev(), t: t });
			try { if (navigator.sendBeacon && navigator.sendBeacon(C.ajax, fd)) { return; } } catch (e) { /* fall back */ }
			fetch(C.ajax, { method: 'POST', credentials: 'same-origin', body: fd, keepalive: true }).catch(function () {});
		});
	};
})();
