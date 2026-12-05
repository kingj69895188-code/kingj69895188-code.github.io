/* PiRide demo client. Driver Mode and Home share STORAGE.rides; the Home active card is derived from the first Requested ride in that exact array. */
(() => {
  'use strict';
  const STORAGE = { rides: 'piride.rides.v1', history: 'piride.history.v1', balance: 'piride.balance.v1' };
  const NAIRA_PER_PI = 1000;
  const BASE_FARES = { Bike: 500, Keke: 800, Car: 1500 };
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const $ = (selector) => document.querySelector(selector);
  const money = (value) => `₦${Math.round(value).toLocaleString('en-NG')}`;
  const pi = (value) => Number(value).toFixed(2);
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

  let rides = read(STORAGE.rides, []);
  let history = read(STORAGE.history, []);
  let balance = Number(read(STORAGE.balance, 10));
  let connectedUser = null;
  let piReady = false;
  let selectedVehicle = 'Keke';
  let toastTimer;
  const persist = () => {
    localStorage.setItem(STORAGE.rides, JSON.stringify(rides));
    localStorage.setItem(STORAGE.history, JSON.stringify(history));
    localStorage.setItem(STORAGE.balance, JSON.stringify(balance));
  };
  const activeRide = () => rides.find((ride) => ride.status === 'Requested') || null;

  function showToast(message) {
    const el = $('#toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
  }
  function showScreen(name) {
    const screen = document.getElementById(`${name}-screen`); if (!screen) return;
    document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
    screen.classList.add('active');
    document.querySelectorAll('.nav-item').forEach((el) => el.classList.toggle('active', el.dataset.tab === name));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (name === 'home') renderActiveRide();
    if (name === 'driver') renderRides();
    if (name === 'wallet') renderWallet();
  }
  document.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => showScreen(el.dataset.go)));
  document.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => showScreen(el.dataset.tab)));

  function fareNaira(vehicle = selectedVehicle) { return BASE_FARES[vehicle] || BASE_FARES.Keke; }
  function updateFare() {
    const fare = fareNaira();
    $('#fare-pi').textContent = `π ${pi(fare / NAIRA_PER_PI)}`;
    $('#fare-naira').textContent = money(fare);
  }
  document.querySelectorAll('.ride-card').forEach((card) => card.addEventListener('click', () => {
    document.querySelectorAll('.ride-card').forEach((item) => item.classList.remove('selected'));
    card.classList.add('selected'); selectedVehicle = card.dataset.vehicle;
    const radio = document.querySelector(`input[name="vehicle"][value="${selectedVehicle}"]`); if (radio) radio.checked = true;
    showScreen('ride'); updateFare();
  }));
  document.querySelectorAll('input[name="vehicle"]').forEach((radio) => radio.addEventListener('change', () => { selectedVehicle = radio.value; updateFare(); }));

  function renderActiveRide() {
    const card = $('#active-ride-card'); if (!card) return;
    const ride = activeRide();
    if (!ride) { card.hidden = true; card.replaceChildren(); return; }
    card.hidden = false;
    card.innerHTML = `<div class="active-ride-heading"><span class="searching-indicator"></span><div><span class="eyebrow">RIDE STATUS</span><h3>Searching for driver</h3></div><span class="active-ride-type">${escapeHtml(ride.vehicle || 'Ride')}</span></div><div class="active-route"><div><small>PICKUP</small><strong>${escapeHtml(ride.pickup || '')}</strong></div><div class="route-divider"></div><div><small>DESTINATION</small><strong>${escapeHtml(ride.destination || '')}</strong></div></div><div class="active-ride-bottom"><div class="active-fares"><strong>π ${pi(ride.farePi)}</strong><span>${money(ride.fareNaira)}</span></div><button class="button button-cancel" id="cancel-ride" type="button">Cancel ride</button></div>`;
    $('#cancel-ride').addEventListener('click', () => {
      rides = rides.filter((item) => item.id !== ride.id);
      persist(); renderActiveRide(); renderRides(); showToast('Ride cancelled.');
    });
  }

  function initPi() {
    if (!window.Pi || typeof window.Pi.init !== 'function') return false;
    try { window.Pi.init({ version: '2.0', sandbox: true }); piReady = true; return true; }
    catch (error) { console.warn('Pi init failed:', error); return false; }
  }
  function onIncompletePaymentFound(payment) { console.info('Incomplete Pi payment; reconcile through trusted backend:', payment?.identifier || payment); }
  async function connectPi() {
    if (!initPi() || typeof window.Pi.authenticate !== 'function') throw new Error('Pi SDK unavailable');
    const auth = await Promise.race([
      window.Pi.authenticate(['username'], onIncompletePaymentFound),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Pi authentication timed out')), 8000))
    ]);
    connectedUser = auth?.user || null;
    $('#wallet-label').textContent = connectedUser?.username ? `@${connectedUser.username}` : 'Pi connected';
  }
  $('#connect-wallet').addEventListener('click', async () => {
    const button = $('#connect-wallet'); button.disabled = true;
    try { await connectPi(); showToast('Pi Testnet connected.'); }
    catch (error) { console.warn(error); showToast('Pi unavailable — demo rides still work.'); }
    finally { button.disabled = false; }
  });

  async function tryPiPayment(ride) {
    try {
      if (!initPi() || typeof window.Pi.createPayment !== 'function') throw new Error('Pi payment SDK unavailable');
      if (!connectedUser) await connectPi();
      await window.Pi.createPayment({ amount: ride.farePi, memo: `PiRide ${ride.vehicle}: ${ride.pickup} to ${ride.destination}`, metadata: { rideId: ride.id } }, {
        onReadyForServerApproval: (paymentId) => console.info('Approval requires a trusted backend:', paymentId),
        onReadyForServerCompletion: (paymentId, txid) => console.info('Completion requires a trusted backend:', paymentId, txid),
        onCancel: () => showToast('Payment cancelled. Ride request remains active.'),
        onError: (error) => { console.warn('Pi payment error:', error); showToast('Pi payment unavailable — ride remains active.'); }
      });
    } catch (error) {
      console.warn(error);
      const notice = $('#ride-notice'); notice.hidden = false; notice.textContent = 'Pi is unavailable. Your demo ride request is still active.';
    }
  }
  $('#ride-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const pickup = $('#pickup').value.trim(), destination = $('#destination').value.trim();
    if (!pickup || !destination) return;
    if (pickup.toLowerCase() === destination.toLowerCase()) { showToast('Pickup and destination must be different.'); return; }
    const vehicle = document.querySelector('input[name="vehicle"]:checked')?.value || selectedVehicle;
    const naira = fareNaira(vehicle);
    const ride = { id: window.crypto?.randomUUID ? crypto.randomUUID() : `ride-${Date.now()}`, pickup, destination, vehicle, fareNaira: naira, farePi: naira / NAIRA_PER_PI, status: 'Requested', createdAt: new Date().toISOString() };
    // Same rides array and piride.rides.v1 storage key consumed by Driver Mode.
    rides.unshift(ride); persist(); renderActiveRide(); renderRides(); $('#ride-notice').hidden = true;
    showScreen('home'); showToast('Ride saved — searching for a driver.');
    if (window.Pi) void tryPiPayment(ride);
  });

  function renderRides() {
    const list = $('#request-list'); if (!list) return;
    list.innerHTML = ''; $('#driver-empty').hidden = rides.length > 0;
    rides.forEach((ride) => {
      const card = document.createElement('article'); card.className = 'request-card';
      const status = ride.status || 'Requested';
      const action = status === 'Requested'
        ? `<button class="button button-primary" data-action="accept" data-id="${escapeHtml(ride.id)}">Accept ride</button>`
        : `<button class="button button-primary" data-action="complete" data-id="${escapeHtml(ride.id)}">Complete ride</button>`;
      card.innerHTML = `<div class="request-top"><div><strong>${escapeHtml(ride.vehicle)} ride · ${escapeHtml(status)}</strong></div><div class="request-fare">π ${pi(ride.farePi)}<small>${money(ride.fareNaira)}</small></div></div><div class="route-row"><span>${escapeHtml(ride.pickup)} → ${escapeHtml(ride.destination)}</span></div><div class="request-actions">${action}<button class="button button-muted" data-action="remove" data-id="${escapeHtml(ride.id)}">Remove</button></div>`;
      list.appendChild(card);
    });
    list.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', () => {
      const ride = rides.find((item) => item.id === button.dataset.id); if (!ride) return;
      if (button.dataset.action === 'accept') { ride.status = 'Accepted'; persist(); renderRides(); renderActiveRide(); showToast('Ride accepted.'); }
      if (button.dataset.action === 'complete') {
        history.unshift({ id: ride.id, title: `${ride.vehicle} ride · Completed`, route: `${ride.pickup} → ${ride.destination}`, amountPi: ride.farePi, amountNaira: ride.fareNaira, date: new Date().toISOString() });
        rides = rides.filter((item) => item.id !== ride.id); persist(); renderRides(); renderActiveRide(); renderWallet(); showToast('Trip completed.');
      }
      if (button.dataset.action === 'remove') { rides = rides.filter((item) => item.id !== ride.id); persist(); renderRides(); renderActiveRide(); }
    }));
  }
  function renderWallet() {
    $('#wallet-balance').textContent = pi(balance); $('#wallet-naira').textContent = `≈ ${money(balance * NAIRA_PER_PI)}`;
    $('#history-count').textContent = `${history.length} ${history.length === 1 ? 'transaction' : 'transactions'}`;
    $('#history-empty').hidden = history.length > 0;
    const list = $('#history-list'); list.innerHTML = '';
    history.forEach((item) => {
      const row = document.createElement('article'); row.className = 'history-item';
      row.innerHTML = `<span class="history-icon">✓</span><div class="history-info"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.route)}</small></div><div class="history-amount">π ${pi(item.amountPi)}<small>${money(item.amountNaira)}</small></div>`;
      list.appendChild(row);
    });
  }
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE.rides) { rides = read(STORAGE.rides, []); renderActiveRide(); renderRides(); }
  });
  updateFare(); renderActiveRide(); renderRides(); renderWallet();
})();
