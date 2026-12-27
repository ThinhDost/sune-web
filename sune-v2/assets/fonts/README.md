# Sune typography

- M PLUS Rounded 1c: interface/body/headings, weights 400, 500, 700 and 800.
- Geist: small navigation and footer copy; the existing local 400/500/600/700 faces remain available. Footer links use 15px rather than 14px.
- Chakra Petch: metric values, session/ping numbers, section/step indices and music counts, weights 500 and 600.
- Geist Mono: existing command, transcript and configuration font.

The new WOFF2 files are subsets of the official Google Fonts TTFs:
https://github.com/google/fonts/tree/main/ofl/mplusrounded1c
https://github.com/google/fonts/tree/main/ofl/chakrapetch

Subsets retain Latin/Latin Extended, Vietnamese, combining accents, common punctuation and currency glyphs, original name/license records and layout features. FontTools 4.66.1 generated the WOFF2 files. All six files contain the tested Vietnamese phrase and are about 195 KiB in total. The CSS family alias M PLUS Rounded 1c maps to the original internal name Rounded Mplus 1c. MPLUSRounded1c-OFL.txt combines its embedded copyright record with the standard OFL 1.1 text; ChakraPetch-OFL.txt is retained from the upstream distribution. Fonts are served locally with font-display: swap; no Google Fonts request is needed at runtime.

Legacy fonts and their licenses are retained for compatibility. New roles are configured in typography.css, with auth/dashboard declarations using the shared font variables.
