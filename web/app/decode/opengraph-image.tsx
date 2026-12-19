import { OG_SIZE, OG_TYPE, ogAlt, ogImage } from "@/lib/og";

export const alt = ogAlt("decode");
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return ogImage("decode");
}
