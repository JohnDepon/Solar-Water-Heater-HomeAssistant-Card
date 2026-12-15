# Solar Water Heater Card

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://hacs.xyz/)
[![version](https://img.shields.io/badge/version-v1.0.2-blue.svg)](https://github.com/JohnDepon/Solar-Water-Heater-HomeAssistant-Card/releases)
[![license](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

A Lovelace card for Home Assistant that shows a whole solar water heater, animated and updating live:

- A **stratified boiler** (4 temperature zones) whose water color follows the temperature, from deep blue (cold) to red (hot). It has bubbles rising in hot zones and a moving "thermocline" wave where the hot layer ends.
- **Flow lines** for the collector loop (collector out → boiler → collector in) and the water lines (mains in → boiler → house). Each pipe is colored by its temperature, and the flow animation runs while circulation or a hot water draw is detected.
- A **solar collector** that glows with its outlet temperature, plus **outside temperatures** (sun and shade).
- An optional **electric heating element** inside the boiler. It glows and gives off bubbles while the entity you choose is on.
- A **shower estimate**: how many people can take an average shower with the water in the tank right now. Also shown: usable water at shower temperature, the hot share of the tank, the average temperature, stored energy (kWh), collector ΔT and water ΔT.

| Sunny, solar heating | Evening, electric heater on |
| --- | --- |
| ![dark](images/preview-dark.png) | ![light](images/preview-light.png) |

The card is a single JavaScript file with no dependencies. It works with light and dark themes and in sections and masonry dashboards. Animations are turned off when the system asks for reduced motion.

## Installation

### HACS (recommended)

[![Open your Home Assistant instance and open this repository in HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=JohnDepon&repository=Solar-Water-Heater-HomeAssistant-Card&category=plugin)

1. Click the button above. It opens HACS in your Home Assistant with this repository filled in. Or, in HACS, open the menu (⋮), choose **Custom repositories**, and add `https://github.com/JohnDepon/Solar-Water-Heater-HomeAssistant-Card` with the type **Dashboard** (called "Lovelace" or "Plugin" in older HACS versions).
2. Download **Solar Water Heater Card** and reload the browser.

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
heater_entity: switch.boiler_heater
collector_flow_delta: 3
collector_boiler_reference: boiler_top
collector_boiler_delta: 2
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
| `cold_water_entity` | `water_in` | Sensor for the mains water temperature. If not set, the `water_in` sensor is used |
| `cold_water_mode` | `lowest` | `lowest`: the lowest reading of that sensor over the last `cold_water_hours`, taken from Home Assistant's history. `current`: its current reading |
| `cold_water_hours` | `24` | Period to search for the lowest reading (hours) |
| `cold_water_temp` | `15` | Fallback mains temperature (°C), used only when the sensor has no reading |
| `max_showers_icons` | `8` | Most person icons to draw |
| `heater_entity` | – | Electric heater entity (optional). Shown as on when it is `on`, or when a numeric entity such as a power sensor is above 0. For a power sensor the card also shows the value, e.g. "On · 2000 W" |
| `collector_flow_delta` | `3` | The collector counts as heating the boiler when `collector_out − collector_in` is at least this (°C) |
| `collector_boiler_reference` | `none` | Also require collector out to be warmer than this boiler zone: `none`, `boiler_top`, `boiler_mid_high`, `boiler_mid_low`, `boiler_bottom` or `average` |
| `collector_boiler_delta` | `2` | How much warmer than the `collector_boiler_reference` zone collector out must be (°C) |
| `water_flow_delta` | `15` | Hot water counts as being drawn when `water_out − water_in` is at least this (°C) |
| `collector_flow_entity` | – | Optional entity (pump switch, flow sensor, binary sensor) that overrides collector flow detection |
| `water_flow_entity` | – | Optional entity that overrides water flow detection |

Sensors reporting °F are converted to °C.

### Collector heating detection

Without a pump or flow sensor, the card works out from temperatures alone whether the collector is heating the boiler. By default the collector counts as heating when collector out is at least `collector_flow_delta` warmer than collector in.

If the collector-out pipe runs close to the boiler, heat from the boiler can leak into it. At night it then reads warm while collector in is cold, and it looks as if the collector is heating when it isn't. To prevent this, set `collector_boiler_reference` to a boiler zone (usually `boiler_top`). The collector then only counts as heating when collector out is also at least `collector_boiler_delta` warmer than that zone. Pipe that has only been warmed by the boiler can't get warmer than the boiler itself.

If you have a pump, a flow switch or a flow sensor, set `collector_flow_entity` instead. It overrides both checks.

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

`T_cold` is the mains water temperature (see below). Zones below the shower temperature count as not usable, so the estimate errs on the low side. The big number is the whole number of showers, and the value in brackets is the exact figure.

Stored energy is `Σ V_zone × 4.186 kJ/(kg·K) × (T_zone − T_cold)`, measured against the mains temperature.

### Mains water temperature

The mains temperature changes a lot over the year, and it changes the result: the colder the mains water, the more hot water each shower needs. With 60 °C water in the tank, a 40 °C shower is about 56 % hot water when the mains is 15 °C, 62 % at 8 °C, and only 33 % at 30 °C.

The card therefore measures it. The *Water in* sensor sits on the inlet pipe next to the boiler. It only reads the true mains temperature while water flows; between draws the pipe warms up from the boiler or the sun. Every hot water draw pulls fresh mains water past the sensor, so the **lowest reading over the last 24 hours** is a good measure of the mains temperature, and it follows the seasons. The card reads this from Home Assistant's history, so it is right straight after a page reload.

The value in use is shown under "Water @ 40 °C" and in the note at the bottom of the card, along with where it came from. If your mains sensor reads the true temperature all the time (for example on a buried pipe or at the water meter), choose it as `cold_water_entity` and set `cold_water_mode: current`.

## License

[MIT](LICENSE)
