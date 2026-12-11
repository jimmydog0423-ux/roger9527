
(() => {
  "use strict";

  const config = window.APP_CONFIG || {};
  const api = window.APP_WORKER;
  const $ = (selector) => document.querySelector(selector);
  const numberText = (value) => Number(value).toLocaleString("zh-TW");
  const VISITOR_KEY = "rogerPrayVisitorId"; // 和原網站共用匿名訪客
  const LAST_PRAY_KEY = "roger_pray_last_time"; // 和原網站共用冷卻時間
  const FISH_KEY = "roger_memorial_woodfish_count";
  const SOUND_KEY = "roger_memorial_sound_off";
  const COOLDOWN = 60 * 1000;
  let prayPending = false;
  let statsLoading = false;
  let audioContext = null;
  let toastTimer = null;
  let soundEnabled = readStorage(SOUND_KEY) !== "1";
  let knockCount = Math.max(0, Number(readStorage(FISH_KEY)) || 0);

  function readStorage(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }
  function writeStorage(key, value) {
    try { localStorage.setItem(key, String(value)); } catch (_) { /* private mode */ }
  }
  function visitorId() {
    let id = readStorage(VISITOR_KEY);
    if (!id) {
      id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().replaceAll("-", "_")
        : "visitor_" + Date.now() + "_" + Math.random().toString(36).slice(2);
      writeStorage(VISITOR_KEY, id);
    }
    return id;
  }
  function toast(message) {
    const el = $("#toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3500);
  }
  function updateStats(data, source = "已連線") {
    if (!data || data.success !== true) throw new Error("統計服務回傳格式不正確");
    if (![data.totalCount, data.totalVisitors].every((v) => Number.isFinite(Number(v)) && Number(v) >= 0)) {
      throw new Error("統計服務未回傳正確人數");
    }
    $("#totalVisitors").textContent = numberText(data.totalVisitors);
    $("#totalIncense").textContent = numberText(data.totalCount);
    $("#myIncense").textContent = numberText(data.visitorCount || 0);
    $("#statsStatus").textContent = "全站香火統計已連線（" + source + " Worker）· 僅進站及手動操作時更新";
  }
  async function fetchStats() {
    if (statsLoading || prayPending) return;
    statsLoading = true;
    const btn = $("#prayRefreshBtn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "查詢中…";
    }
    try {
      const { data, source } = await api.getPrayStats(visitorId());
      updateStats(data, source);
    } catch (error) {
      console.warn("上香統計連線失敗：", error);
      $("#statsStatus").textContent = "兩個 Worker 均無法提供統計，請按重新查詢；請確認 D1 綁定與 CORS";
      // 未取得資料時保持「—」，不將錯誤當作 0 人。
    } finally {
      statsLoading = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = "重新查詢香火";
      }
    }
  }

  function incenseStick() {
    const holder = $("#incenseSticks");
    const stick = document.createElement("span");
    const smoke = document.createElement("span");
    stick.className = "joss";
    smoke.className = "stick-smoke";
    stick.style.setProperty("--pos", (21 + Math.random() * 56) + "%");
    stick.style.setProperty("--tilt", (-9 + Math.random() * 18) + "deg");
    smoke.style.animationDelay = (-Math.random() * 3) + "s";
    stick.appendChild(smoke);
    holder.appendChild(stick);
    while (holder.children.length > 9) holder.firstElementChild.remove();
  }
  function paperBurst(x, y, count = 14) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const layer = $("#effectLayer");
    for (let i = 0; i < count; i++) {
      const piece = document.createElement("span");
      piece.className = "effect-paper";
      piece.style.left = (x + (Math.random() - .5) * 35) + "px";
      piece.style.top = y + "px";
      piece.style.setProperty("--fly-x", ((Math.random() - .5) * 460) + "px");
      piece.style.setProperty("--fly-y", (-100 - Math.random() * 250) + "px");
      piece.style.setProperty("--spin", ((Math.random() - .5) * 820) + "deg");
      piece.style.animationDelay = (Math.random() * .18) + "s";
      layer.appendChild(piece);
      setTimeout(() => piece.remove(), 2300);
    }
  }
  function floatingText(x, y, label) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const text = document.createElement("span");
    text.className = "floating-blessing";
    text.textContent = label;
    text.style.left = x + "px";
    text.style.top = y + "px";
    $("#effectLayer").appendChild(text);
    setTimeout(() => text.remove(), 1600);
  }
  function audio() {
    if (!soundEnabled) return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioContext) audioContext = new Ctx();
    if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
    return audioContext;
  }
  function tone(freq, duration, type = "sine", volume = .18) {
    const ctx = audio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * .53), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + .02);
  }
  function playMokugyo() {
    tone(185, .17, "triangle", .27);
    tone(310, .08, "sine", .095);
  }
  function playBell() {
    tone(780, 1.1, "sine", .085);
    tone(1160, .75, "sine", .04);
  }
  function showCooldown() {
    const button = $("#prayBtn");
    if (prayPending) {
      button.disabled = true;
      button.textContent = "香火紀錄中…";
      return;
    }
    const left = COOLDOWN - (Date.now() - (Number(readStorage(LAST_PRAY_KEY)) || 0));
    if (left > 0) {
      button.disabled = true;
      button.textContent = "請 " + Math.ceil(left / 1000) + " 秒後再上香";
    } else {
      button.disabled = false;
      button.textContent = "誠心上香 · 敬獻一炷";
    }
  }
  async function pray() {
    if (prayPending) return;
    const remaining = COOLDOWN - (Date.now() - (Number(readStorage(LAST_PRAY_KEY)) || 0));
    if (remaining > 0) {
      toast("一分鐘只能上香一次，請再等 " + Math.ceil(remaining / 1000) + " 秒");
      return;
    }
    prayPending = true;
    showCooldown();
    incenseStick();
    const rect = $("#prayBtn").getBoundingClientRect();
    paperBurst(rect.left + rect.width / 2, rect.top + rect.height / 2, 17);
    const urnRect = $("#incenseUrn").getBoundingClientRect();
    floatingText(urnRect.left + urnRect.width / 2, urnRect.top, "一路好走，下次記得開台");
    playBell();
    try {
      // POST 僅向已驗證有上香服務的 Worker 寫入；結果不明時不自動重送。
      const { data, source } = await api.postPray(visitorId());
      updateStats(data, source);
      writeStorage(LAST_PRAY_KEY, Date.now());
      toast("上香成功！已記錄至" + source + " Worker");
    } catch (error) {
      console.warn("上香寫入尚未確認：", error);
      $("#statsStatus").textContent = "上香紀錄未確認；可按「重新查詢香火」核對全站數字";
      toast("香已點燃，但雲端紀錄未確認，請勿連續重複送出");
    } finally {
      prayPending = false;
      showCooldown();
    }
  }

  // Preload the supplied animated sticker so the first knock is responsive.
  const woodfishGif = new Image();
  woodfishGif.src = "assets/images/429200.gif";

  function showWoodfishGif(rect) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const layer = $("#effectLayer");
    if (!layer) return;
    const active = layer.querySelectorAll(".woodfish-gif");
    if (active.length >= 12) active[0].remove();
    const sticker = document.createElement("img");
    sticker.className = "woodfish-gif";
    sticker.alt = "";
    sticker.setAttribute("aria-hidden", "true");
    sticker.draggable = false;
    const side = knockCount % 2 === 0 ? 1 : -1;
    const x = rect.left + rect.width / 2 + side * (48 + Math.random() * 22);
    sticker.style.left = Math.max(58, Math.min(window.innerWidth - 58, x)) + "px";
    sticker.style.top = Math.max(112, rect.top + 10) + "px";
    sticker.addEventListener("error", () => sticker.remove(), { once: true });
    sticker.addEventListener("animationend", () => sticker.remove(), { once: true });
    sticker.src = woodfishGif.src;
    layer.appendChild(sticker);
    setTimeout(() => sticker.remove(), 2000);
  }

  function hitWoodfish() {
    knockCount += 1;
    writeStorage(FISH_KEY, knockCount);
    $("#woodfishCount").textContent = numberText(knockCount);
    const button = $("#woodfishBtn");
    button.classList.remove("hit");
    void button.offsetWidth;
    button.classList.add("hit");
    setTimeout(() => button.classList.remove("hit"), 240);
    const rect = button.getBoundingClientRect();
    showWoodfishGif(rect);
    floatingText(rect.left + rect.width / 2, rect.top + 22, "功德 +1");
    playMokugyo();
    if (knockCount === 83) toast("功德 83！羅傑的智商也剛好是 83");
    else if (knockCount % 100 === 0) {
      paperBurst(rect.left + rect.width / 2, rect.top + 20, 20);
      toast("木魚百連擊！功德無量，開台機率仍然未知");
    }
  }

  async function share() {
    const data = { title: "羅傑 Roger9527 線上追思靈堂", text: "來替羅傑上香，敲一下木魚。純屬惡搞創作！", url: window.location.href };
    try {
      if (navigator.share) {
        await navigator.share(data);
      } else if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(data.url);
        toast("靈堂網址已複製，快請好傑寶來上香");
      } else {
        toast("請複製瀏覽器網址分享給朋友");
      }
    } catch (err) {
      if (err.name !== "AbortError") toast("分享未成功，請直接複製網址");
    }
  }


  // 遺照五次點擊彩蛋。每次新開頁面都從上層照片開始，不跨裝置記錄。
  let portraitClicks = 0;
  const portraitButton = $("#portraitRevealBtn");
  portraitButton?.addEventListener("click", () => {
    if (portraitClicks >= 5) return;
    portraitClicks += 1;
    if (portraitClicks === 5) {
      portraitButton.classList.add("is-revealed");
      portraitButton.setAttribute("aria-label", "已揭曉羅傑原本的黑白遺照");
      playBell();
      toast("遺照彩蛋揭曉！祝 V 仔獸早日誕生！");
    }
  });

  // 每個瀏覽器分頁首次開啟顯示一次公告，並保留頁面內聲明。
  const notice = $("#parodyAnnouncement");
  const announcementKey = "roger_memorial_parody_notice_seen_v1";
  function closeAnnouncement() {
    notice.hidden = true;
    document.body.classList.remove("announcement-active");
    try { sessionStorage.setItem(announcementKey, "1"); } catch (_) {}
    $("#portraitRevealBtn")?.focus({preventScroll:true});
  }
  function openAnnouncement() {
    notice.hidden = false;
    document.body.classList.add("announcement-active");
    $("#announcementCloseBtn")?.focus({preventScroll:true});
  }
  $("#announcementCloseBtn")?.addEventListener("click", closeAnnouncement);
  notice?.querySelector("[data-close-announcement]")?.addEventListener("click", closeAnnouncement);
  notice?.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeAnnouncement();
    }
    if (event.key === "Tab") {
      // 唯一可操作元件：保持焦點在關閉按鈕，避免穿透背景。
      event.preventDefault();
      $("#announcementCloseBtn")?.focus();
    }
  });
  let announcementSeen = false;
  try { announcementSeen = sessionStorage.getItem(announcementKey) === "1"; } catch (_) {}
  if (notice && !announcementSeen) openAnnouncement();

  $("#prayBtn").addEventListener("click", pray);
  $("#prayRefreshBtn")?.addEventListener("click", fetchStats);
  $("#woodfishBtn").addEventListener("click", hitWoodfish);
  $("#shareBtn").addEventListener("click", share);
  $("#soundToggle").addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    writeStorage(SOUND_KEY, soundEnabled ? "0" : "1");
    $("#soundToggle").textContent = soundEnabled ? "音效：開" : "音效：關";
    $("#soundToggle").setAttribute("aria-pressed", String(soundEnabled));
    if (soundEnabled) playMokugyo();
  });
  $("#soundToggle").textContent = soundEnabled ? "音效：開" : "音效：關";
  $("#soundToggle").setAttribute("aria-pressed", String(soundEnabled));
  $("#woodfishCount").textContent = numberText(knockCount);
  showCooldown();
  fetchStats();
  setInterval(showCooldown, 1000);

})();
