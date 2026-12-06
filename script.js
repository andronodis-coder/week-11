(() => {
    "use strict";

    const canvas = document.getElementById("game-canvas");
    const ctx = canvas.getContext("2d");
    const overlay = document.getElementById("game-overlay");
    const overlayContent = document.getElementById("overlay-content");
    const toast = document.getElementById("toast");
    const keys = new Set();
    const WIDTH = canvas.width;
    const HEIGHT = canvas.height;
    const STORAGE_KEY = "neon-orbit-save-v1";

    const upgradeDefaults = { weapon: 1, engine: 1, hull: 1 };
    const upgradeCosts = { weapon: 30, engine: 25, hull: 40 };
    const maxUpgrade = 5;
    const shipDesigns = {
        ion: { name: "Ion Blue", cost: 0, color: "#70f3f5", fill: "#101c39", glass: "#b9ffff", engine: "#5ff7ff" },
        solar: { name: "Solar Flare", cost: 60, color: "#ffb454", fill: "#36221d", glass: "#fff0a8", engine: "#ff7955" },
        nova: { name: "Nova Pink", cost: 110, color: "#ff70c8", fill: "#32172f", glass: "#ffd1f2", engine: "#f04bb5" },
        phantom: { name: "Phantom", cost: 180, color: "#ae91ff", fill: "#201a3e", glass: "#e5d6ff", engine: "#8a6cff" }
    };
    const environments = [
        { name: "ORBITAL DRIFT", top: "#090d20", middle: "#0b1021", bottom: "#080b17", grid: "98,122,176", star: "#bfecff", glow: "27,55,96", effect: "orbit" },
        { name: "CRIMSON NEBULA", top: "#1a0b22", middle: "#180e25", bottom: "#0b0b1c", grid: "183,91,157", star: "#ffd2f1", glow: "134,39,103", effect: "nebula" },
        { name: "ASTEROID BELT", top: "#101a20", middle: "#101923", bottom: "#090e18", grid: "105,154,158", star: "#c5fff0", glow: "28,91,91", effect: "asteroids" },
        { name: "SOLAR FRONT", top: "#21131b", middle: "#1c1421", bottom: "#0c0c19", grid: "205,126,77", star: "#ffe2b5", glow: "142,67,35", effect: "solar" },
        { name: "FROST EXPANSE", top: "#0a1929", middle: "#0b1c2a", bottom: "#080e1d", grid: "98,172,211", star: "#d8f6ff", glow: "43,112,159", effect: "frost" }
    ];
    let saved = loadSave();
    let coins = saved.coins;
    let upgrades = saved.upgrades;
    let ownedDesigns = saved.ownedDesigns;
    let selectedDesign = saved.selectedDesign;
    let sector = 1;
    let round = 1;
    let kills = 0;
    let roundsCompleted = 0;
    let roundKills = 0;
    let roundGoal = 4;
    let health = 100 + (upgrades.hull - 1) * 15;
    let player;
    let environmentIndex = 0;
    let bullets = [];
    let enemyBullets = [];
    let enemies = [];
    let particles = [];
    let healthPickup = null;
    let stars = createStars();
    let state = "ready";
    let lastTime = 0;
    let spawnClock = 0;
    let toastTimer = 0;
    let soundEnabled = false;
    let audioContext = null;
    let lastShotSound = 0;

    function loadSave() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return { coins: 0, upgrades: { ...upgradeDefaults }, ownedDesigns: ["ion"], selectedDesign: "ion" };
            const data = JSON.parse(raw);
            const loaded = { ...upgradeDefaults };
            Object.keys(loaded).forEach((key) => {
                const value = Number(data.upgrades && data.upgrades[key]);
                if (Number.isInteger(value)) loaded[key] = Math.max(1, Math.min(maxUpgrade, value));
            });
            const owned = Array.isArray(data.ownedDesigns) ?
                data.ownedDesigns.filter((id) => Object.prototype.hasOwnProperty.call(shipDesigns, id)) : [];
            if (!owned.includes("ion")) owned.push("ion");
            const selected = owned.includes(data.selectedDesign) ? data.selectedDesign : "ion";
            return {
                coins: Math.max(0, Math.floor(Number(data.coins) || 0)),
                upgrades: loaded,
                ownedDesigns: owned,
                selectedDesign: selected
            };
        } catch (error) {
            console.warn("Could not load Neon Orbit save data.", error);
            return { coins: 0, upgrades: { ...upgradeDefaults } };
        }
    }

    function save() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ coins, upgrades, ownedDesigns, selectedDesign }));
        } catch (error) {
            console.warn("Could not save Neon Orbit progress.", error);
            showToast("PROGRESS COULD NOT BE SAVED");
        }
    }

    function createStars() {
        return Array.from({ length: 110 }, () => ({
            x: Math.random() * WIDTH,
            y: Math.random() * HEIGHT,
            size: Math.random() * 1.65 + .25,
            speed: Math.random() * 20 + 8,
            alpha: Math.random() * .5 + .18
        }));
    }

    function updateHud() {
        document.getElementById("sector-value").textContent = String(sector).padStart(2, "0");
        document.getElementById("round-value").textContent = String(round).padStart(2, "0");
        document.getElementById("coin-value").textContent = coins.toLocaleString();
        document.getElementById("shop-coins").textContent = coins.toLocaleString();
        document.getElementById("kills-value").textContent = String(kills);
        document.getElementById("progress-label").textContent = `${roundsCompleted} / 50`;
        document.getElementById("progress-bar").style.width = `${roundsCompleted / 50 * 100}%`;
        const maxHealth = player ? player.maxHealth : 100 + (upgrades.hull - 1) * 15;
        const healthPercent = Math.max(0, health / maxHealth * 100);
        document.getElementById("health-value").textContent = String(Math.ceil(health));
        document.getElementById("health-maximum").textContent = `/ ${maxHealth} HP`;
        const healthBar = document.getElementById("health-bar-fill");
        healthBar.style.width = `${healthPercent}%`;
        healthBar.classList.toggle("warning", healthPercent <= 60 && healthPercent > 30);
        healthBar.classList.toggle("danger", healthPercent <= 30);
        healthBar.parentElement.setAttribute("aria-valuemax", String(maxHealth));
        healthBar.parentElement.setAttribute("aria-valuenow", String(Math.ceil(health)));
        document.getElementById("environment-value").textContent = environments[environmentIndex].name;

        ["weapon", "engine", "hull"].forEach((name) => {
            const level = upgrades[name];
            const cost = upgradeCosts[name] * level;
            document.getElementById(`${name}-level`).textContent =
                level >= maxUpgrade ? `LV ${level} · MAX LEVEL` :
                    name === "weapon" ? `LV ${level} · Sharper shots` :
                        name === "engine" ? `LV ${level} · Faster flight` : `LV ${level} · +1 starting life`;
            if (name === "hull" && level < maxUpgrade) {
                document.getElementById(`${name}-level`).textContent = `LV ${level} · +15 max HP`;
            }
            document.getElementById(`${name}-cost`).textContent = level >= maxUpgrade ? "MAX" : String(cost);
            const button = document.querySelector(`[data-upgrade="${name}"]`);
            button.disabled = level >= maxUpgrade || coins < cost;
            button.classList.toggle("maxed", level >= maxUpgrade);
        });
        renderDesignShop();
        document.getElementById("objective-title").textContent =
            state === "playing" ? `DESTROY ${Math.max(0, roundGoal - roundKills)} MORE ${roundGoal - roundKills === 1 ? "PILOT" : "PILOTS"}` :
                state === "pickup" ? "HEALTH DROP INCOMING" :
                    state === "ready" ? "READY FOR LAUNCH?" : "KEEP YOUR EYES UP";
        document.getElementById("objective-copy").textContent =
            state === "playing" ? `Sector ${sector} · Round ${round} of 5` :
                state === "pickup" ? "Move under the falling gear to restore up to 25 HP." :
                    state === "ready" ? "Clear every round. Make it out alive." : "Enemy fire is aimed at your position.";
    }

    function renderDesignShop() {
        const list = document.getElementById("design-list");
        list.innerHTML = Object.entries(shipDesigns).map(([id, design]) => {
            const owned = ownedDesigns.includes(id);
            const equipped = selectedDesign === id;
            const actionLabel = equipped ? "EQUIPPED" : owned ? "EQUIP" : `${design.cost} ◈`;
            return `<button class="design-item${equipped ? " equipped" : ""}" type="button" data-design="${id}" style="--design-color:${design.color}" ${!owned && coins < design.cost ? "disabled" : ""} aria-label="${owned ? `${equipped ? "Equipped" : "Equip"} ${design.name}` : `Buy ${design.name} for ${design.cost} credits`}">
                <span class="design-swatch" aria-hidden="true"></span>
                <span class="design-copy"><strong>${design.name}</strong><small>${actionLabel}</small></span>
            </button>`;
        }).join("");
    }

    function showToast(message) {
        toast.textContent = message;
        toast.classList.add("show");
        toastTimer = 1.7;
    }

    function showOverlay(title, copy, kicker, buttons, hint) {
        overlayContent.innerHTML = `
            <span class="overlay-kicker">${kicker}</span>
            <h1>${title}</h1>
            <p class="overlay-copy">${copy}</p>
            <div class="overlay-actions">${buttons}</div>
            ${hint ? `<span class="overlay-hint">${hint}</span>` : ""}`;
        overlay.classList.remove("is-hidden");
    }

    function hideOverlay() {
        overlay.classList.add("is-hidden");
    }

    function startGame() {
        sector = 1;
        round = 1;
        kills = 0;
        roundsCompleted = 0;
        health = 100 + (upgrades.hull - 1) * 15;
        beginRound();
        state = "playing";
        hideOverlay();
        updateHud();
    }

    function beginRound() {
        environmentIndex = roundsCompleted % environments.length;
        roundKills = 0;
        roundGoal = 3 + sector + round;
        spawnClock = .45;
        bullets = [];
        enemyBullets = [];
        enemies = [];
        particles = [];
        healthPickup = null;
        player = {
            x: WIDTH / 2,
            y: HEIGHT * .77,
            width: 34,
            height: 39,
            speed: 300 + (upgrades.engine - 1) * 35,
            maxHealth: 100 + (upgrades.hull - 1) * 15,
            fireCooldown: 0,
            invulnerable: 1.25
        };
        health = Math.min(health, player.maxHealth);
        updateHud();
    }

    function buyUpgrade(name) {
        const level = upgrades[name];
        const cost = upgradeCosts[name] * level;
        if (level >= maxUpgrade || coins < cost) return;
        coins -= cost;
        upgrades[name] += 1;
        save();
        updateHud();
        showToast(`${name === "weapon" ? "PULSE CANNON" : name === "engine" ? "ION ENGINE" : "HULL"} UPGRADED`);
        if (name === "hull" && state !== "gameover" && state !== "victory") {
            if (player) player.maxHealth += 15;
            health += 15;
            updateHud();
        }
        if ((state === "playing" || state === "pickup") && name === "engine") player.speed += 35;
    }

    function buyDesign(id) {
        const design = shipDesigns[id];
        if (!design) return;
        if (!ownedDesigns.includes(id)) {
            if (coins < design.cost) return;
            coins -= design.cost;
            ownedDesigns.push(id);
        }
        selectedDesign = id;
        save();
        updateHud();
        showToast(`${design.name.toUpperCase()} DESIGN EQUIPPED`);
    }

    function firePlayerShot() {
        const level = upgrades.weapon;
        const spread = level >= 3 ? [-8, 8] : [0];
        spread.forEach((offset) => {
            bullets.push({
                x: player.x + offset,
                y: player.y - 20,
                vx: offset * .28,
                vy: -520,
                damage: level >= 4 ? 2 : 1,
                radius: level >= 5 ? 4 : 3
            });
        });
        player.fireCooldown = Math.max(.105, .27 - (level - 1) * .035);
        if (soundEnabled && performance.now() - lastShotSound > 100) {
            tone(520, .045, "triangle", .025);
            lastShotSound = performance.now();
        }
    }

    function spawnEnemy() {
        const difficulty = (sector - 1) * .055 + (round - 1) * .022;
        const type = Math.random() < Math.min(.25 + difficulty * .3, .46) ? "swift" : "fighter";
        const x = 45 + Math.random() * (WIDTH - 90);
        const speed = (type === "swift" ? 100 : 65) + sector * 5 + round * 3 + Math.random() * 22;
        enemies.push({
            x, y: -30, width: type === "swift" ? 29 : 36,
            height: type === "swift" ? 32 : 38,
            hp: sector >= 7 && Math.random() < .18 ? 2 : 1,
            speed, phase: Math.random() * Math.PI * 2,
            drift: 22 + Math.random() * 35,
            fireClock: Math.max(.8, 2.4 - sector * .11 - round * .07 + Math.random() * .9),
            type
        });
    }

    function fireEnemyShot(enemy) {
        const dx = player.x - enemy.x;
        const dy = player.y - enemy.y;
        const length = Math.hypot(dx, dy) || 1;
        const speed = 155 + sector * 10 + round * 5;
        enemyBullets.push({
            x: enemy.x, y: enemy.y + 16,
            vx: dx / length * speed * .42,
            vy: Math.max(125, dy / length * speed),
            radius: 4
        });
        if (soundEnabled) tone(185, .08, "sawtooth", .018);
    }

    function update(dt) {
        stars.forEach((star) => {
            star.y += star.speed * dt;
            if (star.y > HEIGHT) { star.y = 0; star.x = Math.random() * WIDTH; }
        });
        if (toastTimer > 0) {
            toastTimer -= dt;
            if (toastTimer <= 0) toast.classList.remove("show");
        }
        particles = particles.filter((particle) => {
            particle.x += particle.vx * dt;
            particle.y += particle.vy * dt;
            particle.life -= dt;
            return particle.life > 0;
        });
        if (state === "pickup") {
            updateHealthPickup(dt);
            return;
        }
        if (state !== "playing") return;

        if (keys.has("a") || keys.has("arrowleft")) player.x -= player.speed * dt;
        if (keys.has("d") || keys.has("arrowright")) player.x += player.speed * dt;
        player.x = Math.max(28, Math.min(WIDTH - 28, player.x));
        player.fireCooldown -= dt;
        player.invulnerable = Math.max(0, player.invulnerable - dt);
        if ((keys.has(" ") || keys.has("space")) && player.fireCooldown <= 0) firePlayerShot();

        if (roundKills < roundGoal) {
            spawnClock -= dt;
            if (spawnClock <= 0 && enemies.length < Math.min(5 + sector, 12)) {
                spawnEnemy();
                spawnClock = Math.max(.4, 1.4 - sector * .055 - round * .035) * (.8 + Math.random() * .45);
            }
        }

        enemies.forEach((enemy) => {
            enemy.y += enemy.speed * dt;
            enemy.x += Math.sin(performance.now() / 460 + enemy.phase) * enemy.drift * dt;
            enemy.x = Math.max(20, Math.min(WIDTH - 20, enemy.x));
            enemy.fireClock -= dt;
            if (enemy.fireClock <= 0 && enemy.y > 20 && enemy.y < HEIGHT * .7) {
                fireEnemyShot(enemy);
                enemy.fireClock = Math.max(.65, 2.8 - sector * .12 - round * .08 + Math.random() * .7);
            }
            if (enemy.y > HEIGHT + 22) {
                enemy.y = -22;
                enemy.x = 40 + Math.random() * (WIDTH - 80);
            }
        });

        bullets.forEach((bullet) => { bullet.x += bullet.vx * dt; bullet.y += bullet.vy * dt; });
        enemyBullets.forEach((bullet) => { bullet.x += bullet.vx * dt; bullet.y += bullet.vy * dt; });
        bullets = bullets.filter((bullet) => bullet.y > -12);
        enemyBullets = enemyBullets.filter((bullet) => bullet.y < HEIGHT + 12 && bullet.x > -12 && bullet.x < WIDTH + 12);

        for (let i = enemies.length - 1; i >= 0; i--) {
            const enemy = enemies[i];
            for (let j = bullets.length - 1; j >= 0; j--) {
                const bullet = bullets[j];
                if (Math.abs(enemy.x - bullet.x) < enemy.width * .55 && Math.abs(enemy.y - bullet.y) < enemy.height * .55) {
                    bullets.splice(j, 1);
                    enemy.hp -= bullet.damage;
                    if (enemy.hp <= 0) {
                        enemies.splice(i, 1);
                        roundKills += 1;
                        kills += 1;
                        coins += 5;
                        save();
                        burst(enemy.x, enemy.y, enemy.type === "swift" ? "#ff79cf" : "#51e6f4", 13);
                        updateHud();
                        if (soundEnabled) tone(290, .11, "triangle", .05);
                    } else {
                        burst(enemy.x, enemy.y, "#a9f5ff", 5);
                    }
                    break;
                }
            }
            if (enemies[i] && player.invulnerable <= 0 &&
                Math.abs(enemies[i].x - player.x) < (enemies[i].width + player.width) * .43 &&
                Math.abs(enemies[i].y - player.y) < (enemies[i].height + player.height) * .43) {
                burst(enemies[i].x, enemies[i].y, "#ff6d9d", 12);
                enemies.splice(i, 1);
                takeDamage();
            }
        }

        if (player.invulnerable <= 0) {
            for (let i = enemyBullets.length - 1; i >= 0; i--) {
                const shot = enemyBullets[i];
                if (Math.abs(shot.x - player.x) < 20 && Math.abs(shot.y - player.y) < 22) {
                    enemyBullets.splice(i, 1);
                    burst(player.x, player.y, "#ff5b91", 10);
                    takeDamage();
                    break;
                }
            }
        }

        if (state === "playing" && roundKills >= roundGoal && enemies.length === 0) completeRound();
    }

    function updateHealthPickup(dt) {
        if (keys.has("a") || keys.has("arrowleft")) player.x -= player.speed * dt;
        if (keys.has("d") || keys.has("arrowright")) player.x += player.speed * dt;
        player.x = Math.max(28, Math.min(WIDTH - 28, player.x));
        if (!healthPickup) return;

        healthPickup.y += healthPickup.speed * dt;
        healthPickup.x = healthPickup.startX + Math.sin(performance.now() / 360) * 20;
        if (Math.abs(healthPickup.x - player.x) < 31 && Math.abs(healthPickup.y - player.y) < 34) {
            const restored = Math.min(25, player.maxHealth - health);
            health = Math.min(player.maxHealth, health + 25);
            burst(healthPickup.x, healthPickup.y, "#ffe083", 18);
            healthPickup = null;
            showToast(restored > 0 ? `+${restored} HP RESTORED` : "HULL ALREADY AT MAX");
            updateHud();
            finishRoundTransition();
        } else if (healthPickup.y > HEIGHT + 24) {
            healthPickup = null;
            showToast("HEALTH GEAR MISSED");
            finishRoundTransition();
        }
    }

    function takeDamage() {
        const damage = 2 + (sector - 1) * 2 + (round - 1);
        health = Math.max(0, health - damage);
        player.invulnerable = 1.35;
        updateHud();
        showToast(`-${damage} HP`);
        if (soundEnabled) tone(105, .22, "sawtooth", .06);
        if (health <= 0) {
            state = "gameover";
            showOverlay("SHIP <span>DOWN</span>", `You reached sector ${sector}, round ${round}. Every pilot you took down earned you credits.`, "FLIGHT ENDED", `<button class="primary-button" data-action="restart">FLY AGAIN</button>`, "Your upgrades and credits are saved.");
        }
    }

    function completeRound() {
        const reward = 10 + sector * 4 + round * 2;
        const sectorBonus = round === 5 ? sector * 50 : 0;
        coins += reward;
        coins += sectorBonus;
        roundsCompleted += 1;
        environmentIndex = roundsCompleted % environments.length;
        if (soundEnabled) tone(720, .2, "sine", .055);
        save();
        bullets = [];
        enemyBullets = [];
        enemies = [];
        healthPickup = {
            x: 45 + Math.random() * (WIDTH - 90),
            startX: 0,
            y: -25,
            speed: 155
        };
        healthPickup.startX = healthPickup.x;
        state = "pickup";
        updateHud();
        showToast(sectorBonus ? `ROUND CLEAR · +${reward} CREDITS · +${sectorBonus} SECTOR BONUS` : `ROUND CLEAR · +${reward} CREDITS · HEALTH DROP`);
    }

    function finishRoundTransition() {
        if (round < 5) {
            round += 1;
            beginRound();
            state = "playing";
            updateHud();
            return;
        }
        if (sector >= 10) {
            state = "victory";
            updateHud();
            showOverlay("ORBIT <span>SECURED</span>", `All 10 sectors cleared. ${kills} hostile pilots down and ${coins.toLocaleString()} credits in your account.`, "MISSION COMPLETE", `<button class="primary-button" data-action="restart">PLAY AGAIN</button>`, "Your upgrades and credits are saved.");
            return;
        }
        const completedSector = sector;
        const sectorBonus = completedSector * 50;
        sector += 1;
        round = 1;
        state = "intermission";
        updateHud();
        showOverlay("SECTOR <span>CLEARED</span>", `Sector ${completedSector} secured. You earned a ${sectorBonus}-credit sector bonus. The next sector hits harder.`, "FLIGHT REPORT", `<button class="primary-button" data-action="continue">NEXT SECTOR</button>`, `Your health gear is collected · +${sectorBonus} sector credits`);
    }

    function burst(x, y, color, count) {
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 35 + Math.random() * 180;
            particles.push({
                x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
                life: .22 + Math.random() * .48, maxLife: .7, size: 1 + Math.random() * 3, color
            });
        }
    }

    function drawBackground(time) {
        const theme = environments[environmentIndex];
        const gradient = ctx.createLinearGradient(0, 0, 0, HEIGHT);
        gradient.addColorStop(0, theme.top);
        gradient.addColorStop(.58, theme.middle);
        gradient.addColorStop(1, theme.bottom);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
        drawEnvironmentEffect(time, theme);
        ctx.save();
        ctx.strokeStyle = `rgba(${theme.grid}, .07)`;
        ctx.lineWidth = 1;
        const gridOffset = (time * .012) % 46;
        for (let y = -46 + gridOffset; y < HEIGHT; y += 46) {
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WIDTH, y); ctx.stroke();
        }
        for (let x = 38; x < WIDTH; x += 46) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, HEIGHT); ctx.stroke();
        }
        ctx.restore();
        stars.forEach((star) => {
            ctx.globalAlpha = star.alpha * (.7 + Math.sin(time / 650 + star.x) * .3);
            ctx.fillStyle = theme.star;
            ctx.fillRect(star.x, star.y, star.size, star.size);
        });
        ctx.globalAlpha = 1;
        const glow = ctx.createRadialGradient(WIDTH * .5, HEIGHT * .44, 5, WIDTH * .5, HEIGHT * .44, 370);
        glow.addColorStop(0, `rgba(${theme.glow}, .22)`);
        glow.addColorStop(1, `rgba(${theme.glow}, 0)`);
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }

    function drawEnvironmentEffect(time, theme) {
        ctx.save();
        if (theme.effect === "orbit") {
            ctx.translate(755, 145);
            ctx.rotate(-.25);
            ctx.strokeStyle = "rgba(106, 175, 229, .18)";
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.ellipse(0, 0, 112, 31, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.ellipse(0, 0, 155, 44, 0, 0, Math.PI * 2); ctx.stroke();
            const planet = ctx.createRadialGradient(-12, -14, 4, 0, 0, 48);
            planet.addColorStop(0, "rgba(116, 179, 231, .23)");
            planet.addColorStop(1, "rgba(47, 76, 128, .02)");
            ctx.fillStyle = planet;
            ctx.beginPath(); ctx.arc(0, 0, 48, 0, Math.PI * 2); ctx.fill();
        } else if (theme.effect === "nebula") {
            [[250, 190, 195, "rgba(230, 48, 132, .15)"], [720, 345, 240, "rgba(111, 58, 206, .17)"]].forEach(([x, y, radius, color]) => {
                const cloud = ctx.createRadialGradient(x, y, 4, x, y, radius);
                cloud.addColorStop(0, color);
                cloud.addColorStop(1, "rgba(0, 0, 0, 0)");
                ctx.fillStyle = cloud;
                ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
            });
        } else if (theme.effect === "asteroids") {
            for (let i = 0; i < 17; i++) {
                const x = (i * 193 + 75) % WIDTH;
                const y = (i * 137 + 28) % HEIGHT;
                const radius = 8 + (i * 11 % 17);
                ctx.fillStyle = "rgba(116, 143, 148, .12)";
                ctx.strokeStyle = "rgba(159, 200, 190, .19)";
                ctx.beginPath();
                for (let point = 0; point < 7; point++) {
                    const angle = point / 7 * Math.PI * 2;
                    const edge = radius * (.72 + ((i + point * 3) % 5) * .07);
                    const px = x + Math.cos(angle) * edge;
                    const py = y + Math.sin(angle) * edge * .72;
                    if (point === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
                }
                ctx.closePath(); ctx.fill(); ctx.stroke();
            }
        } else if (theme.effect === "solar") {
            const sun = ctx.createRadialGradient(765, 120, 10, 765, 120, 175);
            sun.addColorStop(0, "rgba(255, 202, 111, .36)");
            sun.addColorStop(.25, "rgba(244, 117, 80, .16)");
            sun.addColorStop(1, "rgba(244, 117, 80, 0)");
            ctx.fillStyle = sun; ctx.fillRect(590, -55, 350, 350);
            ctx.strokeStyle = "rgba(255, 187, 111, .15)";
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.ellipse(765, 120, 132, 30, -.15, 0, Math.PI * 2); ctx.stroke();
        } else if (theme.effect === "frost") {
            ctx.strokeStyle = "rgba(147, 222, 255, .17)";
            ctx.lineWidth = 1.5;
            for (let i = 0; i < 9; i++) {
                const x = 70 + i * 112;
                const y = (i * 83 + 55) % 380;
                const height = 28 + i % 4 * 13;
                ctx.beginPath();
                ctx.moveTo(x, y - height);
                ctx.lineTo(x + 9, y);
                ctx.lineTo(x, y + height * .8);
                ctx.lineTo(x - 9, y);
                ctx.closePath();
                ctx.fillStyle = "rgba(88, 174, 222, .045)";
                ctx.fill(); ctx.stroke();
            }
        }
        ctx.restore();
    }

    function drawShip(x, y, isPlayer, time, flicker) {
        if (flicker && Math.floor(time / 85) % 2 === 0) return;
        ctx.save();
        ctx.translate(x, y);
        if (isPlayer) {
            const design = shipDesigns[selectedDesign];
            const engine = ctx.createLinearGradient(0, 13, 0, 32);
            engine.addColorStop(0, design.engine);
            engine.addColorStop(1, "rgba(69, 108, 255, 0)");
            ctx.fillStyle = engine;
            ctx.beginPath(); ctx.moveTo(-6, 12); ctx.lineTo(0, 34 + Math.sin(time / 55) * 4); ctx.lineTo(6, 12); ctx.fill();
        }
        const design = isPlayer ? shipDesigns[selectedDesign] : null;
        const color = isPlayer ? design.color : "#fa76be";
        ctx.shadowBlur = isPlayer ? 17 : 12;
        ctx.shadowColor = color;
        ctx.fillStyle = isPlayer ? design.fill : "#27172d";
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        if (isPlayer) {
            ctx.moveTo(0, -21); ctx.lineTo(7, -5); ctx.lineTo(19, 9); ctx.lineTo(6, 6);
            ctx.lineTo(4, 16); ctx.lineTo(0, 12); ctx.lineTo(-4, 16); ctx.lineTo(-6, 6);
            ctx.lineTo(-19, 9); ctx.lineTo(-7, -5);
        } else {
            ctx.moveTo(0, 20); ctx.lineTo(8, 3); ctx.lineTo(18, -8); ctx.lineTo(7, -6);
            ctx.lineTo(4, -16); ctx.lineTo(0, -11); ctx.lineTo(-4, -16); ctx.lineTo(-7, -6);
            ctx.lineTo(-18, -8); ctx.lineTo(-8, 3);
        }
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = isPlayer ? design.glass : "#ffb8e4";
        ctx.beginPath(); ctx.ellipse(0, isPlayer ? -4 : 4, 3.2, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }

    function draw(time) {
        drawBackground(time);
        enemies.forEach((enemy) => drawShip(enemy.x, enemy.y, false, time, false));
        if (player) drawShip(player.x, player.y, true, time, state === "playing" && player.invulnerable > 0);
        if (healthPickup) drawHealthPickup(time);

        bullets.forEach((bullet) => {
            ctx.save();
            ctx.shadowBlur = 16; ctx.shadowColor = "#62f8ff";
            ctx.fillStyle = "#b8ffff";
            ctx.beginPath(); ctx.ellipse(bullet.x, bullet.y, bullet.radius, bullet.radius * 1.8, 0, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        });
        enemyBullets.forEach((bullet) => {
            ctx.save();
            ctx.shadowBlur = 13; ctx.shadowColor = "#ff66b6";
            ctx.fillStyle = "#ffb0dd";
            ctx.beginPath(); ctx.arc(bullet.x, bullet.y, bullet.radius, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        });
        particles.forEach((particle) => {
            ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
            ctx.fillStyle = particle.color;
            ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
        });
        ctx.globalAlpha = 1;
        if (state === "playing" && player && player.invulnerable > 0) {
            ctx.globalAlpha = .23 + Math.sin(time / 45) * .12;
            ctx.strokeStyle = shipDesigns[selectedDesign].color;
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.ellipse(player.x, player.y, 27, 31, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.globalAlpha = 1;
        }
    }

    function drawHealthPickup(time) {
        const pulse = 1 + Math.sin(time / 130) * .08;
        ctx.save();
        ctx.translate(healthPickup.x, healthPickup.y);
        ctx.scale(pulse, pulse);
        ctx.shadowBlur = 22;
        ctx.shadowColor = "#ffd76b";
        ctx.fillStyle = "rgba(255, 215, 107, .16)";
        ctx.beginPath(); ctx.arc(0, 0, 27, 0, Math.PI * 2); ctx.fill();
        ctx.rotate(time / 900);
        ctx.fillStyle = "#ffda79";
        ctx.strokeStyle = "#fff1bd";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let tooth = 0; tooth < 8; tooth++) {
            const base = tooth * Math.PI / 4;
            [[12, 0], [17, .08], [17, .31], [12, .39]].forEach(([radius, offset], index) => {
                const angle = base + offset;
                const x = Math.cos(angle) * radius;
                const y = Math.sin(angle) * radius;
                if (tooth === 0 && index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#182033";
        ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#182033";
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(2, 0); ctx.moveTo(0, -2); ctx.lineTo(0, 2); ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.textAlign = "center";
        ctx.font = "700 10px sans-serif";
        ctx.shadowColor = "#ffd76b";
        ctx.shadowBlur = 8;
        ctx.fillStyle = "#fff0b0";
        ctx.fillText("+25 HP", healthPickup.x, healthPickup.y + 32);
        ctx.restore();
    }

    function frame(time) {
        const dt = Math.min((time - (lastTime || time)) / 1000, .04);
        lastTime = time;
        update(dt);
        draw(time);
        requestAnimationFrame(frame);
    }

    function tone(frequency, duration, type, volume) {
        try {
            if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
            if (audioContext.state === "suspended") audioContext.resume();
            const oscillator = audioContext.createOscillator();
            const gain = audioContext.createGain();
            oscillator.type = type;
            oscillator.frequency.setValueAtTime(frequency, audioContext.currentTime);
            gain.gain.setValueAtTime(volume, audioContext.currentTime);
            gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + duration);
            oscillator.connect(gain); gain.connect(audioContext.destination);
            oscillator.start(); oscillator.stop(audioContext.currentTime + duration);
        } catch (error) {
            console.warn("Neon Orbit audio is unavailable.", error);
            soundEnabled = false;
            document.getElementById("sound-toggle").classList.add("is-muted");
        }
    }

    document.addEventListener("keydown", (event) => {
        const key = event.key.toLowerCase();
        if ([" ", "arrowleft", "arrowright"].includes(key)) event.preventDefault();
        keys.add(key);
        if (key === "enter" && state === "ready") startGame();
    });
    document.addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()));
    window.addEventListener("blur", () => keys.clear());

    overlay.addEventListener("click", (event) => {
        const action = event.target.closest("[data-action]");
        if (!action) return;
        if (action.dataset.action === "start" || action.dataset.action === "restart") startGame();
        if (action.dataset.action === "continue") {
            beginRound();
            state = "playing";
            hideOverlay();
            updateHud();
        }
    });

    document.querySelectorAll(".upgrade-item").forEach((button) => {
        button.addEventListener("click", () => buyUpgrade(button.dataset.upgrade));
    });

    document.getElementById("design-list").addEventListener("click", (event) => {
        const button = event.target.closest("[data-design]");
        if (button && !button.disabled) buyDesign(button.dataset.design);
    });

    document.getElementById("sound-toggle").addEventListener("click", (event) => {
        soundEnabled = !soundEnabled;
        event.currentTarget.classList.toggle("is-muted", !soundEnabled);
        event.currentTarget.setAttribute("aria-label", soundEnabled ? "Mute sound" : "Enable sound");
        if (soundEnabled) tone(660, .09, "sine", .035);
    });

    showOverlay("NEON <span>ORBIT</span>", "Hold your ground. Clear 50 rounds across 10 sectors, earn credits, and upgrade your ship to survive the swarm.", "ARCADE SURVIVAL · 01 PLAYER", `<button class="primary-button" data-action="start">START FLIGHT&nbsp; →</button>`, "A / D TO MOVE  ·  SPACE TO FIRE");
    updateHud();
    requestAnimationFrame(frame);
})();
