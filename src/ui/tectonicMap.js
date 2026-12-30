/**
 * Mapa tectónico interactivo mundial (Canvas):
 * muestra continentes estilizados, el Cinturón de Fuego del Pacífico,
 * fosas oceánicas de subducción y las 8 ciudades costeras seleccionables
 * con isócronas animadas alrededor de la ciudad activa.
 */

import { CITIES } from '../data/cities.js';

// Polígonos simplificados de continentes en coordenadas normalizadas (0..1, 0..1)
const CONTINENTS = [
  // Norteamérica
  [
    [0.06, 0.16], [0.16, 0.12], [0.27, 0.16], [0.31, 0.28], [0.25, 0.36],
    [0.23, 0.45], [0.21, 0.50], [0.18, 0.46], [0.14, 0.34], [0.10, 0.26],
  ],
  // Sudamérica
  [
    [0.24, 0.52], [0.31, 0.51], [0.37, 0.58], [0.38, 0.68], [0.33, 0.79],
    [0.29, 0.88], [0.27, 0.76], [0.25, 0.62],
  ],
  // Europa + Asia
  [
    [0.44, 0.34], [0.46, 0.22], [0.56, 0.14], [0.74, 0.13], [0.89, 0.18],
    [0.91, 0.30], [0.84, 0.42], [0.77, 0.50], [0.72, 0.48], [0.68, 0.42],
    [0.62, 0.46], [0.56, 0.39], [0.50, 0.38],
  ],
  // África
  [
    [0.45, 0.39], [0.55, 0.39], [0.60, 0.49], [0.58, 0.66], [0.53, 0.76],
    [0.48, 0.66], [0.43, 0.52],
  ],
  // Oceanía / Australia
  [
    [0.80, 0.64], [0.89, 0.63], [0.92, 0.73], [0.87, 0.80], [0.79, 0.75],
  ],
  // Japón
  [
    [0.855, 0.31], [0.88, 0.33], [0.865, 0.38], [0.845, 0.36],
  ],
  // Indonesia / Sumatra-Java
  [
    [0.73, 0.53], [0.77, 0.57], [0.82, 0.58], [0.81, 0.60], [0.75, 0.58],
  ],
  // Nueva Zelanda
  [
    [0.94, 0.77], [0.96, 0.80], [0.94, 0.85], [0.925, 0.82],
  ],
];

// Fosas tectónicas principales (Cinturón de Fuego + Azores-Gibraltar)
const TRENCHES = [
  // Fosa Perú-Chile y Mesoamericana
  [[0.29, 0.86], [0.26, 0.74], [0.255, 0.62], [0.22, 0.51], [0.18, 0.46], [0.14, 0.34], [0.12, 0.24], [0.06, 0.19]],
  // Fosa de Japón - Marianas - Kuriles
  [[0.93, 0.20], [0.885, 0.31], [0.875, 0.40], [0.85, 0.49]],
  // Fosa de Sonda (Indonesia)
  [[0.72, 0.52], [0.75, 0.59], [0.82, 0.61]],
  // Fosa de Hikurangi / Kermadec (Nueva Zelanda)
  [[0.96, 0.68], [0.955, 0.78], [0.935, 0.86]],
  // Falla Azores-Gibraltar (Lisboa)
  [[0.36, 0.36], [0.43, 0.35], [0.47, 0.36]],
];

export class TectonicMapRenderer {
  constructor(canvas, onSelectCity) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelectCity = onSelectCity;
    this.activeCityId = 'costa-verde';
    this.hoveredCityId = null;

    this.canvas.addEventListener('mousemove', (e) => this.handlePointer(e, false));
    this.canvas.addEventListener('click', (e) => this.handlePointer(e, true));
  }

  setActiveCity(cityId) {
    this.activeCityId = cityId;
  }

  getHitCity(e) {
    const rect = this.canvas.getBoundingClientRect();
    const mx = (e.clientX - rect.left) / rect.width;
    const my = (e.clientY - rect.top) / rect.height;

    let best = null;
    let bestDist = 0.045;
    for (const city of CITIES) {
      const d = Math.hypot(city.mapPos.x - mx, city.mapPos.y - my);
      if (d < bestDist) {
        bestDist = d;
        best = city;
      }
    }
    return best;
  }

  handlePointer(e, isClick) {
    const hit = this.getHitCity(e);
    this.hoveredCityId = hit ? hit.id : null;
    this.canvas.style.cursor = hit ? 'pointer' : 'default';
    if (isClick && hit && this.onSelectCity) {
      this.onSelectCity(hit.id);
    }
  }

  draw(timeSec, isActiveQuake) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Océano profundo batimétrico
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#071426');
    grad.addColorStop(0.5, '#091c34');
    grad.addColorStop(1, '#061120');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Grilla de latitud/longitud
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.09)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 12; i++) {
      ctx.beginPath();
      ctx.moveTo((i / 12) * w, 0);
      ctx.lineTo((i / 12) * w, h);
      ctx.stroke();
    }
    for (let j = 1; j < 6; j++) {
      ctx.beginPath();
      ctx.moveTo(0, (j / 6) * h);
      ctx.lineTo(w, (j / 6) * h);
      ctx.stroke();
    }

    // Continentes
    ctx.fillStyle = '#192a40';
    ctx.strokeStyle = 'rgba(125, 175, 220, 0.35)';
    ctx.lineWidth = 1.2;
    for (const poly of CONTINENTS) {
      ctx.beginPath();
      poly.forEach(([px, py], idx) => {
        if (idx === 0) ctx.moveTo(px * w, py * h);
        else ctx.lineTo(px * w, py * h);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Fosas tectónicas y Cinturón de Fuego
    ctx.strokeStyle = 'rgba(255, 92, 51, 0.72)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    for (const line of TRENCHES) {
      ctx.beginPath();
      line.forEach(([px, py], idx) => {
        if (idx === 0) ctx.moveTo(px * w, py * h);
        else ctx.lineTo(px * w, py * h);
      });
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Marcadores de las 8 ciudades costeras
    for (const city of CITIES) {
      const cx = city.mapPos.x * w;
      const cy = city.mapPos.y * h;
      const isSelected = city.id === this.activeCityId;
      const isHovered = city.id === this.hoveredCityId;

      // Isócronas de propagación de tsunami en la ciudad activa
      if (isSelected) {
        for (let r = 0; r < 3; r++) {
          const phase = ((timeSec * (isActiveQuake ? 0.9 : 0.4) + r * 0.33) % 1);
          const radius = 8 + phase * 42;
          ctx.strokeStyle = isActiveQuake
            ? `rgba(255, 78, 42, ${0.85 * (1 - phase)})`
            : `rgba(56, 228, 255, ${0.65 * (1 - phase)})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Punto de ciudad
      ctx.fillStyle = isSelected ? '#ff5436' : isHovered ? '#38e4ff' : '#fbbf24';
      ctx.beginPath();
      ctx.arc(cx, cy, isSelected ? 6 : isHovered ? 5.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Etiqueta
      const label = city.id === 'costa-verde' ? 'Costa Verde (Perú)' : city.name.split('/')[0].trim();
      ctx.font = `${isSelected ? '700' : '500'} 11px system-ui, -apple-system, sans-serif`;
      const alignRight = city.mapPos.x > 0.78;
      ctx.textAlign = alignRight ? 'right' : 'left';
      const tx = alignRight ? cx - 10 : cx + 10;
      const ty = cy + 4;

      ctx.fillStyle = 'rgba(4, 10, 20, 0.8)';
      const metrics = ctx.measureText(label);
      const bx = alignRight ? tx - metrics.width - 5 : tx - 4;
      ctx.fillRect(bx, ty - 11, metrics.width + 9, 15);

      ctx.fillStyle = isSelected ? '#ffffff' : '#cbd5e1';
      ctx.fillText(label, tx, ty);
      ctx.textAlign = 'left';
    }
  }
}
