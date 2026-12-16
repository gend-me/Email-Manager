/**
 * Talk Flows › Forms builder (2026-12-16): steps, fields, how the form opens, its look, and what happens after
 * sending. The state lives in #tf-form-json (saved with the post; TF_Forms::save cleans every value).
 */
(function () {
	'use strict';
	var box = document.getElementById('tf-builder');
	var store = document.getElementById('tf-form-json');
	if (!box || !store) { return; }
	var S;
	try { S = JSON.parse(store.value); } catch (e) { S = {}; }
	S.steps = S.steps || [];
	S.display = S.display || { mode: 'popup' };
	S.look = S.look || { theme: 'light' };
	S.done = S.done || {};
	S.notify = S.notify || {};
	S.intro = S.intro || {};
	var formId = box.getAttribute('data-form-id');
	var open = {};   // field ids shown expanded
	var tab = 'steps';

	var TYPES = [
		['choice', 'Choice cards (pick one)'],
		['multi', 'Choice cards (pick several)'],
		['text', 'Short text'],
		['email', 'Email'],
		['tel', 'Phone'],
		['textarea', 'Message'],
		['select', 'Drop-down'],
		['date', 'Date'],
		['number', 'Number'],
		['consent', 'Tick box (consent)']
	];
	var TYPE_NAME = {};
	TYPES.forEach(function (t) { TYPE_NAME[t[0]] = t[1]; });
	var HAS_OPTS = { choice: 1, multi: 1, select: 1 };

	function el(tag, cls, text) {
		var n = document.createElement(tag);
		if (cls) { n.className = cls; }
		if (text !== undefined && text !== null) { n.textContent = text; }
		return n;
	}
	function save() { store.value = JSON.stringify(S); }
	function uid(base) {
		var used = {};
		S.steps.forEach(function (s) { s.fields.forEach(function (f) { used[f.id] = 1; }); });
		var b = String(base || 'field').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'field';
		var id = b, i = 2;
		while (used[id]) { id = b + '_' + i++; }
		return id;
	}
	function input(label, value, onInput, opts) {
		opts = opts || {};
		var w = el('label', 'tfb-in' + (opts.cls ? ' ' + opts.cls : ''));
		w.appendChild(el('span', 'tfb-in__l', label));
		var i = el(opts.area ? 'textarea' : 'input');
		if (!opts.area) { i.type = opts.type || 'text'; }
		if (opts.area) { i.rows = opts.rows || 2; }
		i.value = value || '';
		if (opts.ph) { i.placeholder = opts.ph; }
		i.addEventListener('input', function () { onInput(i.value); save(); });
		w.appendChild(i);
		if (opts.hint) { w.appendChild(el('span', 'tfb-in__h', opts.hint)); }
		return w;
	}
	function toggle(label, on, onChange) {
		var w = el('label', 'tfb-tg');
		var c = el('input');
		c.type = 'checkbox';
		c.checked = !!on;
		c.addEventListener('change', function () { onChange(c.checked); save(); });
		w.append(c, el('span', '', label));
		return w;
	}
	function btn(text, cls, fn, aria) {
		var b = el('button', 'tfb-btn ' + (cls || ''), text);
		b.type = 'button';
		if (aria) { b.setAttribute('aria-label', aria); }
		b.addEventListener('click', fn);
		return b;
	}
	function move(arr, i, d) {
		var j = i + d;
		if (j < 0 || j >= arr.length) { return; }
		var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
	}

	/* ------------------------------------------------------------------ answer pictures and icons */

	var mediaOpen = {};
	var ICONS = (window.tfFormsCfg && window.tfFormsCfg.icons) || {};
	function svgIcon(markup) {
		var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		s.setAttribute('viewBox', '0 0 24 24');
		s.setAttribute('aria-hidden', 'true');
		s.innerHTML = markup; // the fixed icon set from TF_Forms::icons()
		return s;
	}
	function clearMedia(o) { delete o.img; delete o.src; delete o.srcset; delete o.icon; delete o.svg; }
	function mediaPanel(o, mkey) {
		var p = el('div', 'tfb-omp');
		var row = el('div', 'tfb-omp__row');
		row.appendChild(el('span', 'tfb-in__l', 'Picture'));
		row.appendChild(btn(o.src ? 'Change photo…' : 'Choose a photo…', '', function () {
			if (!window.wp || !wp.media) { return; }
			var fr = wp.media({ title: 'Choose a photo for this answer', library: { type: 'image' }, multiple: false, button: { text: 'Use this photo' } });
			fr.on('select', function () {
				var a = fr.state().get('selection').first().toJSON();
				clearMedia(o);
				o.img = a.id;
				o.src = ((a.sizes && (a.sizes.medium || a.sizes.thumbnail)) || a).url;
				save();
				render();
			});
			fr.open();
		}));
		if (o.src || o.svg) { row.appendChild(btn('Remove', 'tfb-btn--danger', function () { clearMedia(o); save(); render(); })); }
		p.appendChild(row);
		p.appendChild(el('span', 'tfb-in__l', 'Or an icon'));
		var grid = el('div', 'tfb-omp__icons');
		Object.keys(ICONS).forEach(function (name) {
			var b = el('button', 'tfb-oicon');
			b.type = 'button';
			b.title = name;
			b.setAttribute('aria-label', 'Icon: ' + name);
			b.setAttribute('aria-pressed', o.icon === name ? 'true' : 'false');
			b.appendChild(svgIcon(ICONS[name]));
			b.addEventListener('click', function () { clearMedia(o); o.icon = name; o.svg = ICONS[name]; save(); render(); });
			grid.appendChild(b);
		});
		p.appendChild(grid);
		p.appendChild(input('Pre-pick this answer when the link that opens the form says (optional)', o.match, function (v) { o.match = v; }, { ph: 'e.g. kitchen, bath', hint: 'Separate with commas. Works on the first step.' }));
		p.appendChild(btn('Done', 'tfb-btn--link', function () { mediaOpen[mkey] = false; render(); }));
		return p;
	}

	/* ------------------------------------------------------------------ render */

	function render() {
		var scrollY = window.scrollY;
		box.textContent = '';
		var top = el('div', 'tfb-top');
		var tabs = el('div', 'tfb-tabs');
		tabs.setAttribute('role', 'tablist');
		[['steps', 'Steps and questions'], ['open', 'How it opens and looks'], ['after', 'After sending']].forEach(function (t) {
			var b = el('button', 'tfb-tab', t[1]);
			b.type = 'button';
			b.setAttribute('role', 'tab');
			b.setAttribute('aria-selected', String(tab === t[0]));
			b.addEventListener('click', function () { tab = t[0]; render(); });
			tabs.appendChild(b);
		});
		var pv = btn('Preview', 'tfb-btn--primary', function () {
			if (!window.TFForms) { return; }
			window.TFForms.preview({ id: 'preview-' + formId, title: (document.getElementById('title') || {}).value || 'Form', eyebrow: S.intro.eyebrow, steps: JSON.parse(JSON.stringify(S.steps)), display: S.display, look: S.look, submit: S.submit, done: S.done });
		});
		top.append(tabs, pv);
		box.appendChild(top);
		if (tab === 'steps') { renderSteps(); } else if (tab === 'open') { renderOpen(); } else { renderAfter(); }
		save();
		window.scrollTo(0, scrollY);
	}

	function renderSteps() {
		var list = el('ol', 'tfb-steps');
		S.steps.forEach(function (s, si) {
			var li = el('li', 'tfb-step');
			var head = el('div', 'tfb-step__head');
			head.appendChild(el('span', 'tfb-step__n', String(si + 1)));
			var t = el('input', 'tfb-step__title');
			t.value = s.title || '';
			t.placeholder = 'Step title, e.g. What can we help with?';
			t.setAttribute('aria-label', 'Step ' + (si + 1) + ' title');
			t.addEventListener('input', function () { s.title = t.value; save(); });
			head.appendChild(t);
			var acts = el('div', 'tfb-acts');
			acts.append(
				btn('↑', '', function () { move(S.steps, si, -1); render(); }, 'Move step up'),
				btn('↓', '', function () { move(S.steps, si, 1); render(); }, 'Move step down'),
				btn('Remove', 'tfb-btn--danger', function () {
					if (S.steps.length < 2) { alert('A form needs at least one step.'); return; }
					if (confirm('Remove this step and its questions?')) { S.steps.splice(si, 1); render(); }
				})
			);
			head.appendChild(acts);
			li.appendChild(head);
			var meta = el('div', 'tfb-step__meta');
			meta.append(
				input('Short name (progress bar)', s.short, function (v) { s.short = v; }, { ph: 'e.g. Project' }),
				input('Intro line (optional)', s.lead, function (v) { s.lead = v; }, { area: 1, ph: 'One friendly sentence about this step' })
			);
			li.appendChild(meta);
			var fl = el('ul', 'tfb-fields');
			s.fields.forEach(function (f, fi) { fl.appendChild(fieldRow(s, si, f, fi)); });
			li.appendChild(fl);
			li.appendChild(addField(s));
			list.appendChild(li);
		});
		box.appendChild(list);
		box.appendChild(btn('+ Add a step', 'tfb-btn--add', function () {
			S.steps.push({ title: '', short: '', lead: '', fields: [{ id: uid('question'), type: 'text', label: 'New question', required: true, options: [] }] });
			render();
		}));
		var tip = el('p', 'tfb-tip', 'Tip: a step with one choice question moves on by itself when someone picks an answer. Keep each step short: people finish more often.');
		box.appendChild(tip);
	}

	function addField(s) {
		var w = el('div', 'tfb-add');
		var sel = el('select');
		sel.setAttribute('aria-label', 'Question type to add');
		var o0 = el('option', '', '+ Add a question…');
		o0.value = '';
		sel.appendChild(o0);
		TYPES.forEach(function (t) { var o = el('option', '', t[1]); o.value = t[0]; sel.appendChild(o); });
		sel.addEventListener('change', function () {
			if (!sel.value) { return; }
			var f = { id: uid(sel.value), type: sel.value, label: '', required: true, options: HAS_OPTS[sel.value] ? [{ label: 'Option one' }, { label: 'Option two' }] : [] };
			if (sel.value === 'consent') { f.label = 'I agree to be contacted about my request.'; }
			s.fields.push(f);
			open[f.id] = 1;
			render();
		});
		w.appendChild(sel);
		return w;
	}

	function fieldRow(s, si, f, fi) {
		var li = el('li', 'tfb-field' + (open[f.id] ? ' is-open' : ''));
		var row = el('div', 'tfb-field__row');
		var sum = el('button', 'tfb-field__sum');
		sum.type = 'button';
		sum.setAttribute('aria-expanded', String(!!open[f.id]));
		sum.append(el('span', 'tfb-field__type', TYPE_NAME[f.type] || f.type), el('strong', '', f.label || '(no question yet)'));
		if (f.required) { sum.appendChild(el('span', 'tfb-pill', 'required')); }
		sum.addEventListener('click', function () { open[f.id] = !open[f.id]; render(); });
		var acts = el('div', 'tfb-acts');
		acts.append(
			btn('↑', '', function () { move(s.fields, fi, -1); render(); }, 'Move question up'),
			btn('↓', '', function () { move(s.fields, fi, 1); render(); }, 'Move question down'),
			btn('Copy', '', function () { var c = JSON.parse(JSON.stringify(f)); c.id = uid(f.id); s.fields.splice(fi + 1, 0, c); open[c.id] = 1; render(); }),
			btn('Remove', 'tfb-btn--danger', function () {
				if (s.fields.length < 2) { alert('Each step needs at least one question. Remove the step instead.'); return; }
				s.fields.splice(fi, 1); render();
			})
		);
		row.append(sum, acts);
		li.appendChild(row);
		if (!open[f.id]) { return li; }
		var ed = el('div', 'tfb-field__ed');
		var typeW = el('label', 'tfb-in');
		typeW.appendChild(el('span', 'tfb-in__l', 'Type'));
		var ts = el('select');
		TYPES.forEach(function (t) { var o = el('option', '', t[1]); o.value = t[0]; o.selected = t[0] === f.type; ts.appendChild(o); });
		ts.addEventListener('change', function () {
			f.type = ts.value;
			if (HAS_OPTS[f.type] && !(f.options || []).length) { f.options = [{ label: 'Option one' }, { label: 'Option two' }]; }
			render();
		});
		typeW.appendChild(ts);
		ed.append(
			input(f.type === 'consent' ? 'Text next to the tick box' : 'Question', f.label, function (v) { f.label = v; li.querySelector('.tfb-field__sum strong').textContent = v || '(no question yet)'; }, { cls: 'is-wide' }),
			typeW,
			input('Help text (optional)', f.help, function (v) { f.help = v; }, { ph: 'Shown under the question' })
		);
		if (!HAS_OPTS[f.type] && f.type !== 'consent') {
			ed.appendChild(input('Placeholder (optional)', f.placeholder, function (v) { f.placeholder = v; }, { ph: 'Example answer shown in grey' }));
		}
		var tg = el('div', 'tfb-tgs');
		tg.appendChild(toggle(f.type === 'consent' ? 'Must be ticked' : 'Required', f.required, function (v) { f.required = v; render(); }));
		if (/^(text|email|tel|date|number|select)$/.test(f.type)) { tg.appendChild(toggle('Half width (pairs with the next one)', f.half, function (v) { f.half = v; })); }
		var stepSel = el('select');
		stepSel.setAttribute('aria-label', 'Move this question to another step');
		S.steps.forEach(function (x, xi) { var o = el('option', '', 'In step ' + (xi + 1)); o.value = xi; o.selected = xi === si; stepSel.appendChild(o); });
		stepSel.addEventListener('change', function () {
			var to = +stepSel.value;
			if (to === si) { return; }
			if (s.fields.length < 2) { alert('Each step needs at least one question.'); stepSel.value = si; return; }
			s.fields.splice(fi, 1);
			S.steps[to].fields.push(f);
			render();
		});
		tg.appendChild(stepSel);
		ed.appendChild(tg);
		if (HAS_OPTS[f.type]) {
			var ol = el('div', 'tfb-opts');
			ol.appendChild(el('span', 'tfb-in__l', 'Answers people can pick'));
			(f.options || []).forEach(function (o, oi) {
				var r = el('div', 'tfb-opt');
				var mkey = f.id + ':' + oi;
				if (f.type !== 'select') {
					var mb = el('button', 'tfb-omedia' + (o.src ? ' has-photo' : o.svg ? ' has-icon' : ''));
					mb.type = 'button';
					mb.title = 'Picture or icon';
					mb.setAttribute('aria-label', 'Picture or icon for answer ' + (oi + 1));
					mb.setAttribute('aria-expanded', mediaOpen[mkey] ? 'true' : 'false');
					if (o.src) { var ti = el('img'); ti.src = o.src; ti.alt = ''; mb.appendChild(ti); }
					else if (o.svg) { mb.appendChild(svgIcon(o.svg)); }
					else { mb.appendChild(el('span', '', '+')); }
					mb.addEventListener('click', function () { mediaOpen[mkey] = !mediaOpen[mkey]; render(); });
					r.appendChild(mb);
				}
				var a = el('input');
				a.value = o.label || '';
				a.placeholder = 'Answer';
				a.setAttribute('aria-label', 'Answer ' + (oi + 1));
				a.addEventListener('input', function () { o.label = a.value; save(); });
				r.appendChild(a);
				if (f.type !== 'select') {
					var d = el('input');
					d.value = o.desc || '';
					d.placeholder = 'Short description (optional)';
					d.setAttribute('aria-label', 'Answer ' + (oi + 1) + ' description');
					d.addEventListener('input', function () { o.desc = d.value; save(); });
					r.appendChild(d);
				}
				r.append(
					btn('↑', '', function () { move(f.options, oi, -1); render(); }, 'Move answer up'),
					btn('×', 'tfb-btn--danger', function () { if (f.options.length < 2) { return; } f.options.splice(oi, 1); render(); }, 'Remove answer')
				);
				ol.appendChild(r);
				if (f.type !== 'select' && mediaOpen[mkey]) { ol.appendChild(mediaPanel(o, mkey)); }
			});
			ol.appendChild(btn('+ Add an answer', 'tfb-btn--link', function () { f.options.push({ label: '' }); render(); }));
			ed.appendChild(ol);
		}
		li.appendChild(ed);
		return li;
	}

	function renderOpen() {
		var p = el('div', 'tfb-panel');
		var modeW = el('fieldset', 'tfb-radios');
		modeW.appendChild(el('legend', '', 'Where it shows'));
		[['popup', 'Popup', 'Opens over the page when someone clicks a matching link or button.'], ['inline', 'On a page', 'Sits in the page where you paste the shortcode.'], ['both', 'Both', 'On the page, and as a popup from links.']].forEach(function (m) {
			var l = el('label', 'tfb-radio');
			var r = el('input');
			r.type = 'radio'; r.name = 'tfb-mode'; r.value = m[0]; r.checked = (S.display.mode || 'popup') === m[0];
			r.addEventListener('change', function () { S.display.mode = m[0]; render(); });
			var t = el('span');
			t.append(el('strong', '', m[1]), el('span', '', m[2]));
			l.append(r, t);
			modeW.appendChild(l);
		});
		p.appendChild(modeW);
		if (S.display.mode !== 'inline') {
			var g = el('div', 'tfb-grid');
			g.append(
				input('Open from links whose text contains', S.display.texts, function (v) { S.display.texts = v; }, { ph: 'e.g. consultation, get a quote', hint: 'Separate with commas. Any matching link or button on the site opens the popup.' }),
				input('…and that point to (optional)', S.display.paths, function (v) { S.display.paths = v; }, { ph: 'e.g. /contact/', hint: 'Only links to these pages. Leave empty for any link with the words above.' }),
				input('Only on these pages (optional)', S.display.pages, function (v) { S.display.pages = v; }, { ph: 'e.g. /home-renovations/', hint: 'The popup works only on these pages, and there it comes before the site-wide forms. Leave empty for every page.', cls: 'is-wide' })
			);
			p.appendChild(g);
			p.appendChild(el('p', 'tfb-note', 'Any link to #tf-form-' + formId + ' also opens it, and visitors without JavaScript still follow the link to its page.'));
		}
		var code = el('div', 'tfb-code');
		code.appendChild(el('span', 'tfb-in__l', 'Shortcodes'));
		[box.getAttribute('data-shortcode'), '[tf_form id="' + formId + '" button="Book a consultation"]'].forEach(function (c) {
			var i = el('input');
			i.readOnly = true; i.value = c;
			i.addEventListener('focus', function () { i.select(); });
			code.appendChild(i);
		});
		code.appendChild(el('span', 'tfb-in__h', 'The first puts the form in a page. The second is a button that opens the popup.'));
		p.appendChild(code);
		var look = el('div', 'tfb-grid');
		look.append(
			input('Small heading above the form', S.intro.eyebrow, function (v) { S.intro.eyebrow = v; }, { ph: 'Defaults to the form title' }),
			input('Send button', S.submit, function (v) { S.submit = v; }, { ph: 'Send' })
		);
		p.appendChild(look);
		var colW = el('div', 'tfb-colour');
		var useSite = toggle('Use the site\'s main colour', !S.look.accent, function (v) { S.look.accent = v ? '' : (col.value || '#2563eb'); render(); });
		var col = el('input');
		col.type = 'color';
		col.value = S.look.accent || '#2563eb';
		col.disabled = !S.look.accent;
		col.setAttribute('aria-label', 'Form colour');
		col.addEventListener('input', function () { S.look.accent = col.value; save(); });
		colW.append(useSite, col);
		var theme = el('label', 'tfb-in');
		theme.appendChild(el('span', 'tfb-in__l', 'Background'));
		var th = el('select');
		[['light', 'Light'], ['dark', 'Dark']].forEach(function (o) { var x = el('option', '', o[1]); x.value = o[0]; x.selected = (S.look.theme || 'light') === o[0]; th.appendChild(x); });
		th.addEventListener('change', function () { S.look.theme = th.value; save(); });
		theme.appendChild(th);
		var lg = el('div', 'tfb-grid');
		lg.append(colW, theme);
		p.appendChild(lg);
		box.appendChild(p);
	}

	function renderAfter() {
		var p = el('div', 'tfb-panel');
		p.append(
			input('Thank-you heading', S.done.title, function (v) { S.done.title = v; }, { ph: 'Thank you, {name}!', hint: '{name} is replaced with their first name.' }),
			input('Thank-you message', S.done.text, function (v) { S.done.text = v; }, { area: 1, rows: 3, ph: 'We have your details and will be in touch soon.' }),
			input('Then go to a page (optional)', S.done.url, function (v) { S.done.url = v; }, { type: 'url', ph: 'https://…' })
		);
		p.appendChild(el('h3', 'tfb-h', 'Email alerts'));
		p.append(
			input('Send each submission to', S.notify.to, function (v) { S.notify.to = v; }, { ph: 'you@example.com, team@example.com', hint: 'Separate several addresses with commas.' }),
			input('Email subject', S.notify.subject, function (v) { S.notify.subject = v; }, { ph: 'New consultation request' }),
			toggle('Also email the person a copy of what they sent', S.notify.confirm, function (v) { S.notify.confirm = v; })
		);
		p.appendChild(el('p', 'tfb-note', 'Every submission is also kept under Talk Flows › Forms › Submissions.'));
		box.appendChild(p);
	}

	render();
	// Make sure the latest state is in the form when WordPress saves.
	var postForm = document.getElementById('post');
	if (postForm) { postForm.addEventListener('submit', save); }
})();
