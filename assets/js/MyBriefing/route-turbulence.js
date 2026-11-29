(function () {
  'use strict';

  const layer = document.getElementById('routeTurbulence');
  const toggle = document.getElementById('turbulenceToggle');
  const altitude = document.getElementById('turbulenceAltitude');
  const forecast = document.getElementById('turbulenceForecast');
  const status = document.getElementById('turbulenceStatus');
  const namespace = 'http://www.w3.org/2000/svg';
  const pressures = {240: '393', 270: '344', 300: '301', 340: '250', 390: '197'};
  const sixHours = 6 * 60 * 60 * 1000;
  const loaded = new Map();
  let requestId = 0;
  let selectedTime = NaN;

  function timestamp(time) {
    return new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }

  function imageUrl(cycle, hours, level) {
    const date = new Date(cycle).toISOString();
    const day = date.slice(0, 10).replaceAll('-', '');
    const hour = date.slice(11, 13);
    return `https://aviationweather.gov/data/products/wafs/${day}/${hour}/${day}_${hour}_F${String(hours).padStart(2, '0')}_wafs_${pressures[level]}_edr_m.png`;
  }

  function loadImage(url) {
    if (loaded.has(url)) return loaded.get(url);
    const result = new Promise((resolve, reject) => {
      const image = new Image();
      const timer = setTimeout(() => reject(new Error('Forecast image timed out')), 10000);
      image.onload = () => { clearTimeout(timer); resolve(url); };
      image.onerror = () => { clearTimeout(timer); reject(new Error('Forecast image unavailable')); };
      image.src = url;
    });
    loaded.set(url, result);
    result.catch(() => loaded.delete(url));
    return result;
  }

  function mercator(latitude) {
    return Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360));
  }

  // WAFS imagery uses Web Mercator. Thin latitude strips align it with our
  // equirectangular world map, including the wrapped copies at the dateline.
  function drawImage(url) {
    const north = 75.940536;
    const west = -179.983902;
    const east = 179.983902;
    const extent = mercator(north);
    const fragment = document.createDocumentFragment();
    for (const offset of [-1200, 0, 1200]) {
      for (let top = north; top > -north; top -= 1) {
        const bottom = Math.max(-north, top - 1);
        const sourceTop = (extent - mercator(top)) / (2 * extent) * 600;
        const sourceBottom = (extent - mercator(bottom)) / (2 * extent) * 600;
        const strip = document.createElementNS(namespace, 'svg');
        strip.setAttribute('x', (west + 180) / 360 * 1200 + offset);
        strip.setAttribute('y', (90 - top) / 180 * 600);
        strip.setAttribute('width', (east - west) / 360 * 1200);
        strip.setAttribute('height', (top - bottom) / 180 * 600 + 0.01);
        strip.setAttribute('viewBox', `0 ${sourceTop} 900 ${sourceBottom - sourceTop}`);
        strip.setAttribute('preserveAspectRatio', 'none');
        strip.setAttribute('overflow', 'hidden');
        strip.style.cssText = `position:static;width:${(east - west) / 360 * 1200}px;height:${(top - bottom) / 180 * 600 + 0.01}px;overflow:hidden`;
        const image = document.createElementNS(namespace, 'image');
        image.setAttribute('href', url);
        image.setAttribute('width', '900');
        image.setAttribute('height', '600');
        strip.appendChild(image);
        fragment.appendChild(strip);
      }
    }
    layer.replaceChildren(fragment);
  }

  async function update() {
    const id = ++requestId;
    layer.replaceChildren();
    if (!toggle.checked) {
      status.textContent = 'Turbulence layer off';
      return;
    }
    if (!document.getElementById('routePath').getAttribute('d')) {
      status.textContent = 'A mapped route is required';
      return;
    }
    const when = forecast.value === 'departure' ? selectedTime : Date.now();
    if (!Number.isFinite(when)) {
      status.textContent = 'Enter the departure forecast time or select Latest';
      return;
    }
    status.textContent = 'Loading turbulence forecast…';
    const latestCycle = Math.floor((Date.now() - sixHours) / sixHours) * sixHours;
    for (let attempt = 0; attempt < 2; attempt++) {
      const cycle = latestCycle - attempt * sixHours;
      const hours = Math.max(6, Math.ceil((when - cycle) / (3 * 3600000)) * 3);
      if (hours > 48 || when < cycle) continue;
      const level = altitude.value;
      const url = imageUrl(cycle, hours, level);
      try {
        await loadImage(url);
        if (id !== requestId) return;
        drawImage(url);
        status.textContent = `FL${level} · Valid ${timestamp(cycle + hours * 3600000)} · Issued ${timestamp(cycle)} · EDR ×100`;
        return;
      } catch {
        if (id !== requestId) return;
      }
    }
    if (id === requestId) status.textContent = 'Forecast unavailable for this time. Try Latest or another altitude.';
  }

  for (const control of [toggle, altitude, forecast]) control.addEventListener('change', update);
  document.getElementById('mapBack').addEventListener('click', () => { requestId++; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) requestId++; });

  FBP.renderRouteTurbulence = ({departureTime} = {}) => {
    selectedTime = departureTime ? Date.parse(`${departureTime}Z`) : NaN;
    update();
  };
})();
