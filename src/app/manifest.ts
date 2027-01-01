import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mission Me",
    short_name: "Mission Me",
    description: "Plan your day, log what you did, and get honest feedback.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#17356B",
    theme_color: "#17356B",
    orientation: "portrait",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
