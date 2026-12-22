# Model report

Written by `blender/verify.py` from the exported files.

Files: 22 of 22 expected. Total size: 5,175,684 bytes (5.18 MB, limit 6 MB).
Missing: none.

All coordinates are glTF (metres, y up, forward +Z).

| file | bytes | triangles | size x y z | min y | materials | problems |
|---|---|---|---|---|---|---|
| boombox.glb | 230,476 | 5,572 | 0.76 x 0.61 x 0.19 | 0.000 | paint, metal, dark, accent, glass, glow | none |
| cake.glb | 297,624 | 6,596 | 0.47 x 0.41 x 0.47 | 0.000 | metal, skin, glove, boot, paint, accent, suit, glow | none |
| capsule.glb | 97,048 | 2,016 | 0.20 x 0.39 x 0.20 | 0.000 | metal, glow, dark, accent, paint | none |
| cart.glb | 244,572 | 6,776 | 0.95 x 0.96 x 0.75 | 0.000 | paint, metal, boot, dark, accent | none |
| crate.glb | 285,972 | 9,840 | 0.70 x 0.46 x 0.54 | 0.000 | paint, boot, dark, accent | none |
| desk.glb | 316,892 | 7,884 | 1.66 x 1.40 x 0.90 | 0.000 | paint, dark, boot, metal, glow, suit, accent, glass | none |
| hat_beanie.glb | 89,716 | 2,648 | 0.48 x 0.31 x 0.47 | -0.028 | paint, accent | none |
| hat_chef.glb | 57,360 | 1,708 | 0.51 x 0.26 x 0.49 | -0.012 | paint | none |
| hat_cowboy.glb | 37,812 | 1,051 | 0.72 x 0.21 x 0.77 | -0.012 | paint, dark, metal | none |
| hat_crown.glb | 134,920 | 3,486 | 0.51 x 0.20 x 0.49 | -0.006 | metal, accent, glass, paint | none |
| hat_fez.glb | 56,884 | 1,240 | 0.50 x 0.23 x 0.46 | -0.012 | paint, dark, accent | none |
| hat_hardhat.glb | 78,764 | 2,072 | 0.51 x 0.21 x 0.55 | -0.002 | paint, accent, dark, glass | none |
| inspector.glb | 752,976 | 12,288 | 1.30 x 1.76 x 0.55 | 0.000 | skin, paint, dark, hair, suit, accent, metal, boot | none |
| mouse.glb | 196,712 | 3,468 | 0.13 x 0.15 x 0.44 | 0.001 | hair, skin, dark, paint | none |
| phone.glb | 175,104 | 3,956 | 0.35 x 0.20 x 0.23 | -0.004 | paint, dark, metal, accent | none |
| pump.glb | 286,324 | 7,114 | 1.02 x 0.90 x 0.66 | 0.002 | dark, metal, paint, accent, suit, glow, boot | none |
| stache_cemal.glb | 45,492 | 1,180 | 0.26 x 0.12 x 0.08 | -0.073 | hair | none |
| stache_handlebar.glb | 26,872 | 992 | 0.32 x 0.08 x 0.07 | -0.030 | hair | none |
| stache_pencil.glb | 15,564 | 344 | 0.18 x 0.04 x 0.02 | -0.017 | hair | none |
| tile.glb | 21,508 | 534 | 0.21 x 0.34 x 0.06 | 0.000 | dark, metal, accent | none |
| tokamak.glb | 635,940 | 11,760 | 5.17 x 3.40 x 5.17 | 0.000 | dark, metal, accent, paint, glow, suit, glass | none |
| worker.glb | 1,091,152 | 13,576 | 1.15 x 1.77 x 0.51 | 0.000 | skin, paint, dark, hair, suit, metal, accent, boot, glow, glove | none |

## Nodes and clips

### boombox
- nodes: boombox
### cake
- nodes: cake
### capsule
- nodes: capsule
### cart
- nodes: cart
### crate
- nodes: crate
### desk
- nodes: desk
### hat_beanie
- nodes: hat_beanie
### hat_chef
- nodes: hat_chef
### hat_cowboy
- nodes: hat_cowboy
### hat_crown
- nodes: hat_crown
### hat_fez
- nodes: hat_fez
### hat_hardhat
- nodes: hat_hardhat
### inspector
- nodes: face, hat, head, neck, fing2_l, fing_l, hand_l, thumb_l, wrist_l, forearm_l, upperarm_l, fing2_r, fing_r, hand_r, thumb_r, wrist_r, forearm_r, upperarm_r, chest, spine, foot_l, shin_l, thigh_l, foot_r, shin_r, thigh_r, hips, root, inspector, Armature
- clips (seconds): idle 3.00, walk 1.00, facepalm 3.00
- largest first/last key difference: 0.00000
- face at z=+0.232 (forward is +Z), hand_l at x=+0.507 (character's left is +X); hat (0.000, 1.645, 0.000), face (-0.000, 1.415, 0.232), hand_l (0.507, 0.704, 0.000), hand_r (-0.507, 0.704, 0.000)
### mouse
- nodes: head, leg_bl, leg_br, leg_fl, leg_fr, tail3, tail2, tail1, body, root, mouse, MouseRig
- clips (seconds): idle 2.00, run 0.33
- largest first/last key difference: 0.00000
### phone
- nodes: handset, phone
### pump
- nodes: pump, wheel
### stache_cemal
- nodes: stache_cemal
### stache_handlebar
- nodes: stache_handlebar
### stache_pencil
- nodes: stache_pencil
### tile
- nodes: tile
### tokamak
- nodes: tile_0, tile_1, tile_2, tile_3, tile_4, tile_5, tile_6, tile_7, tile_8, tile_9, tile_10, tile_11, tokamak
- tile node origins have z from +0.87 to +1.02: they face the opening at +Z
### worker
- nodes: face, hat, head, neck, fing2_l, fing_l, hand_l, thumb_l, wrist_l, forearm_l, upperarm_l, fing2_r, fing_r, hand_r, thumb_r, wrist_r, forearm_r, upperarm_r, chest, spine, foot_l, shin_l, thigh_l, foot_r, shin_r, thigh_r, hips, root, worker, Armature
- clips (seconds): idle 3.00, walk 1.00, run 0.67, carry_idle 3.00, carry_walk 1.17, down 2.50, push 1.33, wave 2.00, dance 2.00, facepalm 3.00, thumbs 2.00, work 2.00
- largest first/last key difference: 0.00000
- face at z=+0.232 (forward is +Z), hand_l at x=+0.507 (character's left is +X); hat (0.000, 1.645, 0.000), face (-0.000, 1.415, 0.232), hand_l (0.507, 0.704, 0.000), hand_r (-0.507, 0.704, 0.000)

## Using the files

- Vertex colours (COLOR_0) multiply the material colour, so recolouring a material keeps the shading.
- `hat` and `face` bones have identity rest rotation: add a hat or moustache as a child at position (0,0,0).
- `hand_l` and `hand_r` are palm centres, also identity at rest, and follow the wrist in every clip.
- Tiles: `tile_0..tile_3` is the top row from the viewer's left to right, then `4..7` middle, `8..11` bottom. Each node's origin is the tile centre.
- Extra nodes: `wheel` in pump.glb, `handset` in phone.glb.
- Plasma: torus centre line major radius 1.5 m at height 1.7 m; the wall tile faces are at minor radius 0.56 m, the vessel wall at 0.62 m.
- Ground speed at timeScale 1 (scale the clip by real speed / this to stop foot sliding): walk 0.52 m/s, run 1.50 m/s, carry_walk 0.32 m/s, push 0.32 m/s.
- All 12 tiles share one `dark` material: clone it per tile before tinting by health.
- Loop clips: idle walk run carry_idle carry_walk down push dance work. wave, facepalm and thumbs start and end in the idle pose.
