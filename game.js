(() => {
  "use strict";

  const canvas = document.querySelector("#gameCanvas");
  const ctx = canvas.getContext("2d");

  const els = {
    score: document.querySelector("#score"),
    bestScore: document.querySelector("#bestScore"),
    speedLevel: document.querySelector("#speedLevel"),
    statusPill: document.querySelector("#statusPill"),
    gamepadPill: document.querySelector("#gamepadPill"),
    startPauseBtn: document.querySelector("#startPauseBtn"),
    restartBtn: document.querySelector("#restartBtn"),
    muteBtn: document.querySelector("#muteBtn"),
    screenHint: document.querySelector("#screenHint"),
    boardWrap: document.querySelector(".board-wrap"),
    dpadButtons: Array.from(document.querySelectorAll("[data-direction]")),
  };

  const gridSize = 24;
  const initialSnake = [
    { x: 8, y: 12 },
    { x: 7, y: 12 },
    { x: 6, y: 12 },
  ];
  const directions = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };
  const opposite = {
    up: "down",
    down: "up",
    left: "right",
    right: "left",
  };

  function readStorage(key, fallback) {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Private browsing or local file restrictions can disable storage.
    }
  }

  const storedBestScore = Number(readStorage("snake-best-score", "0"));

  const state = {
    snake: [],
    food: { x: 15, y: 12 },
    direction: "right",
    queuedDirection: "right",
    score: 0,
    bestScore: Number.isFinite(storedBestScore) ? Math.max(0, storedBestScore) : 0,
    speedLevel: 1,
    stepMs: 150,
    accumulator: 0,
    lastFrameTime: 0,
    running: false,
    paused: false,
    gameOver: false,
    muted: readStorage("snake-muted", "false") === "true",
    gamepadIndex: null,
    lastGamepadActionAt: 0,
    lastGamepadActionPressed: false,
    lastGamepadDirection: "",
    canvasSize: 720,
  };

  let audioContext = null;
  let swipeStart = null;

  function resetGame() {
    state.snake = initialSnake.map((part) => ({ ...part }));
    state.direction = "right";
    state.queuedDirection = "right";
    state.score = 0;
    state.speedLevel = 1;
    state.stepMs = 150;
    state.accumulator = 0;
    state.lastFrameTime = 0;
    state.running = false;
    state.paused = false;
    state.gameOver = false;
    placeFood();
    updateUi();
    draw();
  }

  function startGame() {
    if (state.gameOver) {
      resetGame();
    }

    state.running = true;
    state.paused = false;
    state.lastFrameTime = 0;
    updateUi();
  }

  function togglePause() {
    if (!state.running || state.gameOver) {
      startGame();
      return;
    }

    state.paused = !state.paused;
    state.lastFrameTime = 0;
    updateUi();
  }

  function restartGame() {
    resetGame();
    startGame();
  }

  function setDirection(nextDirection) {
    if (!directions[nextDirection]) {
      return;
    }

    if (opposite[nextDirection] === state.direction) {
      return;
    }

    state.queuedDirection = nextDirection;

    if (!state.running || state.paused || state.gameOver) {
      startGame();
    }
  }

  function stepGame() {
    state.direction = state.queuedDirection;
    const delta = directions[state.direction];
    const head = state.snake[0];
    const nextHead = {
      x: head.x + delta.x,
      y: head.y + delta.y,
    };
    const willEat = nextHead.x === state.food.x && nextHead.y === state.food.y;
    const bodyToCheck = willEat ? state.snake : state.snake.slice(0, -1);

    if (
      nextHead.x < 0 ||
      nextHead.y < 0 ||
      nextHead.x >= gridSize ||
      nextHead.y >= gridSize ||
      bodyToCheck.some((part) => part.x === nextHead.x && part.y === nextHead.y)
    ) {
      endGame();
      return;
    }

    state.snake.unshift(nextHead);

    if (willEat) {
      state.score += 10;
      state.bestScore = Math.max(state.bestScore, state.score);
      state.speedLevel = 1 + Math.floor(state.score / 50);
      state.stepMs = Math.max(72, 150 - (state.speedLevel - 1) * 8);
      writeStorage("snake-best-score", String(state.bestScore));
      placeFood();
      playTone(640, 0.05, "triangle");
    } else {
      state.snake.pop();
    }

    updateUi();
  }

  function endGame() {
    state.running = false;
    state.paused = false;
    state.gameOver = true;
    playTone(170, 0.18, "sawtooth");
    updateUi();
  }

  function placeFood() {
    const occupied = new Set(state.snake.map((part) => `${part.x},${part.y}`));
    const openCells = [];

    for (let y = 0; y < gridSize; y += 1) {
      for (let x = 0; x < gridSize; x += 1) {
        if (!occupied.has(`${x},${y}`)) {
          openCells.push({ x, y });
        }
      }
    }

    if (openCells.length === 0) {
      endGame();
      return;
    }

    state.food = openCells[Math.floor(Math.random() * openCells.length)];
  }

  function updateUi() {
    els.score.textContent = String(state.score);
    els.bestScore.textContent = String(state.bestScore);
    els.speedLevel.textContent = String(state.speedLevel);
    els.muteBtn.textContent = state.muted ? "音效关" : "音效开";
    els.muteBtn.setAttribute("aria-pressed", String(state.muted));

    if (state.gameOver) {
      els.statusPill.textContent = "结束";
      els.statusPill.classList.remove("muted");
      els.startPauseBtn.textContent = "再来";
      setHint("游戏结束", `分数 ${state.score}`, false);
    } else if (state.paused) {
      els.statusPill.textContent = "暂停";
      els.statusPill.classList.add("muted");
      els.startPauseBtn.textContent = "继续";
      setHint("已暂停", `分数 ${state.score}`, false);
    } else if (state.running) {
      els.statusPill.textContent = "进行中";
      els.statusPill.classList.remove("muted");
      els.startPauseBtn.textContent = "暂停";
      setHint("", "", true);
    } else {
      els.statusPill.textContent = "准备";
      els.statusPill.classList.remove("muted");
      els.startPauseBtn.textContent = "开始";
      setHint("准备", `最高分 ${state.bestScore}`, false);
    }

    updateGamepadPill();
  }

  function setHint(title, detail, hidden) {
    els.screenHint.classList.toggle("is-hidden", hidden);

    if (!hidden) {
      els.screenHint.innerHTML = `<strong>${title}</strong><span>${detail}</span>`;
    }
  }

  function draw() {
    const width = state.canvasSize;
    const height = state.canvasSize;
    const cell = width / gridSize;

    ctx.clearRect(0, 0, width, height);
    drawBoard(width, height, cell);
    drawFood(cell);
    drawSnake(cell);

    if (state.paused || state.gameOver || !state.running) {
      drawVignette(width, height);
    }
  }

  function drawBoard(width, height, cell) {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "#0b1220");
    gradient.addColorStop(1, "#101827");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.035)";
    ctx.lineWidth = 1;
    for (let i = 1; i < gridSize; i += 1) {
      const p = Math.round(i * cell) + 0.5;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(width, p);
      ctx.stroke();
    }
  }

  function drawSnake(cell) {
    state.snake.forEach((part, index) => {
      const inset = Math.max(2, cell * 0.1);
      const x = part.x * cell + inset;
      const y = part.y * cell + inset;
      const size = cell - inset * 2;
      const radius = Math.max(5, size * 0.28);

      ctx.fillStyle = index === 0 ? "#bbf7d0" : `rgba(34, 197, 94, ${Math.max(0.42, 0.96 - index * 0.025)})`;
      roundRect(x, y, size, size, radius);
      ctx.fill();

      if (index === 0) {
        ctx.fillStyle = "#052e16";
        const eyeSize = Math.max(2.5, cell * 0.07);
        const eyeOffset = cell * 0.18;
        const centerX = part.x * cell + cell / 2;
        const centerY = part.y * cell + cell / 2;
        const eyePositions = getEyePositions(centerX, centerY, eyeOffset);
        eyePositions.forEach((eye) => {
          ctx.beginPath();
          ctx.arc(eye.x, eye.y, eyeSize, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    });
  }

  function getEyePositions(centerX, centerY, offset) {
    if (state.direction === "up" || state.direction === "down") {
      const y = centerY + (state.direction === "up" ? -offset : offset);
      return [
        { x: centerX - offset * 0.72, y },
        { x: centerX + offset * 0.72, y },
      ];
    }

    const x = centerX + (state.direction === "left" ? -offset : offset);
    return [
      { x, y: centerY - offset * 0.72 },
      { x, y: centerY + offset * 0.72 },
    ];
  }

  function drawFood(cell) {
    const centerX = state.food.x * cell + cell / 2;
    const centerY = state.food.y * cell + cell / 2;
    const radius = cell * 0.31;
    const glow = ctx.createRadialGradient(centerX, centerY, radius * 0.1, centerX, centerY, radius * 1.7);
    glow.addColorStop(0, "rgba(251, 146, 60, 0.68)");
    glow.addColorStop(1, "rgba(251, 146, 60, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius * 1.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fb923c";
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fed7aa";
    ctx.beginPath();
    ctx.arc(centerX - radius * 0.22, centerY - radius * 0.22, radius * 0.27, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawVignette(width, height) {
    const gradient = ctx.createRadialGradient(width / 2, height / 2, width * 0.2, width / 2, height / 2, width * 0.72);
    gradient.addColorStop(0, "rgba(15, 23, 42, 0)");
    gradient.addColorStop(1, "rgba(15, 23, 42, 0.52)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }

  function roundRect(x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + width, y, x + width, y + height, radius);
    ctx.arcTo(x + width, y + height, x, y + height, radius);
    ctx.arcTo(x, y + height, x, y, radius);
    ctx.arcTo(x, y, x + width, y, radius);
    ctx.closePath();
  }

  function animationLoop(timestamp) {
    pollGamepad(timestamp);

    if (state.running && !state.paused && !state.gameOver) {
      if (!state.lastFrameTime) {
        state.lastFrameTime = timestamp;
      }

      const delta = Math.min(240, timestamp - state.lastFrameTime);
      state.lastFrameTime = timestamp;
      state.accumulator += delta;

      while (state.accumulator >= state.stepMs) {
        stepGame();
        state.accumulator -= state.stepMs;
      }
    }

    draw();
    requestAnimationFrame(animationLoop);
  }

  function resizeCanvas() {
    const rect = els.boardWrap.getBoundingClientRect();
    const size = Math.max(280, Math.floor(Math.min(rect.width, rect.height)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.canvasSize = size;
    canvas.width = Math.floor(size * dpr);
    canvas.height = Math.floor(size * dpr);
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function pollGamepad(timestamp) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;

    if (state.gamepadIndex !== null) {
      pad = pads[state.gamepadIndex];
    }

    if (!pad) {
      pad = Array.from(pads).find(Boolean);
      state.gamepadIndex = pad ? pad.index : null;
    }

    updateGamepadPill(pad);

    if (!pad) {
      return;
    }

    const nextDirection = readGamepadDirection(pad);
    if (nextDirection && nextDirection !== state.lastGamepadDirection) {
      setDirection(nextDirection);
      state.lastGamepadDirection = nextDirection;
    } else if (!nextDirection) {
      state.lastGamepadDirection = "";
    }

    const actionPressed = Boolean(
      pad.buttons[0]?.pressed ||
        pad.buttons[9]?.pressed ||
        pad.buttons[8]?.pressed
    );

    if (actionPressed && !state.lastGamepadActionPressed && timestamp - state.lastGamepadActionAt > 120) {
      togglePause();
      state.lastGamepadActionAt = timestamp;
    }

    state.lastGamepadActionPressed = actionPressed;
  }

  function readGamepadDirection(pad) {
    const axisX = pad.axes[0] || 0;
    const axisY = pad.axes[1] || 0;
    const deadZone = 0.45;

    if (pad.buttons[12]?.pressed || axisY < -deadZone) {
      return "up";
    }
    if (pad.buttons[13]?.pressed || axisY > deadZone) {
      return "down";
    }
    if (pad.buttons[14]?.pressed || axisX < -deadZone) {
      return "left";
    }
    if (pad.buttons[15]?.pressed || axisX > deadZone) {
      return "right";
    }

    return "";
  }

  function updateGamepadPill(pad) {
    const connectedPad = pad || getCurrentGamepad();

    if (connectedPad) {
      els.gamepadPill.textContent = "手柄已连接";
      els.gamepadPill.classList.remove("muted");
    } else {
      els.gamepadPill.textContent = "手柄未连接";
      els.gamepadPill.classList.add("muted");
    }
  }

  function getCurrentGamepad() {
    if (!navigator.getGamepads) {
      return null;
    }

    const pads = navigator.getGamepads();
    return state.gamepadIndex !== null ? pads[state.gamepadIndex] : Array.from(pads).find(Boolean);
  }

  function playTone(frequency, duration, type) {
    if (state.muted) {
      return;
    }

    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();

      oscillator.type = type;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.001, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.055, audioContext.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + duration);
    } catch {
      state.muted = true;
      writeStorage("snake-muted", "true");
      updateUi();
    }
  }

  function handleKeydown(event) {
    const keyMap = {
      ArrowUp: "up",
      w: "up",
      W: "up",
      ArrowDown: "down",
      s: "down",
      S: "down",
      ArrowLeft: "left",
      a: "left",
      A: "left",
      ArrowRight: "right",
      d: "right",
      D: "right",
    };

    if (keyMap[event.key]) {
      event.preventDefault();
      setDirection(keyMap[event.key]);
      return;
    }

    if (event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      togglePause();
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      restartGame();
    }
  }

  function handleSwipeStart(event) {
    const touch = event.changedTouches[0];
    swipeStart = {
      x: touch.clientX,
      y: touch.clientY,
    };
  }

  function handleSwipeEnd(event) {
    if (!swipeStart) {
      return;
    }

    const touch = event.changedTouches[0];
    const dx = touch.clientX - swipeStart.x;
    const dy = touch.clientY - swipeStart.y;
    swipeStart = null;

    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) {
      startGame();
      return;
    }

    setDirection(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");
  }

  function bindEvents() {
    els.startPauseBtn.addEventListener("click", togglePause);
    els.restartBtn.addEventListener("click", restartGame);
    els.muteBtn.addEventListener("click", () => {
      state.muted = !state.muted;
      writeStorage("snake-muted", String(state.muted));
      updateUi();
    });

    els.dpadButtons.forEach((button) => {
      const direction = button.dataset.direction;
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        button.classList.add("is-pressed");
        setDirection(direction);
      });
      button.addEventListener("pointerup", () => button.classList.remove("is-pressed"));
      button.addEventListener("pointercancel", () => button.classList.remove("is-pressed"));
      button.addEventListener("pointerleave", () => button.classList.remove("is-pressed"));
    });

    els.boardWrap.addEventListener("touchstart", handleSwipeStart, { passive: true });
    els.boardWrap.addEventListener("touchend", handleSwipeEnd, { passive: true });
    els.boardWrap.addEventListener("click", () => {
      if (!state.running || state.gameOver) {
        startGame();
      }
    });

    window.addEventListener("keydown", handleKeydown);
    window.addEventListener("resize", resizeCanvas);
    window.addEventListener("gamepadconnected", (event) => {
      state.gamepadIndex = event.gamepad.index;
      updateUi();
    });
    window.addEventListener("gamepaddisconnected", () => {
      state.gamepadIndex = null;
      updateUi();
    });
  }

  bindEvents();
  resetGame();
  resizeCanvas();
  requestAnimationFrame(animationLoop);
})();
