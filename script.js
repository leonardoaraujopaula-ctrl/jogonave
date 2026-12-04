// --- ELEMENTOS DA DOM ---
const mainContainer = document.getElementById('mainContainer');
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const scoreEl = document.getElementById('score');
const waveEl = document.getElementById('wave');
const livesEl = document.getElementById('lives');

const menu = document.getElementById('menu');
const gameScreen = document.getElementById('gameScreen');
const gameOverScreen = document.getElementById('gameOverScreen');
const rankingScreen = document.getElementById('rankingScreen');
const howToPlayScreen = document.getElementById('howToPlayScreen');
const creditsScreen = document.getElementById('creditsScreen');

const finalScoreEl = document.getElementById('finalScore');
const finalPhaseEl = document.getElementById('finalPhase');
const playerNameInput = document.getElementById('playerNameInput');

const bossHealthContainer = document.getElementById('bossHealthContainer');
const bossHealthBar = document.getElementById('bossHealthBar');

// --- SISTEMA DE ÁUDIO RETRÔ (WEB AUDIO API) ---
const AudioFX = {
  ctx: null,
  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  },
  playTone(freq, endFreq, duration, type = 'square', volume = 0.08) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, this.ctx.currentTime + duration);
    }
    gain.gain.setValueAtTime(volume, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  },
  shoot() { this.playTone(620, 180, 0.09, 'square', 0.05); },
  explosion() { this.playTone(140, 35, 0.25, 'sawtooth', 0.1); },
  hit() { this.playTone(220, 90, 0.15, 'triangle', 0.12); },
  powerUp() {
    this.playTone(440, 880, 0.15, 'sine', 0.1);
    setTimeout(() => this.playTone(660, 1100, 0.18, 'sine', 0.1), 90);
  }
};

// --- CONFIGURAÇÕES E VARIÁVEIS DE ESTADO ---
const TRIPLE_SHOT_DURATION = 8000;
const MAX_LIVES = 5;
const LIFE_DROP_COOLDOWN = 35000; // 35 segundos de espera mínima entre quedas de vida

let score = 0, lives = 3, phase = 1;
let gameRunning = false, paused = false;

let player, bullets = [], enemyBullets = [], enemies = [], particles = [], powerUps = [], stars = [];
let activeBoss = null;
let bossSpawnedThisPhase = false;
let keys = {}, mouseDown = false, playerName = "Piloto";

let tripleShotTimer = 0;
let lastLifeDropTime = 0;

let spawnTimer = 0;
let lastFrameTime = 0;
let highscores = JSON.parse(localStorage.getItem('spaceHighscores')) || [];
let phaseUpText = null;

// --- RESPONSIVIDADE AUTOMÁTICA ---
function fitToScreen() {
  const scaleX = window.innerWidth / 860;
  const scaleY = window.innerHeight / 560;
  const scale = Math.min(1, scaleX, scaleY);
  mainContainer.style.transform = `scale(${scale})`;
}
window.addEventListener('resize', fitToScreen);
fitToScreen();

// --- CLASSES ---
class Player {
  constructor() {
    this.width = 50; 
    this.height = 45;
    this.x = canvas.width / 2 - this.width / 2;
    this.y = canvas.height - 70;
    this.speed = 420;
    this.shootCooldown = 0;
    this.invulnerableTimer = 0;
  }

  update(dt) {
    if (keys['ArrowLeft'] || keys['a'] || keys['A']) this.x -= this.speed * dt;
    if (keys['ArrowRight'] || keys['d'] || keys['D']) this.x += this.speed * dt;
    if (keys['ArrowUp'] || keys['w'] || keys['W']) this.y -= this.speed * dt;
    if (keys['ArrowDown'] || keys['s'] || keys['S']) this.y += this.speed * dt;
    
    this.x = Math.max(0, Math.min(canvas.width - this.width, this.x));
    this.y = Math.max(50, Math.min(canvas.height - this.height - 10, this.y));

    if (this.invulnerableTimer > 0) {
      this.invulnerableTimer -= dt * 1000;
    }

    if (this.shootCooldown > 0) {
      this.shootCooldown -= dt * 1000;
    }

    if ((keys[' '] || keys['Spacebar'] || mouseDown) && this.shootCooldown <= 0) {
      this.fire();
      this.shootCooldown = 190;
    }
  }

  fire() {
    const isTriple = tripleShotTimer > 0;
    const center = this.x + this.width / 2 - 3;
    bullets.push(new Bullet(center, this.y - 8, isTriple));
    if (isTriple) {
      bullets.push(new Bullet(center - 16, this.y + 4, true));
      bullets.push(new Bullet(center + 16, this.y + 4, true));
    }
    AudioFX.shoot();
  }

  draw() {
    if (this.invulnerableTimer > 0 && Math.floor(this.invulnerableTimer / 100) % 2 === 0) {
      return;
    }

    ctx.shadowBlur = 12;
    ctx.shadowColor = '#00ffff';
    
    ctx.fillStyle = '#00ffff';
    ctx.beginPath();
    ctx.moveTo(this.x + this.width / 2, this.y);
    ctx.lineTo(this.x, this.y + this.height);
    ctx.lineTo(this.x + this.width, this.y + this.height);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#00ffcc';
    ctx.fillRect(this.x + 15, this.y + 12, this.width - 30, 18);
    
    ctx.shadowBlur = 0;
  }
}

class Bullet {
  constructor(x, y, isTriple = false) {
    this.x = x; this.y = y;
    this.width = 6; this.height = 20;
    this.speed = 900;
    this.isTriple = isTriple;
  }
  update(dt) { this.y -= this.speed * dt; }
  draw() {
    ctx.fillStyle = this.isTriple ? '#ff00ff' : '#ffff00';
    ctx.fillRect(this.x, this.y, this.width, this.height);
  }
}

class EnemyBullet {
  constructor(x, y, vx = 0, vy = 300) {
    this.x = x; this.y = y;
    this.width = 8; this.height = 14;
    this.vx = vx; this.vy = vy;
  }
  update(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
  draw() {
    ctx.fillStyle = '#ff3333';
    ctx.fillRect(this.x, this.y, this.width, this.height);
  }
}

class Enemy {
  constructor() {
    this.width = 45; this.height = 35;
    this.x = Math.random() * (canvas.width - this.width);
    this.y = -40;
    this.speed = 120 + phase * 15;
    
    const rand = Math.random();
    if (rand < 0.4) {
      this.type = 'NORMAL';
      this.color = '#ff0055';
    } else if (rand < 0.7) {
      this.type = 'ZIGZAG';
      this.color = '#ffff00';
      this.startX = this.x;
      this.angle = 0;
    } else {
      this.type = 'SHOOTER';
      this.color = '#0088ff';
      this.shotTimer = 800;
    }
  }

  update(dt) {
    this.y += this.speed * dt;

    if (this.type === 'ZIGZAG') {
      this.angle += 3 * dt;
      this.x = this.startX + Math.sin(this.angle) * 65;
      this.x = Math.max(0, Math.min(canvas.width - this.width, this.x));
    } else if (this.type === 'SHOOTER') {
      this.shotTimer += dt * 1000;
      if (this.shotTimer >= 1800) {
        enemyBullets.push(new EnemyBullet(this.x + this.width / 2 - 4, this.y + this.height));
        this.shotTimer = 0;
      }
    }
  }

  draw() {
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x, this.y, this.width, this.height);
    
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(this.x + 10, this.y + 8, this.width - 20, 10);
  }
}

class Boss {
  constructor() {
    this.width = 160;
    this.height = 90;
    this.x = canvas.width / 2 - this.width / 2;
    this.y = -100;
    this.targetY = 75;
    this.maxHealth = 250 + phase * 40; // Mais resistente para as fases 10, 20, 30...
    this.health = this.maxHealth;
    this.speedX = 190;
    this.shotTimer = 0;
    this.hitFlash = 0;
  }

  update(dt) {
    if (this.hitFlash > 0) this.hitFlash -= dt * 1000;

    if (this.y < this.targetY) {
      this.y += 120 * dt;
      return;
    }

    this.x += this.speedX * dt;
    if (this.x <= 0) {
      this.x = 0;
      this.speedX = Math.abs(this.speedX);
    } else if (this.x + this.width >= canvas.width) {
      this.x = canvas.width - this.width;
      this.speedX = -Math.abs(this.speedX);
    }

    this.shotTimer += dt * 1000;
    if (this.shotTimer >= 1200) {
      const centerX = this.x + this.width / 2;
      const bottomY = this.y + this.height;
      enemyBullets.push(new EnemyBullet(centerX - 30, bottomY, -120, 300));
      enemyBullets.push(new EnemyBullet(centerX, bottomY, 0, 360));
      enemyBullets.push(new EnemyBullet(centerX + 30, bottomY, 120, 300));
      this.shotTimer = 0;
    }
  }

  draw() {
    ctx.shadowBlur = 15;
    ctx.shadowColor = '#ff0055';

    ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : '#aa0033';
    ctx.fillRect(this.x, this.y, this.width, this.height);

    ctx.fillStyle = this.hitFlash > 0 ? '#ffcccc' : '#ff0055';
    ctx.fillRect(this.x + 20, this.y + 20, this.width - 40, this.height - 40);

    ctx.fillStyle = '#00ffff';
    ctx.fillRect(this.x + this.width / 2 - 15, this.y + this.height - 20, 30, 15);
    ctx.shadowBlur = 0;
  }
}

class PowerUp {
  constructor(x, y, type = 'TRIPLE_SHOT') {
    this.x = x; this.y = y;
    this.width = 28; this.height = 28;
    this.speed = 150;
    this.type = type;
  }
  update(dt) { this.y += this.speed * dt; }
  draw() {
    if (this.type === 'TRIPLE_SHOT') {
      ctx.fillStyle = '#00cc44';
      ctx.fillRect(this.x, this.y, this.width, this.height);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px Arial';
      ctx.fillText('×3', this.x + 5, this.y + 19);
    } else if (this.type === 'EXTRA_LIFE') {
      ctx.fillStyle = '#ff0055';
      ctx.fillRect(this.x, this.y, this.width, this.height);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 15px Arial';
      ctx.fillText('❤️', this.x + 4, this.y + 20);
    }
  }
}

class Particle {
  constructor(x, y, color) {
    this.x = x; this.y = y;
    this.vx = (Math.random() * 8 - 4) * 60;
    this.vy = (Math.random() * 8 - 4) * 60;
    this.life = 0.5;
    this.maxLife = 0.5;
    this.color = color;
    this.size = Math.random() * 5 + 3;
  }
  update(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.life -= dt;
    this.vx *= 0.96;
    this.vy *= 0.96;
  }
  draw() {
    ctx.globalAlpha = Math.max(0, this.life / this.maxLife);
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x, this.y, this.size, this.size);
    ctx.globalAlpha = 1;
  }
}

// --- FUNÇÕES AUXILIARES ---
function createStars() {
  stars = [];
  for (let i = 0; i < 160; i++) {
    stars.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      size: Math.random() * 2 + 0.8,
      speed: (Math.random() * 2.5 + 1) * 60
    });
  }
}

function drawBackground(dt) {
  ctx.fillStyle = '#000011';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  for (let star of stars) {
    ctx.fillRect(star.x, star.y, star.size, star.size);
    star.y += star.speed * dt;
    if (star.y > canvas.height) {
      star.y = 0;
      star.x = Math.random() * canvas.width;
    }
  }
}

function createExplosion(x, y, count = 22) {
  const colors = ['#ffff00', '#ff8800', '#ff0000', '#ffaa00', '#00ffff'];
  for (let i = 0; i < count; i++) {
    particles.push(new Particle(x, y, colors[Math.floor(Math.random() * colors.length)]));
  }
}

function damagePlayer() {
  if (player.invulnerableTimer > 0) return;

  lives--;
  livesEl.textContent = lives;
  player.invulnerableTimer = 1500;
  createExplosion(player.x + player.width / 2, player.y + player.height / 2, 30);
  AudioFX.hit();

  if (lives <= 0) {
    endGame();
  }
}

function showPhaseUp() {
  phaseUpText = { text: `FASE ${phase}`, alpha: 1, y: canvas.height / 2 - 20 };
}

function checkCollision(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x &&
         a.y < b.y + b.height && a.y + a.height > b.y;
}

function saveHighscore() {
  if (!playerName) return;
  highscores.push({ name: playerName, score: score, phase: phase });
  highscores.sort((a, b) => b.score - a.score);
  highscores = highscores.slice(0, 10);
  localStorage.setItem('spaceHighscores', JSON.stringify(highscores));
}

function updateRankingScreen() {
  const list = document.getElementById('rankingList');
  list.innerHTML = '';

  if (highscores.length === 0) {
    const empty = document.createElement('p');
    empty.style.textAlign = 'center';
    empty.style.color = '#888';
    empty.textContent = 'Nenhum recorde registrado!';
    list.appendChild(empty);
    return;
  }

  highscores.forEach((entry, i) => {
    const p = document.createElement('p');
    const pos = document.createElement('strong');
    pos.textContent = `${i + 1}º `;

    const pts = document.createElement('strong');
    pts.textContent = entry.score;

    p.append(pos, `${entry.name} — `, pts, ` pts (Fase ${entry.phase})`);
    list.appendChild(p);
  });
}

function showScreen(screen) {
  [menu, gameScreen, gameOverScreen, rankingScreen, howToPlayScreen, creditsScreen].forEach(s => {
    s.classList.remove('active');
  });
  screen.classList.add('active');
}

function updateBossBar() {
  if (activeBoss) {
    bossHealthContainer.classList.remove('hidden');
    const pct = Math.max(0, (activeBoss.health / activeBoss.maxHealth) * 100);
    bossHealthBar.style.width = `${pct}%`;
  } else {
    bossHealthContainer.classList.add('hidden');
  }
}

function drawHUDExtras() {
  if (tripleShotTimer > 0) {
    const pct = tripleShotTimer / TRIPLE_SHOT_DURATION;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(15, canvas.height - 25, 140, 12);
    ctx.fillStyle = '#ff00ff';
    ctx.fillRect(15, canvas.height - 25, 140 * pct, 12);
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(15, canvas.height - 25, 140, 12);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px Arial';
    ctx.fillText('TIRO TRIPLO', 15, canvas.height - 30);
  }
}

function drawPauseOverlay() {
  ctx.fillStyle = 'rgba(0, 0, 20, 0.65)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#00ffff';
  ctx.font = 'bold 48px Arial';
  ctx.textAlign = 'center';
  ctx.fillText('PAUSADO', canvas.width / 2, canvas.height / 2);

  ctx.fillStyle = '#ffffff';
  ctx.font = '18px Arial';
  ctx.fillText('Pressione P para continuar', canvas.width / 2, canvas.height / 2 + 40);
  ctx.textAlign = 'left';
}

// --- LOOP PRINCIPAL ---
function gameLoop(timestamp) {
  if (!gameRunning) return;

  if (!lastFrameTime) lastFrameTime = timestamp;
  const dt = Math.min((timestamp - lastFrameTime) / 1000, 0.1);
  lastFrameTime = timestamp;

  if (paused) {
    drawPauseOverlay();
    requestAnimationFrame(gameLoop);
    return;
  }

  drawBackground(dt);

  // Spawn de inimigos e Boss (Chefão apenas nas fases 10, 20, 30...)
  spawnTimer += dt * 1000;
  const spawnInterval = Math.max(350, 1000 - phase * 45);
  if (spawnTimer >= spawnInterval) {
    spawnTimer = 0;

    if (phase % 10 === 0) {
      if (!activeBoss && !bossSpawnedThisPhase) {
        activeBoss = new Boss();
        bossSpawnedThisPhase = true;
      }
    } else {
      enemies.push(new Enemy());
    }
  }

  player.update(dt);
  player.draw();

  // Tiros do Jogador
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.update(dt);
    b.draw();
    if (b.y < -30) bullets.splice(i, 1);
  }

  // Tiros dos Inimigos
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const eb = enemyBullets[i];
    eb.update(dt);
    eb.draw();

    if (checkCollision(eb, player)) {
      enemyBullets.splice(i, 1);
      damagePlayer();
      continue;
    }

    if (eb.y > canvas.height || eb.x < -20 || eb.x > canvas.width + 20) {
      enemyBullets.splice(i, 1);
    }
  }

  // Boss
  if (activeBoss) {
    activeBoss.update(dt);
    activeBoss.draw();
    updateBossBar();

    if (checkCollision(activeBoss, player)) {
      damagePlayer();
    }

    for (let j = bullets.length - 1; j >= 0; j--) {
      if (checkCollision(activeBoss, bullets[j])) {
        activeBoss.health -= 10;
        activeBoss.hitFlash = 60;
        createExplosion(bullets[j].x, bullets[j].y, 5);
        bullets.splice(j, 1);

        if (activeBoss.health <= 0) {
          score += 2000;
          scoreEl.textContent = score;
          AudioFX.explosion();
          createExplosion(activeBoss.x + activeBoss.width / 2, activeBoss.y + activeBoss.height / 2, 60);
          
          // Recompensa de vida garantida ao vencer o Chefão
          powerUps.push(new PowerUp(activeBoss.x + activeBoss.width / 2 - 14, activeBoss.y + activeBoss.height / 2, 'EXTRA_LIFE'));

          activeBoss = null;
          updateBossBar();
          
          phase++;
          bossSpawnedThisPhase = false;
          waveEl.textContent = phase;
          showPhaseUp();
          break;
        }
      }
    }
  }

  // Inimigos Normais
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    e.update(dt);
    e.draw();

    if (checkCollision(e, player)) {
      enemies.splice(i, 1);
      damagePlayer();
      continue;
    }

    let enemyDestroyed = false;
    for (let j = bullets.length - 1; j >= 0; j--) {
      if (checkCollision(e, bullets[j])) {
        score += 20 + phase * 5;
        scoreEl.textContent = score;
        AudioFX.explosion();
        createExplosion(e.x + e.width / 2, e.y + e.height / 2);

        // Sorteio de Power-Ups (Vida Extra rara com cooldown e limite máximo)
        const rand = Math.random();
        const now = performance.now();
        const canDropLife =
          lives < MAX_LIVES &&
          (now - lastLifeDropTime >= LIFE_DROP_COOLDOWN) &&
          !powerUps.some(p => p.type === 'EXTRA_LIFE');

        if (rand < 0.14) {
          powerUps.push(new PowerUp(e.x + e.width / 2 - 14, e.y, 'TRIPLE_SHOT'));
        } else if (rand < 0.155 && canDropLife) {
          powerUps.push(new PowerUp(e.x + e.width / 2 - 14, e.y, 'EXTRA_LIFE'));
          lastLifeDropTime = now;
        }

        enemies.splice(i, 1);
        bullets.splice(j, 1);
        enemyDestroyed = true;
        break;
      }
    }

    if (!enemyDestroyed && e.y > canvas.height) {
      enemies.splice(i, 1);
    }
  }

  // PowerUps
  for (let i = powerUps.length - 1; i >= 0; i--) {
    const p = powerUps[i];
    p.update(dt);
    p.draw();

    if (checkCollision(p, player)) {
      AudioFX.powerUp();
      if (p.type === 'TRIPLE_SHOT') {
        tripleShotTimer = TRIPLE_SHOT_DURATION;
      } else if (p.type === 'EXTRA_LIFE') {
        if (lives < MAX_LIVES) {
          lives++;
          livesEl.textContent = lives;
        } else {
          score += 250;
          scoreEl.textContent = score;
        }
        createExplosion(player.x + player.width / 2, player.y + player.height / 2, 15);
      }
      powerUps.splice(i, 1);
    } else if (p.y > canvas.height) {
      powerUps.splice(i, 1);
    }
  }

  // Partículas
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.update(dt);
    p.draw();
    if (p.life <= 0) particles.splice(i, 1);
  }

  if (tripleShotTimer > 0) {
    tripleShotTimer = Math.max(0, tripleShotTimer - dt * 1000);
  }

  // Mudança de Fase Normal (fases que não são múltiplas de 10)
  if (!activeBoss && phase % 10 !== 0 && score >= phase * 400) {
    phase++;
    bossSpawnedThisPhase = false;
    waveEl.textContent = phase;
    showPhaseUp();
  }

  // Animação de Texto da Fase
  if (phaseUpText) {
    ctx.globalAlpha = phaseUpText.alpha;
    ctx.font = 'bold 50px Arial';
    ctx.fillStyle = '#00ffff';
    ctx.textAlign = 'center';
    ctx.fillText(phaseUpText.text, canvas.width / 2, phaseUpText.y);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
    phaseUpText.alpha -= 0.9 * dt;
    if (phaseUpText.alpha <= 0) phaseUpText = null;
  }

  drawHUDExtras();
  requestAnimationFrame(gameLoop);
}

// --- GERENCIAMENTO DO JOGO ---
function startGame() {
  AudioFX.init();

  playerName = playerNameInput.value.trim() || "Piloto";

  score = 0; lives = 3; phase = 1;
  tripleShotTimer = 0;
  lastLifeDropTime = 0;
  spawnTimer = 0;
  lastFrameTime = 0;

  bullets = []; enemyBullets = []; enemies = []; particles = []; powerUps = [];
  activeBoss = null;
  bossSpawnedThisPhase = false;

  scoreEl.textContent = '0';
  waveEl.textContent = '1';
  livesEl.textContent = '3';

  updateBossBar();

  gameRunning = true;
  paused = false;

  showScreen(gameScreen);

  player = new Player();
  createStars();
  requestAnimationFrame(gameLoop);
}

function endGame() {
  if (!gameRunning) return;
  gameRunning = false;

  saveHighscore();

  finalScoreEl.textContent = score;
  finalPhaseEl.textContent = phase;

  setTimeout(() => {
    showScreen(gameOverScreen);
  }, 400);
}

// --- ESCUTADORES DE EVENTOS ---
window.addEventListener('keydown', e => {
  if (document.activeElement === playerNameInput) return;

  keys[e.key] = true;
  if ((e.key === ' ' || e.key === 'Spacebar') && gameRunning) {
    e.preventDefault();
  }
  if ((e.key === 'p' || e.key === 'P') && gameRunning) {
    paused = !paused;
    if (!paused) lastFrameTime = performance.now();
  }
});

window.addEventListener('keyup', e => {
  if (document.activeElement === playerNameInput) return;
  keys[e.key] = false;
});

canvas.addEventListener('mousedown', () => { mouseDown = true; });
window.addEventListener('mouseup', () => { mouseDown = false; });

document.getElementById('startBtn').addEventListener('click', startGame);
document.getElementById('restartBtn').addEventListener('click', startGame);

document.getElementById('gameOverMenuBtn').addEventListener('click', () => showScreen(menu));

document.getElementById('rankingBtn').addEventListener('click', () => {
  updateRankingScreen();
  showScreen(rankingScreen);
});

document.getElementById('backToMenuBtn').addEventListener('click', () => showScreen(menu));

document.getElementById('howToPlayBtn').addEventListener('click', () => showScreen(howToPlayScreen));
document.getElementById('closeHowToPlayBtn').addEventListener('click', () => showScreen(menu));

document.getElementById('creditsBtn').addEventListener('click', () => showScreen(creditsScreen));
document.getElementById('closeCreditsBtn').addEventListener('click', () => showScreen(menu));
