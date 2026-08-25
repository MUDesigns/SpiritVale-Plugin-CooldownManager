# Cooldown Manager

SpiritVale Overlay HUD plugin: horizontal skill cooldown strip with a small config panel.

- Catalog id: `spiritvale-plugin-cooldownmanager`
- Plugin id: `local.spiritvale.cooldownmanager`

## Develop

```bash
npm install
npm run dev
```

## Build and pack

```bash
npm run build
npm run pack
```

Creates `dist-release/spiritvale-plugin-cooldownmanager.zip` with layout:

```
spiritvale-plugin-cooldownmanager/
  manifest.json
  index.html
  assets/...
```

## Install via Plugin Manager

1. Open SpiritVale Plugin Manager (mod manager).
2. Choose Install from zip / local plugin.
3. Select `dist-release/spiritvale-plugin-cooldownmanager.zip`.
4. Enable the plugin and launch the overlay host with the game focused.

The host can send a hotkey message (`toggle-config`) to show or hide the options panel.
