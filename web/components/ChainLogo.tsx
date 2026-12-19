import Image from "next/image";
import { chainById } from "@morblet/core";

export function ChainLogo({ chainId, size = 18 }: { chainId: number; size?: number }) {
  const c = chainById(chainId);
  if (!c) {
    return <span className="inline-block rounded-[1px] bg-surface-2" style={{ width: size, height: size }} aria-hidden />;
  }
  return <Image src={c.logo} alt="" width={size} height={size} className="shrink-0 rounded-[8%]" unoptimized />;
}
