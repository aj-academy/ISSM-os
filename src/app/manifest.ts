import type { MetadataRoute } from "next";

const NAVY = "#18265B";
const WHITE = "#ffffff";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ISSM College OS",
    short_name: "ISSM OS",
    description: "Admissions, Academics, Placements, and Institution Management for ISSM",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: WHITE,
    theme_color: NAVY,
    lang: "en",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
