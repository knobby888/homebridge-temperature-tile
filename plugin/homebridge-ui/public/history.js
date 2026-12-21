// Independent local history panel: never edits config or calls live sensor discovery.
(function () {
  'use strict';
  const hb = window.homebridge;
  const $ = id => document.getElementById('tt-history' + (id ? '-' + id : ''));
  if (!$('')) return;
  let current, requestId = 0, disposed = false;
  const format = (value, unit) => Number.isFinite(value) ? value.toFixed(1) + unit : '—';

  function stats(node, values, unit) {
    node.replaceChildren();
    const summary = [
      ['Minimum', Math.min(...values)],
      ['Average', values.reduce((sum, x) => sum + x, 0) / values.length],
      ['Maximum', Math.max(...values)],
    ];
    for (const [label, value] of summary) {
      const item = document.createElement('div');
      const caption = document.createElement('div');
      caption.className = 'text-muted';
      caption.textContent = label;
      const reading = document.createElement('div');
      reading.className = 'fw-semibold';
      reading.textContent = format(value, unit);
      item.append(caption, reading);
      node.appendChild(item);
    }
  }

  function graph(canvas, samples, metric, transform, unit, color, response) {
    const width = canvas.clientWidth;
    if (width < 1) return;
    const height = 160;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    const fg = getComputedStyle(canvas).color;
    const margin = { left: 43, right: 10, top: 12, bottom: 26 };
    const w = Math.max(1, width - margin.left - margin.right);
    const h = height - margin.top - margin.bottom;
    const values = samples.filter(p => Number.isFinite(p[metric])).map(p => transform(p[metric]));
    if (!values.length) return;
    const min = Math.min(...values), max = Math.max(...values);
    const padding = Math.max((max - min) * 0.1, 0.5);
    const low = min - padding, high = max + padding;
    const x = at => margin.left + (at - response.start) / (response.end - response.start) * w;
    const y = v => margin.top + (high - v) / (high - low) * h;
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 3; i++) {
      const value = low + i / 3 * (high - low);
      ctx.fillStyle = fg;
      ctx.fillText(value.toFixed(1), margin.left - 5, y(value) + 3);
      ctx.strokeStyle = fg;
      ctx.globalAlpha = .14;
      ctx.beginPath();
      ctx.moveTo(margin.left, y(value)); ctx.lineTo(width - margin.right, y(value)); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = fg;
    const ticks = width < 300 ? 2 : 4;
    for (let i = 0; i <= ticks; i++) {
      const at = response.start + i / ticks * (response.end - response.start);
      const date = new Date(at);
      const label = response.hours === 24
        ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleDateString([], { day: 'numeric', month: 'short' });
      ctx.textAlign = i === 0 ? 'left' : i === ticks ? 'right' : 'center';
      ctx.fillText(label, x(at), height - 5);
    }
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.7;
    let previous;
    ctx.beginPath();
    for (const sample of samples) {
      if (!Number.isFinite(sample[metric])) { previous = undefined; continue; }
      const px = x(sample.at), py = y(transform(sample[metric]));
      if (!previous || sample.at - previous.at > response.gapMs) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      previous = sample;
    }
    ctx.stroke();
    // Isolated measurements remain visible, even with just one point in the range.
    for (const sample of samples) {
      if (!Number.isFinite(sample[metric])) continue;
      ctx.fillRect(x(sample.at) - 1, y(transform(sample[metric])) - 1, 2, 2);
    }
    canvas.setAttribute('aria-label', metric === 'humidity' ? 'Humidity history' : 'Temperature history');
    stats($(metric === 'humidity' ? 'humidity-stats' : 'temp-stats'), values, unit);
  }

  function render() {
    if (!current || !$('').open || $('charts').hidden) return;
    const samples = current.points;
    const fahrenheit = current.unit === 'F';
    graph($('temp'), samples, 'temperatureC', v => fahrenheit ? v * 9 / 5 + 32 : v,
      fahrenheit ? '°F' : '°C', '#2786bd', current);
    if (!$('humidity-section').hidden) graph($('humidity'), samples, 'humidity', v => v, '%', '#149a80', current);
  }

  async function refresh() {
    if (disposed || !$('').open) return;
    const id = ++requestId;
    $('refresh').disabled = true;
    $('charts').hidden = true;
    current = undefined;
    $('message').textContent = 'Reading saved history…';
    try {
      const result = await hb.request('/history', {
        hours: Number($('period').value), sensorKey: $('sensor').value,
      });
      if (disposed || id !== requestId) return;
      current = result;
      $('sensor').replaceChildren();
      for (const sensor of result.sensors || []) {
        const option = document.createElement('option');
        option.value = sensor.key;
        option.textContent = sensor.label;
        $('sensor').appendChild(option);
      }
      $('sensor').value = result.selectedKey || '';
      $('sensor').disabled = !result.sensors?.length;
      if (!result.enabled) {
        $('message').textContent = 'History is off. Enable recording under Advanced, save and restart Homebridge.';
        return;
      }
      if (!result.points?.length) {
        $('message').textContent = result.sensors?.length
          ? 'No recorded readings in this period. Try a longer period.'
          : 'Waiting for the first recorded reading. Save and restart if you have just enabled history.';
        return;
      }
      $('message').textContent = '';
      $('charts').hidden = false;
      $('humidity-section').hidden = !result.points.some(p => Number.isFinite(p.humidity));
      $('samples').textContent = result.points.length + ' recorded readings · Latest: ' +
        new Date(result.points[result.points.length - 1].at).toLocaleString() + ' · Gaps indicate missing readings.';
      render();
    } catch {
      if (!disposed && id === requestId) $('message').textContent = 'Local history is unavailable. Your live sensor tiles are unaffected.';
    } finally {
      if (!disposed && id === requestId) $('refresh').disabled = false;
    }
  }
  $('').addEventListener('toggle', () => {
    if ($('').open) refresh();
    else { ++requestId; current = undefined; }
  });
  $('sensor').addEventListener('change', refresh);
  $('period').addEventListener('change', refresh);
  $('refresh').addEventListener('click', refresh);
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(render) : undefined;
  observer?.observe($('content'));
  window.addEventListener('pagehide', () => { disposed = true; ++requestId; observer?.disconnect(); });
})();
