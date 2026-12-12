// Subscribe to local Windows PC/SC smart card reader events on /kiosk and /card
// (EZ100PU chip card insertion, mute warning, and reload-bounce protection).
(function () {
  const statusEl = document.getElementById('reader-status');
  if (!statusEl || !('EventSource' in window)) return;

  const STORAGE_KEY = 'fitpulse_kiosk_last_tap';
  const SAME_CARD_COOLDOWN_MS = 4000;
  const NEXT_CARD_COOLDOWN_MS = 2500;

  function readLastTap() {
    try {
      const raw = window.sessionStorage?.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.at === 'number' ? parsed : null;
    } catch {
      return null;
    }
  }

  function writeLastTap(cardUid) {
    try {
      window.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify({ cardUid, at: Date.now() }));
    } catch {
      // Ignore storage quota or privacy-mode errors.
    }
  }

  const role = statusEl.dataset.readerRole;
  const source = new EventSource('/card-reader/events');

  function setStatus(state, text) {
    statusEl.dataset.state = state;
    statusEl.textContent = text;
  }

  source.onmessage = event => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!data || !data.event) return;

    if (data.event === 'idle') {
      setStatus('idle', '正在檢查本機讀卡機…');
      return;
    }

    if (data.event === 'no_reader') {
      setStatus('no_reader', 'ℹ️ 未偵測到本機 PC/SC 讀卡機（可直接使用免驅動 USB 鍵盤型讀卡機或手動輸入卡號）');
      return;
    }

    if (data.event === 'ready' || data.event === 'card_removed') {
      const readerLabel = data.reader ? `（${data.reader}）` : '';
      setStatus('ready', `🟢 本機讀卡機待命${readerLabel} — 請插入晶片卡`);
      return;
    }

    if (data.event === 'card_mute') {
      setStatus('card_mute', '⚠️ 偵測到插卡，但無法讀取晶片（請確認卡片有金色晶片，並檢查正反面是否插到底）');
      return;
    }

    if (data.event === 'card_inserted' && data.cardUid) {
      if (role === 'student') {
        const input = document.getElementById('card-uid');
        if (input && (!data.initial || !input.value.trim())) {
          input.value = data.cardUid;
        }
        setStatus('card_inserted', `💳 已讀取本機晶片卡（${data.cardType || 'CHIP'}：${data.cardUid}），請按「儲存卡片綁定」完成綁定。`);
        return;
      }

      if (role === 'kiosk') {
        const kioskRoot = document.querySelector('[data-kiosk-root]');
        const activeZone = kioskRoot ? (kioskRoot.dataset.activeZone || 'checkin') : 'checkin';

        if (activeZone === 'bind') {
          const bindInput = document.getElementById('kiosk-bind-card-uid');
          if (bindInput) bindInput.value = data.cardUid;
          setStatus('card_inserted', `💳 已讀取卡片（${data.cardUid}），填妥學生帳密後按「驗證並綁定卡片」。`);
          return;
        }

        const zoneMode = activeZone === 'checkout'
          ? (kioskRoot?.dataset.checkoutMode || 'card')
          : (kioskRoot?.dataset.checkinMode || 'card');
        const zoneLabel = activeZone === 'checkout' ? 'Check-out 離場' : 'Check-in 進場';

        if (zoneMode === 'card') {
          const cardInputId = activeZone === 'checkout' ? 'kiosk-checkout-card-uid' : 'kiosk-checkin-card-uid';
          const cardInput = document.getElementById(cardInputId);
          if (data.initial) {
            setStatus('card_inserted', `💳 卡片仍在讀卡機內（${data.cardUid}）— 請拔出卡片後再插卡辦理下一筆。`);
            return;
          }
          const last = readLastTap();
          if (last && Date.now() - last.at < SAME_CARD_COOLDOWN_MS && last.cardUid === data.cardUid) {
            setStatus('card_inserted', `⏳ 剛完成讀卡（${data.cardUid}），請拔出卡片稍候再刷。`);
            return;
          }
          if (last && Date.now() - last.at < NEXT_CARD_COOLDOWN_MS) {
            setStatus('card_inserted', '⏳ 請稍候片刻再感應下一張卡，讓上一筆結果保持顯示。');
            return;
          }
          if (cardInput && cardInput.form) {
            writeLastTap(data.cardUid);
            cardInput.value = data.cardUid;
            setStatus('card_inserted', `💳 偵測到晶片卡（${data.cardUid}），正在自動辦理 ${zoneLabel}…`);
            if (typeof cardInput.form.requestSubmit === 'function') {
              cardInput.form.requestSubmit();
            } else {
              cardInput.form.submit();
            }
            return;
          }
        }

        setStatus('card_inserted', `💳 已偵測到晶片卡（${data.cardUid}），請切換至 ${zoneLabel}區「刷卡模式」或拔卡重插。`);
      }
    }
  };
})();
