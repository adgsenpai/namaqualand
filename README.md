# Namaqualand

Walk through Namaqualand in flower, in the browser: **[adgsenpai.github.io/namaqualand](https://adgsenpai.github.io/namaqualand/)**

![Daisies and quiver trees at golden hour](public/cover.jpg)

Built from the [Poly Haven Namaqualand collection](https://polyhaven.com/collections/namaqualand), prepared in Blender and drawn with Three.js.

## Controls

| Input | Action |
| --- | --- |
| WASD or arrows, Shift | Walk, run |
| Space, C | Jump, crouch down to the flowers |
| Tab | Settings: light, upscaling, ray tracing, wind, sound |
| H | Hide the display |
| Touch | Left thumb walks, right thumb looks, buttons jump and crouch |

Add `?quality=phone`, `low`, `medium` or `high` to choose a detail level. Without it, the page picks one from the name of the graphics adapter. `?debug` shows triangle counts.

## How it works

**Plants.** `tools/models.py` runs in Blender. It makes two levels of detail for each scanned variant, dropping whole leaves at random and enlarging the rest. Beyond about nine metres, flowers become images that your GPU bakes from the same meshes at start-up, seen from eight directions and lit with their own normals. Leaves and petals transmit sunlight.

**Ray tracing.** The ground, cliffs, boulders and trunks form a bounding volume hierarchy. Each pixel at half resolution sends one ray for sky and bounce light. Where that ray lands on something in view, it picks up the finished light there, so bounces build up over frames. Far pixels send another ray towards the sun, and a third tests a random point in the air for sunlight, which gives hills shadows in the haze. Rays check the depth buffer first, so petals block and colour nearby light. Near sun shadows use cascaded shadow maps. Phones and integrated GPUs use only the depth buffer, for nearby bounce light and occlusion.

**Path tracing.** "Path-trace this view" traces up to five bounces through the actual plant meshes near the camera, including light through petals. The real-time picture fills the distance.

**Upscaling.** `src/upscaler.js` runs the network and finishing pass of [UltraVision](https://github.com/adgsenpai/upscaling-lab) on every frame after temporal anti-aliasing. The rendered size follows the measured GPU time.

**Sound.** `src/audio.js` ports the 7.1.4 layout of [Atmos Bridge](https://github.com/adgsenpai/dolby-linux-bridge). Birds, bees and crickets are objects panned to twelve virtual speakers as you turn. Eight side, rear and height channels pass through measured ear filters. With a 12-channel output device, the page can send the channels directly. It contains no Dolby software and is not affiliated with or certified by Dolby.

**Skies.** `tools/sky.py` separates the sun from each HDRI, so the direct light has the direction, colour and strength of the photographed sun.

## Develop

```sh
npm install
npm run dev
node tools/check.mjs http://127.0.0.1:5199/ /tmp        # behaviour checks in Chrome
node tools/phone.mjs http://127.0.0.1:5199/ /tmp        # touch checks in an emulated phone
```

The processed assets are in `public/`. To rebuild them you need Blender, Python with NumPy, SciPy and Pillow, and FFmpeg. Run `tools/fetch.py`, `tools/fetch_extra.py` and `tools/fetch_grass.py`, then `models.py`, `turf.py`, `pack.sh`, `textures.py`, `sky.py`, `skypack.py`, `terrain.py` and `small.py`. `tools/audio.py` also needs the field recordings below in `.cache/audio`.

## Credits

| Work | Author and licence |
| --- | --- |
| Models, textures, HDRIs | [Poly Haven](https://polyhaven.com/collections/namaqualand), CC0 |
| Springbok | [Mint](https://mint.gg/free-3d-models/springbok), CC0 |
| [Cape turtle dove](https://commons.wikimedia.org/wiki/File:CapeTurtleDove.ogg) | MilesWelsh, CC BY-SA 3.0. Filtered, levelled |
| [Honeybees](https://commons.wikimedia.org/wiki/File:263673_ylearkisto_mehilainen-tarhamehilainen-parvi-bees-honeybees-a-swarm-of-bees-buzzing-among-the-flowers-apis-mellifera.wav) | YleArkisto, CC BY 3.0. Trimmed, filtered, levelled |
| [Thekla's lark](https://commons.wikimedia.org/wiki/File:Galerida_theklae_-_Thekla%27s_Lark_XC431994.mp3) | Joost van Bruggen, CC BY-SA 4.0. Trimmed, denoised, levelled |
| [Field cricket](https://commons.wikimedia.org/wiki/File:Field_cricket_Gryllus_pennsylvanicus.ogg) | Thatcher, CC BY-SA 3.0. Filtered, levelled |
| MIT KEMAR ear responses | Bill Gardner and Keith Martin, MIT Media Lab, 1994 |
| UltraVision, Atmos Bridge | Ashlin Darius Govindasamy (ADGSTUDIOS) |
| Three.js, three-mesh-bvh | MIT |

The lark and cricket are not South African species. They stand in until local recordings with an open licence are found. The edited recordings keep their original licences.
