import { ImageResponse } from "next/og";
import { OgMark } from "@/components/og";

export const size = { width: 192, height: 192 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(<OgMark size={192} />, size);
}
