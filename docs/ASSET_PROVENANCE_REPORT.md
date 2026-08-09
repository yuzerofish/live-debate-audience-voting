# Asset Provenance Report

## Debate silhouette hero

- File: `apps/web/src/assets/debate-silhouette-v1.png`
- Source: generated with the built-in Imagen/ImageGen tool on 2026-08-09.
- Prompt role: homepage hero tableau with one central standing speaker and four seated debaters.
- Supporting references: three user-provided stage-silhouette images were used only for atmosphere and composition; no reference pixels or identifiable people were copied.
- Processing: generated on a flat chroma-key background, then converted locally to a transparent PNG with soft matte and despill.
- Dimensions: 1536 × 1024 px with alpha.
- Crop integrity: all five people, hands, feet, chairs and microphone stands are complete; meaningful subject pixels do not touch the output edge.
- UI residue: none.
- Text or logo residue: none.
- Production role: homepage hero bitmap asset.

## Homepage visual reference

- File: `/var/folders/bm/4nr319pd58z08n116bjytnhm0000gn/T/codex-clipboard-836a51d3-f79e-4110-8740-515fa6bc3899.png`
- Source: user-provided visual reference on 2026-08-09.
- Use: layout measurement and art-direction reference only.
- Extraction: no pixels, people, telephone, text, icons, background, or UI elements were extracted for production use.
- UI residue: reference contains original typography and social controls; none are present in project assets.
- Production role: reference-only; not shipped by the app.

## Approved homepage composition reference

- File: `/var/folders/bm/4nr319pd58z08n116bjytnhm0000gn/T/codex-clipboard-31698184-73ed-4a49-a954-a90be0f986c1.png`
- Source: user-provided visual reference on 2026-08-09.
- Dimensions: 1672 × 941 px; normalized to the canonical 1600 × 900 browser viewport for implementation comparison.
- Use: canonical layout, typography scale, overlap, and element-coordinate reference for the homepage static baseline.
- Extraction: no pixels, typography, controls, background, or flattened screen regions were extracted for production use.
- Production relationship: the existing generated `debate-silhouette-v1.png` remains the only hero bitmap; grid, text, stance line, navigation, actions, and captions are code-native.
- UI residue: the reference contains product UI, but none of it is embedded in a production bitmap.
- Production role: reference-only; not shipped by the app.

## PK microphone emblem

- File: `apps/web/src/assets/pk-microphones.png`
- Source: generated with the built-in Imagen/ImageGen tool on 2026-08-08.
- Prompt role: project-bound central emblem for the live debate PK bar.
- Processing: generated on a flat chroma-key background, then converted locally to a transparent PNG with soft matte and despill.
- Dimensions: 512 × 512 px with alpha; resized from the validated 1254 px generation for efficient web delivery.
- Crop integrity: both microphones and handles are complete; meaningful pixels do not touch the canvas edges.
- UI residue: none.
- Text or logo residue: none.
- Production role: final bitmap asset for the PK bar center marker.

## Runtime QR code

- Source: generated at runtime by the `qrcode` package from the audience URL.
- UI residue: not applicable.
- Production role: join-code visualization in the supporting side rail.

## Support WeChat QR code

- File: `apps/web/src/assets/support-wechat-qr.png`
- Source: supplied directly by the user on 2026-08-09 and recovered byte-for-byte from repository commit `b24df9744ed9bac00ebb2bf2a4c951eca27cf580`.
- Original dimensions: 472 × 484 px, RGBA PNG.
- Processing: no crop, redraw, blur, mask, or color change.
- Crop integrity: the complete QR code, embedded avatar, WeChat mark, and original white quiet zone are preserved.
- UI residue: none beyond the intentional support QR artwork supplied by the user.
- Production role: final scan target in the About page support section and the dedicated Support page.
