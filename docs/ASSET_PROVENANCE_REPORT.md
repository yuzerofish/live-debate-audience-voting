# Asset Provenance Report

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
- Source: supplied directly by the user on 2026-08-09.
- Original dimensions: 472 × 484 px, RGBA PNG.
- Processing: copied byte-for-byte into the project; no crop, redraw, blur, mask, or color change.
- Crop integrity: the complete QR code, embedded avatar, and WeChat mark are preserved with the original white quiet zone.
- UI residue: none beyond the intentional payment QR artwork supplied by the user.
- Production role: final scan target on the support page.
