/* PiRide — Testnet Pi SDK integration with a guaranteed local fallback.
   API keys and Pi Platform secrets must only be used by a trusted backend. */
(() => {
  'use strict';

  const STORAGE = { rides: 'piride.rides.v1', history: 'piride.history.v1', balance: 'piride.balance.v1' };
  const BASE_FARES = { Bike: 500, Keke: 800, Car: 1500 };
  const NAIRA_PER_PI = 1000;

  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; } };
  const persist = () => { localStorage.setItem(STORAGE.rides, JSON.stringify(rides)); localStorage.setItem(STORAGE.history, JSON.stringify(history)); localStorage.setItem(STORAGE.balance, JSON.stringify(balance)); };
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const money = (n) => `₦${Math.round(n).toLocaleString('en-NG')}`;
  const piAmount = (n) => Number(n).toFixed(2);

  let rides = read(STORAGE.rides, []);
  let history = read(STORAGE.history, []);
  let balance = Number(read(STORAGE.balance, 10));
  let selectedVehicle = 'Keke';
  let piReady = false;
  let piUser = null;
  let toastTimer;

  function showToast(message) {
    const toast = $('toast'); toast.textContent = message; toast.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  function showScreen(name) {
    document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
    $(`${name}-screen`)?.classList.add('active');
    document.querySelectorAll('.nav-item').forEach((el) => el.classList.toggle('active', el.dataset.tab === name));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (name === 'driver') renderRides();
    if (name === 'wallet') renderWallet();
  }

  document.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => showScreen(el.dataset.go)));
  document.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => showScreen(el.dataset.tab)));

  function updateFare() {
    const naira = BASE_FARES[selectedVehicle] || 800;
    $('fare-pi').textContent = `π ${piAmount(naira / NAIRA_PER_PI)}`;
    $('fare-naira').textContent = money(naira);
  }

  document.querySelectorAll('.ride-card').forEach((card) => card.addEventListener('click', () => {
    document.querySelectorAll('.ride-card').forEach((item) => item.classList.remove('selected'));
    card.classList.add('selected'); selectedVehicle = card.dataset.vehicle;
    const radio = document.querySelector(`input[name="vehicle"][value="${selectedVehicle}"]`); if (radio) radio.checked = true;
    updateFare(); showScreen('ride');
  }));
  document.querySelectorAll('input[name="vehicle"]').forEach((radio) => radio.addEventListener('change', () => { selectedVehicle = radio.value; updateFare(); }));

  function initPiWithTimeout() {
    return new Promise((resolve) => {
      if (!window.Pi || typeof window.Pi.init !== 'function') { resolve(false); return; }
      try {
        window.Pi.init({ version: '2.0', sandbox: true });
        piReady = true;
        resolve(true);
      } catch (_) { resolve(false); }
    });
  }

  function onIncompletePaymentFound(payment) {
    // Production: send payment.identifier to a trusted backend for reconciliation.
    console.log('Incomplete Pi payment found:', payment?.identifier || payment);
  }

  async function authenticatePi() {
    if (!await initPiWithTimeout()) throw new Error('Pi SDK unavailable');
    if (typeof window.Pi.authenticate !== 'function') throw new Error('Pi authenticate unavailable');

    let timeout;
    const authPromise = window.Pi.authenticate(['username'], onIncompletePaymentFound);
    const timeoutPromise = new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Pi authentication timed out')), 8000); });
    try {
      const auth = await Promise.race([authPromise, timeoutPromise]);
      piUser = auth?.user || null;
      $('wallet-label').textContent = piUser?.username ? `@${piUser.username}` : 'Pi connected';
      showToast(piUser?.username ? `Connected as @${piUser.username}` : 'Pi Testnet connected');
      return true;
    } finally { clearTimeout(timeout); }
  }

  $('connect-wallet').addEventListener('click', async () => {
    const button = $('connect-wallet'); button.disabled = true;
    try { await authenticatePi(); }
    catch (error) {
      console.warn(error);
      piReady = false; piUser = null;
      $('wallet-label').textContent = 'Demo mode';
      showToast('Pi login unavailable — demo rides still work.');
    } finally { button.disabled = false; }
  });

  async function attemptPiPayment(ride) {
    try {
      if (!await initPiWithTimeout()) throw new Error('Pi SDK unavailable');
      if (!piUser) await authenticatePi();
      if (typeof window.Pi.createPayment !== 'function') throw new Error('Pi createPayment unavailable');

      const paymentData = {
        amount: ride.farePi,
        memo: `PiRide ${ride.vehicle}: ${ride.pickup} to ${ride.destination}`,
        metadata: { rideId: ride.id, app: 'PiRide-Nigeria', network: 'testnet' }
      };
      const callbacks = {
        onReadyForServerApproval: async (paymentId) => {
          // No API key belongs in browser JavaScript.
          // A real backend may approve here: POST /api/pi/approve { paymentId }
          console.log('Pi server approval requested:', paymentId);
        },
        onReadyForServerCompletion: async (paymentId, txid) => {
          // A real backend should verify and complete this transaction.
          console.log('Pi server completion requested:', paymentId, txid);
        },
        onCancel: () => showToast('Pi payment cancelled — demo ride already requested.'),
        onError: (error) => { console.warn('Pi payment error:', error); showToast('Pi payment unavailable — demo ride requested.'); }
      };

      await window.Pi.createPayment(paymentData, callbacks);
      showToast('Pi Testnet payment started');
      return true;
    } catch (error) {
      console.warn(error);
      $('ride-notice').hidden = false;
      $('ride-notice').textContent = 'Pi login/payment is unavailable. Your demo ride has still been requested.';
      showToast('Pi unavailable — ride requested in demo mode');
      return false;
    }
  }

  $('ride-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const pickup = $('pickup').value.trim();
    const destination = $('destination').value.trim();
    if (!pickup || !destination) return;
    if (pickup.toLowerCase() === destination.toLowerCase()) { showToast('Pickup and destination must be different.'); return; }

    const naira = BASE_FARES[selectedVehicle] || 800;
    const ride = {
      id: (window.crypto?.randomUUID ? crypto.randomUUID() : `ride-${Date.now()}`),
      pickup, destination,
      vehicle: document.querySelector('input[name="vehicle"]:checked')?.value || selectedVehicle,
      fareNaira: naira,
      farePi: naira / NAIRA_PER_PI,
      status: 'Requested', createdAt: new Date().toISOString()
    };

    rides.unshift(ride); persist(); renderRides();

    const button = $('pay-button');
    const label = $('pay-button-label');
    button.disabled = false;
    label.textContent = 'Request ride';

    if (window.Pi && typeof window.Pi.createPayment === 'function') {
      label.textContent = 'Checking Pi Testnet…';
      await Promise.race([attemptPiPayment(ride), new Promise((resolve) => setTimeout(resolve, 9000))]);
      label.textContent = 'Request ride';
    } else {
      $('ride-notice').hidden = false;
      $('ride-notice').textContent = 'Pi SDK is not loaded. Ride requested in demo mode.';
      showToast('Ride requested in demo mode');
    }
  });

  function renderRides() {
    const list = $('request-list'); list.innerHTML = '';
    $('driver-empty').hidden = rides.length > 0;
    rides.forEach((ride) => {
      const card = document.createElement('article'); card.className = 'request-card';
      const action = ride.status === 'Requested'
        ? `<button class="button button-primary" data-action="accept" data-id="${escapeHtml(ride.id)}">Accept ride</button>`
        : `<button class="button button-primary" data-action="complete" data-id="${escapeHtml(ride.id)}">Complete ride</button>`;
      card.innerHTML = `<div class="request-top"><div><strong>${escapeHtml(ride.vehicle)} · ${escapeHtml(ride.status)}</strong></div><div class="request-fare">π ${piAmount(ride.farePi)}<small>${money(ride.fareNaira)}</small></div></div><div class="route-row"><span>${escapeHtml(ride.pickup)} → ${escapeHtml(ride.destination)}</span></div><div class="request-actions">${action}<button class="button button-muted" data-action="remove" data-id="${escapeHtml(ride.id)}">Remove</button></div>`;
      list.appendChild(card);
    });
    list.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', () => {
      const ride = rides.find((item) => item.id === button.dataset.id); if (!ride) return;
      if (button.dataset.action === 'accept') { ride.status = 'Accepted'; persist(); renderRides(); showToast('Ride accepted'); }
      if (button.dataset.action === 'complete') { history.unshift({ title: `${ride.vehicle} ride · Completed`, route: `${ride.pickup} → ${ride.destination}`, amountPi: ride.farePi, amountNaira: ride.fareNaira, date: new Date().toISOString() }); rides = rides.filter((item) => item.id !== ride.id); persist(); renderRides(); renderWallet(); showToast('Trip completed'); }
      if (button.dataset.action === 'remove') { rides = rides.filter((item) => item.id !== ride.id); persist(); renderRides(); }
    }));
  }

  function renderWallet() {
    $('wallet-balance').textContent = piAmount(balance); $('wallet-naira').textContent = `≈ ${money(balance * NAIRA_PER_PI)}`;
    $('history-count').textContent = `${history.length} ${history.length === 1 ? 'transaction' : 'transactions'}`;
    $('history-empty').hidden = history.length > 0;
    const list = $('history-list'); list.innerHTML = '';
    history.forEach((item) => { const row = document.createElement('article'); row.className = 'history-item'; row.innerHTML = `<div class="history-info"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.route)}</small></div><div class="history-amount">π ${piAmount(item.amountPi)}<small>${money(item.amountNaira)}</small></div>`; list.appendChild(row); });
  }

  updateFare(); renderRides(); renderWallet();
})();
