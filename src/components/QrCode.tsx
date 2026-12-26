import { renderSVG } from "uqr";

export function QrCode({ value, size = 148 }: { value: string; size?: number }) {
  const svg = renderSVG(value, { border: 1 });
  return (
    <div
      data-testid="qr-code"
      className="overflow-hidden rounded-xl border-2 border-[#1c1712] bg-white p-2"
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
