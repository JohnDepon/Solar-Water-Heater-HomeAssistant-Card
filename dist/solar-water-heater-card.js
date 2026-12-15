/**
 * Solar Water Heater Card for Home Assistant
 * Animated, live view of a solar water heater: collector loop, mains/house lines,
 * a stratified (4-zone) boiler and a hot-water / shower estimation.
 *
 * No external dependencies – plain Web Components, works with HACS.
 */

const CARD_VERSION = "1.0.2";
const CARD_TAG = "solar-water-heater-card";
const EDITOR_TAG = "solar-water-heater-card-editor";

const DEFAULTS = {
  title: "Solar Water Heater",
  capacity: 160, // litres
  orientation: "horizontal", // horizontal | vertical
  shower_volume: 40, // litres of mixed water per shower
  shower_temp: 40, // °C at the shower head
  cold_water_temp: 15, // °C mains water – fallback only, when no sensor reading is available
  cold_water_mode: "lowest", // lowest (lowest reading in the last cold_water_hours) | current
  cold_water_hours: 24,
  collector_flow_delta: 3, // °C (collector out - in) to consider the loop circulating
  collector_boiler_reference: "none", // none | boiler_top | boiler_mid_high | boiler_mid_low | boiler_bottom | average
  collector_boiler_delta: 2, // °C collector out must exceed the reference boiler zone by
  water_flow_delta: 15, // °C (water out - in) to consider hot water being drawn
  max_showers_icons: 8,
};

const ZONES = [
  { key: "boiler_top", name: "Top" },
  { key: "boiler_mid_high", name: "Middle-up" },
  { key: "boiler_mid_low", name: "Middle-low" },
  { key: "boiler_bottom", name: "Bottom" },
];

/* ------------------------------------------------------------------ helpers */

// Temperature → colour (°C). Cold blues → cyan → warm yellow → orange → hot red.
const COLOR_STOPS = [
  [5, [30, 58, 138]],
  [15, [37, 99, 235]],
  [25, [14, 165, 233]],
  [32, [34, 211, 238]],
  [38, [250, 204, 21]],
  [45, [251, 146, 60]],
  [55, [239, 68, 68]],
  [70, [185, 28, 28]],
  [90, [127, 29, 29]],
];

function tempColor(t) {
  if (t === null || t === undefined || Number.isNaN(t)) return "#6b7280";
  if (t <= COLOR_STOPS[0][0]) return rgb(COLOR_STOPS[0][1]);
  for (let i = 1; i < COLOR_STOPS.length; i++) {
    const [t1, c1] = COLOR_STOPS[i];
    const [t0, c0] = COLOR_STOPS[i - 1];
    if (t <= t1) {
      const f = (t - t0) / (t1 - t0);
      return rgb(c0.map((v, k) => v + (c1[k] - v) * f));
    }
  }
  return rgb(COLOR_STOPS[COLOR_STOPS.length - 1][1]);
}
const rgb = (c) => `rgb(${c.map((v) => Math.round(v)).join(",")})`;

/**
 * Fraction of total volume held by each of `n` equal-height horizontal slices,
 * top → bottom. For a horizontal round tank the slices are circular segments,
 * for a vertical tank they are equal.
 */
function zoneFractions(orientation, n = 4) {
  if (orientation === "vertical") return Array(n).fill(1 / n);
  // circle radius 1, area of segment of height h measured from the bottom
  const seg = (h) => Math.acos(1 - h) - (1 - h) * Math.sqrt(Math.max(0, 2 * h - h * h));
  const fr = [];
  for (let i = 0; i < n; i++) {
    const h0 = (2 * i) / n;
    const h1 = (2 * (i + 1)) / n;
    fr.push((seg(h1) - seg(h0)) / Math.PI);
  }
  return fr.reverse(); // bottom-first → top-first (symmetric anyway)
}

function fmt(v, d = 1) {
  return v === null || v === undefined || Number.isNaN(v) ? "—" : v.toFixed(d);
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * Hot water / shower model.
 * Each zone hotter than the shower temperature is mixed with cold mains water
 * down to the shower temperature: V_mix = V_zone · (T_zone − T_cold) / (T_shower − T_cold).
 */
function computeModel(temps, cfg, coldTemp) {
  const fr = zoneFractions(cfg.orientation, 4);
  const Tc = coldTemp !== undefined && coldTemp !== null ? coldTemp : Number(cfg.cold_water_temp);
  const Ts = Number(cfg.shower_temp);
  const zones = ZONES.map((z, i) => {
    const T = temps[z.key];
    const vol = cfg.capacity * fr[i];
    const hot = T !== null && T >= Ts;
    // If the mains water is as warm as the shower itself, hot water can't be stretched: use it as is.
    const mixed = !hot ? 0 : Ts - Tc > 0.5 ? (vol * (T - Tc)) / (Ts - Tc) : vol;
    const kwh = T !== null ? Math.max(0, (vol * 4.186 * (T - Tc)) / 3600) : 0;
    return { ...z, T, vol, hot, mixed, kwh, frac: fr[i] };
  });
  const known = zones.filter((z) => z.T !== null);
  const knownVol = known.reduce((s, z) => s + z.vol, 0);
  const avg = knownVol ? known.reduce((s, z) => s + z.T * z.vol, 0) / knownVol : null;
  const mixedTotal = zones.reduce((s, z) => s + z.mixed, 0);
  const hotVol = zones.filter((z) => z.hot).reduce((s, z) => s + z.vol, 0);
  const showersExact = cfg.shower_volume > 0 ? mixedTotal / cfg.shower_volume : 0;
  return {
    zones,
    avg,
    mixedTotal,
    hotVol,
    hotPct: cfg.capacity ? (hotVol / cfg.capacity) * 100 : 0,
    showersExact,
    coldTemp: Tc,
    showers: Math.floor(showersExact + 1e-9),
    kwh: zones.reduce((s, z) => s + z.kwh, 0),
    hasData: known.length > 0,
  };
}

/* --------------------------------------------------------------- the card */

// Geometry (SVG viewBox 0 0 640 400)
const B = { x0: 330, x1: 600, y0: 50, y1: 190, rxFront: 26, rxBack: 24 };
const BH = B.y1 - B.y0;
const PIPES = {
  collector_out: "M215,242 V110 H318",
  collector_in: "M372,190 V330 H251",
  water_in: "M636,330 H580 V190",
  water_out: "M570,50 V22 H636",
};

class SolarWaterHeaterCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement(EDITOR_TAG);
  }

  static getStubConfig(hass) {
    const cfg = { title: DEFAULTS.title, capacity: DEFAULTS.capacity };
    // Best-effort auto-fill for the common Tasmota DS18B20 naming.
    if (hass) {
      const ids = Object.keys(hass.states).filter((e) => e.startsWith("sensor."));
      const find = (re) => ids.find((e) => re.test(e));
      const guesses = {
        collector_in: /ds18b20_1_temperature$/,
        collector_out: /ds18b20_2_temperature$/,
        water_in: /ds18b20_3_temperature$/,
        water_out: /ds18b20_4_temperature$/,
        boiler_top: /ds18b20_5_temperature$/,
        boiler_mid_high: /boilertemp_3_4_temperature$/,
        boiler_mid_low: /boilertemp_2_4_temperature$/,
        boiler_bottom: /boilertemp_1_4_temperature$/,
        outside_sun: /ds18b20_6_temperature$/,
        outside_shade: /ds18b20_7_temperature$/,
      };
      for (const [k, re] of Object.entries(guesses)) {
        const id = find(re);
        if (id) cfg[k] = id;
      }
    }
    return cfg;
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._uid = Math.random().toString(36).slice(2, 8);
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    this._config = { ...DEFAULTS, ...config };
    for (const k of ["capacity", "shower_volume", "shower_temp", "cold_water_temp", "cold_water_hours", "collector_flow_delta", "collector_boiler_delta", "water_flow_delta", "max_showers_icons"]) {
      this._config[k] = Number(this._config[k]);
      if (Number.isNaN(this._config[k])) this._config[k] = DEFAULTS[k];
    }
    this._built = false;
    this._build();
    if (this._hass) this._update();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._built) this._build();
    this._update();
    this._refreshColdHistory();
  }

  /* ---------------------------------------------------- mains temperature */

  _coldEntity() {
    return this._config.cold_water_entity || this._config.water_in || null;
  }

  _toC(v, id) {
    const st = this._hass && this._hass.states[id];
    const unit = st && st.attributes && st.attributes.unit_of_measurement;
    return unit === "°F" ? ((v - 32) * 5) / 9 : v;
  }

  // Lowest reading of the mains sensor over the last N hours, from the recorder.
  async _refreshColdHistory() {
    const c = this._config;
    const id = this._coldEntity();
    if (!id || c.cold_water_mode !== "lowest" || !this._hass || typeof this._hass.callWS !== "function") return;
    const now = Date.now();
    const key = `${id}|${c.cold_water_hours}`;
    if (this._coldFetch && this._coldFetch.key === key && now - this._coldFetch.t < 10 * 60 * 1000) return;
    this._coldFetch = { key, t: now };
    try {
      const res = await this._hass.callWS({
        type: "history/history_during_period",
        start_time: new Date(now - c.cold_water_hours * 3600 * 1000).toISOString(),
        end_time: new Date(now).toISOString(),
        entity_ids: [id],
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
      });
      let min = null;
      for (const p of (res && res[id]) || []) {
        const v = parseFloat(p.s !== undefined ? p.s : p.state);
        if (Number.isNaN(v)) continue;
        const cv = this._toC(v, id);
        if (min === null || cv < min) min = cv;
      }
      this._coldHist = { key, min };
    } catch (e) {
      this._coldHist = { key, min: null };
    }
    this._update();
  }

  // Returns { temp, source } for the mains water temperature.
  _coldWater() {
    const c = this._config;
    const id = this._coldEntity();
    const current = id ? this._tempOf(id) : null;
    if (id && c.cold_water_mode === "lowest") {
      const hist = this._coldHist && this._coldHist.key === `${id}|${c.cold_water_hours}` ? this._coldHist.min : null;
      const vals = [hist, current].filter((v) => v !== null && v !== undefined);
      if (vals.length) {
        return { temp: Math.min(...vals), source: hist !== null ? `lowest in ${c.cold_water_hours} h` : "current reading, history unavailable" };
      }
    } else if (id && current !== null) {
      return { temp: current, source: "current reading" };
    }
    return { temp: c.cold_water_temp, source: "fallback value" };
  }

  getCardSize() {
    return 9;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  /* --------------------------------------------------------------- state */

  _temp(key) {
    return this._tempOf(this._config[key]);
  }

  _tempOf(id) {
    if (!id || !this._hass) return null;
    const st = this._hass.states[id];
    if (!st) return null;
    let v = parseFloat(st.state);
    if (Number.isNaN(v)) return null;
    const unit = st.attributes && st.attributes.unit_of_measurement;
    if (unit === "°F") v = ((v - 32) * 5) / 9;
    return v;
  }

  _heaterValue() {
    const st = this._hass && this._config.heater_entity && this._hass.states[this._config.heater_entity];
    if (!st) return null;
    if (/^-?\d+(\.\d+)?$/.test(String(st.state).trim())) {
      const unit = (st.attributes && st.attributes.unit_of_measurement) || "";
      return `${st.state}${unit ? " " + unit : ""}`;
    }
    return null;
  }

  _flowOverride(key) {
    const id = this._config[key];
    if (!id || !this._hass) return undefined;
    const st = this._hass.states[id];
    if (!st) return undefined;
    const s = String(st.state).toLowerCase();
    if (["on", "open", "running", "heat", "true"].includes(s)) return true;
    const n = parseFloat(s);
    if (!Number.isNaN(n)) return n > 0;
    return false;
  }

  /* --------------------------------------------------------------- build */

  _build() {
    if (!this._config) return;
    const u = this._uid;
    const c = this._config;
    const zoneH = BH / 4;

    const zoneLabels = ZONES.map(
      (z, i) => `
        <g class="zone-label" transform="translate(${(B.x0 + B.x1) / 2 + 6},${B.y0 + zoneH * i + zoneH / 2})">
          <text class="zl-name" x="-112" y="4">${z.name}</text>
          <text class="zl-temp" data-ref="zt-${i}" x="10" y="5" text-anchor="middle">—</text>
          <text class="zl-vol" data-ref="zv-${i}" x="112" y="4" text-anchor="end">— L</text>
        </g>`
    ).join("");

    const bubbles = ZONES.map((z, i) => {
      const yb = B.y0 + zoneH * (i + 1) - 4;
      const dots = [0, 1, 2, 3, 4]
        .map((k) => {
          const x = B.x0 + 40 + ((k * 53 + i * 29) % (B.x1 - B.x0 - 70));
          return `<circle class="bubble" cx="${x}" cy="${yb}" r="${1.5 + (k % 2)}" style="animation-delay:${(k * 0.7 + i * 0.3).toFixed(2)}s"/>`;
        })
        .join("");
      return `<g class="bubbles" data-ref="bub-${i}" style="--rise:${-(zoneH - 8)}px">${dots}</g>`;
    }).join("");

    const frontBands = ZONES.map(
      (z, i) => `<rect data-ref="fb-${i}" x="${B.x0 - B.rxFront}" y="${B.y0 + zoneH * i}" width="${B.rxFront * 2}" height="${zoneH + 0.5}"/>`
    ).join("");

    const grid = [];
    // collector grid: polygon 60,372 262,372 232,242 92,242
    for (let k = 1; k < 6; k++) {
      const f = k / 6;
      grid.push(`<line x1="${60 + 202 * f}" y1="372" x2="${92 + 140 * f}" y2="242"/>`);
    }
    for (let k = 1; k < 4; k++) {
      const f = k / 4;
      const y = 242 + 130 * f;
      grid.push(`<line x1="${92 - 32 * f}" y1="${y}" x2="${232 + 30 * f}" y2="${y}"/>`);
    }

    const chip = (ref, label, x, y, w = 100) => `
      <g class="chip" transform="translate(${x},${y})">
        <rect width="${w}" height="36" rx="10"/>
        <circle data-ref="${ref}-dot" cx="14" cy="18" r="6"/>
        <text class="chip-label" x="26" y="14">${label}</text>
        <text class="chip-value" data-ref="${ref}-val" x="26" y="29">—</text>
      </g>`;

    const pipe = (key) => `
      <g class="pipe" data-ref="p-${key}">
        <path class="pipe-shell" d="${PIPES[key]}"/>
        <path class="pipe-fluid" data-ref="pf-${key}" d="${PIPES[key]}"/>
        <path class="pipe-flow" data-ref="pa-${key}" d="${PIPES[key]}"/>
      </g>`;

    const rays = Array.from({ length: 8 }, (_, k) => {
      const a = (k * Math.PI) / 4;
      return `<line x1="${(22 * Math.cos(a)).toFixed(1)}" y1="${(22 * Math.sin(a)).toFixed(1)}" x2="${(29 * Math.cos(a)).toFixed(1)}" y2="${(29 * Math.sin(a)).toFixed(1)}"/>`;
    }).join("");

    const bodyPath = `M${B.x0},${B.y0} H${B.x1} A${B.rxBack},${BH / 2} 0 0 1 ${B.x1},${B.y1} H${B.x0} Z`;

    this.shadowRoot.innerHTML = `
      <style>${STYLES}</style>
      <ha-card>
        <div class="header">
          <div class="title">${escapeHtml(c.title || "")}</div>
          <div class="status" data-ref="status"><span class="status-dot"></span><span data-ref="status-text">—</span></div>
        </div>
        <div class="scene">
          <svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Solar water heater diagram">
            <defs>
              <linearGradient id="water-${u}" x1="0" y1="0" x2="0" y2="1">
                <stop data-ref="gs-0" offset="0%"/>
                <stop data-ref="gs-1" offset="12.5%"/>
                <stop data-ref="gs-2" offset="37.5%"/>
                <stop data-ref="gs-3" offset="62.5%"/>
                <stop data-ref="gs-4" offset="87.5%"/>
                <stop data-ref="gs-5" offset="100%"/>
              </linearGradient>
              <linearGradient id="shade-${u}" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#fff" stop-opacity="0.45"/>
                <stop offset="18%" stop-color="#fff" stop-opacity="0.12"/>
                <stop offset="55%" stop-color="#000" stop-opacity="0"/>
                <stop offset="100%" stop-color="#000" stop-opacity="0.35"/>
              </linearGradient>
              <linearGradient id="cap-${u}" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#000" stop-opacity="0.35"/>
                <stop offset="45%" stop-color="#fff" stop-opacity="0.12"/>
                <stop offset="100%" stop-color="#000" stop-opacity="0.15"/>
              </linearGradient>
              <linearGradient id="shine-${u}" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#fff" stop-opacity="0"/>
                <stop offset="50%" stop-color="#fff" stop-opacity="0.22"/>
                <stop offset="100%" stop-color="#fff" stop-opacity="0"/>
              </linearGradient>
              <linearGradient id="glass-${u}" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#1e3a5f"/>
                <stop offset="100%" stop-color="#0b1a2e"/>
              </linearGradient>
              <clipPath id="body-${u}"><path d="${bodyPath}"/></clipPath>
              <clipPath id="front-${u}"><ellipse cx="${B.x0}" cy="${(B.y0 + B.y1) / 2}" rx="${B.rxFront}" ry="${BH / 2}"/></clipPath>
            </defs>

            <!-- sun & shade -->
            <g class="sun" data-ref="sun" transform="translate(48,48)">
              <g class="rays">${rays}</g>
              <circle r="16"/>
            </g>
            <text class="amb-label" x="88" y="42">Outside · sun</text>
            <text class="amb-value" data-ref="sun-val" x="88" y="62">—</text>
            <g class="cloud" transform="translate(48,116)">
              <path d="M-20,8 a10,10 0 0 1 2,-19 a13,13 0 0 1 24,-3 a9,9 0 0 1 13,11 a8,8 0 0 1 -3,11 z"/>
            </g>
            <text class="amb-label" x="88" y="110">Outside · shade</text>
            <text class="amb-value" data-ref="shade-val" x="88" y="130">—</text>

            <!-- pipes (under everything else) -->
            ${pipe("collector_out")}
            ${pipe("collector_in")}
            ${pipe("water_in")}
            ${pipe("water_out")}

            <!-- solar collector -->
            <g class="collector">
              <polygon class="col-frame" points="56,376 266,376 235,238 89,238"/>
              <polygon points="60,372 262,372 232,242 92,242" fill="url(#glass-${u})"/>
              <polygon class="col-glow" data-ref="col-glow" points="60,372 262,372 232,242 92,242"/>
              <g class="col-grid">${grid.join("")}</g>
              <polygon class="col-shine" points="60,372 262,372 232,242 92,242" fill="url(#shine-${u})"/>
              <text class="caption" x="161" y="394" text-anchor="middle">Solar collector</text>
            </g>

            <!-- boiler -->
            <g class="boiler">
              <path d="${bodyPath}" fill="url(#water-${u})" class="water"/>
              <g clip-path="url(#body-${u})">
                ${bubbles}
                <rect class="shimmer" x="${B.x0 - 80}" y="${B.y0}" width="70" height="${BH}" fill="url(#shine-${u})"/>
                <g class="thermocline" data-ref="tcl">
                  <path class="tcl-wave" d="${wavePath(B.x0 - 40, B.x1 + 60, 0)}"/>
                </g>
                <g class="heater" data-ref="heater">
                  <g class="heater-bubbles" style="--rise:-22px">
                    ${[0, 1, 2, 3, 4, 5].map((k) => `<circle class="bubble" cx="${482 + k * 20}" cy="113" r="1.8" style="animation-delay:${(k * 0.45).toFixed(2)}s;animation-duration:1.6s"/>`).join("")}
                  </g>
                  <path class="heater-halo" d="M626,117 H472 a3,3 0 0 0 0,6 H626"/>
                  <path class="heater-rod" d="M626,117 H472 a3,3 0 0 0 0,6 H626"/>
                </g>
                ${[1, 2, 3].map((k) => `<line class="zone-sep" x1="${B.x0}" x2="${B.x1 + 30}" y1="${B.y0 + zoneH * k}" y2="${B.y0 + zoneH * k}"/>`).join("")}
              </g>
              <path d="${bodyPath}" fill="url(#shade-${u})" class="shell"/>
              <g clip-path="url(#front-${u})" class="front-bands">${frontBands}</g>
              <ellipse cx="${B.x0}" cy="${(B.y0 + B.y1) / 2}" rx="${B.rxFront}" ry="${BH / 2}" fill="url(#cap-${u})" class="cap"/>
              <g class="heater-flange" data-ref="heater-flange">
                <rect x="619" y="111" width="14" height="18" rx="2"/>
                <path class="bolt" d="M628,113 l-4,7 h3 l-2,6 l5,-8 h-3 z"/>
              </g>
              ${zoneLabels}
              <text class="caption" x="${(B.x0 + B.x1) / 2}" y="${B.y1 + 18}" text-anchor="middle" data-ref="boiler-caption">Boiler</text>
            </g>

            <!-- flow labels -->
            <text class="pipe-label" x="632" y="14" text-anchor="end">to house ▸</text>
            <text class="pipe-label" x="632" y="322" text-anchor="end">◂ mains</text>

            ${chip("collector_out", "Collector out", 110, 160)}
            ${chip("collector_in", "Collector in", 262, 342)}
            ${chip("water_in", "Water in", 476, 342)}
            ${chip("water_out", "Water out", 452, 6)}
            <g data-ref="heater-chip">${chip("heater", "Electric heater", 405, 218, 122)}</g>
          </svg>
        </div>

        <div class="stats">
          <div class="stat showers">
            <div>
              <div class="stat-label">Showers available</div>
              <div class="stat-big"><span data-ref="showers">—</span><span class="stat-sub" data-ref="showers-exact"></span></div>
            </div>
            <div class="people" data-ref="people"></div>
          </div>
          <div class="stat">
            <div class="stat-label" data-ref="mix-label">Water @ ${c.shower_temp}°C</div>
            <div class="stat-val" data-ref="mixed">—</div>
            <div class="stat-note" data-ref="mains"></div>
          </div>
          <div class="stat">
            <div class="stat-label">Hot share (≥${c.shower_temp}°C)</div>
            <div class="stat-val"><span data-ref="hotpct">—</span><span class="stat-sub2" data-ref="hotvol"></span></div>
            <div class="bar"><div class="bar-fill" data-ref="hotbar"></div></div>
          </div>
          <div class="stat">
            <div class="stat-label">Average temp</div>
            <div class="stat-val" data-ref="avg">—</div>
          </div>
          <div class="stat">
            <div class="stat-label">Stored energy</div>
            <div class="stat-val" data-ref="kwh">—</div>
          </div>
          <div class="stat">
            <div class="stat-label">Collector ΔT</div>
            <div class="stat-val" data-ref="cdelta">—</div>
          </div>
          <div class="stat">
            <div class="stat-label">Water ΔT (out − in)</div>
            <div class="stat-val" data-ref="wdelta">—</div>
          </div>
        </div>
        <div class="footnote" data-ref="footnote"></div>
      </ha-card>`;

    this._refs = {};
    this.shadowRoot.querySelectorAll("[data-ref]").forEach((el) => {
      this._refs[el.dataset.ref] = el;
    });
    this._built = true;
  }

  /* -------------------------------------------------------------- update */

  _update() {
    if (!this._built || !this._hass || !this._config) return;
    const c = this._config;
    const r = this._refs;
    const t = {};
    for (const k of [...ZONES.map((z) => z.key), "collector_in", "collector_out", "water_in", "water_out", "outside_sun", "outside_shade"]) {
      t[k] = this._temp(k);
    }

    // Fill missing boiler zones from neighbours so the gradient stays sensible.
    const zt = ZONES.map((z) => t[z.key]);
    const filled = zt.map((v, i) => {
      if (v !== null) return v;
      for (let d = 1; d < 4; d++) {
        if (zt[i - d] != null) return zt[i - d];
        if (zt[i + d] != null) return zt[i + d];
      }
      return null;
    });

    const cold = this._coldWater();
    const m = computeModel(t, c, cold.temp);

    // boiler gradient & bands
    const cols = filled.map(tempColor);
    const stopCols = [cols[0], cols[0], cols[1], cols[2], cols[3], cols[3]];
    stopCols.forEach((col, i) => (r[`gs-${i}`].style.stopColor = col));
    m.zones.forEach((z, i) => {
      r[`fb-${i}`].style.fill = cols[i];
      r[`zt-${i}`].textContent = z.T === null ? "—" : `${fmt(z.T)} °C`;
      r[`zv-${i}`].textContent = `${Math.round(z.vol)} L`;
      const heat = z.T === null ? 0 : clamp((z.T - 30) / 30, 0, 1);
      r[`bub-${i}`].style.opacity = (heat * 0.9).toFixed(2);
    });
    r["boiler-caption"].textContent = `Boiler · ${c.capacity} L`;

    // thermocline wave: bottom of the contiguous hot layer measured from the top
    let hotZones = 0;
    for (const z of m.zones) {
      if (z.hot) hotZones++;
      else break;
    }
    if (hotZones > 0 && hotZones < 4) {
      r.tcl.style.display = "";
      r.tcl.setAttribute("transform", `translate(0,${B.y0 + (BH / 4) * hotZones})`);
    } else {
      r.tcl.style.display = "none";
    }

    // pipes
    const colDelta = t.collector_out !== null && t.collector_in !== null ? t.collector_out - t.collector_in : null;
    let colFlow = this._flowOverride("collector_flow_entity");
    if (colFlow === undefined) {
      colFlow = colDelta !== null && colDelta >= c.collector_flow_delta;
      // Optional: collector out must be warmer than the boiler itself (guards against
      // boiler heat leaking into the collector-out pipe and faking circulation).
      const ref = c.collector_boiler_reference;
      if (colFlow && ref && ref !== "none") {
        const refT = ref === "average" ? m.avg : t[ref];
        if (refT !== null && refT !== undefined && t.collector_out < refT + c.collector_boiler_delta) colFlow = false;
      }
    }
    const hasHeater = !!c.heater_entity;
    const heaterOn = hasHeater && this._flowOverride("heater_entity") === true;
    const wDelta = t.water_out !== null && t.water_in !== null ? t.water_out - t.water_in : null;
    let wFlow = this._flowOverride("water_flow_entity");
    if (wFlow === undefined) wFlow = wDelta !== null && wDelta >= c.water_flow_delta;

    const colSpeed = colDelta !== null ? clamp(2.4 - colDelta * 0.08, 0.5, 2.4) : 1.6;
    const setPipe = (key, flowing, speed) => {
      const T = t[key];
      const col = tempColor(T);
      r[`pf-${key}`].style.stroke = col;
      r[`p-${key}`].classList.toggle("flowing", !!flowing);
      r[`pa-${key}`].style.animationDuration = `${speed}s`;
      r[`${key}-dot`].style.fill = col;
      r[`${key}-val`].textContent = T === null ? "—" : `${fmt(T)} °C`;
    };
    setPipe("collector_out", colFlow, colSpeed);
    setPipe("collector_in", colFlow, colSpeed);
    setPipe("water_in", wFlow, 1.0);
    setPipe("water_out", wFlow, 1.0);

    // electric heater
    for (const k of ["heater", "heater-flange", "heater-chip"]) r[k].style.display = hasHeater ? "" : "none";
    if (hasHeater) {
      r.heater.classList.toggle("on", heaterOn);
      r["heater-flange"].classList.toggle("on", heaterOn);
      const hv = this._heaterValue();
      const known = !!this._hass.states[c.heater_entity];
      r["heater-val"].textContent = !known ? "—" : heaterOn ? (hv ? `On · ${hv}` : "On") : "Off";
      r["heater-dot"].style.fill = heaterOn ? "#ff5722" : "#6b7280";
    }

    // collector glow
    const glow = t.collector_out === null ? 0 : clamp((t.collector_out - 20) / 50, 0, 0.75);
    r["col-glow"].style.fill = tempColor(t.collector_out);
    r["col-glow"].style.opacity = glow.toFixed(2);

    // ambient
    r["sun-val"].textContent = t.outside_sun === null ? "—" : `${fmt(t.outside_sun)} °C`;
    r["shade-val"].textContent = t.outside_shade === null ? "—" : `${fmt(t.outside_shade)} °C`;
    const sunny =
      t.outside_sun !== null && (t.outside_shade === null ? t.outside_sun > 25 : t.outside_sun - t.outside_shade >= 3);
    r.sun.classList.toggle("shining", sunny || colFlow);

    // status pill
    const parts = [];
    if (colFlow) parts.push("Solar heating");
    if (heaterOn) parts.push("Electric heating");
    if (wFlow) parts.push("Drawing water");
    let status = parts.length ? parts.join(" · ") : "Idle";
    let cls = colFlow ? "heating" : heaterOn ? "electric" : wFlow ? "drawing" : "idle";
    if (!m.hasData && !parts.length) {
      status = "No data";
      cls = "nodata";
    }
    r.status.className = `status ${cls}`;
    r["status-text"].textContent = status;

    // stats
    r.showers.textContent = m.hasData ? String(m.showers) : "—";
    r["showers-exact"].textContent = m.hasData ? ` (${fmt(m.showersExact)})` : "";
    const maxIcons = Math.max(1, c.max_showers_icons);
    const shown = Math.min(maxIcons, Math.max(m.showers + (m.showersExact % 1 > 0.05 ? 1 : 0), 1));
    let people = "";
    for (let i = 0; i < Math.max(shown, Math.min(maxIcons, 4)); i++) {
      const fill = clamp(m.showersExact - i, 0, 1);
      people += personIcon(fill);
    }
    if (m.showers > maxIcons) people += `<span class="more">+${m.showers - maxIcons}</span>`;
    r.people.innerHTML = people;

    r.mixed.textContent = m.hasData ? `${Math.round(m.mixedTotal)} L` : "—";
    r.mains.textContent = `mixed with ${fmt(cold.temp)} °C mains`;
    r.mains.title = `Mains temperature: ${cold.source}`;
    r.hotpct.textContent = m.hasData ? `${Math.round(m.hotPct)} %` : "—";
    r.hotvol.textContent = m.hasData ? ` · ${Math.round(m.hotVol)} L` : "";
    r.hotbar.style.width = `${clamp(m.hotPct, 0, 100)}%`;
    r.hotbar.style.background = tempColor(t.boiler_top);
    r.avg.textContent = m.avg === null ? "—" : `${fmt(m.avg)} °C`;
    r.avg.style.color = m.avg === null ? "" : tempColor(m.avg);
    r.kwh.textContent = m.hasData ? `${fmt(m.kwh, 2)} kWh` : "—";
    r.wdelta.textContent = wDelta === null ? "—" : `${wDelta >= 0 ? "+" : ""}${fmt(wDelta)} °C`;
    r.cdelta.textContent = colDelta === null ? "—" : `${colDelta >= 0 ? "+" : ""}${fmt(colDelta)} °C`;
    r.footnote.textContent = `Shower = ${c.shower_volume} L at ${c.shower_temp} °C, mains ${fmt(cold.temp)} °C (${cold.source}). Zone volumes for a ${c.orientation} ${c.capacity} L tank: ${m.zones
      .map((z) => Math.round(z.vol))
      .join(" / ")} L.`;
  }
}

function wavePath(x0, x1, y) {
  let d = `M${x0},${y}`;
  for (let x = x0; x < x1; x += 20) d += ` q5,-3 10,0 t10,0`;
  return d;
}

function personIcon(fill) {
  const pct = Math.round(fill * 100);
  const id = `pg${Math.random().toString(36).slice(2, 7)}`;
  return `<svg class="person" viewBox="0 0 24 24" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0">
      <stop offset="${pct}%" stop-color="var(--swh-person-on)"/><stop offset="${pct}%" stop-color="var(--swh-person-off)"/>
    </linearGradient></defs>
    <path fill="url(#${id})" d="M12,2A2.5,2.5 0 0,1 14.5,4.5A2.5,2.5 0 0,1 12,7A2.5,2.5 0 0,1 9.5,4.5A2.5,2.5 0 0,1 12,2M10,8H14A2,2 0 0,1 16,10V15H14.5V22H9.5V15H8V10A2,2 0 0,1 10,8Z"/>
  </svg>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

const STYLES = `
  :host { --swh-person-on: #f59e0b; --swh-person-off: var(--divider-color, rgba(127,127,127,.3)); }
  ha-card { padding: 12px 14px 10px; overflow: hidden; }
  .header { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:4px 8px; margin-bottom:4px; }
  .title { font-size: 1.25em; font-weight: 500; color: var(--primary-text-color); }
  .status { display:flex; align-items:center; gap:6px; font-size:.8em; padding:3px 10px; border-radius:999px;
            background: rgba(127,127,127,.15); color: var(--secondary-text-color); white-space:nowrap; }
  .status-dot { width:8px; height:8px; border-radius:50%; background: currentColor; }
  .status.heating { background: rgba(245,158,11,.18); color:#d97706; }
  .status.heating .status-dot { animation: pulse 1.4s ease-in-out infinite; }
  .status.electric { background: rgba(255,87,34,.18); color:#e64a19; }
  .status.electric .status-dot { animation: pulse 1.2s ease-in-out infinite; }
  .status.drawing { background: rgba(14,165,233,.18); color:#0284c7; }
  .status.drawing .status-dot { animation: pulse 1s ease-in-out infinite; }
  .scene svg { width:100%; height:auto; display:block; }

  text { font-family: var(--paper-font-body1_-_font-family, Roboto, sans-serif); fill: var(--primary-text-color); }
  .caption { font-size: 11px; fill: var(--secondary-text-color); letter-spacing:.04em; }
  .amb-label { font-size: 10.5px; fill: var(--secondary-text-color); }
  .amb-value { font-size: 16px; font-weight: 600; }
  .pipe-label { font-size: 10px; fill: var(--secondary-text-color); }

  .sun circle { fill: #fbbf24; opacity:.45; transition: opacity 1s; }
  .sun .rays line { stroke:#fbbf24; stroke-width:3; stroke-linecap:round; opacity:.35; }
  .sun.shining circle { opacity:1; filter: drop-shadow(0 0 6px rgba(251,191,36,.9)); }
  .sun.shining .rays { animation: spin 14s linear infinite; }
  .sun.shining .rays line { opacity:1; }
  .cloud path { fill: #94a3b8; opacity:.8; }

  .pipe-shell { fill:none; stroke: #4b5563; stroke-width: 13; stroke-linecap: round; stroke-linejoin: round; }
  .pipe-fluid { fill:none; stroke-width: 8; stroke-linecap: round; stroke-linejoin: round; transition: stroke 1.5s; }
  .pipe-flow  { fill:none; stroke: rgba(255,255,255,.9); stroke-width: 3; stroke-linecap: round; stroke-dasharray: 2 14;
                opacity:0; transition: opacity .6s; animation: flow 1.2s linear infinite; animation-play-state: paused; }
  .pipe.flowing .pipe-flow { opacity: 1; animation-play-state: running; }

  .chip rect { fill: var(--card-background-color, var(--ha-card-background, #fff)); stroke: var(--divider-color, rgba(127,127,127,.35));
               filter: drop-shadow(0 1px 2px rgba(0,0,0,.18)); }
  .chip circle { transition: fill 1.5s; stroke: rgba(255,255,255,.7); stroke-width:1.5; }
  .chip-label { font-size: 9.5px; fill: var(--secondary-text-color); }
  .chip-value { font-size: 13.5px; font-weight: 600; }

  .col-frame { fill: #9ca3af; }
  .col-grid line { stroke: rgba(148,163,184,.45); stroke-width: 1; }
  .col-glow { transition: opacity 2s, fill 2s; mix-blend-mode: screen; }
  .col-shine { animation: colshine 6s ease-in-out infinite; }

  .boiler .water { stroke: none; }
  .boiler .shell { stroke: #64748b; stroke-width: 2; }
  .boiler .cap { stroke: #64748b; stroke-width: 2; }
  .front-bands rect { transition: fill 1.5s; }
  stop { transition: stop-color 1.5s; }
  .zone-sep { stroke: rgba(255,255,255,.35); stroke-width:1; stroke-dasharray: 3 5; }
  .zone-label text { fill: #fff; paint-order: stroke; stroke: rgba(0,0,0,.45); stroke-width: 2.5px; stroke-linejoin: round; }
  .zl-name { font-size: 11px; opacity:.9; }
  .zl-temp { font-size: 15px; font-weight: 700; }
  .zl-vol  { font-size: 11px; opacity:.9; }
  .shimmer { animation: shimmer 7s ease-in-out infinite; }
  .bubbles { transition: opacity 2s; }
  .bubble { fill: rgba(255,255,255,.75); animation: rise 3.2s ease-in infinite; }
  .tcl-wave { fill:none; stroke: rgba(255,255,255,.85); stroke-width: 2; animation: wave 2.2s linear infinite; }

  .heater-rod { fill:none; stroke:#cbd5e1; stroke-width:4; stroke-linecap:round; transition: stroke 1s; }
  .heater-halo { fill:none; stroke:#ff5722; stroke-width:14; stroke-linecap:round; opacity:0; filter: blur(3px); transition: opacity 1s; }
  .heater.on .heater-halo { opacity:.55; animation: halo 1.4s ease-in-out infinite alternate; }
  .heater-bubbles { opacity:0; transition: opacity 1s; }
  .heater.on .heater-rod { stroke:#ff5722; animation: glow 1.4s ease-in-out infinite alternate; }
  .heater.on .heater-bubbles { opacity:1; }
  .heater-flange rect { fill:#6b7280; stroke:#4b5563; }
  .heater-flange .bolt { fill:#d1d5db; transition: fill 1s; }
  .heater-flange.on .bolt { fill:#ffc107; filter: drop-shadow(0 0 3px rgba(255,193,7,.9)); }
  .stats { display:grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 6px; }
  .stat { background: rgba(127,127,127,.08); border-radius: 12px; padding: 8px 10px; min-width:0; }
  .stat.showers { grid-column: 1 / -1; display:flex; align-items:center; justify-content:space-between; gap: 12px; flex-wrap: wrap; }
  .stat.showers .people { justify-content:flex-end; }
  .stat.showers .person { width: 28px; height: 28px; }
  .stat-label { font-size: .75em; color: var(--secondary-text-color); line-height: 1.25; }
  .stat-val { font-size: 1.15em; font-weight: 600; color: var(--primary-text-color); margin-top: 2px; transition: color 1.5s; }
  .stat-big { font-size: 2em; font-weight: 700; line-height: 1.1; color: var(--primary-text-color); }
  .stat-sub { font-size: .45em; font-weight: 500; color: var(--secondary-text-color); }
  .stat-note { font-size: .72em; color: var(--secondary-text-color); margin-top: 2px; }
  .stat-sub2 { font-size: .7em; font-weight: 500; color: var(--secondary-text-color); white-space: nowrap; }
  .people { display:flex; flex-wrap:wrap; align-items:center; gap:2px; margin-top:2px; }
  .person { width: 22px; height: 22px; }
  .more { font-size:.8em; color: var(--secondary-text-color); margin-left:4px; }
  .bar { height: 6px; border-radius: 3px; background: rgba(127,127,127,.2); margin-top: 6px; overflow:hidden; }
  .bar-fill { height:100%; width:0; border-radius:3px; transition: width 1.5s, background 1.5s; }
  .footnote { font-size: .7em; color: var(--secondary-text-color); margin-top: 8px; opacity:.8; }

  @keyframes halo { from { opacity:.3; } to { opacity:.7; } }
  @keyframes glow { from { filter: drop-shadow(0 0 1px #ff3d00); stroke:#ff7043; } to { filter: drop-shadow(0 0 5px #ff3d00); stroke:#ffab00; } }
  @keyframes flow { to { stroke-dashoffset: -16; } }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes pulse { 50% { opacity: .3; } }
  @keyframes rise { 0% { transform: translateY(0); opacity: 0; } 15% { opacity: 1; } 100% { transform: translateY(var(--rise)); opacity: 0; } }
  @keyframes shimmer { 0% { transform: translateX(0); } 60%,100% { transform: translateX(380px); } }
  @keyframes wave { to { transform: translateX(-20px); } }
  @keyframes colshine { 0%,100% { opacity: .2; } 50% { opacity: .9; } }
  .sun .rays, .shimmer, .tcl-wave, .bubble { transform-box: view-box; }
  .sun .rays { transform-box: fill-box; transform-origin: center; }

  @media (prefers-reduced-motion: reduce) {
    .heater-rod, .heater-halo, .pipe-flow, .sun .rays, .shimmer, .bubble, .tcl-wave, .col-shine, .status-dot { animation: none !important; }
  }
`;

/* ------------------------------------------------------------------ editor */

const ENTITY_SEL = { entity: { filter: { domain: "sensor", device_class: "temperature" } } };
const ANY_ENTITY_SEL = { entity: {} };
const num = (min, max, step, unit) => ({ number: { min, max, step, mode: "box", unit_of_measurement: unit } });

const EDITOR_SCHEMA = [
  { name: "title", selector: { text: {} } },
  {
    type: "expandable",
    flatten: true,
    name: "",
    title: "Boiler sensors (top → bottom)",
    icon: "mdi:water-boiler",
    expanded: true,
    schema: [
      { name: "boiler_top", selector: ENTITY_SEL },
      { name: "boiler_mid_high", selector: ENTITY_SEL },
      { name: "boiler_mid_low", selector: ENTITY_SEL },
      { name: "boiler_bottom", selector: ENTITY_SEL },
    ],
  },
  {
    type: "expandable",
    flatten: true,
    name: "",
    title: "Collector & water lines",
    icon: "mdi:pipe",
    expanded: true,
    schema: [
      { name: "collector_out", selector: ENTITY_SEL },
      { name: "collector_in", selector: ENTITY_SEL },
      { name: "water_out", selector: ENTITY_SEL },
      { name: "water_in", selector: ENTITY_SEL },
    ],
  },
  {
    type: "expandable",
    flatten: true,
    name: "",
    title: "Outside temperature",
    icon: "mdi:weather-sunny",
    schema: [
      { name: "outside_sun", selector: ENTITY_SEL },
      { name: "outside_shade", selector: ENTITY_SEL },
    ],
  },
  {
    type: "expandable",
    flatten: true,
    name: "",
    title: "Tank & shower model",
    icon: "mdi:shower-head",
    schema: [
      {
        type: "grid",
        name: "",
        schema: [
          { name: "capacity", selector: num(10, 2000, 1, "L") },
          {
            name: "orientation",
            selector: {
              select: {
                mode: "dropdown",
                options: [
                  { value: "horizontal", label: "Horizontal (round)" },
                  { value: "vertical", label: "Vertical" },
                ],
              },
            },
          },
          { name: "shower_volume", selector: num(5, 300, 1, "L") },
          { name: "shower_temp", selector: num(25, 60, 0.5, "°C") },
          { name: "max_showers_icons", selector: num(1, 20, 1) },
        ],
      },
    ],
  },
  {
    type: "expandable",
    flatten: true,
    name: "",
    title: "Mains water temperature",
    icon: "mdi:water-thermometer",
    schema: [
      { name: "cold_water_entity", selector: ENTITY_SEL },
      {
        name: "cold_water_mode",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "lowest", label: "Lowest reading over the period below (recommended)" },
              { value: "current", label: "Current reading" },
            ],
          },
        },
      },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "cold_water_hours", selector: num(1, 168, 1, "h") },
          { name: "cold_water_temp", selector: num(0, 40, 0.5, "°C") },
        ],
      },
    ],
  },
  {
    type: "expandable",
    flatten: true,
    name: "",
    title: "Electric heater",
    icon: "mdi:flash",
    schema: [{ name: "heater_entity", selector: ANY_ENTITY_SEL }],
  },
  {
    type: "expandable",
    flatten: true,
    name: "",
    title: "Collector heating detection",
    icon: "mdi:solar-panel",
    schema: [
      { name: "collector_flow_delta", selector: num(0, 40, 0.5, "°C") },
      {
        name: "collector_boiler_reference",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "none", label: "Don't compare with the boiler" },
              { value: "boiler_top", label: "Boiler – top" },
              { value: "boiler_mid_high", label: "Boiler – middle-up" },
              { value: "boiler_mid_low", label: "Boiler – middle-low" },
              { value: "boiler_bottom", label: "Boiler – bottom" },
              { value: "average", label: "Boiler – average" },
            ],
          },
        },
      },
      { name: "collector_boiler_delta", selector: num(0, 30, 0.5, "°C") },
      { name: "collector_flow_entity", selector: ANY_ENTITY_SEL },
    ],
  },
  {
    type: "expandable",
    flatten: true,
    name: "",
    title: "Water draw detection",
    icon: "mdi:waves-arrow-right",
    schema: [
      { name: "water_flow_delta", selector: num(0, 60, 0.5, "°C") },
      { name: "water_flow_entity", selector: ANY_ENTITY_SEL },
    ],
  },
];

const LABELS = {
  title: "Title",
  boiler_top: "Boiler – top",
  boiler_mid_high: "Boiler – middle-up",
  boiler_mid_low: "Boiler – middle-low",
  boiler_bottom: "Boiler – bottom",
  collector_out: "Collector out (warm)",
  collector_in: "Collector in (cold)",
  water_out: "Water out (hot, to house)",
  water_in: "Water in (cold, mains)",
  outside_sun: "Outside temperature (sun)",
  outside_shade: "Outside temperature (shade)",
  capacity: "Boiler capacity",
  orientation: "Tank orientation",
  shower_volume: "Water per shower (mixed)",
  shower_temp: "Shower temperature",
  cold_water_entity: "Mains temperature sensor (default: Water in)",
  cold_water_mode: "Use",
  cold_water_hours: "Period",
  cold_water_temp: "Fallback when no reading",
  max_showers_icons: "Max person icons",
  heater_entity: "Heater entity (switch, binary sensor or power sensor)",
  collector_flow_delta: "Heating when collector out − in ≥",
  collector_boiler_reference: "Also require collector out to be warmer than",
  collector_boiler_delta: "…by at least",
  water_flow_delta: "Water draw active when out − in ≥",
  collector_flow_entity: "Collector flow entity (optional override)",
  water_flow_entity: "Water flow entity (optional override)",
};

class SolarWaterHeaterCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass;
  }

  _render() {
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => LABELS[s.name] || s.title || s.name;
      this._form.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        const cfg = { ...ev.detail.value };
        for (const k of Object.keys(cfg)) if (cfg[k] === "" || cfg[k] === undefined || cfg[k] === null) delete cfg[k];
        this._config = cfg;
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: cfg }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = EDITOR_SCHEMA;
    this._form.data = { ...DEFAULTS, ...this._config };
  }
}

/* ---------------------------------------------------------------- register */

if (!customElements.get(CARD_TAG)) customElements.define(CARD_TAG, SolarWaterHeaterCard);
if (!customElements.get(EDITOR_TAG)) customElements.define(EDITOR_TAG, SolarWaterHeaterCardEditor);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === CARD_TAG)) {
  window.customCards.push({
    type: CARD_TAG,
    name: "Solar Water Heater Card",
    description: "Animated solar water heater: collector loop, water lines, stratified boiler and shower estimation.",
    preview: true,
  });
}

console.info(
  `%c SOLAR-WATER-HEATER-CARD %c v${CARD_VERSION} `,
  "color:#fff;background:#f59e0b;font-weight:700;border-radius:3px 0 0 3px",
  "color:#f59e0b;background:#1f2937;border-radius:0 3px 3px 0"
);

// Exposed for tests.
if (typeof window !== "undefined") window.__solarWaterHeaterCard = { computeModel, zoneFractions, tempColor, DEFAULTS };
