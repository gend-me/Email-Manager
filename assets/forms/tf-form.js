/**
 * Talk Flows › Forms (2026-12-16): step forms as an animated popup or on a page.
 * Data: <script class="tf-form-data"> per form (TF_Forms::print_form), settings in window.tfFormsCfg.
 * Opens from: links with data-tf-form="ID", links to #tf-form-ID, and the form's own link rules
 * (link text containing a word, and/or links to a page path). Answers are kept while the page is open,
 * so closing and reopening carries on where the visitor was.
 * Counts sent (no personal data): open, start, step, next, err, close, submit, done, fail.
 */
(function () {
	'use strict';
	var cfg = window.tfFormsCfg || {};
	var T = cfg.i18n || {};
	var forms = {};      // id -> definition
	var live = {};       // id -> controller (popup)
	var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	var fresh = null;    // promise of a fresh nonce
	var seq = 0;         // instance counter: two copies of one form on a page need their own ids

	function el(tag, cls, text) {
		var n = document.createElement(tag);
		if (cls) { n.className = cls; }
		if (text !== undefined && text !== null) { n.textContent = text; }
		return n;
	}
	function svg(html) {
		var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		s.setAttribute('viewBox', '0 0 24 24');
		s.setAttribute('aria-hidden', 'true');
		s.innerHTML = html; // fixed icon markup only
		return s;
	}
	function fmt(s, a, b) { return String(s || '').replace('%1$d', a).replace('%2$d', b).replace('%s', a).replace('%d', a); }
	function dev() {
		var w = window.innerWidth || 1200, touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
		return w < 640 ? 'm' : (touch && w < 1100 ? 't' : 'd');
	}
	function post(data) {
		var fd = new FormData();
		Object.keys(data).forEach(function (k) {
			var v = data[k];
			if (Array.isArray(v)) { v.forEach(function (x) { fd.append(k + '[]', x); }); } else { fd.append(k, v); }
		});
		return fd;
	}
	function nonce() {
		if (cfg.preview) { return Promise.resolve(); }
		if (!fresh) {
			// Pages can be cached for hours: fetch a fresh one when a form is first used.
			fresh = fetch(cfg.ajax, { method: 'POST', credentials: 'same-origin', body: post({ action: 'tf_form_nonce' }) })
				.then(function (r) { return r.json(); })
				.then(function (j) { if (j && j.success) { cfg.nonce = j.data.nonce; cfg.track = j.data.track; } })
				.catch(function () {});
		}
		return fresh;
	}
	function track(id, ev, step) {
		if (cfg.preview || !cfg.ajax) { return; }
		nonce().then(function () {
			if (!cfg.track) { return; }
			var fd = post({ action: 'tf_form_track', form_id: id, ev: ev, step: step || 0, dev: dev(), t: cfg.track });
			if (navigator.sendBeacon && navigator.sendBeacon(cfg.ajax, fd)) { return; }
			fetch(cfg.ajax, { method: 'POST', credentials: 'same-origin', body: fd, keepalive: true }).catch(function () {});
		});
	}
	var rcLoading = null;
	function recaptcha() {
		if (!cfg.recaptcha) { return Promise.resolve(''); }
		if (!rcLoading) {
			rcLoading = new Promise(function (res) {
				if (window.grecaptcha) { res(); return; }
				var s = document.createElement('script');
				s.src = 'https://www.google.com/recaptcha/api.js?render=' + encodeURIComponent(cfg.recaptcha);
				s.async = true;
				s.onload = function () { res(); };
				s.onerror = function () { res(); };
				document.head.appendChild(s);
			});
		}
		return rcLoading.then(function () {
			if (!window.grecaptcha) { return ''; }
			return new Promise(function (res) {
				window.grecaptcha.ready(function () {
					window.grecaptcha.execute(cfg.recaptcha, { action: 'submit' }).then(res, function () { res(''); });
				});
			});
		});
	}

	/* ------------------------------------------------------------------ one form */

	function build(def, host, isPopup, onClose) {
		var steps = def.steps || [];
		var n = steps.length;
		var at = 0, started = false, sent = false, busy = false, t0 = Date.now();
		var reached = {}, finished = {};
		var values = {};
		var pickers = [];
		var uid = 'tff' + def.id + (isPopup ? 'p' : 'i') + (++seq);

		var root = el('div', 'tff' + (def.look && def.look.theme === 'dark' ? ' tff--dark' : '') + (isPopup ? ' tff--pop' : ' tff--inline'));
		if (def.look && def.look.accent) { root.style.setProperty('--tff-accent', def.look.accent); }
		var form = el('form', 'tff__card');
		form.noValidate = true;
		form.setAttribute('aria-labelledby', uid + '-t');

		/* head */
		var head = el('div', 'tff__head');
		var eyebrow = el('p', 'tff__eyebrow', def.eyebrow || def.title);
		eyebrow.id = uid + '-t';
		head.appendChild(eyebrow);
		if (isPopup) {
			var x = el('button', 'tff__x');
			x.type = 'button';
			x.setAttribute('aria-label', T.close || 'Close');
			x.appendChild(svg('<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'));
			x.addEventListener('click', function () { onClose && onClose(); });
			head.appendChild(x);
		}
		var prog = el('ol', 'tff__prog');
		prog.setAttribute('aria-hidden', 'true');
		var dots = steps.map(function (s, i) {
			var li = el('li', 'tff__dot');
			li.append(el('span', 'tff__dotn', String(i + 1)), el('span', 'tff__dotl', s.short || s.title));
			prog.appendChild(li);
			return li;
		});
		var bar = el('div', 'tff__bar');
		var fill = el('span', 'tff__fill');
		bar.appendChild(fill);
		if (n > 1) { head.append(prog, bar); }
		var live1 = el('p', 'tff__sr');
		live1.setAttribute('aria-live', 'polite');
		head.appendChild(live1);

		/* steps */
		var stage = el('div', 'tff__stage');
		var sections = steps.map(function (s, si) {
			var sec = el('section', 'tff__step');
			sec.hidden = si !== 0;
			var h = el('h2', 'tff__title', s.title);
			h.tabIndex = -1;
			h.id = uid + '-s' + si;
			sec.setAttribute('aria-labelledby', h.id);
			sec.appendChild(h);
			if (s.lead) { sec.appendChild(el('p', 'tff__lead', s.lead)); }
			var grid = el('div', 'tff__fields');
			s.fields.forEach(function (f) { grid.appendChild(field(f, si)); });
			sec.appendChild(grid);
			if (si === steps.length - 1 && cfg.privacy) {
				var pv = el('p', 'tff__privacy', (T.privacyPre || 'How we handle your details:') + ' ');
				var pa = el('a', '', T.privacy || 'Privacy Policy');
				pa.href = cfg.privacy; pa.target = '_blank'; pa.rel = 'noopener';
				pv.appendChild(pa);
				sec.appendChild(pv);
			}
			stage.appendChild(sec);
			return sec;
		});

		/* honeypot */
		var hp = el('div', 'tff__hp');
		hp.setAttribute('aria-hidden', 'true');
		var hpi = el('input');
		hpi.type = 'text'; hpi.name = 'tf_website'; hpi.tabIndex = -1; hpi.autocomplete = 'off';
		hp.appendChild(hpi);

		/* foot */
		var foot = el('div', 'tff__foot');
		var back = el('button', 'tff__back', T.back || 'Back');
		back.type = 'button';
		back.prepend(svg('<path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'));
		var count = el('span', 'tff__count');
		var next = el('button', 'tff__next');
		next.type = 'submit';
		var nextTxt = el('span', '', '');
		next.append(nextTxt, svg('<path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'));
		var msg = el('p', 'tff__msg');
		msg.setAttribute('role', 'alert');
		foot.append(back, count, next);

		/* done */
		var done = el('div', 'tff__done');
		done.hidden = true;
		var tick = el('div', 'tff__tick');
		tick.appendChild(svg('<circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.6" class="tff__ring"/><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="tff__mark"/>'));
		var doneT = el('h2', 'tff__title');
		doneT.tabIndex = -1;
		var doneP = el('p', 'tff__lead');
		var burst = el('div', 'tff__burst');
		burst.setAttribute('aria-hidden', 'true');
		done.append(burst, tick, doneT, doneP);
		if (isPopup) {
			var ok = el('button', 'tff__next tff__ok', T.close || 'Close');
			ok.type = 'button';
			ok.addEventListener('click', function () { onClose && onClose(); });
			done.appendChild(ok);
		}

		form.append(head, stage, hp, msg, foot, done);
		if (cfg.preview) { form.appendChild(el('p', 'tff__preview', T.previewNote || 'Preview')); }
		root.appendChild(form);
		host.appendChild(root);

		/* ---- fields ---- */
		function field(f, si) {
			var wrap = el('div', 'tff__f tff__f--' + f.type + (f.half ? ' is-half' : ''));
			wrap.dataset.fid = f.id;
			var fidn = uid + '-' + f.id;
			var err = el('p', 'tff__err');
			err.id = fidn + '-e';
			var help = f.help ? el('p', 'tff__help', f.help) : null;
			if (help) { help.id = fidn + '-h'; }
			var describe = function (inp) { inp.setAttribute('aria-describedby', (help ? help.id + ' ' : '') + err.id); };
			var label = function (forId) {
				var l = el('label', 'tff__label', f.label);
				if (forId) { l.htmlFor = forId; }
				if (!f.required && f.type !== 'consent') { l.appendChild(el('span', 'tff__opt', ' (' + (T.optional || 'optional') + ')')); }
				return l;
			};
			if (f.type === 'choice' || f.type === 'multi') {
				var fs = el('fieldset', 'tff__group');
				var lg = el('legend', 'tff__label', f.label);
				if (!f.required) { lg.appendChild(el('span', 'tff__opt', ' (' + (T.optional || 'optional') + ')')); }
				fs.appendChild(lg);
				if (help) { fs.appendChild(help); }
				var photos = f.options.some(function (o) { return o.src; });
				var media = photos || f.options.some(function (o) { return o.svg; });
				var cards = el('div', 'tff__cards' + (f.options.length > 4 ? ' is-many' : '') + (media ? ' has-media' : '') + (photos ? ' has-photos' : ''));
				if (media) {
					var no = f.options.length;
					cards.style.setProperty('--tff-cols', photos ? (no <= 3 ? no : no === 4 ? 2 : 3) : (no <= 4 ? no : no % 4 === 0 ? 4 : 3));
				}
				var pickable = { f: f, inputs: [] };
				pickers.push(pickable);
				f.options.forEach(function (o, oi) {
					var c = el('label', 'tff__card-o' + (o.src ? ' has-photo' : o.svg ? ' has-icon' : ''));
					c.style.setProperty('--i', oi);
					var inp = el('input');
					inp.type = f.type === 'multi' ? 'checkbox' : 'radio';
					inp.name = fidn;
					inp.value = o.label;
					describe(inp);
					pickable.inputs.push({ inp: inp, o: o, si: si });
					// The picture or icon only illustrates the answer; its words are the label.
					var pic = null;
					if (o.src) {
						pic = el('span', 'tff__cmedia');
						var im = el('img');
						im.alt = '';
						im.loading = 'lazy';
						im.decoding = 'async';
						if (o.srcset) { im.srcset = o.srcset; im.sizes = '(max-width: 560px) 46vw, 200px'; }
						im.src = o.src;
						pic.appendChild(im);
					} else if (o.svg) {
						pic = el('span', 'tff__cicon');
						pic.appendChild(svg(o.svg));
					}
					if (pic) { pic.setAttribute('aria-hidden', 'true'); }
					var txt = el('span', 'tff__ctext');
					txt.appendChild(el('strong', '', o.label));
					if (o.desc) { txt.appendChild(el('span', '', o.desc)); }
					var chk = el('span', 'tff__check');
					chk.appendChild(svg('<path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'));
					c.append(inp);
					if (pic) { c.appendChild(pic); }
					c.append(txt, chk);
					inp.addEventListener('change', function () {
						touch();
						if (f.type === 'multi') {
							values[f.id] = Array.prototype.filter.call(cards.querySelectorAll('input'), function (i) { return i.checked; }).map(function (i) { return i.value; });
						} else {
							values[f.id] = inp.value;
							// One question on the step: choosing is answering.
							if (steps[si].fields.length === 1 && si === at && si < n - 1) {
								clearTimeout(wrap.adv);
								wrap.adv = setTimeout(function () { if (at === si) { go(1); } }, reduce ? 120 : 420);
							}
						}
						clearErr(wrap);
					});
					cards.appendChild(c);
				});
				fs.append(cards, err);
				wrap.appendChild(fs);
				return wrap;
			}
			if (f.type === 'consent') {
				var cl = el('label', 'tff__consent');
				var cb = el('input');
				cb.type = 'checkbox'; cb.id = fidn; describe(cb);
				cb.addEventListener('change', function () { touch(); values[f.id] = cb.checked ? '1' : ''; clearErr(wrap); });
				cl.append(cb, el('span', '', f.label));
				wrap.append(cl);
				if (help) { wrap.appendChild(help); }
				wrap.appendChild(err);
				return wrap;
			}
			var input;
			if (f.type === 'textarea') {
				input = el('textarea', 'tff__in');
				input.rows = 4;
				input.addEventListener('input', function () { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight + 2, 320) + 'px'; });
			} else if (f.type === 'select') {
				input = el('select', 'tff__in');
				var o0 = el('option', '', T.select || 'Select…');
				o0.value = '';
				input.appendChild(o0);
				f.options.forEach(function (o) { var op = el('option', '', o.label); op.value = o.label; input.appendChild(op); });
			} else {
				input = el('input', 'tff__in');
				input.type = { email: 'email', tel: 'tel', date: 'date', number: 'number' }[f.type] || 'text';
				if (f.type === 'email') { input.autocomplete = 'email'; input.inputMode = 'email'; }
				if (f.type === 'tel') { input.autocomplete = 'tel'; input.inputMode = 'tel'; }
				if (f.type === 'number') { input.inputMode = 'decimal'; }
				if (f.type === 'text' && /name/i.test(f.id + ' ' + f.label)) { input.autocomplete = /first/i.test(f.id) ? 'given-name' : 'name'; }
				if (f.type === 'date') { input.min = new Date().toISOString().slice(0, 10); }
			}
			input.id = fidn;
			if (f.placeholder) { input.placeholder = f.placeholder; }
			if (f.required) { input.setAttribute('aria-required', 'true'); }
			describe(input);
			input.addEventListener('input', function () { touch(); values[f.id] = input.value; if (wrap.classList.contains('is-bad')) { check(f, wrap, true); } });
			input.addEventListener('change', function () { values[f.id] = input.value; });
			wrap.append(label(fidn), input);
			if (help) { wrap.appendChild(help); }
			wrap.appendChild(err);
			return wrap;
		}

		function touch() {
			if (!started) { started = true; track(def.id, 'start', at + 1); }
		}
		function clearErr(wrap) {
			wrap.classList.remove('is-bad');
			wrap.querySelector('.tff__err').textContent = '';
			Array.prototype.forEach.call(wrap.querySelectorAll('input,textarea,select'), function (i) { i.removeAttribute('aria-invalid'); });
		}
		function check(f, wrap, quiet) {
			var v = values[f.id];
			var empty = v === undefined || v === '' || (Array.isArray(v) && !v.length);
			var why = '';
			if (f.required && empty) {
				why = f.type === 'choice' || f.type === 'select' ? T.pick : f.type === 'multi' ? T.pickSome : f.type === 'consent' ? T.consent : T.required;
			} else if (!empty && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim())) {
				why = T.email;
			} else if (!empty && f.type === 'tel' && String(v).replace(/\D/g, '').length < 7) {
				why = T.tel;
			}
			if (!why) { clearErr(wrap); return true; }
			if (!quiet || wrap.classList.contains('is-bad')) {
				wrap.classList.add('is-bad');
				wrap.querySelector('.tff__err').textContent = why;
				Array.prototype.forEach.call(wrap.querySelectorAll('input,textarea,select'), function (i) { i.setAttribute('aria-invalid', 'true'); });
			}
			return false;
		}
		function valid(si) {
			var first = null;
			steps[si].fields.forEach(function (f) {
				var w = sections[si].querySelector('[data-fid="' + f.id + '"]');
				if (!check(f, w) && !first) { first = w; }
			});
			if (first) {
				track(def.id, 'err', si + 1);
				sections[si].classList.remove('is-shake');
				void sections[si].offsetWidth;
				sections[si].classList.add('is-shake');
				var i = first.querySelector('input,textarea,select');
				if (i) { i.focus(); }
				return false;
			}
			return true;
		}

		/* ---- moving between steps ---- */
		function paint() {
			dots.forEach(function (d, i) {
				d.classList.toggle('is-on', i === at);
				d.classList.toggle('is-done', i < at || sent);
			});
			fill.style.width = (sent ? 100 : Math.round(at / n * 100 + 100 / n / 2)) + '%';
			back.hidden = at === 0 || sent;
			count.textContent = n > 1 ? fmt(T.stepOf || 'Step %1$d of %2$d', at + 1, n) : '';
			nextTxt.textContent = at === n - 1 ? (def.submit || T.send || 'Send') : (T.next || 'Continue');
			next.classList.toggle('is-send', at === n - 1);
			live1.textContent = n > 1 ? fmt(T.stepOf, at + 1, n) + ': ' + steps[at].title : '';
		}
		function show(to, dir) {
			var from = sections[at];
			var into = sections[to];
			if (from === into) { return; }
			from.hidden = true;
			into.hidden = false;
			into.classList.remove('is-in-fwd', 'is-in-back', 'is-shake');
			if (!reduce) { void into.offsetWidth; into.classList.add(dir > 0 ? 'is-in-fwd' : 'is-in-back'); }
			at = to;
			paint();
			var h = into.querySelector('.tff__title');
			if (h) { h.focus({ preventScroll: true }); }
			if (isPopup) { form.scrollTop = 0; } else if (form.getBoundingClientRect().top < 0) { form.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); }
			if (!reached[to + 1]) { reached[to + 1] = 1; if (to > 0) { track(def.id, 'step', to + 1); } }
		}
		function go(d) {
			if (busy || sent) { return; }
			if (d > 0) {
				if (!valid(at)) { return; }
				if (!finished[at + 1]) { finished[at + 1] = 1; track(def.id, 'next', at + 1); }
				if (at === n - 1) { send(); return; }
			}
			show(Math.max(0, Math.min(n - 1, at + d)), d);
		}
		form.addEventListener('submit', function (e) { e.preventDefault(); go(1); });
		back.addEventListener('click', function () { go(-1); });
		form.addEventListener('keydown', function (e) {
			// Enter moves on, except in a message box.
			if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON' && !e.isComposing) { e.preventDefault(); go(1); }
		});

		/* ---- sending ---- */
		function firstName() {
			var nm = '';
			steps.forEach(function (s) { s.fields.forEach(function (f) { if (!nm && f.type === 'text' && /name/i.test(f.id + ' ' + f.label) && values[f.id]) { nm = String(values[f.id]).trim().split(/\s+/)[0]; } }); });
			return nm;
		}
		function finish() {
			sent = true;
			var nm = firstName();
			doneT.textContent = def.done && def.done.title ? def.done.title.replace('{name}', nm) : (nm ? fmt(T.doneTitle, nm) : T.doneTitle0);
			doneP.textContent = def.done && def.done.text ? def.done.text.replace('{name}', nm) : T.doneText;
			sections.forEach(function (s) { s.hidden = true; });
			foot.hidden = true;
			msg.textContent = '';
			done.hidden = false;
			root.classList.add('is-done');
			paint();
			if (!reduce) { confetti(); }
			doneT.focus({ preventScroll: true });
			if (def.done && def.done.url && !cfg.preview) { setTimeout(function () { location.href = def.done.url; }, 2200); }
		}
		function confetti() {
			burst.textContent = '';
			for (var i = 0; i < 22; i++) {
				var p = el('i');
				var a = (i / 22) * Math.PI * 2, r = 70 + Math.random() * 70;
				p.style.setProperty('--x', Math.round(Math.cos(a) * r) + 'px');
				p.style.setProperty('--y', Math.round(Math.sin(a) * r - 30) + 'px');
				p.style.setProperty('--r', Math.round(Math.random() * 360) + 'deg');
				p.style.setProperty('--d', (Math.random() * 0.15).toFixed(2) + 's');
				p.className = 'c' + (i % 4);
				burst.appendChild(p);
			}
		}
		function send(retry) {
			if (cfg.preview) { finish(); return; }
			busy = true;
			next.disabled = true;
			nextTxt.textContent = T.sending || 'Sending…';
			msg.textContent = '';
			if (!retry) { track(def.id, 'submit', n); }
			var answers = {};
			steps.forEach(function (s) { s.fields.forEach(function (f) { var v = values[f.id]; answers[f.id] = v === undefined ? '' : v; }); });
			Promise.all([nonce(), recaptcha()]).then(function (r) {
				var data = { action: 'tf_form_submit', form_id: def.id, nonce: cfg.nonce, tf_website: hpi.value, tf_ms: Date.now() - t0, source_url: location.href, source_title: document.title || '' };
				if (r[1]) { data.recaptcha_token = r[1]; }
				var fd = post(data);
				Object.keys(answers).forEach(function (k) {
					var v = answers[k];
					if (Array.isArray(v)) { v.forEach(function (x) { fd.append('answers[' + k + '][]', x); }); } else { fd.append('answers[' + k + ']', v); }
				});
				return fetch(cfg.ajax, { method: 'POST', credentials: 'same-origin', body: fd }).then(function (res) { return res.json().catch(function () { return { success: false }; }); });
			}).then(function (j) {
				busy = false;
				next.disabled = false;
				if (j && j.success) { track(def.id, 'done', n); finish(); return; }
				var d = (j && j.data) || {};
				if (d.code === 'nonce' && !retry) { fresh = null; send(true); return; }
				paint();
				if (d.fields) {
					// Show the server's findings on their step.
					var target = -1;
					steps.forEach(function (s, si) { s.fields.forEach(function (f) { if (d.fields[f.id] && target < 0) { target = si; } }); });
					if (target >= 0) {
						show(target, -1);
						steps[target].fields.forEach(function (f) { if (d.fields[f.id]) { check(f, sections[target].querySelector('[data-fid="' + f.id + '"]')); } });
					}
				}
				msg.textContent = (typeof d === 'string' ? d : d.message) || T.failed;
				track(def.id, 'fail', n);
			}).catch(function () {
				busy = false;
				next.disabled = false;
				paint();
				msg.textContent = T.failed;
				track(def.id, 'fail', n);
			});
		}

		paint();
		return {
			root: root,
			form: form,
			focus: function () { var h = sent ? doneT : sections[at].querySelector('.tff__title'); if (h) { h.focus({ preventScroll: true }); } },
			closed: function () { if (!sent) { track(def.id, 'close', at + 1); } },
			opened: function () { track(def.id, 'open', 0); },
			// Opened from "Plan a kitchen or bath": pre-pick the answers whose words are in the link (first step only).
			pick: function (label) {
				if (sent || at !== 0 || !label) { return; }
				label = label.toLowerCase();
				pickers.forEach(function (p) {
					if (values[p.f.id] && values[p.f.id].length) { return; }
					var hit = p.inputs.filter(function (x) {
						return x.si === 0 && (x.o.match || '').split(',').some(function (w) { w = w.trim().toLowerCase(); return w && label.indexOf(w) > -1; });
					});
					if (!hit.length) { return; }
					if (p.f.type !== 'multi') { hit = hit.slice(0, 1); }
					hit.forEach(function (x) { x.inp.checked = true; });
					values[p.f.id] = p.f.type === 'multi' ? hit.map(function (x) { return x.o.label; }) : hit[0].o.label;
				});
			},
			isSent: function () { return sent; }
		};
	}

	/* ------------------------------------------------------------------ popup */

	function popup(id) {
		if (live[id]) { return live[id]; }
		var def = forms[id];
		if (!def) { return null; }
		var dlg = document.createElement('dialog');
		dlg.className = 'tff-dlg';
		var ctl = null;
		function close() {
			if (!dlg.open || dlg.dataset.closing) { return; }
			ctl.closed();
			if (reduce) { dlg.close(); return; }
			dlg.dataset.closing = '1';
			setTimeout(function () { delete dlg.dataset.closing; dlg.close(); }, 260);
		}
		ctl = build(def, dlg, true, close);
		dlg.setAttribute('aria-labelledby', ctl.form.getAttribute('aria-labelledby'));
		dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
		dlg.addEventListener('click', function (e) { if (e.target === dlg) { close(); } });
		dlg.addEventListener('close', function () { if (dlg._from && dlg._from.focus) { dlg._from.focus(); } });
		document.body.appendChild(dlg);
		live[id] = { dlg: dlg, ctl: ctl };
		return live[id];
	}

	function open(id, from) {
		var p = popup(id);
		if (!p || p.dlg.open) { return false; }
		p.dlg._from = from || document.activeElement;
		if (from && from.textContent && p.ctl.pick) { p.ctl.pick(from.textContent + ' ' + (from.getAttribute('aria-label') || '')); }
		p.dlg.showModal();
		p.ctl.focus();
		p.ctl.opened();
		return true;
	}

	/* ------------------------------------------------------------------ links that open a form */

	function norm(p) { p = String(p || '').replace(/\/+$/, ''); return p || '/'; }
	function matches(a) {
		var dataId = a.getAttribute('data-tf-form');
		if (dataId && forms[dataId]) { return dataId; }
		var href = a.getAttribute('href') || '';
		var m = href.match(/#tf-form-(\d+)$/);
		if (m && forms[m[1]]) { return m[1]; }
		if (a.closest('.tff, .tff-dlg, #wpadminbar')) { return null; }
		var label = ((a.textContent || '') + ' ' + (a.getAttribute('aria-label') || '')).toLowerCase();
		var path = '';
		try { var u = new URL(href, location.href); if (u.origin === location.origin) { path = norm(u.pathname); } } catch (e) {}
		var hit = null;
		// A form limited to this page ("Only on these pages") wins over the site-wide ones.
		var here = norm(location.pathname);
		var onPage = function (id) { return (forms[id].display || {}).pages ? 1 : 0; };
		Object.keys(forms).sort(function (x, y) { return onPage(y) - onPage(x); }).forEach(function (id) {
			var d = forms[id].display || {};
			if (hit || d.mode === 'inline') { return; }
			if (d.pages && d.pages.split(',').map(function (s) { return norm(s.trim()); }).indexOf(here) < 0) { return; }
			var texts = (d.texts || '').split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
			var paths = (d.paths || '').split(',').map(function (s) { return norm(s.trim()); }).filter(function (s) { return s !== '/' || (d.paths || '').trim() === '/'; });
			if (!texts.length && !paths.length) { return; }
			var tOk = !texts.length || texts.some(function (t) { return label.indexOf(t) > -1; });
			var pOk = !paths.length || (path && paths.indexOf(path) > -1);
			if (tOk && pOk) { hit = id; }
		});
		return hit;
	}

	document.addEventListener('click', function (e) {
		if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) { return; }
		var a = e.target.closest && e.target.closest('a[href], [data-tf-form]');
		if (!a) { return; }
		var id = matches(a);
		if (id && open(id, a)) { e.preventDefault(); }
	});

	/* ------------------------------------------------------------------ start */

	function scan() {
		Array.prototype.forEach.call(document.querySelectorAll('script.tf-form-data'), function (s) {
			try { var d = JSON.parse(s.textContent); forms[d.id] = d; } catch (e) {}
		});
		Array.prototype.forEach.call(document.querySelectorAll('[data-tf-inline]'), function (box) {
			if (box.dataset.tfReady) { return; }
			var d = forms[box.getAttribute('data-tf-inline')];
			if (!d) { return; }
			box.dataset.tfReady = '1';
			var ctl = build(d, box, false, null);
			// Counted as opened when it scrolls into view.
			if ('IntersectionObserver' in window) {
				var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); ctl.opened(); } }, { threshold: 0.35 });
				io.observe(box);
			} else { ctl.opened(); }
		});
		var m = location.hash.match(/^#tf-form-(\d+)$/);
		if (m && forms[m[1]]) { open(m[1]); }
	}

	window.TFForms = {
		/** The builder's preview: draw a definition in a popup (nothing is sent). */
		preview: function (def) {
			if (live[def.id]) { live[def.id].dlg.remove(); delete live[def.id]; }
			forms[def.id] = def;
			open(def.id);
		},
		open: open
	};

	if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', scan); } else { scan(); }
})();
