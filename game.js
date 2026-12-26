(function () {
  var LEVELS = {
    easy: {
      label: 'EASY',
      color: '#27ae60',
      duration: 45,
      hp: 7,
      bombChance: 0.12,
      bombPenalty: 3,
      minSize: 0.55,
      maxSize: 1.1,
      sizeShrink: 0.25,
      lifeStart: 3600,
      lifeMin: 2000,
      lifeDecay: 25,
      spawnStart: 1100,
      spawnMin: 500,
      spawnAccel: 10
    },
    medium: {
      label: 'MEDIUM',
      color: '#f39c12',
      duration: 40,
      hp: 5,
      bombChance: 0.2,
      bombPenalty: 5,
      minSize: 0.4,
      maxSize: 1.0,
      sizeShrink: 0.4,
      lifeStart: 3000,
      lifeMin: 1500,
      lifeDecay: 35,
      spawnStart: 900,
      spawnMin: 350,
      spawnAccel: 14
    },
    hard: {
      label: 'HARD',
      color: '#c0392b',
      duration: 40,
      hp: 3,
      bombChance: 0.3,
      bombPenalty: 8,
      minSize: 0.32,
      maxSize: 0.85,
      sizeShrink: 0.42,
      lifeStart: 2300,
      lifeMin: 1100,
      lifeDecay: 35,
      spawnStart: 700,
      spawnMin: 260,
      spawnAccel: 16
    }
  };

  var SHAPES = ['a-box', 'a-sphere', 'a-cylinder'];
  var COLORS = ['#c0392b', '#d4ac0d', '#27ae60', '#2980b9', '#8e44ad'];

  var currentLevel = 'medium';
  var cfg = LEVELS[currentLevel];
  var score = 0, timeLeft = cfg.duration, hp = cfg.hp, streak = 0;
  var best = 0, playing = false, paused = false;
  var spawnTimer = null, clockTimer = null, audioCtx = null;
  var camera, btn, btnLabel, levelGroup, flash, barEntity, barFill, sceneEl, castleEl, ui = {};
  var levelBtns = {};
  var debrisGroup = null, debrisRaf = null;

  function loadBest(levelKey) {
    try {
      var val = localStorage.getItem('castleSiegeBest_' + levelKey);
      if (val !== null) return parseInt(val, 10) || 0;
      if (levelKey === 'medium') return parseInt(localStorage.getItem('castleSiegeBest'), 10) || 0;
    } catch (e) {}
    return 0;
  }

  function saveBest(levelKey, val) {
    try {
      localStorage.setItem('castleSiegeBest_' + levelKey, String(val));
    } catch (e) {}
  }

  best = loadBest(currentLevel);

  function rand(min, max) { return Math.random() * (max - min) + min; }
  function multiplier() { return Math.min(5, 1 + Math.floor(streak / 3)); }
  function remove(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }

  function beep(freq, dur, type) {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      var o = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      var now = audioCtx.currentTime;
      o.type = type || 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.15, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start(now);
      o.stop(now + dur);
    } catch (e) {}
  }

  function boomSound() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      var now = audioCtx.currentTime;
      var dur = 1.25;

      // Filtered white-noise blast
      var bufferSize = Math.floor(audioCtx.sampleRate * dur);
      var buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      var data = buffer.getChannelData(0);
      for (var i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 1.4);
      }
      var noise = audioCtx.createBufferSource();
      noise.buffer = buffer;

      var filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(950, now);
      filter.frequency.exponentialRampToValueAtTime(55, now + dur);

      var nGain = audioCtx.createGain();
      nGain.gain.setValueAtTime(0.45, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(audioCtx.destination);
      noise.start(now);

      // Sub-bass impact drop
      var sub = audioCtx.createOscillator();
      var sGain = audioCtx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(110, now);
      sub.frequency.exponentialRampToValueAtTime(26, now + 0.9);
      sGain.gain.setValueAtTime(0.5, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      sub.connect(sGain);
      sGain.connect(audioCtx.destination);
      sub.start(now);
      sub.stop(now + 0.9);
    } catch (e) {}
  }

  function updateHud() {
    if (ui.level) ui.level.textContent = cfg.label;
    ui.score.textContent = score;
    ui.time.textContent = timeLeft;
    ui.combo.textContent = 'x' + multiplier();
    ui.best.textContent = best;
    var hearts = '';
    for (var i = 0; i < cfg.hp; i++) hearts += i < hp ? '\u2665' : '\u2662';
    ui.hp.textContent = hearts;
    ui.timeBox.classList.toggle('danger', timeLeft <= 10);
    ui.hpBox.classList.toggle('danger', hp <= Math.min(2, cfg.hp - 1));
  }

  function showMessage(text) {
    ui.message.textContent = text;
    ui.message.classList.remove('hidden');
  }

  function hideMessage() {
    ui.message.classList.add('hidden');
  }

  function updateBar() {
    var w = Math.max(6 * hp / cfg.hp, 0.001);
    barFill.setAttribute('width', w);
    barFill.setAttribute('position', (-3 + w / 2) + ' 0 0.01');
    barFill.setAttribute('color', hp <= Math.min(2, cfg.hp - 1) ? '#e74c3c' : '#2ecc71');
  }

  function popText(el, value, color) {
    var p = el.getAttribute('position');
    var t = document.createElement('a-text');
    t.setAttribute('value', value);
    t.setAttribute('color', color);
    t.setAttribute('align', 'center');
    t.setAttribute('width', 5);
    t.setAttribute('position', p.x + ' ' + p.y + ' ' + p.z);
    t.setAttribute('animation', 'property: position; to: ' + p.x + ' ' + (p.y + 1.2) + ' ' + p.z + '; dur: 700');
    sceneEl.appendChild(t);
    setTimeout(function () { remove(t); }, 700);
  }

  function flashScreen(colorHex, startOpacity, durMs) {
    flash.setAttribute('material', 'color: ' + (colorHex || '#ff0000') + '; shader: flat; transparent: true; opacity: 0');
    flash.removeAttribute('animation__flash');
    flash.setAttribute('animation__flash',
      'property: material.opacity; from: ' + (startOpacity || 0.55) + '; to: 0; dur: ' + (durMs || 350));
  }

  function shakeCastle() {
    if (!castleEl) return;
    castleEl.removeAttribute('animation__shake');
    castleEl.setAttribute('position', '0 0 -16');
    castleEl.setAttribute('animation__shake',
      'property: position; from: -0.28 0 -16; to: 0.28 0 -16; dir: alternate; loop: 5; dur: 45; easing: easeInOutQuad');
    setTimeout(function () {
      if (castleEl) {
        castleEl.removeAttribute('animation__shake');
        castleEl.setAttribute('position', '0 0 -16');
      }
    }, 300);
  }

  function resetCastle() {
    if (debrisRaf) {
      cancelAnimationFrame(debrisRaf);
      debrisRaf = null;
    }
    if (debrisGroup) {
      remove(debrisGroup);
      debrisGroup = null;
    }
    if (castleEl) {
      castleEl.removeAttribute('animation__shake');
      castleEl.setAttribute('position', '0 0 -16');
      castleEl.setAttribute('visible', true);
    }
    if (barEntity) {
      barEntity.setAttribute('visible', true);
    }
  }

  function explodeCastle() {
    resetCastle();
    if (castleEl) castleEl.setAttribute('visible', false);
    if (barEntity) barEntity.setAttribute('visible', false);

    boomSound();
    flashScreen('#ff9933', 0.7, 550);

    debrisGroup = document.createElement('a-entity');
    debrisGroup.setAttribute('position', '0 0 -16');
    sceneEl.appendChild(debrisGroup);

    // Explosion point light
    var blastLight = document.createElement('a-light');
    blastLight.setAttribute('type', 'point');
    blastLight.setAttribute('color', '#ff7722');
    blastLight.setAttribute('distance', '35');
    blastLight.setAttribute('position', '0 3 2');
    blastLight.setAttribute('animation', 'property: intensity; from: 6; to: 0; dur: 900; easing: easeOutQuad');
    debrisGroup.appendChild(blastLight);

    // Expanding fireball core
    var fireball = document.createElement('a-sphere');
    fireball.setAttribute('position', '0 2.6 0.5');
    fireball.setAttribute('radius', '0.8');
    fireball.setAttribute('material', 'color: #ffcc33; emissive: #ff5500; emissiveIntensity: 1.2; shader: flat; transparent: true; opacity: 0.95');
    fireball.setAttribute('animation__scale', 'property: scale; from: 1 1 1; to: 9.5 9.5 9.5; dur: 650; easing: easeOutCubic');
    fireball.setAttribute('animation__fade', 'property: material.opacity; from: 0.95; to: 0; dur: 680; easing: easeInQuad');
    debrisGroup.appendChild(fireball);

    // Ground shockwave ring
    var wave = document.createElement('a-ring');
    wave.setAttribute('position', '0 0.12 0');
    wave.setAttribute('rotation', '-90 0 0');
    wave.setAttribute('radius-inner', '0.7');
    wave.setAttribute('radius-outer', '1.3');
    wave.setAttribute('material', 'color: #ffae42; shader: flat; transparent: true; opacity: 0.85; side: double');
    wave.setAttribute('animation__scale', 'property: scale; from: 1 1 1; to: 14 14 1; dur: 750; easing: easeOutQuad');
    wave.setAttribute('animation__fade', 'property: material.opacity; from: 0.85; to: 0; dur: 750; easing: linear');
    debrisGroup.appendChild(wave);

    // Rising dark smoke plumes
    for (var s = 0; s < 10; s++) {
      var smoke = document.createElement('a-sphere');
      var sx = rand(-4.5, 4.5);
      var sy = rand(0.8, 3.5);
      var sz = rand(-1.5, 1.8);
      var sr = rand(0.9, 1.9);
      smoke.setAttribute('position', sx + ' ' + sy + ' ' + sz);
      smoke.setAttribute('radius', sr);
      smoke.setAttribute('material', 'color: #3a3a3a; roughness: 1; transparent: true; opacity: 0.7');
      smoke.setAttribute('animation__rise',
        'property: position; to: ' + (sx + rand(-1.5, 1.5)) + ' ' + (sy + rand(4.5, 8)) + ' ' + (sz + rand(-1, 2)) + '; dur: 2400; easing: easeOutQuad');
      smoke.setAttribute('animation__grow', 'property: scale; from: 0.6 0.6 0.6; to: 2.2 2.2 2.2; dur: 2400; easing: easeOutQuad');
      smoke.setAttribute('animation__fade', 'property: material.opacity; from: 0.7; to: 0; dur: 2400; easing: easeInQuad');
      debrisGroup.appendChild(smoke);
    }

    // Build 38 shattering castle chunks matching wall, towers, roofs, and door
    var specs = [];
    var i;
    // Main brick wall chunks
    for (i = 0; i < 16; i++) {
      specs.push({
        tag: 'a-box',
        x: rand(-3.6, 3.6), y: rand(0.5, 3.8), z: rand(-1.1, 1.1),
        w: rand(0.6, 1.35), h: rand(0.45, 0.95), d: rand(0.5, 1.1),
        mat: 'src: #brick-tex; repeat: 1 1; color: #b8b8b8; roughness: 0.9; metalness: 0.05'
      });
    }
    // Left and right tower brick chunks
    for (i = 0; i < 12; i++) {
      var side = i < 6 ? -4.5 : 4.5;
      specs.push({
        tag: 'a-box',
        x: side + rand(-0.6, 0.6), y: rand(0.6, 5.7), z: rand(-0.6, 0.6),
        w: rand(0.55, 1.05), h: rand(0.55, 1.15), d: rand(0.55, 1.05),
        mat: 'src: #brick-tex; repeat: 1 1; color: #a0a0a0; roughness: 0.9; metalness: 0.05'
      });
    }
    // Red cone roof shards
    for (i = 0; i < 6; i++) {
      var rSide = i < 3 ? -4.5 : 4.5;
      specs.push({
        tag: 'a-cone',
        x: rSide + rand(-0.5, 0.5), y: rand(6.2, 7.6), z: rand(-0.5, 0.5),
        r: rand(0.4, 0.75), h: rand(0.7, 1.25),
        mat: 'color: #8f2d24; roughness: 0.6; metalness: 0.1'
      });
    }
    // Metal/wood door splinters
    for (i = 0; i < 4; i++) {
      specs.push({
        tag: 'a-box',
        x: rand(-0.6, 0.6), y: rand(0.4, 1.7), z: 1.55,
        w: rand(0.4, 0.75), h: rand(0.45, 0.85), d: 0.18,
        mat: 'src: #metal-tex; repeat: 1 1; color: #5d4037; roughness: 0.8; metalness: 0.2'
      });
    }

    var pieces = [];
    specs.forEach(function (sp) {
      var chunk = document.createElement(sp.tag);
      if (sp.tag === 'a-box') {
        chunk.setAttribute('width', sp.w);
        chunk.setAttribute('height', sp.h);
        chunk.setAttribute('depth', sp.d);
      } else {
        chunk.setAttribute('radius-bottom', sp.r);
        chunk.setAttribute('height', sp.h);
      }
      chunk.setAttribute('material', sp.mat);
      chunk.setAttribute('shadow', 'cast: true; receive: true');
      chunk.setAttribute('position', sp.x + ' ' + sp.y + ' ' + sp.z);
      debrisGroup.appendChild(chunk);

      // Blast velocity outward from center (0, 1.5, -0.5)
      var dx = sp.x + rand(-0.6, 0.6);
      var dz = (sp.z + 0.5) + rand(-0.5, 1.4);
      var horizDist = Math.sqrt(dx * dx + dz * dz) || 1;
      var speed = rand(4.5, 11.5);

      pieces.push({
        el: chunk,
        x: sp.x,
        y: sp.y,
        z: sp.z,
        vx: (dx / horizDist) * speed + rand(-1.8, 1.8),
        vy: rand(5.5, 13.5) + sp.y * 0.45,
        vz: (dz / horizDist) * speed + rand(1.0, 5.5),
        rx: rand(0, 6.28),
        ry: rand(0, 6.28),
        rz: rand(0, 6.28),
        vrx: rand(-8, 8),
        vry: rand(-8, 8),
        vrz: rand(-8, 8),
        halfH: (sp.h || 0.6) * 0.45
      });
    });

    var lastTime = performance.now();
    var elapsedTotal = 0;

    function stepDebris(now) {
      var dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsedTotal += dt;

      var activeMoving = false;
      for (var j = 0; j < pieces.length; j++) {
        var p = pieces[j];
        p.vy -= 22 * dt; // gravity
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        if (p.y < p.halfH) {
          p.y = p.halfH;
          p.vy = -p.vy * 0.32;
          p.vx *= 0.72;
          p.vz *= 0.72;
          p.vrx *= 0.65;
          p.vry *= 0.65;
          p.vrz *= 0.65;
          if (Math.abs(p.vy) < 0.35) p.vy = 0;
        }

        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        p.rz += p.vrz * dt;

        if (p.el.object3D) {
          p.el.object3D.position.set(p.x, p.y, p.z);
          p.el.object3D.rotation.set(p.rx, p.ry, p.rz);
        }

        if (Math.abs(p.vx) > 0.08 || Math.abs(p.vz) > 0.08 || Math.abs(p.vy) > 0.08 || p.y > p.halfH + 0.02) {
          activeMoving = true;
        }
      }

      if (activeMoving && elapsedTotal < 5.5) {
        debrisRaf = requestAnimationFrame(stepDebris);
      } else {
        debrisRaf = null;
      }
    }

    debrisRaf = requestAnimationFrame(stepDebris);
  }

  function selectLevel(key) {
    if (playing) return;
    currentLevel = key;
    cfg = LEVELS[key];
    best = loadBest(key);
    timeLeft = cfg.duration;
    hp = cfg.hp;

    Object.keys(levelBtns).forEach(function (k) {
      var item = levelBtns[k];
      var active = (k === key);
      item.box.setAttribute('material',
        'color: ' + (active ? LEVELS[k].color : '#2c3e50') +
        '; emissive: ' + (active ? LEVELS[k].color : '#000000') +
        '; emissiveIntensity: ' + (active ? '0.35' : '0') +
        '; roughness: 0.4; metalness: 0.2'
      );
      item.box.setAttribute('scale', active ? '1.14 1.14 1.14' : '1 1 1');
      item.text.setAttribute('color', active ? '#ffffff' : '#bbbbbb');
    });

    updateBar();
    updateHud();
    showMessage('CASTLE SIEGE [' + cfg.label + ']\nSmash targets, avoid bombs!');
  }

  function setMenuVisible(visible, startText) {
    if (startText) btnLabel.setAttribute('value', startText);
    btn.setAttribute('visible', visible);
    btn.setAttribute('class', visible ? 'target' : '');
    levelGroup.setAttribute('visible', visible);

    Object.keys(levelBtns).forEach(function (k) {
      levelBtns[k].box.setAttribute('class', visible ? 'target' : '');
    });
  }

  function spawnTarget() {
    var elapsed = cfg.duration - timeLeft;
    var ratio = elapsed / cfg.duration;
    var isBomb = Math.random() < cfg.bombChance;
    var maxS = Math.max(cfg.minSize + 0.08, cfg.maxSize - ratio * cfg.sizeShrink);
    var size = rand(cfg.minSize, maxS);
    var life = Math.max(cfg.lifeMin, cfg.lifeStart - elapsed * cfg.lifeDecay);
    var el;

    if (isBomb) {
      el = document.createElement('a-sphere');
      el.setAttribute('material', 'color: #111111; emissive: #550000; roughness: 0.4; metalness: 0.1');
      el.setAttribute('animation', 'property: scale; from: ' + size + ' ' + size + ' ' + size +
        '; to: ' + size * 1.2 + ' ' + size * 1.2 + ' ' + size * 1.2 + '; dir: alternate; loop: true; dur: 400');
    } else {
      var shape = SHAPES[Math.floor(Math.random() * SHAPES.length)];
      var color = COLORS[Math.floor(Math.random() * COLORS.length)];
      el = document.createElement(shape);
      if (shape === 'a-box') {
        el.setAttribute('material', 'color: ' + color + '; src: #metal-tex; repeat: 1 1; roughness: 0.6; metalness: 0.1');
      } else if (shape === 'a-sphere') {
        el.setAttribute('material', 'color: ' + color + '; roughness: 0.25; metalness: 0.2');
      } else {
        el.setAttribute('material', 'color: ' + color + '; roughness: 0.4; metalness: 0.2');
      }
      el.setAttribute('animation', 'property: rotation; to: 0 360 0; loop: true; dur: 3000; easing: linear');
    }

    el.setAttribute('class', 'target');
    el.setAttribute('shadow', 'cast: true; receive: true');
    el.setAttribute('position', rand(-6, 6) + ' ' + rand(1, 4) + ' ' + rand(-10, -4));
    el.setAttribute('scale', size + ' ' + size + ' ' + size);
    el.setAttribute('rotation', '0 ' + rand(0, 360) + ' 0');

    var base = size < 0.6 ? 3 : 1;

    el.addEventListener('click', function () {
      if (!playing || el.hit) return;
      el.hit = true;
      clearTimeout(el.lifeTimer);

      if (isBomb) {
        score = Math.max(0, score - cfg.bombPenalty);
        streak = 0;
        flashScreen('#ff0000', 0.55, 350);
        beep(120, 0.35, 'sawtooth');
        popText(el, '-' + cfg.bombPenalty, '#ff4d4d');
      } else {
        streak++;
        var pts = base * multiplier();
        score += pts;
        beep(450 + streak * 40, 0.12, 'triangle');
        popText(el, '+' + pts, '#ffe066');
      }
      updateHud();

      el.removeAttribute('animation');
      el.setAttribute('animation__pop', 'property: scale; to: 0 0 0; dur: 150');
      setTimeout(function () { remove(el); }, 160);
    });

    el.lifeTimer = setTimeout(function () {
      if (el.hit) return;
      if (!isBomb && playing) {
        streak = 0;
        damageCastle();
      }
      remove(el);
    }, life);

    sceneEl.appendChild(el);
  }

  function damageCastle() {
    if (!playing || hp <= 0) return;
    hp--;
    updateBar();
    updateHud();

    if (hp <= 0) {
      explodeCastle();
      endGame('CASTLE DESTROYED!');
    } else {
      shakeCastle();
      beep(180, 0.25, 'square');
    }
  }

  function clearTargets() {
    var all = document.querySelectorAll('.target');
    for (var i = 0; i < all.length; i++) {
      if (!all[i].isMenuBtn) {
        clearTimeout(all[i].lifeTimer);
        remove(all[i]);
      }
    }
  }

  function spawnLoop() {
    if (!playing) return;
    spawnTarget();
    var elapsed = cfg.duration - timeLeft;
    var interval = Math.max(cfg.spawnMin, cfg.spawnStart - elapsed * cfg.spawnAccel);
    spawnTimer = setTimeout(spawnLoop, interval);
  }

  function endGame(message) {
    playing = false;
    paused = false;
    ui.pauseBtn.classList.add('hidden');
    ui.pauseMenu.classList.add('hidden');
    clearTimeout(spawnTimer);
    clearInterval(clockTimer);
    clearTargets();

    if (score > best) {
      best = score;
      saveBest(currentLevel, best);
    }
    updateHud();
    showMessage(message + ' [' + cfg.label + ']\nFinal Score: ' + score + '   Best: ' + best);
    setMenuVisible(true, 'PLAY AGAIN');
  }

  function startClock() {
    clockTimer = setInterval(function () {
      timeLeft--;
      updateHud();
      if (timeLeft <= 0) endGame("TIME'S UP!");
    }, 1000);
  }

  function startGame() {
    clearTimeout(spawnTimer);
    clearInterval(clockTimer);
    clearTargets();
    resetCastle();
    paused = false;
    score = 0;
    timeLeft = cfg.duration;
    hp = cfg.hp;
    streak = 0;
    playing = true;

    setMenuVisible(false);
    hideMessage();
    updateBar();
    updateHud();

    spawnLoop();
    startClock();
    ui.pauseBtn.classList.remove('hidden');
  }

  function lockPointer() {
    try {
      var canvas = sceneEl.canvas;
      if (canvas && canvas.requestPointerLock) canvas.requestPointerLock();
    } catch (e) {}
  }

  function pauseGame() {
    if (!playing || paused) return;
    paused = true;
    clearTimeout(spawnTimer);
    clearInterval(clockTimer);
    clearTargets();
    ui.pauseMenu.classList.remove('hidden');
    if (document.exitPointerLock) document.exitPointerLock();
  }

  function resumeGame() {
    if (!paused) return;
    paused = false;
    ui.pauseMenu.classList.add('hidden');
    lockPointer();
    spawnLoop();
    startClock();
  }

  function restartFromPause() {
    ui.pauseMenu.classList.add('hidden');
    lockPointer();
    startGame();
  }

  function goToMenu() {
    paused = false;
    playing = false;
    clearTimeout(spawnTimer);
    clearInterval(clockTimer);
    clearTargets();
    resetCastle();
    score = 0;
    timeLeft = cfg.duration;
    hp = cfg.hp;
    streak = 0;
    updateHud();
    updateBar();
    ui.pauseMenu.classList.add('hidden');
    ui.pauseBtn.classList.add('hidden');
    selectLevel(currentLevel);
    setMenuVisible(true, 'START');
  }

  function createLevelButtons() {
    levelGroup = document.createElement('a-entity');
    levelGroup.setAttribute('position', '0 1.85 -3.2');

    var order = [
      { key: 'easy', x: -1.45 },
      { key: 'medium', x: 0 },
      { key: 'hard', x: 1.45 }
    ];

    order.forEach(function (item) {
      var box = document.createElement('a-box');
      box.isMenuBtn = true;
      box.setAttribute('width', 1.25);
      box.setAttribute('height', 0.48);
      box.setAttribute('depth', 0.2);
      box.setAttribute('position', item.x + ' 0 0');
      box.setAttribute('class', 'target');

      var txt = document.createElement('a-text');
      txt.setAttribute('value', LEVELS[item.key].label);
      txt.setAttribute('align', 'center');
      txt.setAttribute('width', 3.4);
      txt.setAttribute('position', '0 0 0.12');
      box.appendChild(txt);

      box.addEventListener('click', function () {
        if (playing || !levelGroup.getAttribute('visible')) return;
        beep(520, 0.08, 'triangle');
        selectLevel(item.key);
      });

      levelGroup.appendChild(box);
      levelBtns[item.key] = { box: box, text: txt };
    });

    sceneEl.appendChild(levelGroup);
  }

  function setup() {
    sceneEl = document.querySelector('a-scene');
    camera = document.querySelector('[camera]');
    castleEl = document.getElementById('castle') || document.querySelector('a-entity[position="0 0 -16"]');

    ui.level = document.getElementById('ui-level');
    ui.score = document.getElementById('ui-score');
    ui.time = document.getElementById('ui-time');
    ui.timeBox = document.getElementById('ui-time-box');
    ui.combo = document.getElementElementById ? document.getElementById('ui-combo') : document.querySelector('#ui-combo');
    ui.best = document.getElementById('ui-best');
    ui.hp = document.getElementById('ui-hp');
    ui.hpBox = document.getElementById('ui-hp-box');
    ui.message = document.getElementById('message');
    ui.pauseBtn = document.getElementById('pause-btn');
    ui.pauseMenu = document.getElementById('pause-menu');

    ui.pauseBtn.addEventListener('click', pauseGame);
    document.getElementById('resume-btn').addEventListener('click', resumeGame);
    document.getElementById('restart-btn').addEventListener('click', restartFromPause);
    document.getElementById('menu-btn').addEventListener('click', goToMenu);

    document.addEventListener('pointerlockchange', function () {
      if (!document.pointerLockElement) pauseGame();
    });
    window.addEventListener('keydown', function (e) {
      if (e.key === 'p' || e.key === 'P') {
        if (paused) resumeGame(); else pauseGame();
      }
    });

    flash = document.createElement('a-plane');
    flash.setAttribute('width', 4);
    flash.setAttribute('height', 4);
    flash.setAttribute('position', '0 0 -0.5');
    flash.setAttribute('material', 'color: #ff0000; shader: flat; transparent: true; opacity: 0');
    camera.appendChild(flash);

    barEntity = document.createElement('a-entity');
    barEntity.setAttribute('position', '0 9.5 -16');
    var bg = document.createElement('a-box');
    bg.setAttribute('width', 6.2);
    bg.setAttribute('height', 0.6);
    bg.setAttribute('depth', 0.1);
    bg.setAttribute('color', '#222222');
    barFill = document.createElement('a-box');
    barFill.setAttribute('height', 0.4);
    barFill.setAttribute('depth', 0.1);
    barFill.setAttribute('color', '#2ecc71');
    barEntity.appendChild(bg);
    barEntity.appendChild(barFill);
    sceneEl.appendChild(barEntity);

    createLevelButtons();

    btn = document.createElement('a-box');
    btn.isMenuBtn = true;
    btn.setAttribute('id', 'startbtn');
    btn.setAttribute('material', 'color: #2ecc71; roughness: 0.4; metalness: 0.2');
    btn.setAttribute('position', '0 1.15 -3.2');
    btn.setAttribute('width', 1.7);
    btn.setAttribute('height', 0.58);
    btn.setAttribute('depth', 0.22);
    btnLabel = document.createElement('a-text');
    btnLabel.setAttribute('value', 'START');
    btnLabel.setAttribute('align', 'center');
    btnLabel.setAttribute('color', '#000');
    btnLabel.setAttribute('width', 4.2);
    btnLabel.setAttribute('position', '0 0 0.13');
    btn.appendChild(btnLabel);
    btn.addEventListener('click', function () {
      if (!btn.getAttribute('visible')) return;
      beep(600, 0.1, 'sine');
      startGame();
    });
    sceneEl.appendChild(btn);

    selectLevel('medium');
    setMenuVisible(true, 'START');
  }

  var scene = document.querySelector('a-scene');
  if (scene.hasLoaded) setup();
  else scene.addEventListener('loaded', setup);
})();