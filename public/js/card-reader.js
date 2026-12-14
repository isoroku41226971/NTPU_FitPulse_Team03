// Subscribe to local Windows PC/SC smart card reader events on /kiosk
// (EZ100PU chip card insertion, mute warning, and reload-bounce protection).
(function () {
  const statusEl = document.getElementById('reader-status');
  if (!statusEl || !('EventSource' in window)) return;
  // English / Chinese (FP-110): the page's <html lang> picks the message.
  const english = document.documentElement.lang === 'en';
  const say = (zh, en) => (english ? en : zh);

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

  function setStatus(state, text) {
    statusEl.dataset.state = state;
    statusEl.textContent = text;
  }

  function handleReaderEvent(event) {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!data || !data.event) return;

    if (data.event === 'idle') {
      setStatus('idle', say('正在檢查本機讀卡機…', 'Checking the local card reader…'));
      return;
    }

    if (data.event === 'no_reader') {
      setStatus('no_reader', say('ℹ️ 未偵測到本機 PC/SC 讀卡機（可直接使用免驅動 USB 鍵盤型讀卡機或手動輸入卡號）',
        'ℹ️ No local PC/SC reader found (a plug-and-play USB keyboard reader or typing the card number still works)'));
      return;
    }

    if (data.event === 'ready' || data.event === 'card_removed') {
      const readerLabel = data.reader ? say(`（${data.reader}）`, ` (${data.reader})`) : '';
      setStatus('ready', say(`🟢 本機讀卡機待命${readerLabel} — 請插入晶片卡`, `🟢 Card reader ready${readerLabel} — insert a chip card`));
      return;
    }

    if (data.event === 'card_mute') {
      setStatus('card_mute', say('⚠️ 偵測到插卡，但無法讀取晶片（請確認卡片有金色晶片，並檢查正反面是否插到底）',
        '⚠️ Card inserted but the chip cannot be read (check the card has a gold chip, the right side up, pushed all the way in)'));
      return;
    }

    if (data.event === 'card_inserted' && data.cardUid) {
      if (role === 'kiosk') {
        const kioskRoot = document.querySelector('[data-kiosk-root]');
        const activeZone = kioskRoot ? (kioskRoot.dataset.activeZone || 'checkin') : 'checkin';

        if (activeZone === 'bind') {
          const bindInput = document.getElementById('kiosk-bind-card-uid');
          if (bindInput) bindInput.value = data.cardUid;
          setStatus('card_inserted', say(`💳 已讀取卡片（${data.cardUid}），填妥學生帳密後按「驗證並綁定卡片」。`,
            `💳 Card read (${data.cardUid}). Enter the student account and password, then press “Log in and link card”.`));
          return;
        }

        const zoneMode = activeZone === 'checkout'
          ? (kioskRoot?.dataset.checkoutMode || 'card')
          : (kioskRoot?.dataset.checkinMode || 'card');
        const zoneLabel = activeZone === 'checkout' ? say('Check-out 離場', 'Check-out') : say('Check-in 進場', 'Check-in');

        if (zoneMode === 'card') {
          const cardInputId = activeZone === 'checkout' ? 'kiosk-checkout-card-uid' : 'kiosk-checkin-card-uid';
          const cardInput = document.getElementById(cardInputId);
          if (data.initial) {
            setStatus('card_inserted', say(`💳 卡片仍在讀卡機內（${data.cardUid}）— 請拔出卡片後再插卡辦理下一筆。`,
              `💳 The card is still in the reader (${data.cardUid}) — remove it before the next one.`));
            return;
          }
          const last = readLastTap();
          if (last && Date.now() - last.at < SAME_CARD_COOLDOWN_MS && last.cardUid === data.cardUid) {
            setStatus('card_inserted', say(`⏳ 剛完成讀卡（${data.cardUid}），請拔出卡片稍候再刷。`,
              `⏳ Card just read (${data.cardUid}). Remove it and wait a moment before tapping again.`));
            return;
          }
          if (last && Date.now() - last.at < NEXT_CARD_COOLDOWN_MS) {
            setStatus('card_inserted', say('⏳ 請稍候片刻再感應下一張卡，讓上一筆結果保持顯示。', '⏳ Wait a moment before the next card so the last result stays on screen.'));
            return;
          }
          if (cardInput && cardInput.form) {
            writeLastTap(data.cardUid);
            cardInput.value = data.cardUid;
            setStatus('card_inserted', say(`💳 偵測到晶片卡（${data.cardUid}），正在自動辦理 ${zoneLabel}…`, `💳 Chip card found (${data.cardUid}), doing ${zoneLabel}…`));
            if (typeof cardInput.form.requestSubmit === 'function') {
              cardInput.form.requestSubmit();
            } else {
              cardInput.form.submit();
            }
            return;
          }
        }

        setStatus('card_inserted', say(`💳 已偵測到晶片卡（${data.cardUid}），請切換至 ${zoneLabel}區「刷卡模式」或拔卡重插。`,
          `💳 Chip card found (${data.cardUid}). Switch the ${zoneLabel} section to “Card”, or remove and reinsert the card.`));
      }
    }
  }

  if (window.location.origin !== 'https://ntpu-fitpulse-team03.onrender.com') {
    const source = new EventSource('/card-reader/events');
    source.onmessage = handleReaderEvent;
    return;
  }

  const controls = document.getElementById('hosted-reader-controls');
  const codeInput = document.getElementById('reader-pairing-code');
  const connectButton = document.getElementById('connect-hosted-reader');
  const disconnectButton = document.getElementById('disconnect-hosted-reader');
  const PAIRING_KEY = 'fitpulse_reader_pairing';
  let activeRequest = null;

  function rememberedCode(value) {
    try {
      if (value === undefined) return window.sessionStorage.getItem(PAIRING_KEY);
      if (value === null) window.sessionStorage.removeItem(PAIRING_KEY);
      else window.sessionStorage.setItem(PAIRING_KEY, value);
    } catch {
      // The reader still works until navigation when browser storage is unavailable.
    }
  }

  async function readHostedEvents(body) {
    const reader = body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buffer += value;
        let end;
        while ((end = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (block.startsWith('data: ') && !document.hidden) handleReaderEvent({ data: block.slice(6) });
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  async function connectHostedReader(code) {
    if (activeRequest) return;
    if (!/^[A-Za-z0-9_-]{32}$/.test(code)) {
      setStatus('idle', say('請輸入讀卡連線程式顯示的 32 碼配對碼。', 'Enter the 32-character pairing code shown by the card-reader program.'));
      return;
    }
    const request = new AbortController();
    activeRequest = request;
    connectButton.disabled = true;
    disconnectButton.hidden = false;
    setStatus('idle', say('正在連接本機讀卡機…', 'Connecting to the local card reader…'));
    try {
      const response = await fetch('http://127.0.0.1:43197/card-reader/events', {
        headers: { Authorization: 'Bearer ' + code },
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: request.signal,
      });
      if (response.status === 401) {
        rememberedCode(null);
        setStatus('idle', say('配對碼已失效或不正確，請重新輸入連線程式目前顯示的配對碼。', 'The pairing code is wrong or expired. Enter the code the program shows now.'));
        return;
      }
      if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
        throw new Error('Reader stream unavailable');
      }
      rememberedCode(code);
      codeInput.value = '';
      setStatus('idle', say('已連接本機讀卡程式，正在偵測讀卡機…', 'Connected to the card-reader program, looking for the reader…'));
      await readHostedEvents(response.body);
      if (!request.signal.aborted) setStatus('idle', say('讀卡連線已中斷，請確認本機程式仍在執行後重新連接。', 'The reader connection was lost. Check the program is still running and reconnect.'));
    } catch {
      if (!request.signal.aborted) setStatus('idle', say('無法連接本機讀卡機。請確認程式已啟動，並允許瀏覽器存取本機網路。', 'Cannot reach the local card reader. Check the program is running and allow the browser to access the local network.'));
    } finally {
      activeRequest = null;
      connectButton.disabled = false;
      disconnectButton.hidden = true;
    }
  }

  controls.hidden = false;
  setStatus('idle', say('尚未連接本機讀卡機。', 'No local card reader connected.'));
  connectButton.addEventListener('click', () => connectHostedReader(codeInput.value.trim() || rememberedCode() || ''));
  disconnectButton.addEventListener('click', () => {
    rememberedCode(null);
    activeRequest?.abort();
    setStatus('idle', say('已中斷本機讀卡連線。', 'Card reader disconnected.'));
  });
  const code = rememberedCode();
  if (code) connectHostedReader(code);
})();
