/**
 * Unified input: virtual grey joystick (touch), camera swipe/drag (touch + mouse),
 * action buttons (jump / interact / attack / inventory) and desktop keyboard fallback.
 */

export class InputController {
  constructor(canvas) {
    this.canvas = canvas;
    this.enabled = false;

    // normalized movement (-1..1)
    this.move = { x: 0, y: 0 };
    // accumulated look delta in pixels (consumed by the camera each frame)
    this.lookDelta = { x: 0, y: 0 };
    // one-shot actions
    this.actions = { jump: false, interact: false, attack: false, inventory: false, pause: false };

    this.keys = new Set();

    this.joyPointerId = null;
    this.joyOrigin = { x: 0, y: 0 };
    this.joyRadius = 44;
    this.joyEl = null;
    this.knobEl = null;

    this.lookPointerId = null;
    this.lastLookX = 0;
    this.lastLookY = 0;

    this._onKeyDown = (e) => this.handleKey(e, true);
    this._onKeyUp = (e) => this.handleKey(e, false);

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);

    this.bindCanvasLook();
  }

  /* ------------------------------------------------------------ joystick */

  bindJoystick(baseEl, knobEl) {
    this.joyEl = baseEl;
    this.knobEl = knobEl;
    const opts = { passive: false };

    baseEl.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.joyPointerId !== null) return;
        this.joyPointerId = e.pointerId;
        try {
          baseEl.setPointerCapture(e.pointerId);
        } catch (_) {}
        const rect = baseEl.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        this.joyOrigin.x = cx;
        this.joyOrigin.y = cy;
        this.joyRadius = rect.width * 0.36;
        this.updateJoystick(e.clientX, e.clientY);
      },
      opts
    );

    const moveHandler = (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      this.updateJoystick(e.clientX, e.clientY);
    };
    baseEl.addEventListener('pointermove', moveHandler, opts);
    const endHandler = (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      this.releaseJoystick();
    };
    baseEl.addEventListener('pointerup', endHandler, opts);
    baseEl.addEventListener('pointercancel', endHandler, opts);
    baseEl.addEventListener('lostpointercapture', endHandler, opts);
  }

  updateJoystick(clientX, clientY) {
    let dx = clientX - this.joyOrigin.x;
    let dy = clientY - this.joyOrigin.y;
    const len = Math.hypot(dx, dy);
    const r = this.joyRadius;
    if (len > r) {
      dx = (dx / len) * r;
      dy = (dy / len) * r;
    }
    if (this.knobEl) {
      this.knobEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    }
    const nx = dx / r;
    const ny = dy / r;
    // dead zone to avoid drift
    const mag = Math.hypot(nx, ny);
    if (mag < 0.12) {
      this.move.x = 0;
      this.move.y = 0;
    } else {
      this.move.x = nx;
      this.move.y = ny;
    }
  }

  releaseJoystick() {
    this.joyPointerId = null;
    this.move.x = 0;
    this.move.y = 0;
    if (this.knobEl) this.knobEl.style.transform = 'translate(0px, 0px)';
  }

  /* ------------------------------------------------------------ camera look */

  bindCanvasLook() {
    const c = this.canvas;
    c.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.enabled) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (this.lookPointerId !== null) return;
        this.lookPointerId = e.pointerId;
        this.lastLookX = e.clientX;
        this.lastLookY = e.clientY;
        try {
          c.setPointerCapture(e.pointerId);
        } catch (_) {}
      },
      { passive: true }
    );
    c.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== this.lookPointerId) return;
        const dx = e.clientX - this.lastLookX;
        const dy = e.clientY - this.lastLookY;
        this.lastLookX = e.clientX;
        this.lastLookY = e.clientY;
        this.lookDelta.x += dx;
        this.lookDelta.y += dy;
      },
      { passive: true }
    );
    const end = (e) => {
      if (e.pointerId === this.lookPointerId) this.lookPointerId = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('lostpointercapture', end);
    // Prevent context menu on long-press (Android)
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /* ------------------------------------------------------------ keyboard */

  handleKey(e, down) {
    const code = e.code;
    if (down) this.keys.add(code);
    else this.keys.delete(code);
    if (!this.enabled || !down) return;

    const press = (name) => {
      this.actions[name] = true;
    };
    switch (code) {
      case 'Space':
        press('jump');
        e.preventDefault();
        break;
      case 'KeyE':
      case 'Enter':
        press('interact');
        break;
      case 'KeyF':
      case 'KeyJ':
        press('attack');
        break;
      case 'KeyI':
      case 'Tab':
        press('inventory');
        e.preventDefault();
        break;
      case 'Escape':
        press('pause');
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------------ api */

  press(action) {
    this.actions[action] = true;
  }

  consume(action) {
    const v = this.actions[action];
    this.actions[action] = false;
    return v;
  }

  consumeLook() {
    const d = { x: this.lookDelta.x, y: this.lookDelta.y };
    this.lookDelta.x = 0;
    this.lookDelta.y = 0;
    return d;
  }

  /** Combined movement vector: joystick + keyboard. x = strafe, y = forward(+)/back(-). */
  getMoveVector() {
    let x = this.move.x;
    let y = -this.move.y; // joystick up => forward
    const k = this.keys;
    let kx = 0;
    let ky = 0;
    if (k.has('KeyA') || k.has('ArrowLeft')) kx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) kx += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) ky += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) ky -= 1;
    if (kx || ky) {
      const l = Math.hypot(kx, ky) || 1;
      x = kx / l;
      y = ky / l;
    }
    const mag = Math.hypot(x, y);
    if (mag > 1) {
      x /= mag;
      y /= mag;
    }
    return { x, y };
  }

  setEnabled(v) {
    this.enabled = v;
    if (!v) {
      this.releaseJoystick();
      this.lookPointerId = null;
      this.lookDelta.x = 0;
      this.lookDelta.y = 0;
      this.keys.clear();
      for (const k of Object.keys(this.actions)) this.actions[k] = false;
    }
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
  }
}
