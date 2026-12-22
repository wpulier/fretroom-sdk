# Fretroom licenses and asset credits

## Software

Original Fretroom SDK, Guitar Lab and starter code and documentation are under the [MIT license](LICENSE). This grant covers code and documentation. Artwork and third-party materials are covered separately below.

## Original 3D assets

Fretroom original 3D assets © 2026 wpulier are licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). See the [license terms](https://creativecommons.org/licenses/by/4.0/legalcode.en).

This covers the original acoustic and electric guitar meshes, hardware, original embedded textures, generated material and contact maps, model data and original contributions to the 3D hand and clothed player assets. It applies to the packaged model files in `models/` (in the repository, `public/models/`) and original authored 3D content in the hand data embedded in `guitar.js` (in the repository, `authoring/art/fretting-hand.blend`, `src/hands/assets/fretting-hand.bin` and `src/player-head.json`). It also applies to identical original assets included in the 3.4.0 SDK.

You may copy, modify, redistribute and sell these assets, including as part of a commercial app. Retain appropriate credit, link to the source and license, indicate changes and keep any prior modification notices. Do not imply endorsement or impose extra restrictions on the licensed material.

The picking hand in `authoring/art/picking-hand.blend` and its runtime export `src/hands/assets/picking-hand.bin` adapt Dan Ulrich’s CC0 realistic hand from [Blender Studio’s Human Base Meshes 1.2](https://download.blender.org/demo/asset-bundles/human-base-meshes/) and the [dense STL of the hand](https://commons.wikimedia.org/wiki/File:Hand_realistic_by_Dan_Ulrich_%28CC0%29.stl). The source geometry remains CC0. Fretroom’s original resculpting, extended forearm, nail geometry, skin weights, rig and posed actions are covered by the same CC BY 4.0 grant. The fretting hand retains its separate MakeHuman credits. The SDK includes no player photography or recordings used as visual references.

### Suggested attribution

> Fretroom 3D assets © 2026 wpulier. Source https://github.com/wpulier/fretroom-sdk. Licensed under CC BY 4.0 https://creativecommons.org/licenses/by/4.0/.

If you changed the assets, add a description of your changes after the credit.

## Separate materials

The new grant covers only rights in original contributions. Third-party inputs remain under their own terms. The MakeHuman inputs, Poly Haven lighting and Meta Steel Guitar samples retain their CC0 notices. The Guitar-TECHS recordings retain the original authors’ CC BY 4.0 credit and modification notices. Keep those attributions alongside the original asset credits when using the recordings.

See [full credits and processing notes](https://wpulier.github.io/fretroom-sdk/sdk/credits/) or open `credits/index.html` in the SDK package for authors, source links, the font licenses, and third-party software notices. Names, logos and trademarks are outside the original 3D asset grant.

The bundled hand collision queries use [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) under the MIT license. See `credits/three-mesh-bvh.txt` in the package.
