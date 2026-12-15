# Solar Water Heater Card

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://hacs.xyz/)
[![version](https://img.shields.io/badge/version-v1.0.0-blue.svg)](https://github.com/JohnDepon/Solar-Water-Heater-HomeAssistant-Card/releases)
[![license](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

A Lovelace card for Home Assistant that shows a whole solar water heater, animated and updating live:

- A **stratified boiler** (4 temperature zones) whose water color follows the temperature, from deep blue (cold) to red (hot). It has bubbles rising in hot zones and a moving "thermocline" wave where the hot layer ends.
- **Flow lines** for the collector loop (collector out → boiler → collector in) and the water lines (mains in → boiler → house). Each pipe is colored by its temperature, and the flow animation runs while circulation or a hot water draw is detected.
- A **solar collector** that glows with its outlet temperature, plus **outside temperatures** (sun and shade).
- A **shower estimate**: how many people can take an average shower with the water in the tank right now. Also shown: usable water at shower temperature, the hot share of the tank, the average temperature, stored energy (kWh), collector ΔT and water ΔT.

| Sunny, heating | Evening, idle |
| --- | --- |
| ![dark](images/preview-dark.png) | ![light](images/preview-light.png) |

The card is a single JavaScript file with no dependencies. It works with light and dark themes and in sections and masonry dashboards. Animations are turned off when the system asks for reduced motion.

## Installation

### HACS (recommended)

1. In HACS, open the menu (⋮) and choose **Custom repositories**.
2. Add this repository's GitHub URL with the type **Dashboard** (called "Lovelace" or "Plugin" in older HACS versions).
3. Search for **Solar Water Heater Card**, install it, and reload the browser.

HACS adds the dashboard resource automatically.

### Manual

1. Copy `dist/solar-water-heater-card.js` to `<config>/www/solar-water-heater-card.js`.
2. Go to **Settings → Dashboards → ⋮ → Resources → Add resource**, enter the URL `/local/solar-water-heater-card.js` and choose the type **JavaScript module**.

## Configuration

Add the card from the dashboard editor (**Add card → Solar Water Heater Card**) and pick the sensors in the visual editor. If your sensors use the common Tasmota DS18B20 naming, the card fills them in for you.

### YAML example

```yaml
type: custom:solar-water-heater-card
title: Solar Water Heater
capacity: 160
orientation: horizontal
collector_in: sensor.tasmota_solar_water_heater_ds18b20_1_temperature
collector_out: sensor.tasmota_solar_water_heater_ds18b20_2_temperature
water_in: sensor.tasmota_solar_water_heater_ds18b20_3_temperature
water_out: sensor.tasmota_solar_water_heater_ds18b20_4_temperature
boiler_top: sensor.tasmota_solar_water_heater_ds18b20_5_temperature
boiler_mid_high: sensor.tasmota_solar_water_heater_ds18b20_6_temperature
boiler_mid_low: sensor.tasmota_solar_water_heater_ds18b20_7_temperature
boiler_bottom: sensor.tasmota_solar_water_heater_ds18b20_8_temperature
outside_sun: sensor.tasmota_solar_water_heater_ds18b20_9_temperature
outside_shade: sensor.tasmota_solar_water_heater_ds18b20_10_temperature
```

### Options

| Option | Default | Description |
| --- | --- | --- |
| `title` | `Solar Water Heater` | Card title |
| `boiler_top`, `boiler_mid_high`, `boiler_mid_low`, `boiler_bottom` | – | Boiler temperature sensors, from top to bottom |
| `collector_out` / `collector_in` | – | Collector loop: warm return to the boiler / cold feed to the collector |
| `water_out` / `water_in` | – | Hot water to the house / cold mains in |
| `outside_sun` / `outside_shade` | – | Outside temperatures (optional) |
| `capacity` | `160` | Tank volume in litres |
| `orientation` | `horizontal` | `horizontal` (round tank lying down) or `vertical` |
| `shower_volume` | `40` | Litres of mixed water used by one shower |
| `shower_temp` | `40` | Temperature at the shower head (°C) |
| `cold_water_temp` | `15` | Mains water temperature (°C) |
| `max_showers_icons` | `8` | Most person icons to draw |
| `collector_flow_delta` | `3` | The collector loop counts as circulating when `collector_out − collector_in` is at least this (°C) |
| `water_flow_delta` | `15` | Hot water counts as being drawn when `water_out − water_in` is at least this (°C) |
| `collector_flow_entity` | – | Optional entity (pump switch, flow sensor, binary sensor) that overrides collector flow detection |
| `water_flow_entity` | – | Optional entity that overrides water flow detection |

Sensors reporting °F are converted to °C.

## How the estimate works

### Zone volumes

The 4 sensors are assumed to be spaced evenly from top to bottom, so each zone is ¼ of the tank's height. In a **round tank lying horizontally**, the zones near the middle are wider than the ones at the top and bottom. Each zone's volume is the area of that circular slice:

```
A(h) = r²·acos((r−h)/r) − (r−h)·√(2rh − h²)
```

| Zone | Share | Litres (160 L tank) |
| --- | --- | --- |
| Top | 19.5 % | 31.3 L |
| Middle-up | 30.4 % | 48.7 L |
| Middle-low | 30.4 % | 48.7 L |
| Bottom | 19.5 % | 31.3 L |

For a vertical tank, each zone holds ¼ of the volume.

### Showers

Every zone at or above the shower temperature is mixed with cold mains water down to the shower temperature:

```
V_mixed = V_zone × (T_zone − T_cold) / (T_shower − T_cold)
showers = Σ V_mixed / shower_volume
```

Zones below the shower temperature count as not usable, so the estimate errs on the low side. The big number is the whole number of showers, and the value in brackets is the exact figure.

Stored energy is `Σ V_zone × 4.186 kJ/(kg·K) × (T_zone − T_cold)`, measured against the mains temperature.

## License

[MIT](LICENSE)
