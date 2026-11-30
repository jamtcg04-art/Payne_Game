// Weapon data. Tunables live here so the feel can be adjusted in one place.
export const WEAPONS = {
  pistol: {
    id: 'pistol', name: 'ZC-57 Pistol', rof: 0.26, dmg: 36, mag: 12, reserveMax: 96, reload: 1.5,
    spread: 0.006, moveSpread: 0.025, recoil: 0.035, kick: 0.5, pellets: 1, auto: false, sound: 'pistol', impulse: 5, shake: 0.06,
  },
  mp: {
    id: 'mp', name: 'MGP-7 Machine Pistol', rof: 0.075, dmg: 15, mag: 24, reserveMax: 168, reload: 1.8,
    spread: 0.02, moveSpread: 0.04, recoil: 0.014, kick: 0.25, pellets: 1, auto: true, sound: 'mp', impulse: 3, shake: 0.04,
  },
  shotgun: {
    id: 'shotgun', name: 'Pump Shotgun', rof: 0.85, dmg: 13, mag: 6, reserveMax: 36, reload: 2.3,
    spread: 0.075, moveSpread: 0.09, recoil: 0.1, kick: 1.1, pellets: 9, auto: false, sound: 'shotgun', impulse: 3.5, shake: 0.18,
  },
};
