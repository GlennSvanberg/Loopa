import { PLAYER_COLORS } from "../../shared/types";

export function ColorPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (color: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" data-testid="color-picker">
      {PLAYER_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={color}
          onClick={() => onChange(color)}
          className="h-9 w-9 rounded-full border-2 border-[#1c1712]"
          style={{
            background: color,
            outline: value === color ? "3px solid #1c1712" : "none",
            outlineOffset: 2,
          }}
        />
      ))}
    </div>
  );
}
