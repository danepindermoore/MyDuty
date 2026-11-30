(function () {
  'use strict';
  const today = document.getElementById('homeVisitsToday');
  const total = document.getElementById('homeVisitsTotal');
  const note = document.getElementById('homeVisitsNote');
  if (!today || !total || !note) return;

  const endpoint = 'https://danepindermoore.goatcounter.com/counter/' + encodeURIComponent('/MyDuty/') + '.json';
  let displayedDay = '';
  let pending = false;

  async function count(url, element) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, {signal: controller.signal, credentials: 'omit'});
      // Before the first visit GoatCounter returns 404 with a valid zero count.
      if (!response.ok && response.status !== 404) throw new Error('Counter unavailable');
      const data = await response.json();
      const value = String(data.count ?? '');
      if (!/^\d[\d\s,.\u00a0\u202f]*$/.test(value)) throw new Error('Invalid count');
      element.textContent = value;
      return true;
    } catch {
      element.textContent = '—';
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async function refresh() {
    if (pending) return;
    pending = true;
    // Public date-range counters use UTC, regardless of dashboard timezone.
    displayedDay = new Date().toISOString().slice(0, 10);
    const results = await Promise.all([
      count(endpoint + '?start=' + displayedDay, today),
      count(endpoint, total)
    ]);
    note.textContent = results.every(Boolean)
      ? 'Today uses UTC · Counts may take up to 4 hours to update.'
      : 'Visit counts are temporarily unavailable.';
    pending = false;
  }

  refresh();
  // Keep an open homepage correct when the UTC day changes, without repeatedly
  // polling counters that GoatCounter caches for several hours.
  setInterval(() => {
    if (!document.hidden && new Date().toISOString().slice(0, 10) !== displayedDay) refresh();
  }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && new Date().toISOString().slice(0, 10) !== displayedDay) refresh();
  });
})();
