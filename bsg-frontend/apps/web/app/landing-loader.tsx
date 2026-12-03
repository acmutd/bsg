import { useId } from "react";

export default function LandingLoader() {
  const filter = `loading-liquid-${useId().replace(/:/g, "")}`;
  return (
    <div className="landing-loader" role="status" aria-label="Loading BSG">
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <defs>
          <filter id={filter} x="-50%" y="-50%" width="200%" height="200%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="1.5" />
            <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7" />
          </filter>
        </defs>
        <g filter={`url(#${filter})`}>
          <circle className="loader-center" cx="40" cy="40" r="11" />
          <g className="loader-orbit">
            <circle className="loader-drop loader-drop-a" cx="40" cy="40" r="6" />
            <circle className="loader-drop loader-drop-b" cx="40" cy="40" r="7" />
            <circle className="loader-drop loader-drop-c" cx="40" cy="40" r="6" />
            <circle className="loader-drop loader-drop-d" cx="40" cy="40" r="3" />
          </g>
        </g>
      </svg>
    </div>
  );
}
