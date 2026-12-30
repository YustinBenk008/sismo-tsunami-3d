# SISMO-3D · Simulador Hiperrealista de Sismos, Terremotos y Tsunamis Costeros

Simulador interactivo en 3D (WebGL / Three.js + shaders GLSL personalizados) de sismos, derrumbes en acantilados y tsunamis en ciudades costeras alrededor del mundo, con escenario principal en la **Costa Verde (Lima, Perú)**.

🌐 **Demo en vivo (GitHub Pages):** https://yustinbenk008.github.io/sismo-tsunami-3d/

## Características principales
- **Costa Verde — Lima, Perú (Miraflores, Barranco y Chorrillos):** Acantilados de 68 m con derrumbes físicos de rocas, Circuito de Playas con tráfico animado, espigones, puentes peatonales, escaleras de evacuación y Malecón de Miraflores (+65 m).
- **8 ciudades costeras del mundo + Mapa Tectónico Global:** Costa Verde (Perú), Sendai / Bahía de Tokio (Japón), Valparaíso (Chile), San Francisco (EE. UU.), Banda Aceh (Indonesia), Lisboa (Portugal), Acapulco (México) y Wellington (Nueva Zelanda).
- **Física sísmica y de tsunamis:** Magnitud de momento ($M_w$ 5.0–9.5), profundidad hipocentral, distancia a la costa, mecanismo de falla, atenuación PGA/Mercalli (MMI), ondas P y S en 3D, retiro del mar (*drawdown*), someramiento (Ley de Green) y tren de olas con run-up e inundación.
- **Instrumentación en vivo:** Sismógrafo digital de 3 canales (`E-W`, `N-S`, `Z`), audio procedural Web Audio (retumbo sísmico, oleaje y alerta de tsunami), zonas seguras (>30 m) y vista de corte geológico / subducción.

## Desarrollo local

```bash
npm install
npm run dev
```

## Compilar y ejecutar servidor de producción

```bash
npm run build
npm start
```
