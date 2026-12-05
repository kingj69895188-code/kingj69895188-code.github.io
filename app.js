/* PiRide — Testnet SDK plus local demo ride fallback. Keep API secrets on a trusted server. */
(() => {
  'use strict';
  const STORAGE = { rides: 'piride.rides.v1', history: 'piride.history.v1', balance: 'piride.balance.v1', activeRide: 'piride.activeRide.v1' };
  const BASE_FARES = { Bike: 500, Keke: 800, Car: 1500 };
  const NAIRA_PER_PI = 1000;
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; } };
  const persist = () => { localStorage.setItem(STORAGE.rides, JSON.stringify(rides)); localStorage.setItem(STORAGE.history, JSON.stringify(history)); localStorage.setItem(STORAGE.balance, JSON.stringify(balance)); if (activeRide) localStorage.setItem(STORAGE.activeRide, JSON.stringify(activeRide)); else localStorage.removeItem(STORAGE.activeRide); };
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const money = (n) => `₦${Math.round(n).toLocaleString('en-NG')}`;
  const piAmount = (n) => Number(n).toFixed(2);
  let rides = read(STORAGE.rides, []);
  let history = read(STORAGE.history, []);
  let balance = Number(read(STORAGE.balance, 10));
  let activeRide = read(STORAGE.activeRide, null);
  let selectedVehicle = 'Keke';
  let piUser = null;
  let toastTimer;

  function showToast(message) { const toast = $('toast'); toast.textContent = message; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 3000); }
  function showScreen(name) {
    document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
    $(`${name}-screen`)?.classList.add('active');
    document.querySelectorAll('.nav-item').forEach((el) => el.classList.toggle('active', el.dataset.tab === name));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (name === 'driver') renderRides(); if (name === 'wallet') renderWallet();
  }
  document.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => showScreen(el.dataset.go)));
  document.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => showScreen(el.dataset.tab)));
  function updateFare() { const naira = BASE_FARES[selectedVehicle] || 800; $('fare-pi').textContent = `π ${piAmount(naira / NAIRA_PER_PI)}`; $('fare-naira').textContent = money(naira); }
  document.querySelectorAll('.ride-card').forEach((card) => card.addEventListener('click', () => {
    document.querySelectorAll('.ride-card').forEach((item) => item.classList.remove('selected'));
    card.classList.add('selected'); selectedVehicle = card.dataset.vehicle;
    const radio = document.querySelector(`input[name="vehicle"][value="${selectedVehicle}"]`); if (radio) radio.checked = true;
    updateFare(); showScreen('ride');
  }));
  document.querySelectorAll('input[name="vehicle"]').forEach((radio) => radio.addEventListener('change', () => { selectedVehicle = radio.value; updateFare(); }));

  function renderActiveRide() {
    const card = $('active-ride-card');
    if (!card) return;
    if (!activeRide) { card.hidden = true; card.innerHTML = ''; return; }
    card.hidden = false;
    card.innerHTML = `<div class="active-ride-heading"><span class="searching-indicator"></span><div><span class="eyebrow">RIDE STATUS</span><h3>Searching for driver</h3></div><span class="active-ride-type">${escapeHtml(activeRide.vehicle)}</span></div><div class="active-route"><div><small>PICKUP</small><strong>${escapeHtml(activeRide.pickup)}</strong></div><div class="route-divider"></div><div><small>DESTINATION</small><strong>${escapeHtml(activeRide.destination)}</strong></div></div><div class="active-ride-bottom"><div class="active-fares"><strong>π ${piAmount(activeRide.farePi)}</strong><span>${money(activeRide.fareNaira)}</span></div><button class="button button-cancel" id="cancel-ride" type="button">Cancel ride</button></div>`;
    $('cancel-ride').addEventListener('click', cancelActiveRide);
  }
  function cancelActiveRide() {
    if (!activeRide) return;
    const cancelledId = activeRide.id;
    activeRide = null;
    rides = rides.filter((ride) => ride.id !== cancelledId);
    persist(); renderActiveRide(); renderRides();
    showToast('Ride cancelled.');
  }

  function initPi() {
    if (!window.Pi || typeof window.Pi.init !== 'function') return false;
    try { window.Pi.init({ version: '2.0', sandbox: true }); return true; }
    catch (error) { console.warn('Pi init failed:', error); return false; }
  }
  function onIncompletePaymentFound(payment) { console.info('Incomplete Pi payment; reconcile through trusted backend:', payment?.identifier || payment); }
  async function authenticatePi() {
    if (!initPi() || typeof window.Pi.authenticate !== 'function') throw new Error('Pi SDK unavailable');
    let timer;
    try {
      const auth = await Promise.race([window.Pi.authenticate(['username'], onIncompletePaymentFound), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Pi authentication timed out')), 8000); })]);
      piUser = auth?.user || null; $('wallet-label').textContent = piUser?.username ? `@${piUser.username}` : 'Pi connected';
      showToast('Pi Testnet connected'); return true;
    } finally { clearTimeout(timer); }
  }
  $('connect-wallet').addEventListener('click', async () => {
    const button = $('connect-wallet'); button.disabled = true;
    try { await authenticatePi(); }
    catch (error) { console.warn(error); piUser = null; $('wallet-label').textContent = 'Demo mode'; showToast('Pi login unavailable — demo rides still work.'); }
    finally { button.disabled = false; }
  });

  async function attemptPiPayment(ride) {
    try {
      if (!initPi() || typeof window.Pi.createPayment !== 'function') throw new Error('Pi SDK unavailable');
      if (!piUser) await authenticatePi();
      await window.Pi.createPayment({ amount: ride.farePi, memo: `PiRide ${ride.vehicle}: ${ride.pickup} to ${ride.destination}`, metadata: { rideId: ride.id, app: 'PiRide', network: 'testnet' } }, {
        onReadyForServerApproval: (paymentId) => console.info('Approval needs trusted backend /api/pi/approve:', paymentId),
        onReadyForServerCompletion: (paymentId, txid) => console.info('Completion needs trusted backend /api/pi/complete:', paymentId, txid),
        onCancel: () => showToast('Payment cancelled. Your demo ride request remains active.'),
        onError: (error) => { console.warn('Pi payment error:', error); showToast('Pi payment unavailable — demo ride remains active.'); }
      });
      showToast('Pi Testnet payment started');
    } catch (error) { console.warn(error); $('ride-notice').hidden = false; $('ride-notice').textContent = 'Pi login/payment unavailable. Your demo ride is still saved and visible on Home.'; showToast('Ride request saved in demo mode.'); }
  }

  $('ride-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const pickup = $('pickup').value.trim(), destination = $('destination').value.trim();
    if (!pickup || !destination) return;
    if (pickup.toLowerCase() === destination.toLowerCase()) { showToast('Pickup and destination must be different.'); return; }
    const vehicle = document.querySelector('input[name="vehicle"]:checked')?.value || selectedVehicle;
    const naira = BASE_FARES[vehicle] || 800;
    const ride = { id: window.crypto?.randomUUID ? crypto.randomUUID() : `ride-${Date.now()}`, pickup, destination, vehicle, fareNaira: naira, farePi: naira / NAIRA_PER_PI, status: 'Requested', createdAt: new Date().toISOString() };
    // Persist the local demo request immediately, before any optional Pi interaction.
    activeRide = ride; rides = [ride, ...rides.filter((item) => item.id !== ride.id)]; persist();
    renderActiveRide(); renderRides(); $('ride-notice').hidden = true;
    showScreen('home');
    showToast('Ride saved — searching for a driver.');
    // Pi is optional and must never hold up the ride-request experience.
    if (window.Pi && typeof window.Pi.createPayment === 'function') {
      void Promise.race([attemptPiPayment(ride), new Promise((resolve) => setTimeout(resolve, 9000))]);
    }
  });

  function renderRides() {
    const list = $('request-list'); if (!list) return;
    list.innerHTML = ''; $('driver-empty').hidden = rides.length > 0;
    rides.forEach((ride) => {
      const card = document.createElement('article'); card.className = 'request-card';
      const action = ride.status === 'Requested' ? `<button class="button button-primary" data-action="accept" data-id="${escapeHtml(ride.id)}">Accept ride</button>` : `<button class="button button-primary" data-action="complete" data-id="${escapeHtml(ride.id)}">Complete ride</button>`;
      card.innerHTML = `<div class="request-top"><div><strong>${escapeHtml(ride.vehicle)} · ${escapeHtml(ride.status)}</strong></div><div class="request-fare">π ${piAmount(ride.farePi)}<small>${money(ride.fareNaira)}</small></div></div><div class="route-row"><span>${escapeHtml(ride.pickup)} → ${escapeHtml(ride.destination)}</span></div><div class="request-actions">${action}<button class="button button-muted" data-action="remove" data-id="${escapeHtml(ride.id)}">Remove</button></div>`;
      list.appendChild(card);
    });
    list.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', () => {
      const ride = rides.find((item) => item.id === button.dataset.id); if (!ride) return;
      if (button.dataset.action === 'accept') { ride.status = 'Accepted'; persist(); renderRides(); showToast('Ride accepted'); }
      if (button.dataset.action === 'complete') { history.unshift({ title: `${ride.vehicle} ride · Completed`, route: `${ride.pickup} → ${ride.destination}`, amountPi: ride.farePi, amountNaira: ride.fareNaira, date: new Date().toISOString() }); if (activeRide?.id === ride.id) activeRide = null; rides = rides.filter((item) => item.id !== ride.id); persist(); renderActiveRide(); renderRides(); renderWallet(); showToast('Trip completed'); }
      if (button.dataset.action === 'remove') { if (activeRide?.id === ride.id) activeRide = null; rides = rides.filter((item) => item.id !== ride.id); persist(); renderActiveRide(); renderRides(); }
    }));
  }
  function renderWallet() {
    $('wallet-balance').textContent = piAmount(balance); $('wallet-naira').textContent = `≈ ${money(balance * NAIRA_PER_PI)}`;
    $('history-count').textContent = `${history.length} ${history.length === 1 ? 'transaction' : 'transactions'}`; $('history-empty').hidden = history.length > 0;
    const list = $('history-list'); list.innerHTML = '';
    history.forEach((item) => { const row = document.createElement('article'); row.className = 'history-item'; row.innerHTML = `<div class="history-info"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.route)}</small></div><div class="history-amount">π ${piAmount(item.amountPi)}<small>${money(item.amountNaira)}</small></div>`; list.appendChild(row); });
  }
  updateFare(); renderActiveRide(); renderRides(); renderWallet();
})();
