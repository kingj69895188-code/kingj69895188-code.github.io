/* PiRide demo client. Pi payments require a trusted server to approve/complete
   transactions and verify callbacks. Never put a Pi API key/secret in browser code. */
(() => {
  'use strict';
  const STORAGE = { rides: 'piride.rides.v1', history: 'piride.history.v1', balance: 'piride.balance.v1' };
  const NAIRA_PER_PI = 1000; // Demo estimate only; replace with your trusted fare/rate service.
  const BASE_FARES = { Bike: 500, Keke: 800, Car: 1500 };
  const read = (key, fallback) => { try { const value = JSON.parse(localStorage.getItem(key)); return value ?? fallback; } catch { return fallback; } };
  let rides = read(STORAGE.rides, []);
  let history = read(STORAGE.history, []);
  let balance = Number(read(STORAGE.balance, 10));
  let piReady = false;
  let connectedUser = null;
  let selectedVehicle = 'Keke';
  let toastTimer;
  const $ = (selector) => document.querySelector(selector);
  const money = (value) => `₦${Math.round(value).toLocaleString('en-NG')}`;
  const pi = (value) => Number(value).toFixed(2);
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const persist = () => { localStorage.setItem(STORAGE.rides, JSON.stringify(rides)); localStorage.setItem(STORAGE.history, JSON.stringify(history)); localStorage.setItem(STORAGE.balance, JSON.stringify(balance)); };
  function showToast(message) { const el = $('#toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3000); }
  function showScreen(name) {
    const screen = document.getElementById(`${name}-screen`);
    if (!screen) return;
    document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
    screen.classList.add('active');
    document.querySelectorAll('.nav-item').forEach((el) => el.classList.toggle('active', el.dataset.tab === name));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (name === 'driver') renderRides();
    if (name === 'wallet') renderWallet();
  }
  document.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => showScreen(el.dataset.go)));
  document.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => showScreen(el.dataset.tab)));
  document.querySelectorAll('.ride-card').forEach((card) => card.addEventListener('click', () => {
    document.querySelectorAll('.ride-card').forEach((item) => item.classList.remove('selected'));
    card.classList.add('selected'); selectedVehicle = card.dataset.vehicle;
    const radio = document.querySelector(`input[name="vehicle"][value="${selectedVehicle}"]`); if (radio) radio.checked = true;
    showScreen('ride'); updateFare();
  }));
  document.querySelectorAll('input[name="vehicle"]').forEach((radio) => radio.addEventListener('change', () => { selectedVehicle = radio.value; updateFare(); }));

  function fareNaira() { return BASE_FARES[selectedVehicle] || BASE_FARES.Keke; }
  function updateFare() { $('#fare-pi').textContent = `π ${pi(fareNaira() / NAIRA_PER_PI)}`; $('#fare-naira').textContent = money(fareNaira()); }
  function addRideToWallet(ride, status) {
    history.unshift({ id: ride.id, title: `${ride.vehicle} ride · ${status}`, route: `${ride.pickup} → ${ride.destination}`, amountPi: ride.farePi, amountNaira: ride.fareNaira, date: new Date().toISOString(), status });
    // Demo ledger only. Real Pi balance is maintained by Pi Wallet, not this page.
    if (status === 'Paid') balance = Math.max(0, balance - ride.farePi);
    persist();
  }
  async function connectPi() {
    if (!window.Pi || !window.Pi.init) { showToast('Open PiRide in the Pi Browser to connect your Pi Wallet.'); return; }
    try {
      if (!piReady) { window.Pi.init({ version: '2.0', sandbox: true }); piReady = true; }
      const auth = await window.Pi.authenticate(['username'], onIncompletePaymentFound);
      connectedUser = auth.user;
      $('#wallet-label').textContent = auth.user?.username ? `@${auth.user.username}` : 'Pi connected';
      showToast(`Connected to Pi Testnet${auth.user?.username ? ` as @${auth.user.username}` : ''}.`);
    } catch (error) { console.error('Pi authentication failed:', error); showToast('Pi connection failed. Try again in Pi Browser.'); }
  }
  function onIncompletePaymentFound(payment) {
    console.info('Incomplete Pi payment needs server-side reconciliation:', payment);
    // Production: send payment.identifier to your trusted backend for reconciliation.
  }
  $('#connect-wallet').addEventListener('click', connectPi);

  async function payWithPi(ride) {
    if (!window.Pi || !window.Pi.createPayment) {
      $('#ride-notice').hidden = false;
      $('#ride-notice').textContent = 'Pi SDK is unavailable here. Open this site in Pi Browser to authenticate and pay on Testnet.';
      showToast('Open Pi Browser to make a Pi Testnet payment.'); return false;
    }
    if (!connectedUser) {
      try {
        if (!piReady) { window.Pi.init({ version: '2.0', sandbox: true }); piReady = true; }
        const auth = await window.Pi.authenticate(['username'], onIncompletePaymentFound);
        connectedUser = auth.user;
        $('#wallet-label').textContent = auth.user?.username ? `@${auth.user.username}` : 'Pi connected';
      } catch (error) { console.error('Pi authentication failed:', error); showToast('Connect your Pi Wallet first.'); return false; }
    }
    const paymentData = { amount: ride.farePi, memo: `PiRide ${ride.vehicle}: ${ride.pickup} to ${ride.destination}`, metadata: { rideId: ride.id } };
    const callbacks = {
      onReadyForServerApproval: async (paymentId) => {
        // Replace with your trusted backend route. It should use API_KEY server-side only.
        const response = await fetch('/api/pi/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentId }) });
        if (!response.ok) throw new Error('Server approval endpoint is not configured.');
      },
      onReadyForServerCompletion: async (paymentId, txid) => {
        // Verify the transaction and complete it via Pi Platform API on your backend.
        const response = await fetch('/api/pi/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentId, txid }) });
        if (!response.ok) throw new Error('Server completion endpoint is not configured.');
        rides = rides.filter((item) => item.id !== ride.id);
        addRideToWallet(ride, 'Paid');
        showToast('Pi payment confirmed! Your ride is on its way.');
        renderRides(); renderWallet();
      },
      onCancel: (paymentId) => { console.info('Pi payment cancelled:', paymentId); showToast('Payment cancelled.'); },
      onError: (error, payment) => { console.error('Pi payment error:', error, payment); showToast('Payment could not be completed. Check your server setup.'); }
    };
    try {
      await window.Pi.createPayment(paymentData, callbacks);
      return true;
    } catch (error) {
      console.error('Pi payment initialization failed:', error);
      $('#ride-notice').hidden = false;
      $('#ride-notice').textContent = 'Payment could not start. Configure the trusted /api/pi/approve and /api/pi/complete backend routes with your Pi API_KEY (keep it off the client).';
      showToast('Pi payment backend is not configured yet.'); return false;
    }
  }

  $('#ride-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const pickup = $('#pickup').value.trim(); const destination = $('#destination').value.trim();
    if (!pickup || !destination) return;
    if (pickup.toLowerCase() === destination.toLowerCase()) { showToast('Pickup and destination must be different.'); return; }
    const ride = { id: (crypto.randomUUID ? crypto.randomUUID() : `ride-${Date.now()}`), pickup, destination, vehicle: document.querySelector('input[name="vehicle"]:checked')?.value || selectedVehicle, fareNaira: fareNaira(), farePi: fareNaira() / NAIRA_PER_PI, status: 'Requested', createdAt: new Date().toISOString() };
    // Ride data is local-only in this frontend demo; production needs a shared ride API.
    rides.unshift(ride); persist(); renderRides();
    const button = $('#pay-button'); button.disabled = true; button.querySelector('span:first-child').textContent = 'Connecting to Pi…';
    await payWithPi(ride);
    button.disabled = false; button.querySelector('span:first-child').textContent = 'Pay with Pi Testnet';
  });

  function renderRides() {
    const list = $('#request-list'); list.innerHTML = '';
    $('#driver-empty').hidden = rides.length > 0;
    rides.forEach((ride) => {
      const card = document.createElement('article'); card.className = 'request-card';
      const status = ride.status || 'Requested';
      const action = status === 'Requested' ? `<button class="button button-primary" data-action="accept" data-id="${escapeHtml(ride.id)}">Accept ride</button>` : `<button class="button button-primary" data-action="complete" data-id="${escapeHtml(ride.id)}">Complete ride</button>`;
      card.innerHTML = `<div class="request-top"><div><strong>${escapeHtml(ride.vehicle)} ride <span class="request-status">· ${escapeHtml(status)}</span></strong><small>Requested ${new Date(ride.createdAt).toLocaleString()}</small></div><div class="request-fare">π ${pi(ride.farePi)}<small>${money(ride.fareNaira)}</small></div></div><div class="route-row"><div class="route-points"><i></i><i></i></div><div class="route-text"><span>${escapeHtml(ride.pickup)}</span><span>${escapeHtml(ride.destination)}</span></div></div><div class="request-actions">${action}<button class="button button-muted" data-action="remove" data-id="${escapeHtml(ride.id)}">Remove</button></div>`;
      list.appendChild(card);
    });
    list.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', () => {
      const ride = rides.find((item) => item.id === button.dataset.id); if (!ride) return;
      if (button.dataset.action === 'accept') { ride.status = 'Accepted'; persist(); renderRides(); showToast('Ride accepted. Have a safe trip!'); }
      if (button.dataset.action === 'complete') { ride.status = 'Completed'; addRideToWallet(ride, 'Completed'); rides = rides.filter((item) => item.id !== ride.id); persist(); renderRides(); renderWallet(); showToast('Trip completed and added to activity.'); }
      if (button.dataset.action === 'remove') { rides = rides.filter((item) => item.id !== ride.id); persist(); renderRides(); showToast('Request removed.'); }
    }));
  }
  function renderWallet() {
    $('#wallet-balance').textContent = pi(balance); $('#wallet-naira').textContent = `≈ ${money(balance * NAIRA_PER_PI)}`;
    $('#history-count').textContent = `${history.length} ${history.length === 1 ? 'transaction' : 'transactions'}`;
    $('#history-empty').hidden = history.length > 0;
    const list = $('#history-list'); list.innerHTML = '';
    history.forEach((item) => {
      const row = document.createElement('article'); row.className = 'history-item';
      row.innerHTML = `<span class="history-icon">${item.status === 'Paid' ? '↗' : '✓'}</span><div class="history-info"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.route)} · ${new Date(item.date).toLocaleDateString()}</small></div><div class="history-amount">π ${pi(item.amountPi)}<small>${money(item.amountNaira)}</small></div>`;
      list.appendChild(row);
    });
  }
  updateFare(); renderRides(); renderWallet();
})();
