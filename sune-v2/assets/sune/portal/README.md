# End Portal artwork and fallback assets

The portal uses the supplied 669×669 transparent `End_Portal_29.webp` unchanged.
It contains twelve frame blocks and the dark inner opening. CSS blocks and
deterministic canvas stars remain visible only if the artwork fails to load.

`SuneEndPortal.assets` in `end-portal.js` is the asset configuration boundary:

```js
assets: {
  portalArtwork: 'assets/sune/portal/End_Portal_29.webp',
  portalFrameTexture: null,
  portalSurfaceTexture: null,
  particleTexture: null,
  portalNoiseTexture: null
}
```

To use final artwork, place it in this directory and set the corresponding URL:

| Key | Suggested file | Contract |
| --- | --- | --- |
| `portalArtwork` | `assets/sune/portal/End_Portal_29.webp` | Complete transparent square portal, with a centered opening occupying 60% of its width. |
| `portalFrameTexture` | `assets/sune/portal/end-frame.webp` | One square, front-facing voxel frame block; applied to all twelve blocks. |
| `portalSurfaceTexture` | `assets/sune/portal/end-surface.webp` | Square, seamless dark End starfield. Overlays the procedural surface. |
| `particleTexture` | `assets/sune/portal/end-particle.png` | Tiny transparent square/star sprite, drawn by the canvas. |
| `portalNoiseTexture` | `assets/sune/portal/portal-noise.webp` | Optional seamless noise texture at very low opacity. |

Once a URL is configured, overwrite that file to revise its artwork. Do not change
the timeline. Keep the 5-by-5 frame proportions: twelve outer blocks and a 3-by-3
inner opening. The fullscreen scale uses the size of that opening.

For integration-specific configuration, `bind(root, state, overrides)` accepts the
same keys. CSS colors, inset, pixel eyes and canvas stars are procedural
placeholders and are independent of the GSAP phase definitions.

The scene uses existing Geist type, theme tokens, English/Vietnamese controls and
the existing visual-pause preference. Final artwork does not change user themes.
