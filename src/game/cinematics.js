/**
 * Story cinematics: chapter card + sequential slides with typewriter-free
 * fade reveal, auto-advance, tap-to-continue and skip. Plays over the whole
 * screen (opening stories, pre-mission and post-mission scenes).
 */

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const SLIDE_BASE_MS = 3000;
const SLIDE_PER_CHAR_MS = 32;
const SLIDE_MAX_MS = 9000;

/**
 * @param {HTMLElement} root  container to mount the cinematic in (#ui-root)
 * @param {{chapter?:string,title?:string,slides:Array<{text:string,style?:string,speaker?:string}>}} spec
 * @param {{onSting?:Function, auto?:boolean}} opts
 * @returns {Promise<'done'|'skipped'>}
 */
export function playCinematic(root, spec, opts = {}) {
  return new Promise((resolve) => {
    const slides = (spec && Array.isArray(spec.slides) && spec.slides.length ? spec.slides : [{ text: '' }]).slice();
    const el = document.createElement('div');
    el.className = 'cinematic';
    el.setAttribute('role', 'dialog');
    el.setAttribute('data-cinematic', spec?.title || 'cinematic');
    el.innerHTML = `
      <div class="cine-bg"></div>
      <div class="cine-scanline"></div>
      <div class="cine-chapter">
        <div class="kicker">${esc(spec?.chapter || '')}</div>
        <h2>${esc(spec?.title || '')}</h2>
      </div>
      <div class="cine-text-wrap"><div class="cine-line"></div></div>
      <div class="cine-hint">TAP TO CONTINUE</div>
      <button class="cine-skip" type="button" data-cine-skip>SKIP ▸</button>
      <div class="cine-progress"><i></i></div>
      <div class="cine-bars"></div>
    `;
    root.appendChild(el);

    const lineEl = el.querySelector('.cine-line');
    const progEl = el.querySelector('.cine-progress i');
    const skipBtn = el.querySelector('[data-cine-skip]');

    let index = 0;
    let elapsed = 0;
    let duration = 0;
    let finished = false;
    let timer = null;

    const finish = (how) => {
      if (finished) return;
      finished = true;
      if (timer) clearInterval(timer);
      el.removeEventListener('click', onTap);
      document.removeEventListener('keydown', onKey);
      el.classList.add('fade-out');
      setTimeout(() => {
        el.remove();
        resolve(how);
      }, 220);
    };

    const showSlide = (i) => {
      const s = slides[i];
      const text = s.speaker ? `"${s.text}"` : s.text;
      lineEl.className = 'cine-line';
      lineEl.innerHTML = `${s.speaker ? `<b>${esc(s.speaker)}</b> — ` : ''}${esc(text)}`;
      // force reflow so the fade-in animation re-triggers
      void lineEl.offsetWidth;
      if (s.style) lineEl.classList.add(s.style);
      lineEl.classList.add('show');
      duration = Math.min(SLIDE_MAX_MS, SLIDE_BASE_MS + String(s.text || '').length * SLIDE_PER_CHAR_MS);
      elapsed = 0;
      if (progEl) progEl.style.width = '0%';
      if (opts.onSting) opts.onSting(i);
    };

    const next = () => {
      index += 1;
      if (index >= slides.length) {
        finish('done');
        return;
      }
      showSlide(index);
    };

    const onTap = (e) => {
      if (e && e.target && e.target.closest && e.target.closest('[data-cine-skip]')) return;
      next();
    };
    const onKey = (e) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        if (e.code === 'Escape') finish('skipped');
        else next();
      }
    };

    skipBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      finish('skipped');
    });
    el.addEventListener('click', onTap);
    document.addEventListener('keydown', onKey);

    showSlide(0);

    timer = setInterval(() => {
      elapsed += 50;
      const p = Math.min(100, (elapsed / duration) * 100);
      if (progEl) progEl.style.width = `${p.toFixed(1)}%`;
      if (opts.auto !== false && elapsed >= duration) next();
    }, 50);

    // safety: never leave the promise hanging if the tab was backgrounded
    el.dataset.ready = '1';
  });
}
