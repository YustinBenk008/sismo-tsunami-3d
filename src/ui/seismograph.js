/**
 * Sismógrafo digital en tiempo real de 3 canales (E-W, N-S, Vertical Z)
 * sobre Canvas HTML5 de alta resolución (HiDPI).
 */

export class SeismographRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, Math.floor(rect.width || 280));
    const h = Math.max(120, Math.floor(rect.height || 138));
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = w;
    this.height = h;
  }

  draw(engine, snapshot) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.clearRect(0, 0, w, h);

    // Fondo oscuro de osciloscopio sísmico
    ctx.fillStyle = '#07101c';
    ctx.fillRect(0, 0, w, h);

    // Rejilla milimetrada de tiempo/amplitud
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.11)';
    ctx.lineWidth = 1;
    const cols = 12;
    for (let i = 1; i < cols; i++) {
      const x = (i / cols) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    const channels = [
      { label: 'E-W', data: engine.traceEW, color: '#38e4ff', yMid: h * 0.2 },
      { label: 'N-S', data: engine.traceNS, color: '#fbbf24', yMid: h * 0.52 },
      { label: 'Z (V)', data: engine.traceZ, color: '#fb7185', yMid: h * 0.82 },
    ];

    const scale = Math.max(0.28, Math.min(1.8, (snapshot.derived?.pgaG || 0.5) * 1.15));
    const ampPx = h * 0.145;
    const len = engine.historyLength;
    const cursor = engine.traceCursor;

    for (const ch of channels) {
      // Línea base de cada canal
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.beginPath();
      ctx.moveTo(0, ch.yMid);
      ctx.lineTo(w, ch.yMid);
      ctx.stroke();

      // Etiqueta de canal
      ctx.fillStyle = ch.color;
      ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(ch.label, 6, ch.yMid - 10);

      // Traza sísmica
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 1.45;
      ctx.beginPath();
      for (let i = 0; i < len; i++) {
        const idx = (cursor + i) % len;
        const val = ch.data[idx] / scale;
        const clamped = Math.max(-1.15, Math.min(1.15, val));
        const x = (i / (len - 1)) * w;
        const y = ch.yMid - clamped * ampPx;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Indicador de estado de arribo en esquina superior derecha
    const statusText = !snapshot.active
      ? 'MICROSISMO BASE'
      : snapshot.sWaveArrived
        ? 'ONDA S + SUPERFICIAL'
        : snapshot.pWaveArrived
          ? 'ARRIBO ONDA P'
          : 'PROPAGANDO...';

    ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    const badgeW = ctx.measureText(statusText).width + 10;
    ctx.fillStyle = 'rgba(5, 11, 20, 0.86)';
    ctx.fillRect(w - badgeW - 4, 3, badgeW, 13);

    ctx.fillStyle = snapshot.sWaveArrived
      ? '#ff5f40'
      : snapshot.pWaveArrived
        ? '#38e4ff'
        : '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(statusText, w - 9, 12.5);
    ctx.textAlign = 'left';
  }
}
