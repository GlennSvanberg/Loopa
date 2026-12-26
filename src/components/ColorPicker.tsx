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
          data-on={value === color}
          className="swatch h-9 w-9 rounded-full"
          style={{ background: color }}
        />
      ))}
    </div>
  );
}
