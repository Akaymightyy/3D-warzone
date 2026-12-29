# BREAKWATER gameplay reference (design reference only)

`breakwater_gameplay_reference.mp4` - 2:00, 640x360. A round-based tactical FPS
(plant/defuse "uplink relay"), shown on two maps: Porto Lumi (Mediterranean harbour
town) and Caldera (industrial turbine complex). Third-party footage, kept here only as
a reference for map layout, callouts, HUD and weapon handling. Do not ship it and do not
copy its art, names or logos into the game.

`frames/sheet_1..5.jpg` = one frame every 4 s (30 frames), timestamp-labelled, 6 per sheet.
Sheet n covers t = (n-1)*24 s to (n-1)*24+20 s.

## Timeline (sampled every 4 s)
- 0:00 Porto Lumi title: clock tower, fountain, newsstand
- 0:04 weapon inspect (skin), A/B arrow sign
- 0:08-0:44 match: callouts West steps, Boatworks, Fountain, Orchard, Terrace, Market B, Docks, Customs;
  Felice MX rifle, Riva 12 shotgun, Orion SRS sniper, Mistral CB carbine, Volkov K47;
  smoke grenade (0:24), container mantle (0:32), incendiary fire at B (0:36), alley firefight (0:40)
- 0:48 Caldera title; 0:52 knife; 0:56 pistol on catwalk
- 1:00-1:20 callouts Condenser, Upper stairs, Underpass, Turbine A, Turbine hall; reload prompt (1:16)
- 1:24 hold-E plant with handheld "UPLINK/RELAY" keypad device; 1:28-1:32 smoke fight
- 1:36 tactical map: sites A (Turbine Hall) and B (Cooling Yard), callouts Gatehouse, Steam Line,
  Intake, Switchyard, Bridge, Repairs, Tank Farm, Freight, Dispatch; squad list
- 1:44 third-person kneeling soldier defusing; 1:48 "DISARMING - HOLD E" 69%; 1:52 "GUARD WIN"
- 1:56 end card

## Takeaways for our game
- Compact two-site map, named callout trigger volumes feeding the minimap location label
- A/B site volumes with hold-E plant / disarm and a progress ring
- Modular kit per map (Mediterranean facades vs industrial containers/turbines)
- Smoke + incendiary grenades, mantle over crates, weapon skins, inspect animation
- HUD: health+armour, money, kill feed with weapon icons, minimap, squad list
No shrinking storm zone in this video; it is not a battle-royale mode.
