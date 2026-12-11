import { useState } from "react";

export const DEFAULT_BRUSH = { tool: "pen", color: "#ffffff", size: 6 };
export const BRUSH_SIZE_MIN = 1;
export const BRUSH_SIZE_MAX = 60;
export const TOKEN_SCALE_MIN = 0.04;
export const TOKEN_SCALE_MAX = 0.3;

// Phones (portrait width or landscape height) start with the tools collapsed.
const COMPACT_QUERY = "(max-width: 40rem), (max-height: 32rem)";
const startsCollapsed = () => typeof window !== "undefined" && window.matchMedia?.(COMPACT_QUERY).matches;

const SWATCHES = ["#ffffff", "#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa", "#000000"];

// GM-only tools for the whiteboard: pen (a round brush) and eraser, both using
// the brush size; a color picker with a few quick swatches; and the size of
// every player token on the board.
export default function DrawingTools({ brush, onBrushChange, tokenScale, onTokenScaleChange, onUndo, onClear, floating = false }) {
  const [open, setOpen] = useState(() => !startsCollapsed());
  const set = (changes) => onBrushChange({ ...brush, ...changes });
  const undoesColor = brush.tool === "pen";

  return (
    <div className={`drawing-tools${floating ? " drawing-tools-floating" : ""}`} role="group" aria-label="Drawing tools">
      <button
        className="tools-toggle"
        type="button"
        aria-expanded={open}
        aria-controls="drawing-tools-body"
        onClick={() => setOpen((value) => !value)}
      >
        <span>Drawing tools</span>
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      <div id="drawing-tools-body" hidden={!open}>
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
        <button
          className="button button-small button-secondary"
          type="button"
          onClick={onUndo}
          title={undoesColor ? "Undo the last stroke of the selected color" : "Undo the last stroke"}
        >
          {undoesColor && <span className="undo-dot" style={{ background: brush.color }} aria-hidden="true" />}
          {undoesColor ? "Undo color" : "Undo"}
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
    </div>
  );
}
