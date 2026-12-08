export const DEFAULT_BRUSH = { tool: "pen", color: "#ffffff", size: 6 };
export const BRUSH_SIZE_MIN = 1;
export const BRUSH_SIZE_MAX = 60;
export const TOKEN_SCALE_MIN = 0.04;
export const TOKEN_SCALE_MAX = 0.3;

const SWATCHES = ["#ffffff", "#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa", "#000000"];

// GM-only tools for the whiteboard: pen (a round brush) and eraser, both using
// the brush size; a color picker with a few quick swatches; and the size of
// every player token on the board.
export default function DrawingTools({ brush, onBrushChange, tokenScale, onTokenScaleChange, onUndo, onClear }) {
  const set = (changes) => onBrushChange({ ...brush, ...changes });

  return (
    <div className="drawing-tools" aria-label="Drawing tools">
      <span className="tools-label">Drawing tools</span>
      <div className="tool-row">
        <button
          className={`button button-small${brush.tool === "pen" ? "" : " button-secondary"}`}
          type="button"
          aria-pressed={brush.tool === "pen"}
          onClick={() => set({ tool: "pen" })}
        >
          Pen
        </button>
        <button
          className={`button button-small${brush.tool === "erase" ? "" : " button-secondary"}`}
          type="button"
          aria-pressed={brush.tool === "erase"}
          onClick={() => set({ tool: "erase" })}
        >
          Erase
        </button>
        <button className="button button-small button-secondary" type="button" onClick={onUndo}>
          Undo
        </button>
        <button className="button button-small button-secondary" type="button" onClick={onClear}>
          Clear
        </button>
        <div className="swatch-row" role="group" aria-label="Colors">
          {SWATCHES.map((color) => (
            <button
              key={color}
              className={`swatch${brush.tool === "pen" && brush.color === color ? " swatch-active" : ""}`}
              type="button"
              style={{ background: color }}
              aria-label={`Color ${color}`}
              onClick={() => set({ tool: "pen", color })}
            />
          ))}
          <input
            className="color-input"
            type="color"
            aria-label="Custom color"
            value={brush.color}
            onChange={(event) => set({ tool: "pen", color: event.target.value })}
          />
        </div>
      </div>
      <div className="tool-row tool-sliders">
        <label className="slider-label">
          <span>Brush size</span>
          <input
            type="range"
            min={BRUSH_SIZE_MIN}
            max={BRUSH_SIZE_MAX}
            step="1"
            value={brush.size}
            onChange={(event) => set({ size: Number(event.target.value) })}
          />
        </label>
        <label className="slider-label">
          <span>Token size</span>
          <input
            type="range"
            min={TOKEN_SCALE_MIN}
            max={TOKEN_SCALE_MAX}
            step="0.005"
            value={tokenScale}
            onChange={(event) => onTokenScaleChange(Number(event.target.value))}
          />
        </label>
      </div>
    </div>
  );
}
