import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Auspex",
    short_name: "Auspex",
    description:
      "Crypto markets on Polymarket, with the live price they settle on.",
    start_url: "/",
    display: "standalone",
    background_color: "#07080b",
    theme_color: "#a78bfa",
    icons: [
      {
        src: "/icon",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/apple-icon",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
