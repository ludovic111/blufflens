import React from "react";
export function Wave({ active }) {
  return (
    <svg
      className={"wave " + (active ? "playing" : "")}
      viewBox="0 0 296 72"
      preserveAspectRatio="none"
      role="presentation"
    >
      {Array.from({ length: 74 }, (_, i) => {
        const peak = (x, s) => Math.exp(-(((i - x) / s) ** 2));
        const envelope =
          0.31 * peak(18, 3) +
          0.94 * peak(30, 5) +
          0.53 * peak(39, 4) +
          0.8 * peak(47, 3) +
          0.36 * peak(56, 3);
        const h =
          3 + 64 * envelope * (0.48 + 0.52 * Math.abs(Math.cos(1.21 * i)));
        return (
          <rect
            key={i}
            style={{ animationDelay: -(i % 8) * 0.08 + "s" }}
            x={i * 4 + 1}
            y={36 - h / 2}
            width="2"
            height={h}
            rx="1"
          />
        );
      })}
    </svg>
  );
}
