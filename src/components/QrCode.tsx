import { renderSVG } from "uqr";

export function QrCode({ value, size = 148 }: { value: string; size?: number }) {
  const svg = renderSVG(value, { border: 1 });
  return (
    <div
      data-testid="qr-code"
      className="overflow-hidden rounded-2xl border border-white/70 bg-white/90 p-2 shadow-[0_10px_24px_rgba(15,23,42,0.12)]"
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
